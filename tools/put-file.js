// Положить файл на удалённый хост по SSH (через stdin, без sftp).
//
//   node tools/put_file.js <локальный_файл> <host> <удалённый_путь>
//
// Нужно потому, что scp/sftp на некоторых наших узлах отвечает «Connection closed»,
// а длинные base64-строки в командной строке упираются в лимит Windows.
const path = require('path');
const fs = require('fs');
const { Client } = require('ssh2');

const [local, host, remote] = process.argv.slice(2);
if (!local || !host || !remote) {
  console.log('использование: node tools/put_file.js <локальный> <host> <удалённый>');
  process.exit(1);
}

const KEY = fs.readFileSync(process.env.SSH_KEY || path.join(process.env.HOME || '', '.ssh', 'id_ed25519'));
const data = fs.readFileSync(local);

const conn = new Client();
conn
  .on('ready', () => {
    conn.exec('cat > ' + JSON.stringify(remote), (err, stream) => {
      if (err) {
        console.error('exec: ' + err.message);
        process.exit(1);
      }
      stream.on('close', (code) => {
        conn.end();
        if (code === 0) console.log('передано ' + data.length + ' байт → ' + host + ':' + remote);
        else console.error('код ' + code);
        process.exit(code === 0 ? 0 : 1);
      });
      stream.stderr.on('data', (d) => process.stderr.write(d));
      stream.end(data);
    });
  })
  .on('error', (e) => {
    console.error('ssh: ' + e.message);
    process.exit(1);
  })
  .connect({ host, port: 22, username: 'root', privateKey: KEY, readyTimeout: 15000 });
