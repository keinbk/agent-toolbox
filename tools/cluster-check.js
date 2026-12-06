// Здоровье кластера Proxmox VE: узлы, кворум, температуры, службы, диски.
//
//   node cluster-check.js                      отчёт по узлам из nodes.json
//   node cluster-check.js --json               машинный вывод
//   node cluster-check.js --quiet              только проблемы (для мониторинга)
//   node cluster-check.js --nodes pve=192.168.1.10,acer=192.168.1.11
//
// Настройки через переменные окружения:
//   SSH_KEY     путь к приватному ключу (по умолчанию ~/.ssh/id_ed25519)
//   SSH_USER    пользователь (по умолчанию root)
//   CPU_LIMIT   порог температуры процессора, °C (по умолчанию 85)
//   NVME_LIMIT  порог температуры NVMe, °C (по умолчанию 75)
//   DISK_LIMIT  порог занятости диска, % (по умолчанию 90)
//
// Требуется пакет ssh2: npm install
// Код выхода: 0 — всё в порядке, 1 — есть проблемы.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { Client } = require('ssh2');

const KEY_PATH = process.env.SSH_KEY || path.join(os.homedir(), '.ssh', 'id_ed25519');
const USER = process.env.SSH_USER || 'root';
const KEYS = fs.readFileSync(KEY_PATH);

const LIMITS = {
  cpu: Number(process.env.CPU_LIMIT || 85),
  nvme: Number(process.env.NVME_LIMIT || 75),
  disk: Number(process.env.DISK_LIMIT || 90),
};

// узлы: --nodes имя=адрес,имя=адрес либо файл nodes.json рядом со скриптом
function loadNodes() {
  const arg = process.argv.find((a) => a.startsWith('--nodes'));
  if (arg) {
    const list = arg.includes('=') ? arg.split('=').slice(1).join('=') : process.argv[process.argv.indexOf(arg) + 1];
    return list.split(',').map((s) => {
      const [name, ip] = s.split('=');
      return { name: name.trim(), ip: ip.trim() };
    });
  }
  const file = path.join(__dirname, 'nodes.json');
  if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8'));
  return [{ name: 'local', ip: '127.0.0.1' }];
}

const REMOTE = `
echo "HOST=$(hostname)"
echo "LID=$(cat /proc/acpi/button/lid/*/state 2>/dev/null | tr -d ' ' | cut -d: -f2)"
for f in /sys/class/hwmon/hwmon*/temp*_input; do
  [ -r "$f" ] || continue
  n=$(cat "$(dirname $f)/name" 2>/dev/null)
  echo "TEMP=$n:$(cat $f)"
done
df -P / /mnt/shared 2>/dev/null | tail -n +2 | awk '{print "DF=" $6 ":" $5}'
echo "SVC=$(systemctl is-active pvestatd pveproxy pvedaemon pve-cluster 2>/dev/null | tr '\\n' ',')"
`;

function runNode(node) {
  return new Promise((resolve) => {
    const conn = new Client();
    let out = '';
    const done = (err) => {
      try { conn.end(); } catch (e) {}
      resolve({ node: node.name, ip: node.ip, ok: !err, raw: out, err: err || null });
    };
    conn
      .on('ready', () => {
        conn.exec(REMOTE, (e, st) => {
          if (e) return done(e.message);
          st.on('data', (d) => (out += d.toString()));
          st.stderr.on('data', (d) => (out += d.toString()));
          st.on('close', () => done(null));
        });
      })
      .on('error', (e) => done(e.message))
      .connect({ host: node.ip, port: 22, username: USER, privateKey: KEYS, readyTimeout: 12000 });
  });
}

function parse(raw) {
  const res = { host: '', lid: '', temps: {}, disks: {}, svc: '' };
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith('HOST=')) res.host = line.slice(5).trim();
    else if (line.startsWith('LID=')) res.lid = line.slice(4).trim();
    else if (line.startsWith('TEMP=')) {
      const [n, v] = line.slice(5).split(':');
      const c = Math.round(Number(v) / 1000);
      if (n && !Number.isNaN(c)) res.temps[n] = Math.max(res.temps[n] || 0, c);
    } else if (line.startsWith('DF=')) {
      const [mnt, pct] = line.slice(3).split(':');
      res.disks[mnt] = parseInt(pct, 10);
    } else if (line.startsWith('SVC=')) res.svc = line.slice(4).trim();
  }
  return res;
}

(async () => {
  const quiet = process.argv.includes('--quiet');
  const asJson = process.argv.includes('--json');
  const nodesCfg = loadNodes();

  const results = await Promise.all(nodesCfg.map(runNode));
  const problems = [];
  const nodes = [];

  for (const r of results) {
    if (!r.ok) {
      problems.push(`${r.node} (${r.ip}): не отвечает по SSH — ${r.err}`);
      nodes.push({ node: r.node, ip: r.ip, ok: false });
      continue;
    }
    const p = parse(r.raw);
    nodes.push({ node: r.node, ip: r.ip, ok: true, ...p });

    for (const [sensor, c] of Object.entries(p.temps)) {
      const limit = /nvme/i.test(sensor) ? LIMITS.nvme : LIMITS.cpu;
      if (c >= limit) problems.push(`${r.node}: ${sensor} ${c} °C (порог ${limit})`);
    }
    for (const [mnt, pct] of Object.entries(p.disks)) {
      if (pct >= LIMITS.disk) problems.push(`${r.node}: ${mnt} занято ${pct}%`);
    }
    if (p.svc) {
      const bad = p.svc.split(',').filter((s) => s && s !== 'active');
      // pvestatd лежит чаще всего: узел виден, но статистики нет
      if (bad.length) problems.push(`${r.node}: службы не активны: ${bad.join(', ')}`);
    }
  }

  // кворум — на первом ответившем узле
  const alive = results.find((r) => r.ok);
  let quorum = null;
  if (alive) {
    quorum = await new Promise((resolve) => {
      const conn = new Client();
      let out = '';
      conn
        .on('ready', () => {
          conn.exec('pvecm status 2>&1 | head -30', (e, st) => {
            if (e) return resolve(null);
            st.on('data', (d) => (out += d.toString()));
            st.on('close', () => {
              conn.end();
              resolve({
                quorate: /Quorate:\s+Yes/i.test(out),
                nodes: Number((out.match(/Nodes:\s+(\d+)/i) || [])[1]) || null,
              });
            });
          });
        })
        .on('error', () => resolve(null))
        .connect({ host: alive.ip, port: 22, username: USER, privateKey: KEYS, readyTimeout: 12000 });
    });
    if (quorum && !quorum.quorate) problems.push('кластер без кворума');
    if (quorum && quorum.nodes && quorum.nodes < nodesCfg.length) {
      problems.push(`в кластере ${quorum.nodes} из ${nodesCfg.length} узлов`);
    }
  } else {
    problems.push('ни один узел не ответил');
  }

  if (asJson) {
    console.log(JSON.stringify({ nodes, quorum, problems }, null, 1));
  } else if (quiet) {
    problems.forEach((p) => console.log('ALERT ' + p));
  } else {
    for (const n of nodes) {
      if (!n.ok) { console.log(`${n.node}: НЕТ ОТВЕТА`); continue; }
      const temps = Object.entries(n.temps).map(([k, v]) => `${k} ${v}`).join(', ');
      const disks = Object.entries(n.disks).map(([k, v]) => `${k} ${v}%`).join(', ');
      console.log(`${n.node} (${n.ip}) крышка=${n.lid || '—'} | ${temps || 'датчиков нет'} | ${disks}`);
    }
    if (quorum) console.log(`кворум: ${quorum.quorate ? 'есть' : 'НЕТ'}, узлов ${quorum.nodes}`);
    if (problems.length) {
      console.log('проблемы:');
      problems.forEach((p) => console.log('  • ' + p));
    } else {
      console.log('проблем нет');
    }
  }

  process.exit(problems.length ? 1 : 0);
})();
