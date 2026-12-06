# agent-toolbox

[![checks](https://github.com/keinbk/agent-toolbox/actions/workflows/ci.yml/badge.svg)](https://github.com/keinbk/agent-toolbox/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

Небольшие утилиты для домашней инфраструктуры: Proxmox, NVIDIA + Ollama,
Bambu P1S, аудит сайтов. Без фреймворков и облаков — обычные скрипты, которые
делают одну вещь.

> Home-lab toolbox. Small standalone utilities: Proxmox cluster health,
> NVIDIA + Ollama on a headless laptop, Bambu P1S printing over FTPS,
> website audit, tool lifecycle. No frameworks, no accounts.
>
> English version: [README.en.md](README.en.md)

## Что внутри

### `pve-nvidia/` — NVIDIA и Ollama на Proxmox VE

Рецепт, который избавляет от проброса GPU в виртуалку: драйвер ставится прямо
на хост, Ollama работает с картой. Разобраны две ловушки, на которых теряют
время: драйвер 550 из Debian **не собирается** под ядро 7.x (нужна ветка 580),
а установщик NVIDIA отказывается работать, если в системе остались пакеты
`nvidia-*` — сообщение `alternate driver installation`.

```bash
sudo ./install.sh --check     # посмотреть состояние, ничего не меняет
sudo ./install.sh --yes       # драйвер + Ollama
./check.sh llama3.1:8b        # проверить и замерить скорость
```

Замеры на GeForce GTX 1660 Ti Mobile (6 ГБ VRAM):

| модель | размер | скорость | замечание |
|---|---|---|---|
| llama3.1:8b | 4,9 ГБ | 31,8 ток/с | чистый русский |
| dolphin3:8b | 4,9 ГБ | 31,2 ток/с | без цензуры, русский хороший |
| qwen2.5:7b | 4,7 ГБ | 44,5 ток/с | быстрее, но сбивается на китайский |

### `tools/cluster-check.js` — здоровье кластера Proxmox

Обходит узлы по SSH и показывает то, чего не видно в веб-панели: температуры
(включая NVMe), состояние крышки ноутбука, занятость дисков и — главное —
**какие службы PVE не активны**. Отдельно проверяет кворум.

```bash
node tools/cluster-check.js --nodes pve=192.168.1.10,node2=192.168.1.11
node tools/cluster-check.js --quiet      # только проблемы, для мониторинга
node tools/cluster-check.js --json       # машинный вывод
```

Зачем: узел может числиться в кластере и держать кворум, но не присылать
статистику, если упал `pvestatd`. В панели он выглядит «неизвестным», и
заметить это можно только глазами.

### `bambu/bambu_send.py` — печать на Bambu P1S без их CLI

Отправляет готовый `.gcode.3mf` по локальной сети через неявный FTPS, сам
разбирает файл проекта и подставляет слот AMS. Авторизация берётся из конфига
Bambu Studio.

```bash
export BAMBU_IP=192.168.1.50
python bambu_send.py деталь.gcode.3mf --slot 2 --dry-run
python bambu_send.py деталь.gcode.3mf --slot 2 --confirm
```

Появился потому, что штатный CLI требовал `dev_mode`, которого P1S не отдаёт.

### `tools/site-audit.js` — технический аудит сайта

`title`, `description`, `canonical`, `viewport`, H1, alt у картинок,
`robots.txt`, `sitemap.xml`, HSTS, время ответа. Без зависимостей и браузера.

```bash
node tools/site-audit.js https://example.com
```

### `tools/eta.js` — сколько на самом деле длились этапы

Считает интервалы между записями рабочего журнала и показывает медиану.
Нужен, чтобы не выдумывать сроки «на глаз»: по нашим замерам медиана этапа —
6 минут, а оценивал я их в часах.

```bash
node tools/eta.js 7 journal.md
```

### `tools/audit-tools.js` — жизненный цикл папки утилит

Находит скрипты, которые никто не вызывает, полные дубли по содержимому и то,
что не трогали месяцами.

```bash
node tools/audit-tools.js tools
```

### `whisper/transcribe.py` — локальная расшифровка голоса

`faster-whisper` без ffmpeg: звук распаковывается через PyAV, потому что
`decode_audio` в 1.2.1 несовместим с `av` 19. Печатает одну строку JSON.

```bash
pip install faster-whisper av numpy
WHISPER_MODELS=./models python transcribe.py голосовое.ogg
```

## Мониторинг, который из этого вырос

![Grafana, домашний кластер](docs/grafana.png)

Prometheus собирает метрики с `node_exporter` на трёх узлах, Grafana рисует
температуры CPU и NVMe с порогами. Именно так и обнаружилось, что узел
«неизвестен» в панели из-за упавшего `pvestatd`.

## Примеры

Папка `examples/` — реальные отчёты инструментов: [cluster-check](examples/cluster-check.md) и [site-audit](examples/site-audit.md). Адреса и домены в них заменены на условные.

## Установка

```bash
git clone https://github.com/keinbk/agent-toolbox.git
cd agent-toolbox
npm install          # нужно только для cluster-check и put-file (ssh2)
```

Python-части ставятся по месту, см. разделы выше.

## Чего здесь нет

Это не фреймворк и не платформа. Нет клиентских данных, доступов и внутренних
адресов — только самодостаточные инструменты. Всё, что зависит от конкретной
инфраструктуры, задаётся переменными окружения или файлом `nodes.json`
(он в `.gitignore`).

## Лицензия

MIT. Драйвер NVIDIA распространяется по своей лицензии — скрипт лишь скачивает
его с официального сайта.
