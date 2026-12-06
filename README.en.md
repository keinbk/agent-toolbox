# agent-toolbox

[![checks](https://github.com/keinbk/agent-toolbox/actions/workflows/ci.yml/badge.svg)](https://github.com/keinbk/agent-toolbox/actions/workflows/ci.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

Small standalone utilities for a home lab. Everything here is a plain script
that does one job — no frameworks, no cloud accounts, no telemetry.

Русская версия: [README.md](README.md)

## Contents

### `pve-nvidia/` — NVIDIA + Ollama on Proxmox VE

Run a GPU directly on the Proxmox host instead of passing it through to a VM
(which often fails on laptops: mobile GPUs have no own VBIOS and the VM does
not initialize the card). Two traps are documented, both cost real time:

1. Debian's `nvidia-driver` (550) **does not build** against kernel 7.x —
   you need the 580 branch.
2. The NVIDIA installer refuses to run while `nvidia-*` packages from the
   distribution are still present: `alternate driver installation`.

```bash
sudo ./install.sh --check     # report only, changes nothing
sudo ./install.sh --yes       # driver + Ollama
./check.sh llama3.1:8b        # verify the setup and benchmark a model
```

Measured on a GeForce GTX 1660 Ti Mobile (6 GB VRAM):

| model | size | speed | note |
|---|---|---|---|
| llama3.1:8b | 4.9 GB | 31.8 tok/s | clean Russian |
| dolphin3:8b | 4.9 GB | 31.2 tok/s | uncensored |
| qwen2.5:7b | 4.7 GB | 44.5 tok/s | faster, drifts into Chinese |

### `tools/cluster-check.js` — Proxmox cluster health

Walks the nodes over SSH and reports what the web UI hides: temperatures
(including NVMe), laptop lid state, disk usage, and — most useful — **which PVE
services are not active**. Quorum is checked separately.

```bash
node tools/cluster-check.js --nodes pve=192.168.1.10,node2=192.168.1.11
node tools/cluster-check.js --quiet      # problems only, for monitoring
node tools/cluster-check.js --json
```

Why it exists: a node can be a cluster member and keep quorum while `pvestatd`
is down. The UI then shows it as “unknown” and nothing else tells you.

### `bambu/bambu_send.py` — print on a Bambu P1S without their CLI

Uploads a sliced `.gcode.3mf` over implicit FTPS, parses the project file and
sets the AMS slot. Credentials are read from Bambu Studio's config.

```bash
export BAMBU_IP=192.168.1.50
python bambu_send.py part.gcode.3mf --slot 2 --dry-run
python bambu_send.py part.gcode.3mf --slot 2 --confirm
```

Written because the official CLI required a `dev_mode` flag the P1S never
reports.

### `tools/site-audit.js` — technical website audit

`title`, `description`, `canonical`, `viewport`, H1, image alts, `robots.txt`,
`sitemap.xml`, HSTS, response time. No dependencies, no headless browser.

```bash
node tools/site-audit.js https://example.com
```

### `tools/eta.js` — how long tasks actually took

Computes intervals between work-log entries and prints the median. Made after
noticing that my own estimates were off by a factor of five: median stage took
6 minutes, while I was quoting hours.

```bash
node tools/eta.js 7 journal.md
```

### `tools/audit-tools.js` — lifecycle of a utilities folder

Finds scripts nobody calls, exact duplicates, and files untouched for months.

```bash
node tools/audit-tools.js tools
```

### `whisper/transcribe.py` — local speech-to-text

`faster-whisper` without ffmpeg: audio is decoded through PyAV, because
`decode_audio` in 1.2.1 is incompatible with `av` 19. Prints a single JSON line.

```bash
pip install faster-whisper av numpy
WHISPER_MODELS=./models python transcribe.py voice.ogg
```

## Monitoring this grew into

![Grafana, home cluster](docs/grafana.png)

Prometheus scrapes `node_exporter` on three nodes, Grafana plots CPU and NVMe
temperatures with thresholds. This is how the “unknown node” case above was
found: the graph showed a flat line where data should have been.

## Examples

See `examples/` for real tool output: [cluster-check](examples/cluster-check.md) and [site-audit](examples/site-audit.md). Addresses and domains are replaced with placeholders.

## Install

```bash
git clone https://github.com/keinbk/agent-toolbox.git
cd agent-toolbox
npm install          # only needed by cluster-check and put-file (ssh2)
```

Python parts are installed per section above.

## What is not here

This is not a framework and not a platform. There is no client data, no
credentials and no internal addresses — only self-contained tools. Anything
environment-specific is passed through environment variables or `nodes.json`
(which is gitignored).

## License

MIT. The NVIDIA driver is distributed under its own license — the script only
downloads it from the official site.
