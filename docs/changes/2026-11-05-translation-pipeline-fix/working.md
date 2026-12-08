# Fix — how to check it

## Re-run the same check that failed

The AI service hot-reloads (uvicorn --reload), so if it is still running
it picks the fix up on its own. If it is not running, start it from ai/:

  uvicorn service.main:app --reload --port 4004

Then the exact command that failed before:

  curl -X POST http://localhost:4004/translate -H 'Content-Type: application/json' -d '{"text": "Hello, how are you?", "source_lang": "en", "target_lang": "hi"}'

Expect Hindi text back this time, for example the Hindi for Hello, how
are you. First call is slow — it downloads the opus-mt-en-hi model, about
300 MB, then translates. If it still fails, paste the exact error.

## Tests

  cd ai
  python -m pytest

Expect 16 tests passing (15 old + 1 new: the Marian generate wiring
test). The new test uses fake tokenizer and model classes, so it runs in
seconds with no downloads.

## Then the call check

Once the curl above returns Hindi, subtitles should work end to end:
restart the media-service and frontend dev servers if they have been
running since before today, open two tabs in the same room, turn captions
ON in the tab that speaks, speak a short English sentence, and the
subtitle should appear in both tabs about 5-6s later. The voice check
comes after that, once subtitles are confirmed.
