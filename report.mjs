import { elevatedScore } from './detector.mjs';
import { TELL_CATEGORIES } from './blueprint.mjs';

export const findings = {
  ai: 'Elevated AI signal',
  human: 'Low AI signal',
  uncertain: 'Inconclusive'
};

export const percent = value =>
  new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 }).format(value);

function escapeHtml(text) {
  const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return String(text ?? '').replace(/[&<>"']/g, char => entities[char]);
}

function renderAnnotatedText(text, tellFindings) {
  const sorted = [...tellFindings].sort((a, b) => a.start - b.start);
  const parts = [];
  let cursor = 0;

  for (const item of sorted) {
    if (item.start < cursor) continue;
    if (item.start > cursor) {
      parts.push(escapeHtml(text.slice(cursor, item.start)));
    }
    const snippet = escapeHtml(text.slice(item.start, item.end));
    parts.push(
      `<mark class="cat-${escapeHtml(item.category)}" title="${escapeHtml(item.label)}: ${escapeHtml(item.advice)}">${snippet}</mark>`
    );
    cursor = item.end;
  }

  if (cursor < text.length) {
    parts.push(escapeHtml(text.slice(cursor)));
  }
  return parts.join('');
}

/**
 * Generates a standalone, print-ready HTML editorial & AI integrity report.
 */
export async function createReport({ text, analysis, neuralResult, manualChecks = {}, filename = 'Pasted draft' }) {
  const dateStr = new Date().toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const neuralSummary = neuralResult
    ? neuralResult.short
      ? 'Short text (< 100 words): document-level neural score omitted.'
      : `${findings[neuralResult.label]} · Average TMR RoBERTa score ${percent(neuralResult.score)} (${neuralResult.highlights.length}/${neuralResult.count} passages ≥ ${percent(elevatedScore)}).`
    : 'Deep neural scan was not run for this export (editorial Human Touch analysis only).';

  const checklistRows = analysis.checklist
    .map(item => {
      const resolved = item.auto ? item.status : manualChecks[item.id] ? 'pass' : 'manual';
      const badge =
        resolved === 'pass'
          ? '<span class="badge pass">PASS</span>'
          : resolved === 'fail'
            ? '<span class="badge fail">FAIL</span>'
            : resolved === 'warn'
              ? '<span class="badge warn">CHECK</span>'
              : '<span class="badge manual">MANUAL</span>';
      return `<tr><td>${badge}</td><td><strong>${escapeHtml(item.group)}</strong></td><td>${escapeHtml(item.text)}<div class="sub">${escapeHtml(item.detail)}</div></td></tr>`;
    })
    .join('');

  const tellRows = analysis.findings.length
    ? analysis.findings
        .map(f => {
          const cat = TELL_CATEGORIES[f.category]?.label ?? f.category;
          return `<tr><td><span class="pill cat-${escapeHtml(f.category)}">${escapeHtml(cat)}</span></td><td><code>${escapeHtml(f.matchedText)}</code></td><td>${escapeHtml(f.advice)}</td></tr>`;
        })
        .join('')
    : '<tr><td colspan="3">No deterministic AI tells flagged in this draft.</td></tr>';

  const statList = analysis.factCheck.stats.length
    ? `<ul>${analysis.factCheck.stats.map(s => `<li><strong>${escapeHtml(s.value)}</strong> — ${escapeHtml(s.context)}</li>`).join('')}</ul>`
    : '<p class="sub">No numbers, percentages, or dates extracted.</p>';

  const quoteList = analysis.factCheck.quotes.length
    ? `<ul>${analysis.factCheck.quotes.map(q => `<li>${escapeHtml(q.value)}</li>`).join('')}</ul>`
    : '<p class="sub">No direct quotes extracted.</p>';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Checkam Editorial & AI Integrity Report — ${escapeHtml(filename)}</title>
<style>
  :root{--ink:#191b24;--muted:#5a6072;--line:#dcd8cf;--paper:#faf8f4;--card:#ffffff;--accent:#b4532a}
  *{box-sizing:border-box}
  body{font:15.5px/1.6 system-ui,-apple-system,sans-serif;color:var(--ink);background:var(--paper);margin:0;padding:2rem 1rem}
  .wrap{max-width:58rem;margin:0 auto}
  header{border-bottom:2px solid var(--ink);padding-bottom:1.25rem;margin-bottom:1.75rem}
  .kicker{font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
  h1{margin:.35rem 0 .5rem;font-size:2rem;line-height:1.15}
  h2{margin:2rem 0 .75rem;font-size:1.25rem;border-bottom:1px solid var(--line);padding-bottom:.35rem}
  h3{margin:1.25rem 0 .5rem;font-size:1rem}
  .meta{color:var(--muted);font-size:14px;margin:0}
  .kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:1.25rem 0}
  .kpi{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
  .kpi span{display:block;font-size:12px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
  .kpi strong{display:block;font-size:1.5rem;margin-top:4px}
  .note{background:#f3ede4;border-left:3px solid var(--accent);padding:10px 14px;border-radius:6px;font-size:14px}
  .manuscript{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:1.25rem 1.5rem;white-space:pre-wrap;overflow-wrap:anywhere;font-family:Georgia,"Times New Roman",serif;font-size:16.5px;line-height:1.75}
  mark{padding:1px 3px;border-radius:3px;color:#191b24;print-color-adjust:exact;-webkit-print-color-adjust:exact}
  mark.cat-opener,.pill.cat-opener{background:#ffd7c2}
  mark.cat-powerWord,.pill.cat-powerWord{background:#ffe599}
  mark.cat-symmetry,.pill.cat-symmetry{background:#e4d4ff}
  mark.cat-voice,.pill.cat-voice{background:#c8e9ff}
  mark.cat-repetition,.pill.cat-repetition{background:#ffd1dc}
  table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:8px;overflow:hidden;font-size:14px}
  th,td{text-align:left;padding:9px 11px;border-bottom:1px solid var(--line);vertical-align:top}
  th{background:#f3f0ea;font-weight:700}
  .sub{color:var(--muted);font-size:13px;margin-top:2px}
  .pill,.badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:11.5px;font-weight:700;white-space:nowrap}
  .badge.pass{background:#d4f5dc;color:#115426}
  .badge.fail{background:#ffd6d6;color:#7a1313}
  .badge.warn{background:#ffedc2;color:#6c4700}
  .badge.manual{background:#e7e9f0;color:#3d4457}
  code{background:#f3f0ea;padding:1px 5px;border-radius:4px;font-size:13px}
  ul{padding-left:1.25rem}
  li{margin-bottom:.4rem}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <div class="kicker">Checkam · The Human Touch Editorial Report</div>
    <h1>${escapeHtml(analysis.verdict)}</h1>
    <p class="meta">${escapeHtml(filename)} · ${analysis.words} words · ${analysis.sentences.length} sentences · Generated ${escapeHtml(dateStr)}</p>
  </header>

  <section class="kpis">
    <div class="kpi"><span>Human Touch Score</span><strong>${analysis.humanScore ?? '—'}/100</strong></div>
    <div class="kpi"><span>AI Tells Flagged</span><strong>${analysis.findings.length}</strong></div>
    <div class="kpi"><span>Rhythm Burstiness</span><strong>${analysis.rhythm.burstiness.toFixed(2)}</strong></div>
    <div class="kpi"><span>Em-Dashes / 500w</span><strong>${analysis.emDashes.per500.toFixed(1)}</strong></div>
    <div class="kpi"><span>Links (Ext / Int)</span><strong>${analysis.links.external.length} / ${analysis.links.internal.length}</strong></div>
  </section>

  <div class="note">
    <strong>Neural Classifier:</strong> ${escapeHtml(neuralSummary)}<br>
    <em>Disclosure:</em> Statistical and stylometric signals guide human editing; they cannot prove authorship on their own. Checkam runs locally in your browser.
  </div>

  <h2>Annotated Manuscript</h2>
  <div class="manuscript">${renderAnnotatedText(text, analysis.findings)}</div>

  <h2>Detected AI Tells & Editorial Fixes</h2>
  <table>
    <thead><tr><th>Category</th><th>Flagged Text</th><th>Human Touch Guidance</th></tr></thead>
    <tbody>${tellRows}</tbody>
  </table>

  <h2>Fact-Check Queue (Verify Before Publishing)</h2>
  <h3>Numbers, Stats & Dates (${analysis.factCheck.stats.length})</h3>
  ${statList}
  <h3>Direct Quotes (${analysis.factCheck.quotes.length})</h3>
  ${quoteList}

  <h2>Ship-Ready Checklist (${analysis.checklist.length} items)</h2>
  <table>
    <thead><tr><th>Status</th><th>Section</th><th>Requirement</th></tr></thead>
    <tbody>${checklistRows}</tbody>
  </table>
</div>
</body>
</html>`;

  return new Blob([html], { type: 'text/html;charset=utf-8' });
}
