# Subtitle language pairs — flow

## The pair, end to end

  Speaking tab — selector on Hindi to English, captions on
    |
    | engine.setSubtitles(true, hi, en)
    |   Redux: subtitleSource hi, subtitleTarget en
    |   capture starts (mic live, track live)
    v
  4s mic chunk -> audio-chunk { audio, source hi, target en }
    |
    | media-service validates the pair (hi-en allowed)
    | room lock (one chunk per room at a time)
    | transcribeChunk(audio, hi, en)
    |   POST /transcribe-translate?source=hi&target=en
    v
  AI service
    | transcribe_translate_audio(path, language hi, source hi, target en)
    |   Whisper transcribes with hi as the language hint
    |   translate_text(text, hi, en) -> opus-mt-hi-en model
    v
  media-service broadcasts subtitle
    { id, socketId, name, original, translated, language,
      segments, source hi, target en, at }
    |
    | each tab shows it only if its own captions are on
    | overlay labels: HINDI above the original, ENGLISH above the
    | translated (names resolved from SUBTITLE_PAIRS)
    v
  Listener reads Hindi on top, English below, for about 8s

English to Hindi is the same path with the pair flipped: the selector
says English to Hindi, Whisper gets en as the hint, opus-mt-en-hi
translates, labels read ENGLISH then HINDI.

## Where the pair lives

The pair is state, not derived. The speaking tab holds subtitleSource
and subtitleTarget in Redux (defaults en/hi); the engine mirrors them in
fields and sends them on every audio chunk. The media-service trusts
nothing: it re-validates the pair on every chunk and rejects anything
outside the two supported pairs. The AI service validates again at the
endpoint. Three layers check the same thing, so a stale or tampered
client cannot ask for a pair with no model behind it.

## What loads when

Each translator loads lazily on first use and stays loaded: opus-mt-en-hi
on the first English to Hindi chunk (about 300 MB, already downloaded
when the translate fix was verified), opus-mt-hi-en on the first Hindi
to English chunk (about 300 MB). The two models are independent — a call
that only ever speaks English never downloads the Hindi to English
model.
