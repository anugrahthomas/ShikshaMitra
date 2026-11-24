# Voice follows the pair — flow

## The voice, end to end

  Speaking tab — selector on Hindi to English, captions on, listener
  has Ear on
    |
    | 4s mic chunk -> audio-chunk { audio, source hi, target en }
    |   (media-service validates the pair, room lock, forwards)
    |   POST /transcribe-translate?source=hi&target=en
    v
  AI service -> subtitle text (hi original, en translated)
    |
    | media-service broadcasts subtitle { id, ..., source hi, target en }
    |   then, because a peer wants translated audio:
    |   synthesizeSpeech(translated_text, en)
    |     POST /synthesize { text, target_lang: en }
    v
  AI service: synthesize_speech(text, language en)
    |   get_piper_voice(en) -> en_US-lessac-medium
    |   (downloads ~60 MB on first use, then cached)
    v
  media-service broadcasts subtitle-audio { id, socketId, name, audio, at }
    |
    | Ear-on listeners play the clip in arrival order (queue capped at 3)
    | peer audio ducks while the clip plays
    v
  Listener hears an English voice speak the English translation

English to Hindi is the same path with the pair flipped: the target is
hi, /synthesize gets target_lang hi (or no target_lang — hi is the
default), and hi_IN-pratham-medium speaks.

## Where the language is decided

In exactly one place: the speaking tab's selector. The pair travels
with the chunk (audio-chunk), survives into the subtitle broadcast
(source/target), and the media-service hands the subtitle's target to
the synthesizer. The AI service never guesses the voice from the text —
it is told. The frontend never picks a voice either; it only plays the
clip it receives and labels the button with the pair's target name.

## What loads when

Each Piper voice loads lazily on first use and stays loaded: the Hindi
voice on the first en-to-hi synthesis (already downloaded when M4 was
first tried), the English voice on the first hi-to-en synthesis (about
60 MB). A call that only ever speaks English never downloads the
English voice.
