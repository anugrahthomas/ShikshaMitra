"""API tests for the Milestone 1 AI service.

Run from the ai/ directory:
    python -m pytest

The heavy models are mocked out (monkeypatch on service.models), so
these tests run in seconds with no downloads and no GPU/CPU inference.
They test the HTTP layer: routing, validation, error codes, and the
shape of every response. Real model behaviour is covered by
scripts/smoke_test.py against the running service instead.
"""

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from service.main import app  # noqa: E402

client = TestClient(app)

TRANSCRIBED = {
    "text": "Hello, how are you?",
    "language": "en",
    "segments": [{"start": 0.0, "end": 1.5, "text": "Hello, how are you?"}],
}


@pytest.fixture(autouse=True)
def mock_models(monkeypatch):
    monkeypatch.setattr(
        "service.models.transcribe_audio", lambda path, language=None: dict(TRANSCRIBED)
    )
    monkeypatch.setattr(
        "service.models.translate_text",
        lambda text, source="en", target="hi": "नमस्ते, आप कैसे हैं?"
        if (source, target) == ("en", "hi")
        else "Hello, how are you?",
    )
    monkeypatch.setattr(
        "service.models.transcribe_translate_audio",
        lambda path, language=None, source="en", target="hi": {
            "original_text": TRANSCRIBED["text"],
            "translated_text": "नमस्ते, आप कैसे हैं?"
            if (source, target) == ("en", "hi")
            else "Hello, how are you?",
            "language": source,
            "segments": TRANSCRIBED["segments"],
        },
    )


def test_health_reports_models_not_loaded_yet():
    resp = client.get("/health")
    assert resp.status_code == 200
    body = resp.json()
    assert body["service"] == "ai-service"
    assert body["ok"] is True
    assert body["whisper_model"] == "tiny"
    assert body["translation_model"] == "Helsinki-NLP/opus-mt-en-hi"
    assert body["translation_model_hi_en"] == "Helsinki-NLP/opus-mt-hi-en"
    # The mocks replace the functions, not the loader flags: nothing real
    # has loaded in this process, so both flags stay False.
    assert body["whisper_loaded"] is False
    assert body["translator_loaded"] is False
    assert body["translator_hi_en_loaded"] is False


def test_languages_lists_both_pairs():
    resp = client.get("/languages")
    assert resp.status_code == 200
    assert resp.json()["pairs"] == [
        {"source": "en", "target": "hi", "source_name": "English", "target_name": "Hindi"},
        {"source": "hi", "target": "en", "source_name": "Hindi", "target_name": "English"},
    ]


def test_translate_en_to_hi():
    resp = client.post(
        "/translate",
        json={"text": "Hello, how are you?", "source_lang": "en", "target_lang": "hi"},
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "original_text": "Hello, how are you?",
        "translated_text": "नमस्ते, आप कैसे हैं?",
        "source_lang": "en",
        "target_lang": "hi",
    }


def test_translate_rejects_other_pairs():
    resp = client.post(
        "/translate",
        json={"text": "Bonjour", "source_lang": "fr", "target_lang": "hi"},
    )
    assert resp.status_code == 400
    assert "en->hi" in resp.json()["detail"]


def test_translate_hi_to_en():
    resp = client.post(
        "/translate",
        json={"text": "नमस्ते, आप कैसे हैं?", "source_lang": "hi", "target_lang": "en"},
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "original_text": "नमस्ते, आप कैसे हैं?",
        "translated_text": "Hello, how are you?",
        "source_lang": "hi",
        "target_lang": "en",
    }


def test_translate_rejects_en_to_fr():
    resp = client.post(
        "/translate",
        json={"text": "Hello", "source_lang": "en", "target_lang": "fr"},
    )
    assert resp.status_code == 400
    assert "en->hi and hi->en" in resp.json()["detail"]


def test_translate_rejects_empty_text():
    resp = client.post(
        "/translate", json={"text": "", "source_lang": "en", "target_lang": "hi"}
    )
    assert resp.status_code == 422


def test_transcribe_returns_text_language_and_segments():
    resp = client.post(
        "/transcribe", files={"file": ("sample.wav", b"fake-audio", "audio/wav")}
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "text": "Hello, how are you?",
        "language": "en",
        "segments": [{"start": 0.0, "end": 1.5, "text": "Hello, how are you?"}],
    }


def test_transcribe_rejects_unsupported_type():
    resp = client.post(
        "/transcribe", files={"file": ("notes.txt", b"not audio", "text/plain")}
    )
    assert resp.status_code == 400
    assert "unsupported audio type" in resp.json()["detail"]


def test_transcribe_translate_combines_both_steps():
    resp = client.post(
        "/transcribe-translate",
        files={"file": ("sample.wav", b"fake-audio", "audio/wav")},
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "original_text": "Hello, how are you?",
        "translated_text": "नमस्ते, आप कैसे हैं?",
        "language": "en",
        "segments": [{"start": 0.0, "end": 1.5, "text": "Hello, how are you?"}],
    }


def test_transcribe_translate_empty_transcript_returns_empty(monkeypatch):
    monkeypatch.setattr(
        "service.models.transcribe_translate_audio",
        lambda path, language=None, source="en", target="hi": {
            "original_text": "",
            "translated_text": "",
            "language": "en",
            "segments": [],
        },
    )
    resp = client.post(
        "/transcribe-translate",
        files={"file": ("silence.wav", b"fake-audio", "audio/wav")},
    )
    assert resp.status_code == 200
    assert resp.json() == {
        "original_text": "",
        "translated_text": "",
        "language": "en",
        "segments": [],
    }


def test_synthesize_returns_wav_audio(monkeypatch):
    monkeypatch.setattr(
        "service.models.synthesize_speech", lambda text, language="hi": b"RIFFfake-wav-bytes"
    )
    resp = client.post("/synthesize", json={"text": "नमस्ते, आप कैसे हैं?"})
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("audio/wav")
    assert resp.content == b"RIFFfake-wav-bytes"


def test_synthesize_accepts_english_target_lang(monkeypatch):
    monkeypatch.setattr(
        "service.models.synthesize_speech", lambda text, language="hi": b"RIFFfake-wav-bytes"
    )
    resp = client.post(
        "/synthesize", json={"text": "Hello, how are you?", "target_lang": "en"}
    )
    assert resp.status_code == 200
    assert resp.headers["content-type"].startswith("audio/wav")
    assert resp.content == b"RIFFfake-wav-bytes"


def test_synthesize_rejects_unsupported_target_lang():
    resp = client.post(
        "/synthesize", json={"text": "Bonjour", "target_lang": "fr"}
    )
    assert resp.status_code == 422


def test_synthesize_rejects_empty_text():
    resp = client.post("/synthesize", json={"text": ""})
    assert resp.status_code == 422


def test_synthesize_rejects_overlong_text():
    resp = client.post("/synthesize", json={"text": "x" * 1001})
    assert resp.status_code == 422
