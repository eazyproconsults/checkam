# Checkam — AI Writing Checker & Human Touch Studio

Checkam checks English writing for AI signals and helps you edit drafts so they read like a real person wrote them — built directly on **The Human Touch** editorial blueprint, combined with Checkam's browser-local neural AI detector.

**Your text stays in your browser.** Editorial analysis, rhythm scoring, Auto-Sweep humanizing, `.docx` reading, and the TMR RoBERTa ONNX neural model all run locally on your device.

## What's inside

### 1. Dual-Layer AI Detection
- **Instant Editorial & AI-Tell Analysis (0 ms, 100% local):**
  - **Hollow openers (§1.1):** Flags warm-up filler (`"In today's fast-paced digital world…"`, `"In the ever-evolving landscape…"`, `"It is important to note that…"`), plus AI-default headlines (`"The Ultimate Guide to…"`).
  - **Power-word inflation & retired phrases (§1.2 & §2):** Flags inflated hype words (`revolutionize`, `game-changer`, `cutting-edge`, `unlock`, `leverage`, `seamless`, `robust`, `pivotal`, `transformative`, `scalable`, `delve`, `navigate`, `testament`), vague intensifiers (`very`, `really`, `incredibly`), and stacked formal transitions (`furthermore`, `moreover`, `in conclusion`).
  - **Uniform sentence rhythm (§1.3 & §3):** Measures burstiness, plots an interactive sentence-length bar chart, and flags flat runs of 3+ consecutive sentences of similar length.
  - **Symmetric structure (§1.4):** Detects tricolons (`A, B, and C`), `"not just X — it's Y"` / `"it's not about X, it's about Y"` constructions, parallel paragraph openers, and em-dash overuse (`≥ 3` per 500 words).
  - **Voice, specificity, sourcing & repetition (§1.5, §4, §5):** Checks concrete experiential detail density (target `≥ 1` per 300 words), flags hedging (`"on the other hand"`), vague attributions (`"studies show"`, `"experts agree"`), internal 6-word n-gram repetition, and audits outbound authoritative links (3–6 target), internal links (pre-configured for `africanexponent.com` and `africarebirth.com`, customizable), and descriptive anchor text.
- **Deep Neural AI Classifier (TMR RoBERTa ONNX):**
  - Uses [TMR RoBERTa AI-text detector](https://huggingface.co/onnx-community/tmr-ai-text-detector-ONNX) locally in a Web Worker via [Transformers.js](https://github.com/huggingface/transformers.js), scoring passages up to 512 tokens weighted by length.

### 2. Human Touch Editing & Humanizer Workbench
- **Annotated Manuscript View:** Color-coded highlights — click any tell to open an inline fix drawer with 1-click swaps or custom edits.
- **1-Click Auto-Sweep Safe Tells:** Cleans mechanical filler, retired clichés, vague intensifiers, and excess em-dashes in one pass with full **Undo** and word-by-word **Diff View**.
- **Built-in Read Aloud (§3 & §6):** Uses browser Speech Synthesis with adjustable speed to read your draft sentence-by-sentence while highlighting each bar in the rhythm chart.
- **Final Pass Skim Check (§6):** Inspects your headline, subheads scanned alone, and the first sentence of every paragraph.
- **Fact-Check Verification Queue (§5):** Automatically extracts every number, stat, date, direct quote, vague attribution, and named entity into a check-off list.
- **28-Point Ship-Ready Checklist (§6):** Live auto-evaluated checks paired with interactive human sign-off boxes.
- **Document modes:** `Article / Blog` runs every check. `Dissertation / Academic` protects citations, and its tricolon flags are advisory only (not scored), with tricolon trimming off by default. `General writer` has no house link domains and leaves the link checks off; turn them on in settings.
- **Voice & AI Assist (Optional):** Pick a house voice register (`Authoritative`, `Conversational`, `Academic`, `Playful`), copy a tailored Human Touch rewrite prompt for any LLM, or optionally supply your own Gemini API key in-browser for live full-draft rewriting.
- **Browser-Local `.docx` & HTML Export:** Save humanized drafts directly as formatted Microsoft Word / Google Docs `.docx` files (`Times New Roman` 12pt 1.5x spacing in Dissertation mode, `Georgia` 11pt in Article mode), `.txt`, or print-ready HTML reports.
- **Benchmark Mode:** Upload a labelled `.jsonl` dataset to measure false positives, false negatives, and uncertain results locally.

> **Important:** Statistical and stylometric scores guide human editing — they cannot prove authorship on their own. Never use Checkam as the sole basis for decisions about a person.

## Run it locally

Checkam is plain HTML, CSS, and ES modules with zero build step (ready for GitHub Pages):

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Run automated tests

```bash
node --test tests/analyzer.test.mjs
```

## Credits

- Editorial blueprint: *The Human Touch · Editing Guide*
- Detection model: TMR RoBERTa (ONNX), via Hugging Face
- [fflate](https://github.com/101arrowz/fflate) for reading and writing `.docx` files locally (licence in `vendor/`)

Built by Israel Ayokanmi.
