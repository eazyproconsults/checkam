import { HOUSE_VOICES } from './blueprint.mjs';

function isCapitalized(str) {
  return /^[A-Z]/.test(str.trimStart());
}

function capitalizeFirst(str) {
  if (!str) return str;
  const idx = str.search(/[a-zA-Z]/);
  if (idx === -1) return str;
  return str.slice(0, idx) + str[idx].toUpperCase() + str.slice(idx + 1);
}

function matchVerbInflection(matched, replacement) {
  const lower = matched.toLowerCase();
  if (!replacement || replacement.includes('[') || replacement.includes(' ')) {
    return replacement;
  }
  // Handle simple -ing / -ed / -s inflections for single-word verb swaps like leverage -> use, revolutionize -> reshape
  if (lower.endsWith('ing') && !replacement.endsWith('ing')) {
    if (replacement.endsWith('e') && !replacement.endsWith('ee')) {
      return replacement.slice(0, -1) + 'ing';
    }
    return replacement + 'ing';
  }
  if (lower.endsWith('ed') && !replacement.endsWith('ed')) {
    return replacement.endsWith('e') ? replacement + 'd' : replacement + 'ed';
  }
  if (lower.endsWith('es') && !replacement.endsWith('s')) {
    return replacement.endsWith('e') ? replacement + 's' : replacement + 'es';
  }
  if (lower.endsWith('s') && !lower.endsWith('ss') && !replacement.endsWith('s')) {
    return replacement + 's';
  }
  return replacement;
}

/**
 * Safely apply a single finding replacement while preserving grammar, spacing, and capitalization.
 */
export function applyFix(text, finding, replacementValue) {
  const before = text.slice(0, finding.start);
  const matched = text.slice(finding.start, finding.end);
  let after = text.slice(finding.end);

  const atSentenceStart = /(?:^|[.!?\n]\s*)$/.test(before);
  let nextReplacement = replacementValue;

  // Em-dash cleanup: "word — word" -> "word, word" or "word. Word"
  if (finding.ruleId === 'em-dash-overuse') {
    const cleanBefore = before.replace(/[ \t]+$/, '');
    const cleanAfter = after.replace(/^[ \t]+/, '');
    if (nextReplacement === ',') {
      return `${cleanBefore}, ${cleanAfter}`;
    }
    if (nextReplacement === '.') {
      return `${cleanBefore}. ${capitalizeFirst(cleanAfter)}`;
    }
  }

  // Deletion / cut
  if (nextReplacement === '') {
    // Strip trailing comma or horizontal spaces after the cut phrase
    let trimmedAfter = after.replace(/^[ \t]*,?[ \t]*/, '');
    if (atSentenceStart) {
      trimmedAfter = capitalizeFirst(trimmedAfter);
      // Avoid dangling space right after newline or punctuation
      return before + trimmedAfter;
    }
    // Avoid double space between before and after
    const needsSpace = /[A-Za-z0-9]$/.test(before) && /^[A-Za-z0-9]/.test(trimmedAfter);
    const cleanBefore = before.replace(/[ \t]+$/, '');
    return cleanBefore + (needsSpace ? ' ' : '') + trimmedAfter;
  }

  // Inflect single-word verb replacements when appropriate
  if (finding.ruleId?.startsWith('pw-')) {
    nextReplacement = matchVerbInflection(matched, nextReplacement);
  }

  // Preserve leading capitalization
  if (isCapitalized(matched) || atSentenceStart) {
    nextReplacement = capitalizeFirst(nextReplacement);
  }

  // If replacing "It is important to note that" with "Note that", ensure trailing space stays clean
  return before + nextReplacement + after;
}

/**
 * 1-click deterministic sweep of safe mechanical AI tells (filler lead-ins, retired phrases,
 * safe power-word swaps, vague intensifiers, stacked formal transitions, and excess em-dashes).
 */
export function autoSweepSafeTells(text, analysis) {
  const candidates = analysis.findings
    .map(finding => {
      const safeOption = finding.replacements?.find(opt => opt.safe);
      if (!safeOption) return null;
      return { finding, replacement: safeOption.value, label: safeOption.label };
    })
    .filter(Boolean)
    .sort((a, b) => b.finding.start - a.finding.start);

  let updated = text;
  const changes = [];

  for (const item of candidates) {
    const beforeSlice = updated.slice(item.finding.start, item.finding.end);
    // Sanity check offset hasn't been invalidated
    if (beforeSlice !== item.finding.matchedText) continue;
    updated = applyFix(updated, item.finding, item.replacement);
    changes.push({
      ruleId: item.finding.ruleId,
      from: item.finding.matchedText,
      to: item.replacement === '' ? '[cut]' : item.replacement,
      label: item.finding.label
    });
  }

  // Tidy stray horizontal double spaces without disturbing newlines
  updated = updated
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/\n[ \t]+/g, '\n');

  changes.reverse();
  return { text: updated, changes };
}

/**
 * Word-level LCS diff for clear Before/After manuscript inspection.
 */
export function computeWordDiff(beforeText, afterText) {
  const tokenize = str => str.match(/\S+|\s+/g) ?? [];
  const a = tokenize(beforeText);
  const b = tokenize(afterText);

  // Guard huge documents with a simple line-level diff to keep rendering instant
  if (a.length * b.length > 2_500_000) {
    const la = beforeText.split('\n');
    const lb = afterText.split('\n');
    const ops = [];
    const max = Math.max(la.length, lb.length);
    for (let i = 0; i < max; i++) {
      if (la[i] === lb[i]) {
        ops.push({ type: 'same', value: (la[i] ?? '') + '\n' });
      } else {
        if (la[i] !== undefined) ops.push({ type: 'del', value: la[i] + '\n' });
        if (lb[i] !== undefined) ops.push({ type: 'add', value: lb[i] + '\n' });
      }
    }
    return ops;
  }

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Uint32Array(n + 1));

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = dp[i + 1][j] >= dp[i][j + 1] ? dp[i + 1][j] : dp[i][j + 1];
      }
    }
  }

  const rawOps = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      rawOps.push({ type: 'same', value: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rawOps.push({ type: 'del', value: a[i] });
      i++;
    } else {
      rawOps.push({ type: 'add', value: b[j] });
      j++;
    }
  }
  while (i < m) rawOps.push({ type: 'del', value: a[i++] });
  while (j < n) rawOps.push({ type: 'add', value: b[j++] });

  // Merge adjacent runs of the same type
  const merged = [];
  for (const op of rawOps) {
    const prev = merged.at(-1);
    if (prev && prev.type === op.type) {
      prev.value += op.value;
    } else {
      merged.push({ ...op });
    }
  }
  return merged;
}

/**
 * Build a tailored editorial rewrite prompt grounded in "The Human Touch" blueprint
 * and the exact tells detected in the user's current draft.
 */
export function buildHumanTouchPrompt(text, analysis, options = {}) {
  const voiceObj = HOUSE_VOICES.find(v => v.id === options.voice) ?? HOUSE_VOICES[0];
  const houseSample = (options.houseSample ?? '').trim();
  const houseDomains = options.houseDomains?.length
    ? options.houseDomains.join(', ')
    : 'africanexponent.com, africarebirth.com';

  const issues = [];
  if (analysis.countsByCategory.opener > 0) {
    issues.push(`- Cut hollow openers and rewrite any AI-template headline (${analysis.countsByCategory.opener} flagged). Open directly on a specific claim, fact, or scene.`);
  }
  if (analysis.countsByCategory.powerWord > 0) {
    issues.push(`- Remove inflated power words, clichés, formal transitions, and vague intensifiers (${analysis.countsByCategory.powerWord} flagged: e.g. revolutionize, leverage, unlock, delve, navigate, seamless, robust, scalable, cutting-edge, game-changer, transformative, pivotal, testament, furthermore, moreover, in conclusion).`);
  }
  if (analysis.rhythm.flatRuns.length > 0 || !analysis.rhythm.hasShortSentence || !analysis.rhythm.hasLongSentence) {
    issues.push(`- Fix flat sentence rhythm (current burstiness ${analysis.rhythm.burstiness.toFixed(2)}, ${analysis.rhythm.flatRuns.length} flat 3+ sentence runs). Follow the short-long-short rule: never stack three sentences of similar length, include punchy sentences under 8 words alongside clean 25+ word sentences, and vary paragraph lengths.`);
  }
  if (analysis.countsByCategory.symmetry > 0 || analysis.emDashes.overBudget) {
    issues.push(`- Break symmetric AI structures: eliminate "not just X — it's Y", "it's not about X, it's about Y", tricolons ("A, B, and C"), parallel paragraph openers, and keep em-dashes strictly under 3 per 500 words (currently ${analysis.emDashes.count}).`);
  }
  if (analysis.voiceSignals.hedgingCount > 0 || analysis.factCheck.vague.length > 0) {
    issues.push(`- Drop "both-sides" hedging and vague attributions ("studies show", "experts agree"). Make the point of view unmistakable by paragraph two.`);
  }
  if (analysis.links.external.length < 3 || analysis.links.internal.length < 1 || analysis.links.badAnchors.length > 0) {
    issues.push(`- Sourcing hygiene: NEVER invent statistics, quotes, or fake URLs. Where a claim needs a verified primary source or an internal link (${houseDomains}), insert a clear placeholder like [LINK: primary source] or [INTERNAL LINK: topic] with descriptive anchor text (never "click here" or "read more").`);
  }

  const parts = [
    'You are a senior human editor applying "The Human Touch" editing system. Rewrite the draft below so it reads like a real person with lived perspective wrote it — while preserving every factual claim and NEVER inventing statistics, quotes, or URLs.',
    '',
    `Target house voice: ${voiceObj.label} — ${voiceObj.description}`,
    'Hold this single register throughout; do not drift between registers.',
    'You may break minor grammar rules deliberately for natural voice (starting a sentence with "And" or "But", using contractions, or an occasional crisp fragment for emphasis).',
    '',
    'Specific issues detected in this draft that you MUST fix:',
    ...(issues.length ? issues : ['- Tighten prose, sharpen rhythm (short-long-short), and eliminate any subtle AI phrasing.']),
    '',
    'Non-negotiable rule: Do NOT hallucinate numbers, dates, quotes, people, or URLs. If an experiential detail or primary source is missing, insert a concise editor cue like [ADD SPECIFIC EXAMPLE] or [VERIFY SOURCE].',
    'Return ONLY the rewritten article text (preserve markdown headings/links if present), with no preamble or commentary.'
  ];

  if (houseSample) {
    parts.push('', 'Reference sample of our house voice (match this cadence and register):', '"""', houseSample.slice(0, 1500), '"""');
  }

  parts.push('', 'Draft to edit:', '"""', text, '"""');
  return parts.join('\n');
}

/**
 * Optional browser-direct Gemini rewrite using the user's own API key (BYOK).
 */
export async function rewriteWithGemini({
  apiKey,
  model = 'gemini-2.5-flash',
  text,
  analysis,
  voice = 'authoritative',
  houseSample = '',
  houseDomains = []
}) {
  const cleanKey = (apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Add your Gemini API key in AI Assist settings to run live AI rewrites, or copy the prompt instead.');
  }
  const prompt = buildHumanTouchPrompt(text, analysis, { voice, houseSample, houseDomains });
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.75
      }
    })
  });

  if (!response.ok) {
    let message = `Gemini API returned HTTP ${response.status}.`;
    try {
      const errJson = await response.json();
      if (errJson?.error?.message) message = errJson.error.message;
    } catch {
      // keep default message
    }
    throw new Error(message);
  }

  const data = await response.json();
  const output = data?.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('').trim();
  if (!output) {
    throw new Error('Gemini returned an empty response. Try again or check your model selection.');
  }
  return output;
}
