# Voice follows the pair — explained

## Why the voice is picked by target language, not by the text

The AI service could, in theory, look at the translated text and guess
which voice to use — English text gets an English voice. But the text is
not a reliable signal: a Hindi sentence transliterated into Latin
letters looks like English, a short English sentence inside a Hindi
translation looks like Hindi, and mixed-language sentences are common in
real speech. The pair is already known and already validated three
times over (frontend selector, media-service validation, AI endpoint
validation), so passing it through is both simpler and correct. The
voice is a property of the translation direction, and the direction is
state — it should travel with the chunk, not be re-derived from the
output.

## Why en_US-lessac-medium

Piper ships many English voices; lessac-medium is the standard default
English voice in the catalogue — the one Piper's own examples use, medium
quality at 22050 Hz, same tier as the Hindi voice we already use
(hi_IN-pratham-medium). It is a safe, neutral American English voice:
clear, unremarkable, and well-tested. Alternatives exist (ryan-high,
Kathleen-low, and others) if the user wants a different character, and
they are one env var away — PIPER_VOICE_EN. Picking a named voice rather
than the first English voice in the catalogue keeps the choice explicit
and reproducible.

## Why one voice per language, not one voice per pair

A pair is two languages, but the voice only ever speaks the target —
the original is never synthesized. So the voice map is keyed by
language (hi, en), not by pair (en-to-hi, hi-to-en). That is also why
the /synthesize request takes target_lang rather than source and target:
the endpoint speaks one language at a time and only needs to know
which one.

When Punjabi arrives in Milestone 5, this is the same shape again: add
pa_IN-... to PIPER_VOICES, and the rest of the path — the pair, the
target, the clip — needs no new plumbing.

## Why the default is hi

The default target_lang is hi so every existing caller keeps working:
the media-service before this change sent no target at all, and any
other client hitting /synthesize without one gets the Hindi voice, which
was the only voice before. Defaults should preserve the old behaviour,
and here the old behaviour is Hindi.
