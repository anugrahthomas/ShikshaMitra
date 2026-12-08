"""Unit tests for the combined transcribe+translate step (Milestone 2).

The heavy models are mocked, so these run in seconds. They cover the
serialised live-subtitle path: one chunk, transcribe then translate,
translation skipped when Whisper hears nothing.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from service import models  # noqa: E402


def test_transcribe_translate_combines_both_steps(monkeypatch):
    monkeypatch.setattr(
        "service.models.transcribe_audio",
        lambda path, language=None: {
            "text": "Hello, how are you?",
            "language": "en",
            "segments": [{"start": 0.0, "end": 1.5, "text": "Hello, how are you?"}],
        },
    )
    monkeypatch.setattr(
        "service.models.translate_text",
        lambda text, source="en", target="hi": "नमस्ते, आप कैसे हैं?",
    )
    result = models.transcribe_translate_audio("fake.wav")
    assert result == {
        "original_text": "Hello, how are you?",
        "translated_text": "नमस्ते, आप कैसे हैं?",
        "language": "en",
        "segments": [{"start": 0.0, "end": 1.5, "text": "Hello, how are you?"}],
    }


def test_transcribe_translate_skips_translation_on_empty(monkeypatch):
    monkeypatch.setattr(
        "service.models.transcribe_audio",
        lambda path, language=None: {"text": "", "language": "en", "segments": []},
    )
    called = []

    def fake_translate(text, source="en", target="hi"):
        called.append(text)
        return "x"

    monkeypatch.setattr("service.models.translate_text", fake_translate)
    result = models.transcribe_translate_audio("silence.wav")
    assert result["original_text"] == ""
    assert result["translated_text"] == ""
    assert called == []


def test_synthesize_speech_returns_wav_bytes(monkeypatch):
    class FakeVoice:
        def synthesize_wav(self, text, wav_file):
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(22050)
            wav_file.writeframes(b"\x00\x00" * 100)

    monkeypatch.setattr("service.models.get_piper_voice", lambda language="hi": FakeVoice())
    audio = models.synthesize_speech("नमस्ते")
    assert audio[:4] == b"RIFF"
    assert len(audio) > 44


def test_synthesize_speech_passes_language_to_voice(monkeypatch):
    class FakeVoice:
        def synthesize_wav(self, text, wav_file):
            wav_file.setnchannels(1)
            wav_file.setsampwidth(2)
            wav_file.setframerate(22050)
            wav_file.writeframes(b"\x00\x00" * 100)

    seen = {}

    def fake_get_voice(language="hi"):
        seen["language"] = language
        return FakeVoice()

    monkeypatch.setattr("service.models.get_piper_voice", fake_get_voice)
    audio = models.synthesize_speech("Hello", language="en")
    assert seen == {"language": "en"}
    assert audio[:4] == b"RIFF"


def test_translate_text_uses_marian_generate(monkeypatch):
    class FakeTokenizer:
        def __call__(self, text, **kwargs):
            return {"input_ids": [[1, 2, 3]]}

        def decode(self, ids, skip_special_tokens=True):
            return "test-hindi"

    class FakeModel:
        def generate(self, **kwargs):
            return [[4, 5, 6]]

    monkeypatch.setattr(
        "service.models.get_translator",
        lambda source="en", target="hi": (FakeTokenizer(), FakeModel()),
    )
    assert models.translate_text("Hello") == "test-hindi"


def test_transcribe_translate_passes_pair_to_translate(monkeypatch):
    monkeypatch.setattr(
        "service.models.transcribe_audio",
        lambda path, language=None: {
            "text": "test-hindi",
            "language": "hi",
            "segments": [],
        },
    )
    seen = {}

    def fake_translate(text, source="en", target="hi"):
        seen["source"] = source
        seen["target"] = target
        return "test-english"

    monkeypatch.setattr("service.models.translate_text", fake_translate)
    result = models.transcribe_translate_audio("fake.wav", source="hi", target="en")
    assert seen == {"source": "hi", "target": "en"}
    assert result["original_text"] == "test-hindi"
    assert result["translated_text"] == "test-english"
