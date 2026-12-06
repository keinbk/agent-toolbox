#!/usr/bin/env bash
# Установка драйвера NVIDIA и Ollama на Proxmox VE.
#
#   ./install.sh --check     только посмотреть состояние, ничего не менять
#   ./install.sh --yes       установить (нужны права root)
#
# Переменные:
#   DRIVER_VERSION   версия драйвера, по умолчанию 580.196.07
#                    (ветка 580 — первая, которая собирается под ядро 7.x;
#                     драйвер 550 из Debian на ядре 7.0+ не собирается)
#   SKIP_OLLAMA=1    не ставить Ollama, только драйвер
#
# Проверено на: Proxmox VE 9.3.1, ядро 7.0.14-32-pve, GeForce GTX 1660 Ti Mobile.
set -euo pipefail

DRIVER_VERSION="${DRIVER_VERSION:-580.196.07}"
DL_URL="https://us.download.nvidia.com/XFree86/Linux-x86_64/${DRIVER_VERSION}/NVIDIA-Linux-x86_64-${DRIVER_VERSION}.run"
RUNFILE="/tmp/NVIDIA-Linux-x86_64-${DRIVER_VERSION}.run"
MODE="${1:---check}"

say() { printf '\n== %s\n' "$*"; }

check_only() {
  say "ядро"; uname -r
  say "заголовки ядра"
  if [ -d "/usr/src/linux-headers-$(uname -r)" ]; then
    echo "есть: /usr/src/linux-headers-$(uname -r)"
  else
    echo "НЕТ — нужен пакет pve-headers-$(uname -r)"
  fi
  say "карта"
  lspci -nn | grep -iE 'vga|3d' || echo "видеокарт не видно"
  say "драйвер в системе"
  if command -v nvidia-smi >/dev/null 2>&1; then
    nvidia-smi --query-gpu=name,driver_version,memory.total --format=csv,noheader || true
  else
    echo "nvidia-smi нет — драйвер не установлен"
  fi
  say "остатки пакетов nvidia из репозитория"
  dpkg -l 2>/dev/null | awk '/^ii +nvidia/{print $2}' || true
  say "ollama"
  if command -v ollama >/dev/null 2>&1; then
    ollama --version || true
    systemctl is-active ollama 2>/dev/null || true
  else
    echo "не установлена"
  fi
}

if [ "$MODE" = "--check" ]; then
  check_only
  exit 0
fi

if [ "$MODE" != "--yes" ]; then
  echo "использование: $0 --check | --yes" >&2
  exit 2
fi

if [ "$(id -u)" != "0" ]; then
  echo "нужны права root" >&2
  exit 1
fi

say "1. пакеты для сборки модуля"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y gcc make dkms "pve-headers-$(uname -r)" curl ca-certificates zstd

say "2. убираем остатки пакетов nvidia"
# иначе установщик откажется: «alternate driver installation»
if dpkg -l 2>/dev/null | grep -q '^ii  *nvidia'; then
  apt-get purge -y 'nvidia-*' || true
fi

say "3. выгружаем nouveau"
modprobe -r nouveau 2>/dev/null || true

say "4. скачиваем драйвер ${DRIVER_VERSION}"
curl -fL --retry 3 -o "$RUNFILE" "$DL_URL"
chmod +x "$RUNFILE"

say "5. собираем и ставим модуль"
"$RUNFILE" --silent --dkms --no-x-check --no-questions --no-cc-version-check --disable-nouveau

say "6. проверка"
if nvidia-smi -L; then
  echo "драйвер работает"
else
  echo "nvidia-smi не отвечает — смотрите /var/log/nvidia-installer.log" >&2
  exit 1
fi

if [ "${SKIP_OLLAMA:-0}" = "1" ]; then
  say "Ollama пропущена (SKIP_OLLAMA=1)"
  exit 0
fi

say "7. Ollama"
curl -fsSL https://ollama.com/install.sh | sh

say "8. доступ к Ollama из локальной сети"
mkdir -p /etc/systemd/system/ollama.service.d
cat > /etc/systemd/system/ollama.service.d/10-lan.conf <<'EOF'
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
EOF
systemctl daemon-reload
systemctl restart ollama

say "готово"
echo "проверка: curl http://127.0.0.1:11434/api/tags"
echo "загрузка модели: ollama pull llama3.1:8b"
echo "после обновления ядра модуль пересоберётся сам (dkms), но перезагрузка нужна"
