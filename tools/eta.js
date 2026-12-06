// Калибровка оценок: сколько на самом деле длились этапы работы.
//
//   node tools/eta.js            — этапы за последние 3 дня
//   node tools/eta.js 7          — за неделю
//
// Считает интервалы между записями журнала (метки ### ЧЧ:ММ) внутри одного дня:
// каждая пара «запись → следующая» — это фактическая длительность одного этапа.
// Нужно, чтобы не выдумывать «это на час», а смотреть, сколько такие задачи
// занимали на самом деле.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const days = Number(process.argv[2] || 3);
const file = path.resolve(process.argv[3] || path.join(ROOT, 'journal.md'));

const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);

// собираем: день -> [{time, title}]
const daysMap = new Map();
let currentDate = null;
for (const line of lines) {
  const d = line.match(/^## (\d{2})\.(\d{2})\.(\d{4})/);
  if (d) {
    currentDate = `${d[3]}-${d[2]}-${d[1]}`;
    if (!daysMap.has(currentDate)) daysMap.set(currentDate, []);
    continue;
  }
  const t = line.match(/^### (\d{2}:\d{2}) — (.+)$/);
  if (t && currentDate) daysMap.get(currentDate).push({ time: t[1], title: t[2].trim() });
}

const toMin = (hhmm) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

const cutoff = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
const rows = [];

for (const [date, entries] of daysMap) {
  if (date < cutoff) continue;
  for (let i = 1; i < entries.length; i++) {
    const diff = toMin(entries[i].time) - toMin(entries[i - 1].time);
    if (diff <= 0 || diff > 300) continue; // пропускаем ночные разрывы и мусор
    rows.push({ date, from: entries[i - 1], to: entries[i], minutes: diff });
  }
}

if (!rows.length) {
  console.log(`за последние ${days} дн. подходящих записей нет`);
  process.exit(0);
}

console.log(`# Фактические длительности этапов за последние ${days} дн.`);
console.log('');
console.log('| дата | этап | минут |');
console.log('|---|---|---|');
for (const r of rows.slice(-25)) {
  const title = r.from.title.length > 60 ? r.from.title.slice(0, 60) + '…' : r.from.title;
  console.log(`| ${r.date} | ${title} | ${r.minutes} |`);
}

const vals = rows.map((r) => r.minutes).sort((a, b) => a - b);
const median = vals[Math.floor(vals.length / 2)];
const mean = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
console.log('');
console.log(`этапов: ${rows.length}, медиана ${median} мин, среднее ${mean} мин, максимум ${vals[vals.length - 1]} мин`);
console.log('');
console.log('правило: прежде чем называть срок — посмотреть на медиану похожих этапов, а не на ощущение.');
