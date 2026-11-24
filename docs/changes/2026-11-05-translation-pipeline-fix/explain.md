# Fix — explained

## What transformers v5 removed, and why it broke everything

Transformers is the library the AI service uses to run the translation
model. In version 4 it offered a convenience wrapper called a pipeline:
you named a task (translation_en_to_hi) and a model, and it handled
tokenizing, generating, and decoding for you. In version 5 the
maintainers removed the text-to-text pipelines — translation,
summarization, and text2text-generation — and now point users at
text-generation with a chat model instead.

The service was written when v4 was current, and requirements.txt said
transformers 4.44 or newer with no upper bound, so a fresh install pulled
v5. The code only failed at the first translation, which is why the
service started fine, /health answered fine, and transcription (which
uses the separate openai-whisper package) would have worked — but every
subtitle died at the translate step. That is also why the failure was
silent in the call: the media-service catches the failed chunk, logs
audio-chunk failed, and the room sees nothing.

## Why the direct model call is the right fix

The pipeline was only ever a thin wrapper around three steps: tokenize
the text, run model.generate, decode the output. Those three steps are
the stable public API of the model classes, and they exist unchanged in
v4 and v5 — the removal only took away the wrapper and its task names.
Calling MarianMTModel directly keeps the exact same opus-mt-en-hi model
and weights, so translation quality is identical, and it works with the
transformers version already installed. No reinstall, no downgrade, no
new model to evaluate.

Pinning v4 would have fixed the symptom by freezing the dependency, but
every future install would carry the pin and its own compatibility
questions. Switching to a chat model would have replaced a purpose-built
translation model with a general one, plus prompt engineering and output
parsing, for a job the current model already does well.

## What to watch for next time

An unpinned major version (transformers 4.44 or newer) is what let v5 in
silently. The direct model call no longer depends on pipeline task names,
so it is safe against the next pipeline reshuffle, but the lesson stands:
when a dependency removes an API in a major version, the failure shows up
at first use, not at import or startup. The translate curl check is the
cheapest tripwire for this service — it exercises the real model path
with no audio and no call.
