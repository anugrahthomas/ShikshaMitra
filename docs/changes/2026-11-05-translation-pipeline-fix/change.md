# Fix — translation pipeline removed in transformers v5

## Root cause

The user ran the translate check and got this error from the AI service:

  translation failed: The task translation_en_to_hi has been removed
  from transformers.

That is why nothing worked. Every subtitle chunk goes through translation:
transcribe works, translate throws, the media-service logs audio-chunk
failed, and no subtitle ever reaches the room. No subtitle means no voice
either, since the voice step runs after the subtitle. The AI service was
written against transformers v4, where pipeline with the
translation_en_to_hi task existed. The installed version is v5, which
removed the translation and summarization pipelines entirely and points
users at text-generation with a chat model instead.

## The fix

Same model, same weights, no new dependency, no version pin. The
translator now calls the MarianMT model directly instead of through the
pipeline wrapper:

- service/models.py — get_translator loads MarianTokenizer and
  MarianMTModel for the opus-mt-en-hi checkpoint and returns the pair;
  translate_text tokenizes the text, runs model.generate under
  torch.no_grad, and decodes the output. The function names, signatures
  and return shapes are unchanged, so the endpoints, the combined
  transcribe-translate step, and the existing tests are untouched.
- tests/test_models.py — one new test: translate_text with a fake
  tokenizer and model returns the decoded string, proving the
  tokenize-generate-decode wiring without loading any model.

AI suite is now 16 pytest tests (15 old + 1 new). No backend or frontend
files changed — they were never the problem.

## Alternatives considered

- Pin transformers below v5: one line, but it freezes the whole service
  on an old major version to keep a convenience wrapper.
- Switch to a chat model with text-generation, as the v5 error suggests:
  that replaces the translation model entirely, needs prompts and output
  parsing, and its quality and speed for this job are unknown.
- The direct model call is the documented v5 path for seq2seq models and
  keeps the exact model the service was built around.

## What is still open

This fix restores en-to-hi translation only. The two-direction pairs
(English to Hindi, Hindi to English) the user asked for are the next
change, after this fix is confirmed working with the curl check.
