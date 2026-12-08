# Fix — flow

## Before the fix

  POST /translate { text, source_lang en, target_lang hi }
    |
    | models.translate_text(text)
    |   get_translator() -> pipeline("translation_en_to_hi", ...)
    |     THROWS: task removed in transformers v5
    v
  500 translation failed; no subtitle, no voice, ever

## After the fix

  POST /translate { text, source_lang en, target_lang hi }
    |
    | models.translate_text(text)
    |   get_translator() -> (tokenizer, model)
    |     MarianTokenizer.from_pretrained(opus-mt-en-hi)
    |     MarianMTModel.from_pretrained(opus-mt-en-hi), model.eval()
    |   inputs = tokenizer(text, return_tensors pt, truncation, max 512)
    |   outputs = model.generate(inputs, max_length 512) under no_grad
    |   tokenizer.decode(outputs[0], skip_special_tokens True)
    v
  Hindi text back

Everything around translate_text is unchanged: the /translate endpoint
still validates en-to-hi only, transcribe_translate_audio still calls
transcribe_audio then translate_text under the shared processing lock,
and the media-service still posts each chunk to /transcribe-translate.
The lazy loading is unchanged too: the first translate call downloads
the model (about 300 MB) and takes a while; later calls are fast.
