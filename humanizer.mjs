import { analyzeHumanTouch, countWords } from './analyzer.mjs';
import { DOCUMENT_TYPES, HOUSE_VOICES } from './blueprint.mjs';

function isCapitalized(str) {
  return /^[A-Z]/.test(str.trimStart());
}

function capitalizeFirst(str) {
  if (!str) return str;
  const idx = str.search(/[a-zA-Z]/);
  if (idx === -1) return str;
  return str.slice(0, idx) + str[idx].toUpperCase() + str.slice(idx + 1);
}

function inflectSingleVerb(lowerMatched, baseVerb) {
  if (lowerMatched.endsWith('ing') && !baseVerb.endsWith('ing')) {
    if (baseVerb.endsWith('e') && !baseVerb.endsWith('ee')) {
      return baseVerb.slice(0, -1) + 'ing';
    }
    return baseVerb + 'ing';
  }
  if (lowerMatched.endsWith('ed') && !baseVerb.endsWith('ed')) {
    if (/[^aeiou]y$/.test(baseVerb)) return baseVerb.slice(0, -1) + 'ied';
    return baseVerb.endsWith('e') ? baseVerb + 'd' : baseVerb + 'ed';
  }
  if (lowerMatched.endsWith('es') && !baseVerb.endsWith('s')) {
    if (/[^aeiou]y$/.test(baseVerb)) return baseVerb.slice(0, -1) + 'ies';
    return baseVerb.endsWith('e') ? baseVerb + 's' : baseVerb + 'es';
  }
  if (lowerMatched.endsWith('s') && !lowerMatched.endsWith('ss') && !baseVerb.endsWith('s')) {
    if (/[^aeiou]y$/.test(baseVerb)) return baseVerb.slice(0, -1) + 'ies';
    return baseVerb + 's';
  }
  return baseVerb;
}

function matchVerbInflection(matched, replacement) {
  const lower = matched.toLowerCase();
  if (!replacement || replacement.includes('[')) {
    return replacement;
  }
  // Compounds such as "game-changing" are adjectives/nouns, not verb forms to mirror
  if (/[- ]/.test(matched)) return replacement;
  if (replacement.includes(' ')) {
    // Inflect the head verb of a phrasal verb (e.g. "unlocking" + "open up" -> "opening up")
    const spaceIdx = replacement.indexOf(' ');
    const head = replacement.slice(0, spaceIdx);
    const rest = replacement.slice(spaceIdx);
    return inflectSingleVerb(lower, head) + rest;
  }
  return inflectSingleVerb(lower, replacement);
}

/**
 * Safely apply a single finding replacement while preserving grammar, spacing, and capitalization.
 */
export function applyFix(text, finding, replacementValue) {
  const before = text.slice(0, finding.start);
  const matched = text.slice(finding.start, finding.end);
  const after = text.slice(finding.end);

  // The start of the text, a sentence, a line, or a Markdown heading's own text
  const atSentenceStart = /(?:^|[.!?\n]\s*|(?:^|\n)#{1,6}[ \t]+)$/.test(before);
  let nextReplacement = replacementValue;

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

  if (nextReplacement === '') {
    // A cut never removes a line break: put back any the match itself covered
    const keptBreaks = matched.replace(/[^\n]/g, '');
    let trimmedAfter = keptBreaks + after.replace(/^[ \t]*,?[ \t]*/, '');
    if (atSentenceStart) {
      trimmedAfter = capitalizeFirst(trimmedAfter);
      return before + trimmedAfter;
    }
    const cleanBefore = before.replace(/[ \t]+$/, '');
    // Keep one space between the joined halves, except before punctuation or a line break
    const needsSpace = cleanBefore !== before && /\S$/.test(cleanBefore) && /^[^\s.,;:!?)\]]/.test(trimmedAfter);
    return cleanBefore + (needsSpace ? ' ' : '') + trimmedAfter;
  }

  if (finding.ruleId?.startsWith('pw-')) {
    nextReplacement = matchVerbInflection(matched, nextReplacement);
  }

  if (isCapitalized(matched) || atSentenceStart) {
    nextReplacement = capitalizeFirst(nextReplacement);
  }

  return before + nextReplacement + after;
}

function isWholeHeading(text, finding) {
  const lineStart = text.lastIndexOf('\n', finding.start - 1) + 1;
  const lineEnd = text.indexOf('\n', finding.end);
  const rest = text.slice(finding.end, lineEnd === -1 ? text.length : lineEnd);
  return /^#{1,6}[ \t]+$/.test(text.slice(lineStart, finding.start)) && !/[\p{L}\p{N}]/u.test(rest);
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
    if (beforeSlice !== item.finding.matchedText) continue;
    // Leave a heading alone when the cut would empty it; it needs a human rewrite
    if (item.replacement === '' && isWholeHeading(updated, item.finding)) continue;
    const applied = item.finding.ruleId?.startsWith('pw-')
      ? matchVerbInflection(item.finding.matchedText, item.replacement)
      : item.replacement;
    updated = applyFix(updated, item.finding, item.replacement);
    changes.push({
      ruleId: item.finding.ruleId,
      from: item.finding.matchedText,
      to: item.replacement === '' ? '[cut]' : (isCapitalized(item.finding.matchedText) ? capitalizeFirst(applied) : applied),
      label: item.finding.label
    });
  }

  updated = updated
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([.,;:!?])/g, '$1')
    .replace(/\n[ \t]+/g, '\n');

  changes.reverse();
  return { text: updated, changes };
}

/**
 * Stronger offline Local Humanize Pass:
 * 1) Sweeps mechanical AI tells & clichés
 * 2) Optionally trims robotic A, B, and C tricolons
 * 3) Optionally breaks flat 3+ sentence rhythm runs by splitting compound sentences cleanly
 */
export function localHumanizePass(text, analysis, options = {}) {
  // Trimming drops a list item, so academic & general writing only get it when explicitly asked for
  const { trimTricolons = analysis.docType === 'article', breakRhythm = true } = options;
  const firstPass = autoSweepSafeTells(text, analysis);
  let updated = firstPass.text;
  const changes = [...firstPass.changes];

  if (trimTricolons) {
    const mid = analyzeHumanTouch(updated, {
      docType: analysis.docType,
      houseDomains: analysis.links?.houseDomains,
      linkChecks: analysis.linkChecks
    });
    const tricolons = mid.findings
      .filter(f => f.ruleId === 'tricolon' && f.replacements?.length)
      .sort((a, b) => b.start - a.start);
    for (const tri of tricolons) {
      if (updated.slice(tri.start, tri.end) !== tri.matchedText) continue;
      const rep = tri.replacements[0].value;
      updated = applyFix(updated, tri, rep);
      changes.push({
        ruleId: 'tricolon',
        from: tri.matchedText,
        to: rep,
        label: 'Trimmed AI tricolon'
      });
    }
  }

  if (breakRhythm) {
    const mid = analyzeHumanTouch(updated, {
      docType: analysis.docType,
      houseDomains: analysis.links?.houseDomains,
      linkChecks: analysis.linkChecks
    });
    // Pick the middle sentence of each flat run and split a clean compound clause if possible
    const splitTargets = [];
    for (const run of mid.rhythm.flatRuns) {
      const targetIdx = run.startSentence + 1;
      const sent = mid.sentences[targetIdx];
      if (!sent || sent.words < 14) continue;
      // Avoid splitting inside direct quotes
      if (/[“"]/.test(sent.text)) continue;
      const splitMatch = sent.text.match(/^(.{25,}?)(?:,\s+(?:and|while|whereas|so)\s+|;\s+)(.{20,})$/i);
      if (!splitMatch) continue;
      // Avoid splitting inside parentheses (e.g. citations)
      const opens = (splitMatch[1].match(/\(/g) ?? []).length;
      const closes = (splitMatch[1].match(/\)/g) ?? []).length;
      if (opens !== closes) continue;
      const rewritten = `${splitMatch[1].trim()}. ${capitalizeFirst(splitMatch[2].trim())}`;
      splitTargets.push({ start: sent.start, end: sent.end, from: sent.text, to: rewritten });
    }
    splitTargets.sort((a, b) => b.start - a.start);
    for (const t of splitTargets) {
      if (updated.slice(t.start, t.end) !== t.from) continue;
      updated = updated.slice(0, t.start) + t.to + updated.slice(t.end);
      changes.push({
        ruleId: 'rhythm-split',
        from: t.from.slice(0, 48) + '…',
        to: 'Split into varied lengths',
        label: 'Broke flat sentence rhythm'
      });
    }
  }

  return { text: updated, changes };
}

/**
 * Paragraph-aware chunker for long dissertations and essays so AI rewrites never truncate
 * or slice across sentences and citations.
 */
export function splitIntoChunks(text, maxWords = 850) {
  const rawParagraphs = text.split(/\n{2,}/);
  // If a block is still larger than maxWords (e.g. single-newline formatted text), split by single newline
  const paragraphs = [];
  for (const block of rawParagraphs) {
    if (countWords(block) > maxWords && block.includes('\n')) {
      paragraphs.push(...block.split('\n').filter(line => line.trim()));
    } else {
      paragraphs.push(block);
    }
  }

  const chunks = [];
  let current = [];
  let currentWords = 0;

  for (const para of paragraphs) {
    const pWords = countWords(para);
    if (current.length > 0 && currentWords + pWords > maxWords) {
      chunks.push(current.join('\n\n'));
      current = [para];
      currentWords = pWords;
    } else {
      current.push(para);
      currentWords += pWords;
    }
  }

  if (current.length > 0) {
    chunks.push(current.join('\n\n'));
  }

  return chunks;
}

/**
 * Word-level LCS diff for clear Before/After manuscript inspection.
 */
export function computeWordDiff(beforeText, afterText) {
  const tokenize = str => str.match(/\S+|\s+/g) ?? [];
  const a = tokenize(beforeText);
  const b = tokenize(afterText);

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
 * and the exact tells detected in the user's current draft (Article or Dissertation mode).
 */
export function buildHumanTouchPrompt(text, analysis, options = {}) {
  const docType = analysis.docType === 'dissertation' ? 'dissertation' : options.docType ?? analysis.docType;
  const docConfig = DOCUMENT_TYPES.find(t => t.id === docType) ?? DOCUMENT_TYPES[0];
  const defaultVoiceId = docConfig.defaultVoice;
  const voiceObj = HOUSE_VOICES.find(v => v.id === (options.voice || defaultVoiceId)) ?? HOUSE_VOICES[0];
  const houseSample = (options.houseSample ?? '').trim();
  const houseDomains = (options.houseDomains?.length ? options.houseDomains : docConfig.houseDomains).join(', ');
  const sourcingCues = !analysis.linkChecks
    ? 'Where a claim needs a verified source, insert a clear cue like [SOURCE NEEDED].'
    : houseDomains
      ? `Where a claim needs a verified primary source or internal link (${houseDomains}), insert a clear cue like [LINK: primary source] or [INTERNAL LINK: topic].`
      : 'Where a claim needs a verified primary source, insert a clear cue like [LINK: primary source].';

  const issues = [];
  if (analysis.countsByCategory.opener > 0) {
    issues.push(`- Cut hollow openers (${analysis.countsByCategory.opener} flagged). Open directly on a specific claim, finding, or argument.`);
  }
  if (analysis.countsByCategory.powerWord > 0) {
    issues.push(`- Remove inflated power words, clichés, formal transitions, and vague intensifiers (${analysis.countsByCategory.powerWord} flagged: revolutionize, leverage, unlock, delve, navigate, seamless, robust, scalable, cutting-edge, game-changer, transformative, pivotal, testament, furthermore, moreover, in conclusion).`);
  }
  if (analysis.rhythm.flatRuns.length > 0 || !analysis.rhythm.hasShortSentence || !analysis.rhythm.hasLongSentence) {
    issues.push(`- Fix uniform sentence rhythm (burstiness ${analysis.rhythm.burstiness.toFixed(2)}, ${analysis.rhythm.flatRuns.length} flat 3+ sentence runs). Apply the short-long-short rule: mix crisp short sentences (<8 words) with clean complex sentences (25+ words), and vary paragraph lengths.`);
  }
  const mustFixSymmetry = analysis.findings.some(f => f.category === 'symmetry' && !f.advisory);
  if (mustFixSymmetry || analysis.emDashes.overBudget) {
    const tricolonRule = docType === 'dissertation' ? '' : ' tricolons ("A, B, and C"),';
    issues.push(`- Break symmetric AI structures: remove "not just X — it's Y", "it's not about X, it's about Y",${tricolonRule} parallel paragraph openers, and keep em-dashes strictly under 3 per 500 words (currently ${analysis.emDashes.count}).`);
  }
  if (analysis.voiceSignals.hedgingCount > 0 || analysis.factCheck.vague.length > 0) {
    issues.push(`- Eliminate hollow hedging and vague attributions ("studies show", "experts agree"). Replace vague attributions with [CITE SOURCE] if no author is already named.`);
  }

  const parts = [
    docType === 'dissertation'
      ? 'You are a senior academic editor applying "The Human Touch" editing system to an academic dissertation/research paper. Rewrite the text below so it reads with authentic human scholarly cadence while preserving 100% of the intellectual argument, methodology, numbers, and citations.'
      : 'You are a senior human editor applying "The Human Touch" editing system. Rewrite the draft below so it reads like a real person with lived perspective wrote it — while preserving every factual claim and NEVER inventing statistics, quotes, or URLs.',
    '',
    `Target voice register: ${voiceObj.label} — ${voiceObj.description}`,
    'Hold this single register consistently across the entire section.',
    docType === 'dissertation'
      ? 'STRICT ACADEMIC INTEGRITY RULES:\n- Preserve EVERY in-text citation verbatim — e.g. (Author, Year), (Smith & Mensah, 2022), [12]. Never alter, drop, or fabricate any citation.\n- Preserve all numbers, p-values, sample sizes, dates, and technical terms exactly.\n- Maintain scholarly precision without robotic filler, inflated adjectives, or symmetrical LLM phrasing.'
      : `Sourcing rule: NEVER invent statistics, quotes, or URLs. ${sourcingCues}`,
    '',
    'Specific AI tells detected in this text that you MUST fix:',
    ...(issues.length ? issues : ['- Vary sentence length (short-long-short), tighten passive boilerplate, and remove subtle AI phrasing.']),
    '',
    'Return ONLY the rewritten text (preserving headings, paragraph breaks, and citations/links), with zero preamble or commentary.'
  ];

  if (houseSample) {
    parts.push('', 'Reference sample of the author\'s real voice (match this cadence):', '"""', houseSample.slice(0, 1500), '"""');
  }

  parts.push('', 'Text to humanize:', '"""', text, '"""');
  return parts.join('\n');
}

export const GEMINI_MODELS = [
  { id: 'gemini-helium', label: 'Gemini Helium (Recommended · Balanced)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Fast)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash-Lite (High-Throughput)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (Frontier Deep Edit)' }
];

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';

const FAILOVER_ORDER = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen'
];

export function normalizeGeminiModel(model) {
  const valid = new Set([...GEMINI_MODELS.map(m => m.id), 'gemini-4-hydrogen']);
  if (typeof model === 'string' && valid.has(model.trim())) {
    return model.trim();
  }
  return DEFAULT_GEMINI_MODEL;
}

export function extractInteractionText(interaction) {
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  const textParts = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type === 'model_output') {
      const content = Array.isArray(step.content) ? step.content : [];
      const chunk = content
        .filter(item => item?.type === 'text' && typeof item.text === 'string')
        .map(item => item.text)
        .join('');
      if (chunk) textParts.unshift(chunk);
    } else if (textParts.length > 0) {
      break;
    }
  }
  return textParts.join('').trim();
}

function isTransientDemandError(status, message = '') {
  return (
    status === 429 ||
    status === 503 ||
    status === 500 ||
    /high demand|overloaded|temporarily unavailable|try again later|rate limit|resource exhausted/i.test(message)
  );
}

async function sleepWithAbort(ms, signal) {
  await new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        },
        { once: true }
      );
    }
  });
}

/**
 * Single Gemini Interactions API (v1) REST request (BYOK) with automatic failover
 * when a model experiences temporary high demand (503 / 429).
 * Uses store: false so drafts and dissertations are not stored server-side.
 */
export async function rewriteWithGemini({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  text,
  analysis,
  voice,
  docType,
  houseSample = '',
  houseDomains = [],
  onStatus = () => {},
  signal
}) {
  const cleanKey = (apiKey ?? '').trim();
  if (!cleanKey) {
    throw new Error('Add your Gemini API key to run live AI rewrites, or use the free Local Humanize / Copy Prompt options.');
  }
  const primaryModel = normalizeGeminiModel(model);
  const candidates = [primaryModel, ...FAILOVER_ORDER.filter(m => m !== primaryModel)];
  const prompt = buildHumanTouchPrompt(text, analysis, { voice, docType, houseSample, houseDomains });

  let lastError = null;

  for (let idx = 0; idx < candidates.length; idx++) {
    const activeModel = candidates[idx];
    if (idx > 0) {
      onStatus(`${candidates[idx - 1]} busy — auto-switching to ${activeModel}…`);
      await sleepWithAbort(600, signal);
    }

    const response = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey
      },
      signal,
      body: JSON.stringify({
        model: activeModel,
        input: prompt,
        store: false,
        generation_config: {
          temperature: docType === 'dissertation' ? 0.6 : 0.75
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
      lastError = new Error(message);
      if (isTransientDemandError(response.status, message) && idx < candidates.length - 1) {
        continue;
      }
      throw lastError;
    }

    const data = await response.json();
    if (data?.status === 'failed' || data?.errors?.length) {
      const errMsg = data?.errors?.[0]?.message || 'Gemini interaction failed.';
      lastError = new Error(errMsg);
      if (isTransientDemandError(503, errMsg) && idx < candidates.length - 1) {
        continue;
      }
      throw lastError;
    }

    const output = extractInteractionText(data);
    if (!output) {
      lastError = new Error('Gemini returned an empty response. Try again or switch models.');
      continue;
    }
    return { text: output, modelUsed: activeModel };
  }

  throw lastError || new Error('All Gemini models are currently busy. Try again in a moment or use Option 3 (Zero-Key Prompt).');
}

/**
 * Chunked passage-by-passage Gemini humanizer built to handle full dissertations cleanly.
 */
export async function rewriteWithGeminiChunked({
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  text,
  analysis,
  voice,
  docType,
  houseSample = '',
  houseDomains = [],
  maxWordsPerChunk = 850,
  onProgress = () => {},
  onStatus = () => {},
  signal
}) {
  const chunks = splitIntoChunks(text, maxWordsPerChunk);
  const rewrittenChunks = [];
  let activeModel = normalizeGeminiModel(model);

  for (let i = 0; i < chunks.length; i++) {
    onProgress({ current: i + 1, total: chunks.length, model: activeModel });
    const chunkAnalysis =
      chunks.length === 1
        ? analysis
        : analyzeHumanTouch(chunks[i], { docType, houseDomains, linkChecks: analysis.linkChecks });
    const res = await rewriteWithGemini({
      apiKey,
      model: activeModel,
      text: chunks[i],
      analysis: chunkAnalysis,
      voice,
      docType,
      houseSample,
      houseDomains,
      onStatus,
      signal
    });
    activeModel = res.modelUsed;
    rewrittenChunks.push(res.text);
  }

  return {
    text: rewrittenChunks.join('\n\n'),
    chunksProcessed: chunks.length,
    modelUsed: activeModel
  };
}
