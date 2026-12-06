# Пример вывода site-audit

Аудит реального сайта (домен заменён на example.com).

```
# Аудит сайта https://example.com  (2026-12-06 06:22)

## Доступность
  код ответа: 200, ответ за 457 мс
  https: да
  сервер: nginx-reuseport/1.30.7
  размер html: 109.6 КБ
  HSTS: нет
  CSP: нет

## Мета
  title: Галант — Слаботочные системы
  description: НЕТ
  lang: ru-ru
  canonical: нет
  og:title: Галант — Слаботочные системы
  viewport: width=device-width, initial-scale=1
  H1: 1 шт. (норма)
    · Проектирование,
                    монтаж,
                    техническое обсл
  картинок: 22, без alt: 0

## Индексация
  robots.txt: есть, запретов 15, sitemap указан: нет
  sitemap.xml: код 404

## Скорость (первая загрузка)
  главная: 457 мс, 110 КБ
  /o-kompanii: 264 мс, 79 КБ, код 200
  /o-kompanii/litsenzii-i-sertifikaty: 303 мс, 81 КБ, код 200
  /o-kompanii/vakansii: 261 мс, 77 КБ, код 200

## Итог
  ❌ нет description
  ❌ нет HSTS

```

Так выглядит отчёт на сайте, где всё работает, но не хватает мета-данных:
сайт отвечает быстро, H1 один, у картинок есть alt — а description нет вовсе,
и sitemap.xml отдаёт 404.