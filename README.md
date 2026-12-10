# Checkam — AI Writing Checker

Checkam checks English writing for signs that it was produced by AI. Paste text, or upload a `.txt` or `.docx` file, and Checkam scores it passage by passage.

**Your text never leaves your browser.** The detection model runs on your own device. Nothing is uploaded to a server.

## Features

- Paste text or upload `.txt` / `.docx` documents
- Passage-by-passage scoring, combined into one document score
- Benchmark mode: upload a labelled `.jsonl` test set to measure accuracy
- No sign-up, no server, no API keys

## How it works

Checkam uses the [TMR RoBERTa AI-text detector](https://huggingface.co/onnx-community/tmr-ai-text-detector-ONNX), run in the browser with [Transformers.js](https://github.com/huggingface/transformers.js). Long documents are split into passages of up to 512 tokens, and passage scores are weighted by length.

The first check downloads the model (this takes a moment). After that it is cached by your browser.

> **Important:** a score describes statistical signals in the text. It cannot prove who wrote it. Do not use Checkam as the only basis for decisions about a person.

## Run it locally

The app is plain HTML, CSS and JavaScript, so there is nothing to install or build. Browsers block modules opened straight from a file, so serve the folder:

```bash
python -m http.server 8000
```

Then open http://localhost:8000.

## Benchmark format

UTF-8 JSON Lines, one document per line, with at least one example of each label:

```json
{"label":"human","text":"..."}
{"label":"ai","text":"..."}
```

## Credits

- Detection model: TMR RoBERTa (ONNX), via Hugging Face
- [fflate](https://github.com/101arrowz/fflate) for reading `.docx` files (licence in `vendor/`)

Built by Israel Ayokanmi.
