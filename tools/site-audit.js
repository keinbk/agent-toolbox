// Технический аудит сайта: заголовки, мета, robots, sitemap, скорость, мобильность.
//
//   node tools/site_audit.js                     — по умолчанию galant-ss.ru
//   node tools/site_audit.js https://example.ru  — другой сайт
//
// Только чтение: ничего не меняет, ничего не отправляет.

const SITE = (process.argv[2] || 'https://galant-ss.ru').replace(/\/$/, '');

async function get(url, opts = {}) {
  const started = Date.now();
  try {
    const res = await fetch(url, { redirect: 'manual', ...opts });
    const text = await res.text();
    return {
      ok: true,
      status: res.status,
      headers: Object.fromEntries(res.headers.entries()),
      text,
      ms: Date.now() - started,
      location: res.headers.get('location') || '',
    };
  } catch (e) {
    return { ok: false, error: e.message, ms: Date.now() - started };
  }
}

function pick(html, re) {
  const m = html.match(re);
  return m ? m[1].trim() : '';
}

function all(html, re) {
  return [...html.matchAll(re)].map((m) => m[1]);
}

(async () => {
  const out = [];
  const say = (s) => out.push(s);

  say(`# Аудит сайта ${SITE}  (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`);
  say('');

  // 1. доступность и редиректы
  let page = await get(SITE + '/');
  if (page.status >= 300 && page.status < 400 && page.location) {
    say(`редирект: ${page.status} → ${page.location}`);
    page = await get(new URL(page.location, SITE).href);
  }
  if (!page.ok) {
    say(`❌ сайт не отвечает: ${page.error}`);
    console.log(out.join('\n'));
    process.exit(1);
  }

  say('## Доступность');
  say(`  код ответа: ${page.status}, ответ за ${page.ms} мс`);
  say(`  https: ${page.headers['location'] ? 'через редирект' : SITE.startsWith('https') ? 'да' : 'НЕТ'}`);
  say(`  сервер: ${page.headers['server'] || '—'}`);
  say(`  размер html: ${(page.text.length / 1024).toFixed(1)} КБ`);
  if (page.headers['strict-transport-security']) say('  HSTS: есть');
  else say('  HSTS: нет');
  if (page.headers['content-security-policy']) say('  CSP: есть');
  else say('  CSP: нет');
  say('');

  // 2. мета
  const html = page.text;
  const title = pick(html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const desc = pick(html, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const lang = pick(html, /<html[^>]+lang=["']([^"']*)["']/i);
  const canonical = pick(html, /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
  const viewport = pick(html, /<meta[^>]+name=["']viewport["'][^>]+content=["']([^"']*)["']/i);
  const h1 = all(html, /<h1[^>]*>([\s\S]*?)<\/h1>/gi).map((s) => s.replace(/<[^>]+>/g, '').trim());
  const imgs = [...html.matchAll(/<img\b[^>]*>/gi)].map((m) => m[0]);
  const noAlt = imgs.filter((t) => !/alt\s*=/.test(t)).length;
  const ogTitle = pick(html, /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']*)["']/i);

  say('## Мета');
  say(`  title: ${title ? title.slice(0, 80) + (title.length > 80 ? '…' : '') : 'НЕТ'}`);
  if (title && (title.length < 20 || title.length > 70)) say(`    ⚠️ длина ${title.length}, норма 20–70`);
  say(`  description: ${desc ? desc.slice(0, 90) + (desc.length > 90 ? '…' : '') : 'НЕТ'}`);
  if (desc && (desc.length < 50 || desc.length > 170)) say(`    ⚠️ длина ${desc.length}, норма 50–170`);
  say(`  lang: ${lang || 'НЕ УКАЗАН'}`);
  say(`  canonical: ${canonical || 'нет'}`);
  say(`  og:title: ${ogTitle || 'нет'}`);
  say(`  viewport: ${viewport || 'НЕТ (мобильная вёрстка сломается)'}`);
  say(`  H1: ${h1.length} шт.${h1.length === 1 ? ' (норма)' : ' ⚠️ должен быть один'}`);
  h1.slice(0, 3).forEach((t) => say(`    · ${t.slice(0, 80)}`));
  say(`  картинок: ${imgs.length}, без alt: ${noAlt}${noAlt ? ' ⚠️' : ''}`);
  say('');

  // 3. robots и sitemap
  say('## Индексация');
  const robots = await get(SITE + '/robots.txt');
  if (robots.ok && robots.status === 200 && robots.text.length < 5000) {
    const disallow = all(robots.text, /^Disallow:\s*(\S+)/gim).filter(Boolean);
    const sitemaps = all(robots.text, /^Sitemap:\s*(\S+)/gim);
    say(`  robots.txt: есть, запретов ${disallow.length}, sitemap указан: ${sitemaps.length ? sitemaps[0] : 'нет'}`);
  } else {
    say(`  robots.txt: ${robots.ok ? 'код ' + robots.status : 'НЕТ'}`);
  }
  const sitemap = await get(SITE + '/sitemap.xml');
  if (sitemap.ok && sitemap.status === 200) {
    const urls = all(sitemap.text, /<loc>([^<]+)<\/loc>/g);
    say(`  sitemap.xml: есть, адресов ${urls.length}`);
  } else {
    say(`  sitemap.xml: ${sitemap.ok ? 'код ' + sitemap.status : 'НЕТ'}`);
  }
  say('');

  // 4. скорость: пара внутренних ссылок
  say('## Скорость (первая загрузка)');
  const links = [...new Set(all(html, /href=["'](\/[^"'#?]*)/g))]
    .filter((l) => !/\.(css|js|png|jpg|svg|ico|webp)$/i.test(l))
    .slice(0, 3);
  say(`  главная: ${page.ms} мс, ${(page.text.length / 1024).toFixed(0)} КБ`);
  for (const l of links) {
    const p = await get(SITE + l);
    if (p.ok) say(`  ${l}: ${p.ms} мс, ${(p.text.length / 1024).toFixed(0)} КБ, код ${p.status}`);
  }
  if (!links.length) say('  внутренних ссылок в меню не нашлось');
  say('');

  // 5. итог
  const problems = [];
  if (!title) problems.push('нет title');
  if (!desc) problems.push('нет description');
  if (!lang) problems.push('не указан язык страницы');
  if (!viewport) problems.push('нет viewport — мобильная версия поедет');
  if (h1.length !== 1) problems.push(`H1: ${h1.length} вместо одного`);
  if (noAlt) problems.push(`картинок без alt: ${noAlt}`);
  if (!page.headers['strict-transport-security']) problems.push('нет HSTS');
  if (page.ms > 1500) problems.push(`главная отвечает ${page.ms} мс`);

  say('## Итог');
  if (problems.length) problems.forEach((p) => say('  ❌ ' + p));
  else say('  критичных проблем не нашёл');

  console.log(out.join('\n'));
})();
