# Отправка готового .gcode.3mf на Bambu P1S по локальной сети.
#
#   python bambu_send.py файл.gcode.3mf --slot 1 --dry-run
#   python bambu_send.py файл.gcode.3mf --slot 1 --confirm
#
# Особенности, на которых уже спотыкались:
#   принтер требует TLS-сессию на канале данных (session reuse), иначе загрузка
#   виснет без ответа; поэтому оборачиваем сокет данных той же сессией.
#   Каждый шаг печатается сразу (flush), чтобы не выглядело как зависание.

import argparse
import hashlib
import json
import os
import re
import socket
import ssl
import sys
import time

import ftplib
import paho.mqtt.client as mqtt

CONF = os.path.join(os.environ.get("APPDATA", ""), "BambuStudio", "BambuStudio.conf")
HOST = os.environ.get("BAMBU_IP") or sys.exit("задайте BAMBU_IP — адрес принтера в локальной сети")
TIMEOUT = 25


def say(msg):
    print(msg, flush=True)


def load_creds():
    raw = open(CONF, encoding="utf-8", errors="replace").read()
    m = re.search(r'"access_code"\s*:\s*\{([^}]*)\}', raw)
    if not m:
        sys.exit("в BambuStudio.conf нет кода доступа")
    pairs = re.findall(r'"([0-9A-Za-z]+)"\s*:\s*"([^"]+)"', m.group(1))
    return pairs[0]


class BambuFTP(ftplib.FTP_TLS):
    """Неявный TLS на 990 и повторное использование сессии на канале данных."""

    def connect(self, host="", port=0, timeout=TIMEOUT, source_address=None):
        self.host = host
        self.port = port
        self.timeout = timeout
        sock = socket.create_connection((host, port), timeout)
        ctx = self.context
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        ctx.options |= getattr(ssl, "OP_LEGACY_SERVER_CONNECT", 0)
        self.sock = ctx.wrap_socket(sock, server_hostname=host)
        self.af = self.sock.family
        self.file = self.sock.makefile("r", encoding=self.encoding)
        self.welcome = self.getresp()
        return self.welcome

    def ntransfercmd(self, cmd, rest=None):
        conn, size = ftplib.FTP.ntransfercmd(self, cmd, rest)
        session = getattr(self.sock, "session", None)
        if self._prot_p and session is not None:
            conn = self.context.wrap_socket(
                conn, server_hostname=self.host, session=session
            )
        return conn, size


def upload(path, name, code):
    ftp = BambuFTP()
    ftp.connect(HOST, 990, timeout=TIMEOUT)
    ftp.login("bblp", code)
    ftp.prot_p()
    # свой цикл передачи: после отправки не делаем unwrap, принтер его не ждёт
    conn = ftp.transfercmd(f"STOR /{name}")
    with open(path, "rb") as f:
        while True:
            chunk = f.read(65536)
            if not chunk:
                break
            conn.sendall(chunk)
    conn.close()
    ftp.voidresp()
    ftp.quit()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("file")
    ap.add_argument("--slot", default="0")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--confirm", action="store_true")
    args = ap.parse_args()

    if not args.confirm and not args.dry_run:
        sys.exit("нужен либо --dry-run, либо --confirm")

    path = os.path.abspath(args.file)
    if not os.path.isfile(path):
        sys.exit("файла нет: " + path)

    serial, code = load_creds()
    name = os.path.basename(path)
    md5 = hashlib.md5(open(path, "rb").read()).hexdigest()

    payload = {
        "print": {
            "sequence_id": "1",
            "command": "project_file",
            "param": "Metadata/plate_1.gcode",
            "project_id": "0",
            "profile_id": "0",
            "task_id": "0",
            "subtask_id": "0",
            "subtask_name": os.path.splitext(name)[0],
            "file": "",
            "url": f"ftp:///{name}",
            "md5": md5,
            "timelapse": False,
            "bed_type": "auto",
            "bed_levelling": True,
            "flow_cali": False,
            "vibration_cali": False,
            "layer_inspect": False,
            "ams_mapping": [-1, -1, -1, -1, int(args.slot)],
            "use_ams": True,
        }
    }

    say(f"файл: {name}, {os.path.getsize(path)/1048576:.1f} МБ, md5 {md5[:8]}…")
    say(f"слот AMS: {args.slot} (0 = A1 чёрный, 1 = A2 белый, 2 = A3 PA6-CF)")

    if args.dry_run:
        say("задание: " + json.dumps(payload, ensure_ascii=False))
        say("dry-run: ничего не отправлено")
        return

    say("1/3 загружаю по FTPS…")
    upload(path, name, code)
    say("2/3 загружено")

    state = {}

    def on_message(client, userdata, msg):
        try:
            data = json.loads(msg.payload.decode("utf-8", "replace"))
        except Exception:
            return
        if "print" in data:
            state.update(data["print"])

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
    client.username_pw_set("bblp", code)
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    client.tls_set_context(ctx)
    client.on_message = on_message
    client.on_connect = lambda *a, **k: client.subscribe(f"device/{serial}/report")
    client.connect(HOST, 8883, keepalive=20)
    client.loop_start()
    time.sleep(1.5)
    client.publish(f"device/{serial}/request", json.dumps(payload), qos=1)
    say("3/3 команда отправлена, жду состояние…")

    for _ in range(10):
        time.sleep(3)
        if state.get("gcode_state") in ("PREPARE", "RUNNING", "PAUSE"):
            break
    client.loop_stop()
    client.disconnect()

    say("состояние: %s | файл: %s | ошибка: %s" % (
        state.get("gcode_state"), state.get("subtask_name"), state.get("print_error")))


if __name__ == "__main__":
    main()
