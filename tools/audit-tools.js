// Аудит папки tools: какие скрипты не вызываются, где дубли, что заброшено.
//
//   node tools/audit_tools.js            — отчёт в консоль
//   node tools/audit_tools.js --write    — плюс файл tmp/audit_tools.md

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const TOOLS = path.join(ROOT, 'tools');
const write = process.argv.includes('--write');

function listScripts() {
  return fs
    .readdirSync(TOOLS)
    .filter((f) => f.endsWith('.js') || f.endsWith('.cmd') || f.endsWith('.ps1'))
    .map((f) => {
      const full = path.join(TOOLS, f);
      const st = fs.statSync(full);
      return { name: f, full, size: st.size, mtime: st.mtime, text: fs.readFileSync(full, 'utf8') };
    });
}

// где вообще упоминается имя файла: в скриптах, командах, документации, расписаниях
function buildReferenceIndex() {
  const targets = [ROOT];
  const skip = /node_modules|\.git|venvs|models-real|whisper-models|tmp[\\/]sshlib/;
  const files = [];
  const walk = (dir, depth) => {
    if (depth > 3) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (skip.test(p)) continue;
      if (e.isDirectory()) walk(p, depth + 1);
      else if (/\.(js|cmd|ps1|md|json|vbs|sh)$/i.test(e.name) && fs.statSync(p).size < 2 * 1024 * 1024) {
        files.push(p);
      }
    }
  };
  walk(ROOT, 0);
  const index = new Map();
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    index.set(f, text);
  }
  return index;
}

function refCount(index, name, selfPath) {
  let n = 0;
  const base = name.replace(/\.(js|cmd|ps1)$/, '');
  for (const [p, text] of index) {
    if (p === selfPath) continue;
    if (text.includes(name) || text.includes(base + ' ') || text.includes(base + '"') || text.includes(base + ',')) n++;
  }
  return n;
}

// грубая похожесть: одинаковый набор строк после чистки
function fingerprint(text) {
  const norm = text
    .replace(/\/\/[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha1').update(norm).digest('hex').slice(0, 12);
}

const scripts = listScripts();
const index = buildReferenceIndex();

const rows = scripts.map((s) => ({
  ...s,
  refs: refCount(index, s.name, s.full),
  fp: fingerprint(s.text),
  lines: s.text.split('\n').length,
}));

const unused = rows.filter((r) => r.refs === 0);
const groups = new Map();
for (const r of rows) {
  if (!groups.has(r.fp)) groups.set(r.fp, []);
  groups.get(r.fp).push(r);
}
const dups = [...groups.values()].filter((g) => g.length > 1);

const stale = rows
  .filter((r) => (Date.now() - r.mtime.getTime()) / 86400000 > 60)
  .sort((a, b) => a.mtime - b.mtime);

const lines = [];
lines.push(`# Аудит tools (${new Date().toISOString().slice(0, 10)})`);
lines.push('');
lines.push(`Скриптов: ${rows.length}. Строк кода: ${rows.reduce((a, r) => a + r.lines, 0)}.`);
lines.push('');
lines.push(`## Ни разу не упоминаются (${unused.length})`);
for (const r of unused.sort((a, b) => b.size - a.size)) {
  lines.push(`- ${r.name} (${Math.round(r.size / 1024)} КБ, ${r.lines} строк, изменён ${r.mtime.toISOString().slice(0, 10)})`);
}
lines.push('');
lines.push(`## Полные дубли по содержимому (${dups.length} групп)`);
for (const g of dups) {
  lines.push(`- ${g.map((r) => r.name).join(' = ')}`);
}
lines.push('');
lines.push(`## Не трогали больше 60 дней (${stale.length})`);
for (const r of stale) {
  lines.push(`- ${r.name} — ${r.mtime.toISOString().slice(0, 10)} (${Math.round(r.size / 1024)} КБ)`);
}

const report = lines.join('\n');
console.log(report);
if (write) {
  const out = path.join(ROOT, 'tmp', 'audit_tools.md');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, report, 'utf8');
  console.log('\nотчёт сохранён: ' + out);
}
