# Subtitle language pairs — explained

## Why one model per direction

Opus-MT models are single-direction: opus-mt-en-hi only ever turns
English into Hindi, and opus-mt-hi-en only ever turns Hindi into
English. There is no bilingual model to load instead — the pair is two
separate checkpoints of about 300 MB each, each with its own tokenizer.
That is why the translator cache is keyed by pair and each pair loads
lazily: a call only pays for the directions it actually uses.

The alternative would be one multilingual model (NLLB, for example)
covering both directions and more languages at once. It is bigger, slower
on CPU, and its Hindi quality for this narrow job is not obviously
better than the two dedicated models. Two small models is the simpler
shape while the language list is just English and Hindi. If Punjabi
arrives in Milestone 5, that is the moment to revisit it — three more
single-direction models starts to look worse than one multilingual one.

## Why Whisper gets the source as a hint

Before this change, Whisper auto-detected the language of every chunk.
Auto-detection on a 4-second clip is usually right, but it is a guess,
and a guess between two languages the room actually uses is a guess that
can flip. Now the speaker has already told the app which language they
are speaking — that is what the selector means — so the hint is passed
straight through. It costs nothing and removes a whole class of wrong
transcriptions, especially short Hindi sentences that Whisper might
otherwise read as English.

The hint is a hint, not a lock: Whisper still transcribes whatever audio
it hears. If the speaker picks Hindi to English and then speaks English,
Whisper will transcribe English and the hi-to-en model will translate
English text as if it were Hindi, which produces nonsense. The selector
means what the speaker is speaking, and the app trusts it.

## Why the pair is state on the speaking tab

The direction is a property of the speech, not of the listener, so it
belongs to the speaker's state: the tab whose mic is being recorded
decides the pair for the room. Listeners cannot pick a different
translation of the same speech — that would mean translating twice per
chunk, once per listener's preference, which is the per-listener cost
the synthesize-once decision already rejected for voice. Sharing
translated streams between listeners with different targets is
Milestone 5 work, not this change.

## What the labels are for

Without labels, a subtitle is two lines of text in two scripts and the
reader has to work out which is which. With the pair fixed to two
languages the scripts usually give it away (Devanagari versus Latin),
but not always — Hindi written in Latin letters, or a short English
sentence that could be either. The labels make the overlay self
explanatory in both directions, and they are the visible part of the
user's design: original, then translation, each named.
