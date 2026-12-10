const targetSize = 1800;
const minimumWords = 100;
export const elevatedScore = 0.65;

export async function* passages(chunks) {
  let pending = '';
  for await (const chunk of chunks) {
    pending += chunk;
    let start = 0;
    while (pending.length - start > targetSize) {
      const limit = start + targetSize;
      const window = pending.slice(start, limit);
      const paragraph = window.lastIndexOf('\n');
      const whitespace = window.search(/\s\S*$/u);
      const boundary = paragraph > targetSize * 0.7 ? paragraph + 1 : whitespace + 1;
      let end = boundary > targetSize * 0.6 ? start + boundary : limit;
      const code = pending.charCodeAt(end - 1);
      if (code >= 0xd800 && code <= 0xdbff) end--;
      yield pending.slice(start, end);
      start = end;
    }
    if (start) pending = pending.slice(start);
  }
  if (pending) yield pending;
}

export async function* sourceChunks(source) {
  if (typeof source === 'string') {
    let start = 0;
    while (start < source.length) {
      let end = Math.min(start + 65536, source.length);
      const code = source.charCodeAt(end - 1);
      if (end < source.length && code >= 0xd800 && code <= 0xdbff) end--;
      yield source.slice(start, end);
      start = end;
    }
    return;
  }
  const reader = source.stream().pipeThrough(new TextDecoderStream()).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

async function* bounded(text, tokenize, start) {
  if (!text.trim()) return;
  if (tokenize(text).length <= 512) {
    yield { passage: text, start };
    return;
  }
  let middle = Math.floor(text.length / 2);
  const whitespace = text.lastIndexOf(' ', middle);
  if (whitespace > middle / 2) middle = whitespace + 1;
  const code = text.charCodeAt(middle - 1);
  if (code >= 0xd800 && code <= 0xdbff) middle--;
  yield* bounded(text.slice(0, middle), tokenize, start);
  yield* bounded(text.slice(middle), tokenize, start + middle);
}

export async function analyze(source, model, onProgress = () => {}, includeHighlights = false) {
  let weighted = 0;
  let weight = 0;
  let words = 0;
  let count = 0;
  let chars = 0;
  const strongest = [];
  const highlights = [];
  for await (const block of passages(sourceChunks(source))) {
    words += (block.match(/[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu) ?? []).length;
    for await (const { passage, start } of bounded(block, model.tokenize, chars)) {
      const score = await model.predict(passage);
      if (!Number.isFinite(score) || score < 0 || score > 1) throw new Error('The model returned an invalid score.');
      const size = passage.trim().length;
      weighted += score * size;
      weight += size;
      count++;
      if (includeHighlights && score >= elevatedScore) {
        highlights.push({ start, end: start + passage.length, score });
      }
      if (strongest.length < 5 || score > strongest.at(-1).score) {
        strongest.push({ score, number: count, excerpt: passage.trim().slice(0, 170) });
        strongest.sort((a, b) => b.score - a.score);
        if (strongest.length > 5) strongest.pop();
      }
    }
    chars += block.length;
    onProgress({ count, chars });
  }
  const score = weight ? weighted / weight : null;
  const short = words < minimumWords;
  const label = short || score === null ? 'uncertain' : score >= elevatedScore ? 'ai' : score <= 0.35 ? 'human' : 'uncertain';
  return { score, label, short, count, chars, words, strongest, highlights: short ? [] : highlights };
}

export async function* examples(file) {
  let pending = '';
  let number = 0;
  function parse(line) {
    number++;
    if (!line.trim()) return null;
    let value;
    try { value = JSON.parse(line); } catch { throw new Error(`Invalid JSON on line ${number}.`); }
    if (!['human', 'ai'].includes(value?.label) || typeof value.text !== 'string' || !value.text.trim()) {
      throw new Error(`Line ${number} needs a human or ai label and non-empty text.`);
    }
    return value;
  }
  for await (const chunk of sourceChunks(file)) {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      const row = parse(line);
      if (row) yield row;
    }
  }
  const row = parse(pending);
  if (row) yield row;
}

export async function benchmark(file, model, onProgress) {
  const totals = { human: 0, ai: 0, falsePositive: 0, falseNegative: 0, humanUncertain: 0, aiUncertain: 0 };
  for await (const example of examples(file)) {
    const result = await analyze(example.text, model);
    totals[example.label]++;
    if (result.label === 'uncertain') totals[example.label + 'Uncertain']++;
    if (example.label === 'human' && result.label === 'ai') totals.falsePositive++;
    if (example.label === 'ai' && result.label === 'human') totals.falseNegative++;
    onProgress(totals.human + totals.ai);
  }
  if (!totals.human || !totals.ai) throw new Error('Include at least one human document and one AI document.');
  return totals;
}
