import {
  AI_HEADLINE_PATTERNS,
  BAD_ANCHOR_PATTERNS,
  CHECKLIST_SPEC,
  DOCUMENT_TYPES,
  FORMAL_TRANSITIONS,
  HEDGING_PATTERNS,
  HOLLOW_OPENER_PATTERNS,
  LINK_CHECKLIST_IDS,
  POWER_WORDS,
  RETIRED_PHRASES,
  SYMMETRY_PATTERNS,
  VAGUE_ATTRIBUTIONS,
  VAGUE_INTENSIFIERS
} from './blueprint.mjs';

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'eg', 'ie',
  'inc', 'ltd', 'co', 'corp', 'no', 'fig', 'jan', 'feb', 'mar', 'apr', 'jun',
  'jul', 'aug', 'sep', 'sept', 'oct', 'nov', 'dec', 'sen', 'rep', 'gov', 'gen'
]);

const ENTITY_STOPWORDS = new Set([
  'The', 'This', 'That', 'These', 'Those', 'In', 'On', 'At', 'For', 'With',
  'From', 'By', 'To', 'Of', 'And', 'But', 'Or', 'If', 'When', 'While', 'Where',
  'How', 'Why', 'What', 'Who', 'Which', 'However', 'Furthermore', 'Moreover',
  'Additionally', 'Ultimately', 'Finally', 'First', 'Second', 'Third', 'Today',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December', 'Note', 'Looking', 'Ahead',
  'Conclusion', 'Summary', 'Introduction', 'Overview'
]);

export function stripMarkdownForCounting(text) {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/<a\s+[^>]*href=["'][^"']+["'][^>]*>(.*?)<\/a>/gi, '$1')
    .replace(/[#*_`>~]/g, ' ');
}

export function countWords(text) {
  const cleaned = stripMarkdownForCounting(text);
  return (cleaned.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) ?? []).length;
}

export function extractBlocks(text) {
  const blocks = [];
  const regex = /[^\n]+(?:\n(?!\s*\n)[^\n]+)*/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leading = raw.indexOf(trimmed);
    const start = match.index + leading;
    const end = start + trimmed.length;
    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    const isSingleLine = !trimmed.includes('\n');
    const words = countWords(trimmed);
    blocks.push({
      start,
      end,
      text: trimmed,
      raw,
      words,
      isMarkdownHeading: Boolean(headingMatch),
      headingLevel: headingMatch ? headingMatch[1].length : 0,
      headingText: headingMatch ? headingMatch[2].trim() : trimmed,
      isSingleLine
    });
  }

  // Classify headline, subheads, and body paragraphs
  let headline = null;
  const subheads = [];
  const bodyParagraphs = [];

  blocks.forEach((block, idx) => {
    const looksLikeTitle =
      block.isSingleLine &&
      block.words >= 2 &&
      block.words <= 18 &&
      !/[.!?]$/.test(block.text) &&
      blocks.length > 1;

    if (idx === 0 && (block.headingLevel === 1 || (!block.isMarkdownHeading && looksLikeTitle))) {
      headline = { ...block, kind: 'headline' };
      return;
    }

    if (block.isMarkdownHeading || (looksLikeTitle && idx < blocks.length - 1 && block.words <= 12)) {
      subheads.push({ ...block, kind: 'subhead' });
      return;
    }

    bodyParagraphs.push({ ...block, kind: 'paragraph', bodyIndex: bodyParagraphs.length });
  });

  return { blocks, headline, subheads, bodyParagraphs };
}

export function segmentSentences(bodyParagraphs) {
  const sentences = [];

  for (const para of bodyParagraphs) {
    const text = para.text;
    let cursor = 0;

    const pushSentence = (sliceStart, sliceEnd) => {
      const segment = text.slice(sliceStart, sliceEnd);
      const trimmed = segment.trim();
      if (!trimmed) return;
      const leadOffset = segment.indexOf(trimmed);
      const start = para.start + sliceStart + leadOffset;
      const end = start + trimmed.length;
      const words = countWords(trimmed);
      if (words === 0) return;
      sentences.push({
        index: sentences.length,
        paragraphIndex: para.bodyIndex,
        start,
        end,
        text: trimmed,
        words
      });
    };

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch !== '.' && ch !== '!' && ch !== '?') continue;

      // Skip ellipses or decimals like 18.5
      if (ch === '.') {
        if (text[i + 1] === '.' || (/\d/.test(text[i - 1] ?? '') && /\d/.test(text[i + 1] ?? ''))) {
          continue;
        }
        // Skip URLs (e.g. example.com)
        const beforeToken = text.slice(Math.max(0, i - 40), i + 1);
        if (/https?:\/\/\S+$/i.test(beforeToken) || /[a-z0-9-]+\.[a-z]{2,}$/i.test(beforeToken + (text[i + 1] ?? ''))) {
          if (/[a-z0-9/]/i.test(text[i + 1] ?? '')) continue;
        }
        // Skip abbreviations like Dr., U.S., e.g.
        const wordBefore = text.slice(Math.max(0, i - 12), i).match(/([A-Za-z]+)$/)?.[1]?.toLowerCase();
        if (wordBefore && (ABBREVIATIONS.has(wordBefore) || (wordBefore.length === 1 && (text[i - 2] === '.' || /[A-Z]/.test(text[i - 1]))))) {
          continue;
        }
      }

      // Consume closing quotes/brackets after punctuation
      let endIdx = i + 1;
      while (endIdx < text.length && /["'”’)\]]/.test(text[endIdx])) {
        endIdx++;
      }

      const nextChar = text[endIdx];
      if (nextChar === undefined || /\s/.test(nextChar)) {
        pushSentence(cursor, endIdx);
        cursor = endIdx;
        i = endIdx - 1;
      }
    }

    if (cursor < text.length) {
      pushSentence(cursor, text.length);
    }
  }

  return sentences;
}

function extractLinks(text, houseDomains) {
  const links = [];
  const normalizedDomains = houseDomains
    .map(d => d.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, ''))
    .filter(Boolean);

  const classifyUrl = url => {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
      const isInternal = normalizedDomains.some(domain => host === domain || host.endsWith('.' + domain));
      return { host, isInternal };
    } catch {
      return { host: '', isInternal: false };
    }
  };

  const occupied = [];
  const isOccupied = (start, end) => occupied.some(([s, e]) => start < e && end > s);

  // Markdown links: [anchor](url)
  const mdRegex = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g;
  let m;
  while ((m = mdRegex.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    occupied.push([start, end]);
    const anchor = m[1].trim();
    const url = m[2].trim();
    const { host, isInternal } = classifyUrl(url);
    const badAnchor = BAD_ANCHOR_PATTERNS.test(anchor) || /^https?:\/\//i.test(anchor);
    links.push({ kind: 'markdown', anchor, url, host, isInternal, badAnchor, start, end });
  }

  // HTML links: <a href="url">anchor</a>
  const htmlRegex = /<a\s+[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  while ((m = htmlRegex.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (isOccupied(start, end)) continue;
    occupied.push([start, end]);
    const url = m[1].trim();
    const anchor = m[2].replace(/<[^>]+>/g, '').trim();
    const { host, isInternal } = classifyUrl(url);
    const badAnchor = BAD_ANCHOR_PATTERNS.test(anchor) || /^https?:\/\//i.test(anchor) || !anchor;
    links.push({ kind: 'html', anchor, url, host, isInternal, badAnchor, start, end });
  }

  // Bare URLs
  const bareRegex = /\bhttps?:\/\/[^\s<>)\]]+/gi;
  while ((m = bareRegex.exec(text)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (isOccupied(start, end)) continue;
    const url = m[0].replace(/[.,;!?]+$/, '');
    const { host, isInternal } = classifyUrl(url);
    links.push({ kind: 'bare', anchor: url, url, host, isInternal, badAnchor: true, start, end: start + url.length });
  }

  return links;
}

function extractAcademicCitations(text) {
  const items = [];
  const seen = new Set();
  // APA / Harvard parenthetical citations: (Okafor, 2023), (Adeyemi & Mensah, 2022, p. 14), (World Bank, 2024; CBN, 2023)
  const parenRe = /\([A-Z][A-Za-z'’.\-\s&]+,\s*(?:19|20)\d{2}[a-z]?(?:,\s*pp?\.\s*\d+(?:[–-]\d+)?)?(?:;\s*[A-Z][A-Za-z'’.\-\s&]+,\s*(?:19|20)\d{2}[a-z]?)*\)/g;
  // Numeric IEEE/Vancouver citations: [1], [12], [4-7]
  const numRe = /\[\d{1,3}(?:\s*[–-]\s*\d{1,3}|(?:\s*,\s*\d{1,3})+)?\]/g;

  for (const re of [parenRe, numRe]) {
    let m;
    while ((m = re.exec(text)) !== null) {
      const value = m[0];
      const key = `${m.index}:${value}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({
        id: `cit-${items.length}`,
        value,
        start: m.index,
        end: m.index + value.length
      });
    }
  }
  items.sort((a, b) => a.start - b.start);
  return { count: items.length, items };
}

function extractFactCheckItems(text, sentences) {
  const stats = [];
  const quotes = [];
  const vague = [];
  const entitiesMap = new Map();

  // 1. Stats, numbers, percentages, currencies, years
  const statRegex = /(?:[$₦£€]\s?\d[\d,.]*(?:\s?(?:million|billion|trillion|k|m|bn))?|\b\d[\d,.]*\s?(?:%|percent|million|billion|trillion|thousand|years?|months?|weeks?|days?|hours?|USD|NGN|EUR|GBP)\b|\b(?:19|20)\d{2}\b)/gi;
  for (const s of sentences) {
    let m;
    while ((m = statRegex.exec(s.text)) !== null) {
      stats.push({
        id: `stat-${stats.length}`,
        value: m[0],
        context: s.text,
        start: s.start + m.index,
        end: s.start + m.index + m[0].length
      });
    }
  }

  // 2. Direct quotes (double quotes or curly quotes with >= 3 words)
  const quoteRegex = /[“"]([^“”"\n]{12,320})[”"]/g;
  let qm;
  while ((qm = quoteRegex.exec(text)) !== null) {
    if (countWords(qm[1]) >= 3) {
      quotes.push({
        id: `quote-${quotes.length}`,
        value: qm[0],
        inner: qm[1],
        start: qm.index,
        end: qm.index + qm[0].length
      });
    }
  }

  // 3. Vague attributions
  for (const regex of VAGUE_ATTRIBUTIONS) {
    regex.lastIndex = 0;
    let vm;
    while ((vm = regex.exec(text)) !== null) {
      vague.push({
        id: `vague-${vague.length}`,
        value: vm[0],
        start: vm.index,
        end: vm.index + vm[0].length
      });
    }
  }

  // 4. Named entities (multi-word capitalized proper nouns or acronyms, skipping sentence-start stopwords)
  const entityRegex = /\b([A-Z][a-zA-Z0-9'&-]+(?:\s+(?:of|the|for|and|in|on)\s+[A-Z][a-zA-Z0-9'&-]+|\s+[A-Z][a-zA-Z0-9'&-]+){1,4})\b/g;
  for (const s of sentences) {
    let em;
    while ((em = entityRegex.exec(s.text)) !== null) {
      const candidate = em[1].trim();
      const firstWord = candidate.split(/\s+/)[0];
      if (em.index === 0 && ENTITY_STOPWORDS.has(firstWord)) continue;
      if (candidate.length < 4) continue;
      if (!entitiesMap.has(candidate)) {
        entitiesMap.set(candidate, {
          id: `entity-${entitiesMap.size}`,
          value: candidate,
          count: 1,
          start: s.start + em.index,
          end: s.start + em.index + candidate.length
        });
      } else {
        entitiesMap.get(candidate).count++;
      }
    }
  }

  return {
    stats,
    quotes,
    vague,
    entities: Array.from(entitiesMap.values()).slice(0, 25)
  };
}

function detectExperientialDetails(text, sentences, totalWords) {
  const details = [];
  const patterns = [
    /(?:[$₦£€]\s?\d[\d,.]*|\b\d[\d,.]*\s?(?:%|percent|million|billion|thousand|years?|months?|weeks?|days?|hours?)\b)/gi,
    /\b(?:19|20)\d{2}\b/g,
    /\b(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|May|June|July|August|September|October|November|December)\b/g,
    /\b(?:I |we |my |our )(?:tried|tested|built|shipped|failed|asked|watched|heard|noticed|met|visited|spent|lost|cut|rewrote|launched)\b/gi,
    /\b(?:Lagos|Abuja|Nairobi|Accra|Kigali|Johannesburg|Cairo|London|New York|Slack|WhatsApp|Zoom|spreadsheet|coffee|invoice|receipt)\b/gi
  ];

  for (const s of sentences) {
    let matched = false;
    for (const pat of patterns) {
      pat.lastIndex = 0;
      if (pat.test(s.text)) {
        matched = true;
        break;
      }
    }
    if (!matched) {
      // Mid-sentence proper noun (named person, company, place, brand)
      const midProper = s.text.slice(1).match(/\s([A-Z][a-z]{2,}(?:\s+[A-Z][a-z]{2,})?)/);
      if (midProper && !ENTITY_STOPWORDS.has(midProper[1].split(' ')[0])) {
        matched = true;
      }
    }
    if (matched) {
      details.push({ sentenceIndex: s.index, start: s.start, end: s.end, text: s.text });
    }
  }

  const required = Math.max(1, Math.floor(totalWords / 300));
  const per300 = totalWords > 0 ? (details.length / totalWords) * 300 : 0;

  return {
    count: details.length,
    required,
    per300,
    meetsFloor: totalWords < 120 ? details.length >= 1 : per300 >= 1,
    items: details
  };
}

function detectInternalRepetition(sentences) {
  const repeatedFindings = [];
  const ngramMap = new Map();
  const seenOffsets = new Set();

  for (const s of sentences) {
    const tokens = [];
    const wordRe = /[\p{L}\p{N}]+(?:['’][\p{L}]+)*/gu;
    let wm;
    while ((wm = wordRe.exec(s.text)) !== null) {
      tokens.push({ word: wm[0].toLowerCase(), offset: s.start + wm.index, end: s.start + wm.index + wm[0].length });
    }
    if (tokens.length < 6) continue;
    for (let i = 0; i <= tokens.length - 6; i++) {
      const gram = tokens.slice(i, i + 6).map(t => t.word).join(' ');
      if (!ngramMap.has(gram)) {
        ngramMap.set(gram, [{ start: tokens[i].offset, end: tokens[i + 5].end }]);
      } else {
        ngramMap.get(gram).push({ start: tokens[i].offset, end: tokens[i + 5].end });
      }
    }
  }

  for (const [gram, occurrences] of ngramMap.entries()) {
    if (occurrences.length < 2) continue;
    // Skip academic citation strings ("et al 2019", multiple 4-digit years, or DOI URLs)
    if (/\bet al\b|\bdoi\b|\bhttps?\b/i.test(gram) || (gram.match(/\b(?:19|20)\d{2}\b/g)?.length ?? 0) >= 2) {
      continue;
    }
    const second = occurrences[1];
    const key = `${Math.floor(second.start / 25)}`;
    if (seenOffsets.has(key)) continue;
    seenOffsets.add(key);
    repeatedFindings.push({
      id: `repeat-${repeatedFindings.length}`,
      category: 'repetition',
      ruleId: 'repeated-ngram',
      section: 'Originality',
      label: `Repeated phrase (${occurrences.length}×)`,
      matchedText: gram,
      start: second.start,
      end: second.end,
      severity: 'medium',
      advice: `This 6-word phrase appears ${occurrences.length} times in your draft. Vary the wording or tighten the repetition.`,
      replacements: []
    });
  }

  return repeatedFindings.slice(0, 8);
}

function addNonOverlapping(findings, candidate) {
  const overlaps = findings.some(f => candidate.start < f.end && candidate.end > f.start);
  if (!overlaps) {
    findings.push(candidate);
    return true;
  }
  return false;
}

/**
 * Main synchronous editorial & AI-tell analyzer implementing The Human Touch blueprint.
 */
export function analyzeHumanTouch(rawText, options = {}) {
  const text = typeof rawText === 'string' ? rawText : '';
  const docConfig = DOCUMENT_TYPES.find(t => t.id === options.docType) ?? DOCUMENT_TYPES[0];
  const docType = docConfig.id;
  const houseDomains = options.houseDomains?.length ? options.houseDomains : docConfig.houseDomains;
  const linkChecks = options.linkChecks ?? docConfig.linkChecks;
  const words = countWords(text);
  const chars = text.length;

  const { headline, subheads, bodyParagraphs } = extractBlocks(text);
  const sentences = segmentSentences(bodyParagraphs);
  const links = extractLinks(text, houseDomains);
  const citations = extractAcademicCitations(text);
  const factCheck = extractFactCheckItems(text, sentences);
  const specificity = detectExperientialDetails(text, sentences, words);

  const findings = [];
  let seq = 0;
  const nextId = prefix => `${prefix}-${++seq}`;

  // 1. Hollow Openers (Section 1.1)
  for (const pattern of HOLLOW_OPENER_PATTERNS) {
    pattern.regex.lastIndex = 0;
    let m;
    while ((m = pattern.regex.exec(text)) !== null) {
      addNonOverlapping(findings, {
        id: nextId('opener'),
        category: 'opener',
        ruleId: pattern.id,
        section: '1.1',
        label: pattern.label,
        matchedText: m[0],
        start: m.index,
        end: m.index + m[0].length,
        severity: 'high',
        advice: pattern.advice,
        replacements: pattern.replacements
      });
    }
  }

  // 2. Retired Multi-Word Phrases (Section 2)
  for (const phrase of RETIRED_PHRASES) {
    phrase.regex.lastIndex = 0;
    let m;
    while ((m = phrase.regex.exec(text)) !== null) {
      addNonOverlapping(findings, {
        id: nextId('phrase'),
        category: 'powerWord',
        ruleId: phrase.id,
        section: '2',
        label: phrase.label,
        matchedText: m[0],
        start: m.index,
        end: m.index + m[0].length,
        severity: 'high',
        advice: phrase.advice,
        replacements: phrase.replacements
      });
    }
  }

  // 3. Symmetry Constructions (Section 1.4)
  for (const sym of SYMMETRY_PATTERNS) {
    sym.regex.lastIndex = 0;
    let m;
    while ((m = sym.regex.exec(text)) !== null) {
      addNonOverlapping(findings, {
        id: nextId('sym'),
        category: 'symmetry',
        ruleId: sym.id,
        section: '1.4',
        label: sym.label,
        matchedText: m[0],
        start: m.index,
        end: m.index + m[0].length,
        severity: 'high',
        advice: sym.advice,
        replacements: []
      });
    }
  }

  // 4. Power Words (Section 1.2 & 6)
  const technicalRobustFollowers = /^\s+(?:standard\s+errors?|regressions?|estimators?|estimates?|variance|covariance|confidence\s+intervals?|statistics?|statistical|models?|checks?|tests?|methods?|inference|clustered|se\b|ols\b)/i;
  const powerWordMatches = [];
  for (const pw of POWER_WORDS) {
    pw.regex.lastIndex = 0;
    let m;
    while ((m = pw.regex.exec(text)) !== null) {
      if (pw.word === 'robust' && technicalRobustFollowers.test(text.slice(m.index + m[0].length, m.index + m[0].length + 32))) {
        continue;
      }
      const added = addNonOverlapping(findings, {
        id: nextId('pw'),
        category: 'powerWord',
        ruleId: `pw-${pw.word}`,
        section: '1.2',
        label: `Power word: "${m[0]}"`,
        matchedText: m[0],
        start: m.index,
        end: m.index + m[0].length,
        severity: 'high',
        advice: pw.advice,
        replacements: pw.replacements.map(r => ({ label: r, value: r, safe: pw.safe }))
      });
      if (added) powerWordMatches.push(m[0].toLowerCase());
    }
  }

  // 5. Vague Intensifiers (Checklist Section 6)
  // Protect Title-Cased rating/Likert scale labels like "Very High Priority" or "Very Likely"
  const titleScaleVery = /^Very\s+(?:High|Low|Good|Poor|Bad|Likely|Unlikely|Strong|Weak|Important|Satisfied|Dissatisfied|Frequent|Rare|Severe|Mild|Active|Effective|Small|Large)\b/;
  const vagueIntensifierMatches = [];
  for (const vi of VAGUE_INTENSIFIERS) {
    vi.regex.lastIndex = 0;
    let m;
    while ((m = vi.regex.exec(text)) !== null) {
      if (vi.word === 'very' && titleScaleVery.test(text.slice(m.index, m.index + 24))) {
        continue;
      }
      const trimmedLen = m[0].trimEnd().length;
      const added = addNonOverlapping(findings, {
        id: nextId('intensifier'),
        category: 'powerWord',
        ruleId: `vi-${vi.word}`,
        section: '6',
        label: `Vague intensifier: "${m[0].trim()}"`,
        matchedText: m[0].trim(),
        start: m.index,
        end: m.index + trimmedLen,
        severity: 'low',
        advice: vi.advice,
        replacements: [{ label: `Cut "${m[0].trim()}"`, value: '', safe: true }]
      });
      if (added) vagueIntensifierMatches.push(m[0].trim().toLowerCase());
    }
  }

  // 6. Formal Transitions (Section 2 & Note on p.3)
  FORMAL_TRANSITIONS.lastIndex = 0;
  const transitionMatches = [];
  let tm;
  while ((tm = FORMAL_TRANSITIONS.exec(text)) !== null) {
    transitionMatches.push({
      word: tm[1],
      matchedText: tm[0],
      start: tm.index,
      end: tm.index + tm[0].length
    });
  }
  const transitionsPer600 = words > 0 ? (transitionMatches.length / words) * 600 : 0;
  const lastPara = bodyParagraphs.at(-1);
  let conclusionHasAiOpener = false;

  for (const tr of transitionMatches) {
    const isConclusionCliché = /^(?:in conclusion|in summary|to summarize)$/i.test(tr.word);
    const inLastParagraph = lastPara && tr.start >= lastPara.start && tr.start <= lastPara.end;
    if (isConclusionCliché && inLastParagraph) {
      conclusionHasAiOpener = true;
    }
    if (isConclusionCliché || transitionMatches.length >= 2 || transitionsPer600 >= 2) {
      addNonOverlapping(findings, {
        id: nextId('trans'),
        category: 'powerWord',
        ruleId: isConclusionCliché ? 'conclusion-transition' : 'formal-transition',
        section: '2',
        label: isConclusionCliché ? `AI conclusion lead-in: "${tr.word}"` : `Formal transition: "${tr.word}"`,
        matchedText: tr.matchedText,
        start: tr.start,
        end: tr.end,
        severity: isConclusionCliché ? 'high' : 'medium',
        advice: isConclusionCliché
          ? 'Cut "In conclusion" and end on a concrete takeaway, implication, or sharp closing line.'
          : 'Formal transitions stack up fast in AI drafts. Cut it or use a shorter connector ("And", "Still", "Even so").',
        replacements: [
          { label: 'Cut transition', value: '', safe: true },
          ...(isConclusionCliché ? [] : [{ label: 'Still,', value: 'Still,', safe: false }])
        ]
      });
    }
  }

  // 7. Tricolons ("clear, concise, and compelling") (Section 1.4)
  const tricolonRegex = /\b([a-z]{3,}(?:-[a-z]+)?),\s+([a-z]{3,}(?:-[a-z]+)?),\s+and\s+([a-z]{3,}(?:-[a-z]+)?)\b/gi;
  const tricolonStopwords = new Set([
    'the', 'this', 'that', 'these', 'those', 'any', 'all', 'some', 'each', 'every',
    'many', 'much', 'most', 'more', 'other', 'another', 'such', 'both', 'either', 'neither',
    'his', 'her', 'its', 'our', 'their', 'your', 'own', 'non', 'not',
    'for', 'with', 'from', 'into', 'onto', 'upon', 'over', 'under', 'about', 'between',
    'through', 'during', 'before', 'after', 'above', 'below', 'who', 'whom', 'whose',
    'which', 'what', 'where', 'when', 'how', 'are', 'was', 'were', 'has', 'have', 'had',
    'can', 'may', 'will', 'shall', 'would', 'could', 'should', 'must', 'also', 'then',
    'than', 'there', 'here', 'nothing', 'something', 'anything', 'everything', 'none',
    'nobody', 'someone', 'anyone', 'everyone'
  ]);
  let trm;
  const tricolons = [];
  // Academic prose lists three items for good reason, so there the flag is a prompt to look, not a penalty
  const tricolonsAdvisory = docType === 'dissertation';
  while ((trm = tricolonRegex.exec(text)) !== null) {
    const [, w1, w2, w3] = trm;
    // Skip determiner/function-word false matches ("indemnity, documentation, and the", "test, scan, and any")
    if (
      tricolonStopwords.has(w1.toLowerCase()) ||
      tricolonStopwords.has(w2.toLowerCase()) ||
      tricolonStopwords.has(w3.toLowerCase())
    ) {
      continue;
    }
    // Skip proper-noun & acronym enumerations ("Twa, Hutu, and Tutsi", "Good, DRK, and Rockefeller", "schools, NGOs, and corporates")
    if (/^[A-Z]/.test(w2) || /^[A-Z]/.test(w3)) {
      continue;
    }
    tricolons.push({ text: trm[0], start: trm.index, end: trm.index + trm[0].length });
    addNonOverlapping(findings, {
      id: nextId('tricolon'),
      category: 'symmetry',
      ruleId: 'tricolon',
      section: '1.4',
      label: 'Symmetric tricolon (A, B, and C)',
      matchedText: trm[0],
      start: trm.index,
      end: trm.index + trm[0].length,
      severity: tricolonsAdvisory ? 'low' : 'medium',
      advisory: tricolonsAdvisory,
      advice: tricolonsAdvisory
        ? 'Advisory only, not counted in the score. Keep the list if all three items matter; trim it if one is there for rhythm.'
        : 'AI loves neat three-item lists. Cut to one or two concrete traits, or break the symmetry.',
      replacements: [
        { label: `Trim to "${w1} and ${w3}"`, value: `${w1} and ${w3}`, safe: false }
      ]
    });
  }

  // 8. Em-dash density (Checklist Section 6: fewer than 3 per 500 words)
  const emDashMatches = [];
  const emDashRegex = /—|(?:\s--\s)/g;
  let edm;
  while ((edm = emDashRegex.exec(text)) !== null) {
    emDashMatches.push({ start: edm.index, end: edm.index + edm[0].length, text: edm[0] });
  }
  const emDashPer500 = words > 0 ? (emDashMatches.length / words) * 500 : 0;
  const emDashOverBudget = emDashMatches.length >= 3 && (words <= 500 || emDashPer500 >= 3);
  if (emDashOverBudget) {
    // Flag em-dashes beyond the budget
    const allowed = Math.max(2, Math.floor((words / 500) * 2));
    for (const dash of emDashMatches.slice(allowed)) {
      addNonOverlapping(findings, {
        id: nextId('emdash'),
        category: 'symmetry',
        ruleId: 'em-dash-overuse',
        section: '6',
        label: 'Excess em-dash',
        matchedText: dash.text,
        start: dash.start,
        end: dash.end,
        severity: 'medium',
        advice: `Used ${emDashMatches.length} em-dashes (${emDashPer500.toFixed(1)} per 500 words). Keep fewer than 3 per 500 words — replace with a comma or period.`,
        replacements: [
          { label: 'Replace with comma', value: ',', safe: true },
          { label: 'Replace with period', value: '.', safe: false }
        ]
      });
    }
  }

  // 9. Hedging (Section 4.2)
  const hedgingMatches = [];
  for (const hRegex of HEDGING_PATTERNS) {
    hRegex.lastIndex = 0;
    let hm;
    while ((hm = hRegex.exec(text)) !== null) {
      hedgingMatches.push(hm[0]);
      addNonOverlapping(findings, {
        id: nextId('hedge'),
        category: 'voice',
        ruleId: 'hedging',
        section: '4.2',
        label: `Hedging phrase: "${hm[0]}"`,
        matchedText: hm[0],
        start: hm.index,
        end: hm.index + hm[0].length,
        severity: 'medium',
        advice: 'AI drafts balance both sides into a flat survey. Take a clear stance and state what you actually think.',
        replacements: []
      });
    }
  }

  // 10. Vague Attributions (Section 5 & 6)
  for (const v of factCheck.vague) {
    addNonOverlapping(findings, {
      id: nextId('vague'),
      category: 'voice',
      ruleId: 'vague-attribution',
      section: '5',
      label: `Vague attribution: "${v.value}"`,
      matchedText: v.value,
      start: v.start,
      end: v.end,
      severity: 'high',
      advice: 'Replace with a named primary source (institution, report, year, link) or cut the claim.',
      replacements: [
        { label: '[Name the primary source]', value: '[Name the primary source]', safe: false }
      ]
    });
  }

  // 11. Non-descriptive Anchor Text (Section 4.5 & 6)
  // In Dissertation / Academic mode, APA 7th reference lists require bare https://doi.org/... URLs.
  const badAnchors = links.filter(l => {
    if (!linkChecks || !l.badAnchor) return false;
    if (docType === 'dissertation' && l.kind === 'bare') return false;
    return true;
  });
  for (const link of badAnchors) {
    addNonOverlapping(findings, {
      id: nextId('anchor'),
      category: 'voice',
      ruleId: 'bad-anchor',
      section: '4.5',
      label: link.kind === 'bare' ? 'Raw URL (no anchor text)' : `Generic anchor: "${link.anchor}"`,
      matchedText: text.slice(link.start, link.end),
      start: link.start,
      end: link.end,
      severity: 'medium',
      advice: 'Hyperlink a descriptive phrase that tells the reader what they will find — never "click here", "read more", or a bare URL.',
      replacements: []
    });
  }

  // 12. Headline Check (Section 6 Final Pass)
  let headlineIsAiDefault = false;
  if (headline) {
    headlineIsAiDefault = AI_HEADLINE_PATTERNS.some(re => re.test(headline.headingText));
    if (headlineIsAiDefault) {
      addNonOverlapping(findings, {
        id: nextId('headline'),
        category: 'opener',
        ruleId: 'ai-headline',
        section: '6',
        label: 'AI-template headline',
        matchedText: headline.headingText,
        start: headline.start + (headline.text.length - headline.headingText.length),
        end: headline.end,
        severity: 'high',
        advice: 'Replace generic AI defaults like "The Ultimate Guide to…" or "Navigating the Future of…" with a sharp, specific headline.',
        replacements: []
      });
    }
  }

  // 13. Parallel Paragraph Openers (Section 1.4 & 6)
  const parallelParagraphRuns = [];
  const paraOpeners = bodyParagraphs.map(p => {
    const firstWord = (stripMarkdownForCounting(p.text).match(/^[\p{L}]+/u)?.[0] ?? '').toLowerCase();
    return { para: p, firstWord };
  });
  const academicListOpeners = new Set(['to', 'how', 'what', 'h0', 'h1', 'ho', 'rq']);
  for (let i = 0; i <= paraOpeners.length - 3; i++) {
    const w0 = paraOpeners[i].firstWord;
    if (docType === 'dissertation' && academicListOpeners.has(w0) && paraOpeners[i].para.words <= 38) {
      continue;
    }
    if (w0 && w0 === paraOpeners[i + 1].firstWord && w0 === paraOpeners[i + 2].firstWord) {
      parallelParagraphRuns.push({
        word: w0,
        startParagraph: i + 1,
        endParagraph: i + 3,
        start: paraOpeners[i + 2].para.start,
        end: Math.min(paraOpeners[i + 2].para.end, paraOpeners[i + 2].para.start + 60)
      });
      addNonOverlapping(findings, {
        id: nextId('paraopen'),
        category: 'symmetry',
        ruleId: 'parallel-paragraph-openers',
        section: '1.4',
        label: `3 consecutive paragraphs start with "${w0}"`,
        matchedText: paraOpeners[i + 2].para.text.slice(0, 48),
        start: paraOpeners[i + 2].para.start,
        end: paraOpeners[i + 2].para.start + Math.min(48, paraOpeners[i + 2].para.text.length),
        severity: 'medium',
        advice: `Paragraphs ${i + 1}–${i + 3} all open with "${w0}". Rewrite the opener to break the parallel structure.`,
        replacements: []
      });
    }
  }

  // 14. Sentence Rhythm & Burstiness (Section 1.3, 3 & 6)
  const lengths = sentences.map(s => s.words);
  const avgSentenceLen = lengths.length ? lengths.reduce((a, b) => a + b, 0) / lengths.length : 0;
  const variance = lengths.length
    ? lengths.reduce((sum, len) => sum + (len - avgSentenceLen) ** 2, 0) / lengths.length
    : 0;
  const stdDev = Math.sqrt(variance);
  const burstiness = avgSentenceLen > 0 ? stdDev / avgSentenceLen : 0;
  const shortestSentence = lengths.length ? Math.min(...lengths) : 0;
  const longestSentence = lengths.length ? Math.max(...lengths) : 0;

  const hasShortSentence = sentences.some(s => s.words > 0 && s.words < 8);
  const hasLongSentence = sentences.some(s => s.words > 25);

  // Detect runs of 3+ consecutive sentences of similar length (within ±4 words)
  const flatRuns = [];
  const flatSentenceIndices = new Set();
  for (let i = 0; i <= sentences.length - 3; i++) {
    const trio = [sentences[i], sentences[i + 1], sentences[i + 2]];
    const trioLens = trio.map(s => s.words);
    const spread = Math.max(...trioLens) - Math.min(...trioLens);
    const mean = (trioLens[0] + trioLens[1] + trioLens[2]) / 3;
    if (spread <= 4 && mean >= 9) {
      let endIdx = i + 2;
      while (endIdx + 1 < sentences.length) {
        const nextLen = sentences[endIdx + 1].words;
        const nextMax = Math.max(...trioLens, nextLen);
        const nextMin = Math.min(...trioLens, nextLen);
        if (nextMax - nextMin <= 4) {
          trioLens.push(nextLen);
          endIdx++;
        } else {
          break;
        }
      }
      flatRuns.push({
        startSentence: i,
        endSentence: endIdx,
        lengths: trioLens,
        start: sentences[i].start,
        end: sentences[endIdx].end
      });
      for (let k = i; k <= endIdx; k++) flatSentenceIndices.add(k);
      i = endIdx;
    }
  }

  // Paragraph length variance check (Checklist: Paragraphs vary in length; no wall of identical blocks)
  const paraWordCounts = bodyParagraphs.map(p => p.words);
  let paragraphsVary = true;
  if (paraWordCounts.length >= 3) {
    const pMean = paraWordCounts.reduce((a, b) => a + b, 0) / paraWordCounts.length;
    const pStd = Math.sqrt(paraWordCounts.reduce((sum, n) => sum + (n - pMean) ** 2, 0) / paraWordCounts.length);
    const pCv = pMean > 0 ? pStd / pMean : 0;
    if (pCv < 0.16) paragraphsVary = false;
  }

  // 15. Intentional Human Voice Rule-Breaks (Section 4.4)
  const startsWithAndOrBut = sentences.filter(s => /^(?:And|But)\b/.test(s.text)).length;
  const contractions = (text.match(/\b(?:don't|doesn't|didn't|isn't|aren't|wasn't|weren't|won't|wouldn't|can't|couldn't|shouldn't|haven't|hasn't|it's|that's|there's|they're|we're|you're|i'm|i've|we've|let's)\b/gi) ?? []).length;
  const shortFragments = sentences.filter(s => s.words >= 1 && s.words <= 5).length;

  // 16. Internal Repetition / Duplication Check
  const repetitionFindings = detectInternalRepetition(sentences);
  for (const rep of repetitionFindings) {
    addNonOverlapping(findings, rep);
  }

  // Sort findings by position in text
  findings.sort((a, b) => a.start - b.start);

  // Links summary
  const externalLinks = links.filter(l => !l.isInternal);
  const internalLinks = links.filter(l => l.isInternal);

  // Opening line check
  const firstSentence = sentences[0] ?? null;
  const openerHasFiller = firstSentence
    ? findings.some(f => f.category === 'opener' && f.start >= firstSentence.start - 2 && f.start <= firstSentence.end)
    : false;

  // Category counts
  const countsByCategory = {
    opener: findings.filter(f => f.category === 'opener').length,
    powerWord: findings.filter(f => f.category === 'powerWord').length,
    rhythm: flatRuns.length,
    symmetry: findings.filter(f => f.category === 'symmetry').length,
    voice: findings.filter(f => f.category === 'voice').length,
    repetition: findings.filter(f => f.category === 'repetition').length
  };

  // Evaluate the 28-item Ship-Ready Checklist
  const powerWordCoreCount = findings.filter(f => f.ruleId.startsWith('pw-') || RETIRED_PHRASES.some(rp => rp.id === f.ruleId)).length;
  const fillerPhraseCount = findings.filter(f =>
    ['in-todays-world', 'ever-evolving', 'important-to-note', 'conclusion-transition', 'formal-transition'].includes(f.ruleId)
  ).length;
  const symmetryPairCount = findings.filter(f => f.ruleId === 'not-just-its' || f.ruleId === 'not-about-its-about').length;

  const autoChecks = {
    'opener-specific': !words
      ? { status: 'pending', detail: 'Paste or upload a draft to check your opening line.' }
      : openerHasFiller
        ? { status: 'fail', detail: 'Opening sentence uses an AI warm-up filler ("In today\'s…", "In the ever-evolving…").' }
        : { status: 'pass', detail: 'Opening sentence starts without standard AI warm-up filler.' },

    'no-flat-trio': sentences.length < 3
      ? { status: 'pending', detail: 'Need at least 3 sentences to evaluate sentence-length runs.' }
      : flatRuns.length === 0
        ? { status: 'pass', detail: 'No 3+ consecutive sentences of similar length found.' }
        : { status: 'fail', detail: `${flatRuns.length} flat rhythm run${flatRuns.length === 1 ? '' : 's'} detected (3+ consecutive sentences of similar length).` },

    'no-parallel-paras': bodyParagraphs.length < 3
      ? { status: 'pending', detail: 'Need at least 3 paragraphs to check parallel openers.' }
      : parallelParagraphRuns.length === 0
        ? { status: 'pass', detail: 'No 3 consecutive paragraphs open with the same word.' }
        : { status: 'fail', detail: `${parallelParagraphRuns.length} run of 3 consecutive paragraphs opening with "${parallelParagraphRuns[0].word}".` },

    'no-power-words': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : powerWordCoreCount === 0
        ? { status: 'pass', detail: 'None of the 13 inflated AI power words or clichés detected.' }
        : { status: 'fail', detail: `${powerWordCoreCount} inflated power word${powerWordCoreCount === 1 ? '' : 's'} / cliché${powerWordCoreCount === 1 ? '' : 's'} found.` },

    'no-filler-phrases': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : fillerPhraseCount === 0
        ? { status: 'pass', detail: 'No hollow filler phrases or stacked formal transitions found.' }
        : { status: 'fail', detail: `${fillerPhraseCount} filler phrase${fillerPhraseCount === 1 ? '' : 's'} or formal transition${fillerPhraseCount === 1 ? '' : 's'} found.` },

    'no-not-just-symmetry': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : symmetryPairCount === 0
        ? { status: 'pass', detail: 'No "not just X — it\'s Y" or "not about X, about Y" constructions.' }
        : { status: 'fail', detail: `${symmetryPairCount} mirrored "not just / not about" construction${symmetryPairCount === 1 ? '' : 's'} found.` },

    'em-dash-budget': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : !emDashOverBudget
        ? {
            status: 'pass',
            detail:
              words < 500
                ? `${emDashMatches.length} em-dash${emDashMatches.length === 1 ? '' : 'es'} (fewer than 3 allowed for drafts under 500 words).`
                : `${emDashMatches.length} em-dash${emDashMatches.length === 1 ? '' : 'es'} (${emDashPer500.toFixed(1)} per 500 words — within <3 limit).`
          }
        : {
            status: 'fail',
            detail:
              words < 500
                ? `${emDashMatches.length} em-dashes in ${words} words (target is fewer than 3 per 500 words).`
                : `${emDashMatches.length} em-dashes (${emDashPer500.toFixed(1)} per 500 words — target is <3 per 500 words).`
          },

    'no-vague-intensifiers': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : vagueIntensifierMatches.length === 0
        ? { status: 'pass', detail: 'No vague intensifiers ("very", "really", "incredibly", "truly") detected.' }
        : { status: 'warn', detail: `${vagueIntensifierMatches.length} vague intensifier${vagueIntensifierMatches.length === 1 ? '' : 's'} found (${[...new Set(vagueIntensifierMatches)].join(', ')}).` },

    'experiential-detail': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : specificity.meetsFloor
        ? { status: 'pass', detail: `${specificity.count} concrete specifics found (${specificity.per300.toFixed(1)} per 300 words).` }
        : { status: 'fail', detail: `Only ${specificity.count} concrete detail${specificity.count === 1 ? '' : 's'} found — add at least 1 number, name, date, place, or anecdote per 300 words.` },

    'visible-pov': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : hedgingMatches.length === 0
        ? { status: 'pass', detail: 'No "both-sides" hedging filler detected.' }
        : { status: 'fail', detail: `${hedgingMatches.length} hedging phrase${hedgingMatches.length === 1 ? '' : 's'} ("${hedgingMatches[0]}") dilute your point of view.` },

    'short-punch-sentence': sentences.length === 0
      ? { status: 'pending', detail: 'Waiting for text.' }
      : hasShortSentence
        ? { status: 'pass', detail: `Shortest sentence is ${shortestSentence} word${shortestSentence === 1 ? '' : 's'} (< 8 words).` }
        : { status: 'fail', detail: `No sentence under 8 words (shortest is ${shortestSentence} words). Add a short punch.` },

    'long-clean-sentence': sentences.length === 0
      ? { status: 'pending', detail: 'Waiting for text.' }
      : hasLongSentence
        ? { status: 'pass', detail: `Longest sentence is ${longestSentence} words (> 25 words).` }
        : { status: 'warn', detail: `No sentence over 25 words (longest is ${longestSentence} words). Mix in a longer, winding sentence.` },

    'varied-paragraphs': bodyParagraphs.length < 3
      ? { status: 'pending', detail: 'Need at least 3 paragraphs to check length variety.' }
      : paragraphsVary
        ? { status: 'pass', detail: `Paragraph lengths vary naturally (${Math.min(...paraWordCounts)}–${Math.max(...paraWordCounts)} words).` }
        : { status: 'fail', detail: `Paragraphs form a uniform block (${Math.min(...paraWordCounts)}–${Math.max(...paraWordCounts)} words). Vary lengths.` },

    'no-vague-attributions': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : factCheck.vague.length === 0
        ? { status: 'pass', detail: 'No vague attributions ("studies show", "experts agree") detected.' }
        : { status: 'fail', detail: `${factCheck.vague.length} vague attribution${factCheck.vague.length === 1 ? '' : 's'} found — replace with a named source or cut.` },

    'outbound-links': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : docType === 'dissertation'
        ? citations.count >= 2
          ? { status: 'pass', detail: `${citations.count} academic in-text citations detected (e.g. ${citations.items[0].value}).` }
          : { status: 'fail', detail: `${citations.count} in-text citation${citations.count === 1 ? '' : 's'} found — cite primary peer-reviewed or institutional sources (Author, Year).` }
        : externalLinks.length >= 3 && externalLinks.length <= 8
          ? { status: 'pass', detail: `${externalLinks.length} outbound links detected (target: 3–6 authoritative sources).` }
          : externalLinks.length < 3
            ? { status: 'fail', detail: `${externalLinks.length} outbound link${externalLinks.length === 1 ? '' : 's'} found — add 3 to 6 authoritative primary-source links.` }
            : { status: 'warn', detail: `${externalLinks.length} outbound links found (standard target is 3–6).` },

    'internal-links': !words
      ? { status: 'pending', detail: 'Waiting for text.' }
      : docType === 'dissertation'
        ? subheads.length >= 1
          ? { status: 'pass', detail: `Academic mode: ${subheads.length} section heading${subheads.length === 1 ? '' : 's'} found (blog internal links not required).` }
          : { status: 'pass', detail: 'Academic mode: blog internal links not required for dissertations.' }
        : internalLinks.length >= 1
          ? { status: 'pass', detail: `${internalLinks.length} internal link${internalLinks.length === 1 ? '' : 's'} to ${houseDomains.join(' / ')}.` }
          : { status: 'fail', detail: `0 internal links to ${houseDomains.join(' / ')} — add 1–2 relevant internal links.` },

    'descriptive-anchors':
      docType === 'dissertation' && links.length === 0
        ? { status: 'pass', detail: 'Academic mode: no web hyperlinks required.' }
        : links.length === 0
          ? { status: 'pending', detail: 'No hyperlinks in draft yet.' }
          : badAnchors.length === 0
            ? { status: 'pass', detail: 'All hyperlinks use descriptive anchor text.' }
            : { status: 'fail', detail: `${badAnchors.length} generic or bare URL anchor${badAnchors.length === 1 ? '' : 's'} found ("click here", "read more", or raw URL).` },

    'headline-rewritten': !headline
      ? {
          status: docType === 'dissertation' ? 'pass' : 'pending',
          detail: docType === 'dissertation'
            ? 'No blog headline required; add a # Chapter / Section title to check it.'
            : 'No headline detected (add a # Headline on line 1 to check it).'
        }
      : !headlineIsAiDefault
        ? { status: 'pass', detail: 'Title avoids standard AI defaults like "The Ultimate Guide to…".' }
        : { status: 'fail', detail: `Title matches an AI template: "${headline.headingText}". Rewrite it.` },

    'conclusion-clean': bodyParagraphs.length === 0
      ? { status: 'pending', detail: 'Waiting for text.' }
      : !conclusionHasAiOpener
        ? { status: 'pass', detail: 'Final paragraph avoids "In conclusion" / "In summary" boilerplate.' }
        : { status: 'fail', detail: 'Final paragraph opens with "In conclusion" or "In summary". Cut it.' }
  };

  const activeSpec = CHECKLIST_SPEC.filter(item => {
    if (!LINK_CHECKLIST_IDS.includes(item.id)) return true;
    // Internal links can't be judged without a domain to call your own
    return linkChecks && (item.id !== 'internal-links' || houseDomains.length > 0);
  });
  const checklist = activeSpec.map(item => {
    let labelText = item.text;
    if (docType === 'general' && item.id === 'internal-links') {
      labelText = `At least one or two internal links added to ${houseDomains.join(' / ')}`;
    }
    if (docType === 'dissertation') {
      if (item.id === 'outbound-links') {
        labelText = 'In-text citations added pointing to peer-reviewed studies or primary sources (Author, Year)';
      } else if (item.id === 'internal-links') {
        labelText = 'Chapter and section structure is clear (internal blog links not required)';
      }
    }
    return {
      ...item,
      text: labelText,
      ...(item.auto ? autoChecks[item.id] : { status: 'manual', detail: 'Human editorial verification required.' })
    };
  });

  // Compute Human Touch Score (0-100)
  let humanScore = 100;
  if (words === 0) {
    humanScore = null;
  } else {
    const scale = Math.max(1, words / 350);
    const rootScale = Math.sqrt(scale);
    // Deductions per blueprint pillar (scaled by density so 20k-word dissertations score fairly)
    const openerPenalty = Math.min(20, (countsByCategory.opener * 10) / Math.min(rootScale, 2.2));
    const powerPenalty = Math.min(24, (powerWordCoreCount * 4.5 + fillerPhraseCount * 4 + vagueIntensifierMatches.length * 1.5) / rootScale);
    const symmetryPenalty = Math.min(18, (symmetryPairCount * 7 + (tricolonsAdvisory ? 0 : tricolons.length * 3.5) + parallelParagraphRuns.length * 5) / rootScale + (emDashOverBudget ? 5 : 0));
    const rhythmPenalty = Math.min(18, (flatRuns.length * 6) / rootScale + (sentences.length >= 4 && !hasShortSentence ? 5 : 0) + (sentences.length >= 5 && burstiness < 0.28 ? 6 : 0) + (!paragraphsVary ? 4 : 0));
    const voicePenalty = Math.min(16, (hedgingMatches.length * 4.5 + factCheck.vague.length * 5 + badAnchors.length * 3) / rootScale + (!specificity.meetsFloor && words >= 150 ? 6 : 0));
    const linkPenalty =
      docType === 'dissertation'
        ? words >= 250 && citations.count === 0
          ? 5
          : 0
        : linkChecks && words >= 200
          ? (externalLinks.length === 0 ? 5 : 0) + (houseDomains.length > 0 && internalLinks.length === 0 ? 3 : 0)
          : 0;
    const repetitionPenalty = Math.min(8, repetitionFindings.length * 3);

    humanScore = Math.round(
      Math.max(
        4,
        Math.min(
          100,
          100 - openerPenalty - powerPenalty - symmetryPenalty - rhythmPenalty - voicePenalty - linkPenalty - repetitionPenalty
        )
      )
    );
  }

  let verdict = 'Paste a draft';
  let verdictTone = 'neutral';
  if (humanScore !== null) {
    if (humanScore >= 85) {
      verdict = 'Ship-ready';
      verdictTone = 'good';
    } else if (humanScore >= 65) {
      verdict = 'Needs polish';
      verdictTone = 'warn';
    } else if (humanScore >= 40) {
      verdict = 'AI tells found';
      verdictTone = 'alert';
    } else {
      verdict = 'Heavy AI draft';
      verdictTone = 'danger';
    }
  }

  // First-sentence skimmability preview (Checklist Final Pass)
  const firstSentences = bodyParagraphs.map((p, idx) => {
    const first = sentences.find(s => s.paragraphIndex === p.bodyIndex);
    return {
      paragraphNumber: idx + 1,
      text: first ? first.text : p.text.slice(0, 140),
      words: first ? first.words : p.words
    };
  });

  return {
    docType,
    linkChecks,
    words,
    chars,
    readingMinutes: Math.max(1, Math.round(words / 220)),
    humanScore,
    aiTellRisk: humanScore === null ? null : 100 - humanScore,
    verdict,
    verdictTone,
    headline,
    subheads,
    bodyParagraphs,
    sentences,
    rhythm: {
      avgSentenceLen,
      stdDev,
      burstiness,
      shortestSentence,
      longestSentence,
      hasShortSentence,
      hasLongSentence,
      flatRuns,
      flatSentenceIndices,
      paragraphsVary
    },
    emDashes: {
      count: emDashMatches.length,
      per500: emDashPer500,
      overBudget: emDashOverBudget
    },
    voiceSignals: {
      startsWithAndOrBut,
      contractions,
      shortFragments,
      hedgingCount: hedgingMatches.length,
      specificity
    },
    links: {
      all: links,
      external: externalLinks,
      internal: internalLinks,
      badAnchors,
      houseDomains
    },
    citations,
    factCheck,
    findings,
    countsByCategory,
    checklist,
    firstSentences
  };
}
