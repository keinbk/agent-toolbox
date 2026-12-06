# Расшифровка голосового в текст локально, без интернета и без ffmpeg.
#
#   tools\whisper\venv\Scripts\python.exe tools\whisper\transcribe.py <файл.ogg>
#
# Печатает в stdout одну строку JSON:
#   {"ok":true,"text":"...","lang":"ru","duration":12.3,"secs":4.1}
#   {"ok":false,"error":"..."}
#
# Модель faster-whisper small (int8), язык ru, лежит в tools/whisper/models.
# Звук распаковываем сами через PyAV (в колесе av свои библиотеки), ffmpeg не нужен:
# у faster_whisper.decode_audio в 1.2.1 вызов несовместим с av 19, поэтому свой декодер.
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
# Модель держим на C: (tools\whisper\models — junction на F:, а python на F: не может
# создать каталог: WinError 5 при загрузке модели). Путь можно переопределить WHISPER_MODELS.
MODELS = os.environ.get("WHISPER_MODELS") or os.path.join(HERE, "models")
SAMPLE_RATE = 16000


def fail(msg):
    print(json.dumps({"ok": False, "error": str(msg)}, ensure_ascii=False))
    sys.exit(0)


def decode_audio(path):
    """ogg/opus/wav/mp3 -> float32 mono 16 кГц, без внешнего ffmpeg."""
    import av
    import numpy as np

    chunks = []
    resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
    with av.open(path) as container:
        stream = container.streams.audio[0]
        for frame in container.decode(stream):
            for rf in resampler.resample(frame):
                chunks.append(rf.to_ndarray().reshape(-1))
        for rf in resampler.resample(None):  # досброс буфера
            chunks.append(rf.to_ndarray().reshape(-1))
    if not chunks:
        raise RuntimeError("в файле нет звука")
    return np.concatenate(chunks).astype("float32")


def main():
    if len(sys.argv) < 2:
        fail("нужен путь к файлу")
    src = sys.argv[1]
    if not os.path.isfile(src):
        fail("файл не найден: " + src)

    os.environ.setdefault("HF_HUB_DISABLE_XET", "1")  # xet-загрузчик падает с отказом доступа
    try:
        from faster_whisper import WhisperModel
    except Exception as e:  # пакет не установлен
        fail("нет faster_whisper: %s" % e)

    t0 = time.time()
    try:
        audio = decode_audio(src)
    except Exception as e:
        fail("не смог прочитать звук: %s" % e)

    try:
        model = WhisperModel("small", device="cpu", compute_type="int8", download_root=MODELS)
    except Exception as e:
        fail("модель не загрузилась: %s" % e)

    try:
        segments, info = model.transcribe(
            audio,
            language="ru",
            task="transcribe",
            beam_size=1,
            vad_filter=True,
            condition_on_previous_text=False,
        )
        text = " ".join(s.text.strip() for s in segments if s.text).strip()
    except Exception as e:
        fail("расшифровка не удалась: %s" % e)

    print(json.dumps({
        "ok": True,
        "text": text,
        "lang": getattr(info, "language", ""),
        "duration": round(float(getattr(info, "duration", 0) or len(audio) / SAMPLE_RATE), 1),
        "secs": round(time.time() - t0, 1),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
