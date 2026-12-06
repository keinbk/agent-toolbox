#!/usr/bin/env bash
# Проверка GPU-стенда: драйвер, карта, Ollama, скорость модели.
#
#   ./check.sh                 обычная проверка
#   ./check.sh llama3.1:8b     плюс замер скорости на указанной модели
#
# Ничего не меняет. Можно запускать на любом узле Proxmox.
set -uo pipefail

MODEL="${1:-}"
fail=0

line() { printf '%-28s %s\n' "$1" "$2"; }

line "ядро" "$(uname -r)"

if command -v nvidia-smi >/dev/null 2>&1; then
  if nvidia-smi -L >/dev/null 2>&1; then
    line "драйвер" "$(nvidia-smi --query-gpu=driver_version --format=csv,noheader)"
    line "карта" "$(nvidia-smi --query-gpu=name --format=csv,noheader)"
    line "видеопамять" "$(nvidia-smi --query-gpu=memory.total --format=csv,noheader)"
    line "температура" "$(nvidia-smi --query-gpu=temperature.gpu --format=csv,noheader) °C"
  else
    line "драйвер" "nvidia-smi есть, но карта не отвечает"
    fail=1
  fi
else
  line "драйвер" "НЕ УСТАНОВЛЕН"
  fail=1
fi

if command -v ollama >/dev/null 2>&1; then
  line "ollama" "$(ollama --version 2>/dev/null | head -1)"
  line "служба" "$(systemctl is-active ollama 2>/dev/null || echo 'не активна')"
  if curl -fsS --max-time 5 http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
    line "API" "отвечает на 11434"
  else
    line "API" "не отвечает"
    fail=1
  fi
  if [ -n "$MODEL" ]; then
    printf '\n== замер на модели %s\n' "$MODEL"
    resp=$(curl -fsS --max-time 300 -X POST http://127.0.0.1:11434/api/generate \
      -H 'Content-Type: application/json' \
      -d "{\"model\":\"$MODEL\",\"prompt\":\"Скажи одно короткое предложение по-русски.\",\"stream\":false,\"options\":{\"num_predict\":64}}" 2>/dev/null)
    if [ -n "$resp" ]; then
      python3 - "$resp" <<'PY'
import json, sys
d = json.loads(sys.argv[1])
n = d.get("eval_count") or 0
ns = d.get("eval_duration") or 1
print(f"  скорость: {n / (ns / 1e9):.1f} ток/с")
print(f"  ответ: {d.get('response','').strip()[:160]}")
PY
    else
      echo "  модель не ответила (не скачана?)"
      fail=1
    fi
  fi
else
  line "ollama" "не установлена"
fi

echo
if [ "$fail" = "0" ]; then
  echo "итог: стенд в порядке"
else
  echo "итог: есть проблемы (см. выше)"
fi
exit "$fail"
