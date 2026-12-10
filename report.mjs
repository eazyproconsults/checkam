import { elevatedScore, sourceChunks } from './detector.mjs';

export const findings = { ai: 'Elevated AI signal', human: 'Low AI signal', uncertain: 'Inconclusive' };
export const percent = value => new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format(value);

function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return text.replace(/[&<>"']/g, char => entities[char]);
}

export async function createReport(source, result, filename) {
  const summary = result.short
    ? 'At least 100 words are needed for a document-level signal. Highlights are omitted for short text.'
    : `Average model score ${percent(result.score)}. ${result.highlights.length} of ${result.count} passages highlighted.`;
  const parts = [`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Checkam AI writing report</title>
<style>
body{font:16px/1.55 system-ui,sans-serif;color:#171925;margin:2rem auto;padding:0 1rem;max-width:55rem}
h1,h2{line-height:1.2}header{border-bottom:1px solid #b6b7bc;padding-bottom:1rem}
.text{white-space:pre-wrap;overflow-wrap:anywhere}mark{background:#ffde79;color:#271800;print-color-adjust:exact;-webkit-print-color-adjust:exact}
</style></head><body><header><h1>Checkam AI writing report</h1>
<p><strong>${escapeHtml(findings[result.label])}</strong></p>
<p>${escapeHtml(filename)} · ${result.words} words · ${result.chars} characters</p>
<p>${escapeHtml(summary)}</p>
<p>Yellow highlights indicate passage model scores of ${percent(elevatedScore)} or higher. They represent AI-writing signals. Checkam does not compare this document with external sources for plagiarism.</p>
</header><main><h2>Analyzed text</h2><div class="text">`];

  let offset = 0;
  let index = 0;
  for await (const chunk of sourceChunks(source)) {
    const end = offset + chunk.length;
    let cursor = offset;
    while (index < result.highlights.length && result.highlights[index].start < end) {
      const range = result.highlights[index];
      const start = Math.max(cursor, range.start);
      const stop = Math.min(end, range.end);
      if (start > cursor) parts.push(escapeHtml(chunk.slice(cursor - offset, start - offset)));
      const highlighted = escapeHtml(chunk.slice(start - offset, stop - offset));
      parts.push(`<mark title="AI-writing model score ${percent(range.score)}">${highlighted}</mark>`);
      cursor = stop;
      if (range.end > end) break;
      index++;
    }
    parts.push(escapeHtml(chunk.slice(cursor - offset)));
    offset = end;
  }
  parts.push('</div></main></body></html>');
  return new Blob(parts, { type: 'text/html;charset=utf-8' });
}
