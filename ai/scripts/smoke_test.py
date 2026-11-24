"""Smoke test for the Milestone 1 AI service (stdlib only).

Usage (service running on :4004):
    python3 scripts/smoke_test.py                 # health + translate only
    python3 scripts/smoke_test.py sample.wav      # also transcribe + translate

The translate step loads the Hindi model on first run (a few minutes);
the audio step loads Whisper Tiny the same way. Both are slow once,
then fast.
"""

import json
import mimetypes
import sys
import urllib.error
import urllib.request
import uuid

BASE = "http://localhost:4004"


def get(path: str):
    with urllib.request.urlopen(BASE + path, timeout=30) as resp:
        return json.loads(resp.read().decode())


def post_json(path: str, payload: dict):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=600) as resp:
        return json.loads(resp.read().decode())


def post_audio(path: str, audio_path: str):
    boundary = uuid.uuid4().hex
    with open(audio_path, "rb") as f:
        audio = f.read()
    mime = mimetypes.guess_type(audio_path)[0] or "audio/wav"
    name = audio_path.split("/")[-1]
    body = (
        ("--" + boundary + "\r\n").encode()
        + ('Content-Disposition: form-data; name="file"; filename="' + name + '"\r\n').encode()
        + ("Content-Type: " + mime + "\r\n\r\n").encode()
        + audio
        + ("\r\n--" + boundary + "--\r\n").encode()
    )
    req = urllib.request.Request(
        BASE + path,
        data=body,
        headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=600) as resp:
        return json.loads(resp.read().decode())


def main() -> int:
    try:
        health = get("/health")
    except urllib.error.URLError as exc:
        print("FAIL: service not reachable at " + BASE + " — " + str(exc))
        print("Start it first: cd ai && uvicorn service.main:app --reload --port 4004")
        return 1
    print("health:", health)

    translated = post_json(
        "/translate",
        {"text": "Hello, how are you?", "source_lang": "en", "target_lang": "hi"},
    )
    print("translate:", translated)
    if not translated.get("translated_text"):
        print("FAIL: empty translation")
        return 1

    if len(sys.argv) > 1:
        result = post_audio("/transcribe-translate", sys.argv[1])
        print("transcribe-translate:", result)
        if not result.get("original_text"):
            print("FAIL: empty transcription — is the audio audible English speech?")
            return 1

    print("OK: Milestone 1 smoke test passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
