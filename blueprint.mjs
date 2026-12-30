/**
 * Editorial rules, lexicons, rewrite tables, and the 25-point Ship-Ready Checklist
 * derived from "The Human Touch: A practical guide to editing AI-drafted articles".
 */

export const DEFAULT_HOUSE_DOMAINS = [
  'africanexponent.com',
  'africarebirth.com'
];

export const DOCUMENT_TYPES = [
  {
    id: 'article',
    label: 'Article / Blog',
    defaultVoice: 'authoritative',
    houseDomains: DEFAULT_HOUSE_DOMAINS,
    linkChecks: true,
    description: 'Checks all Human Touch rules including outbound/internal links and headlines.'
  },
  {
    id: 'dissertation',
    label: 'Dissertation / Academic',
    defaultVoice: 'academic',
    houseDomains: DEFAULT_HOUSE_DOMAINS,
    linkChecks: true,
    description: 'Protects in-text citations (Author, Year) and swaps blog link rules for academic citation checks.'
  },
  {
    id: 'general',
    label: 'General writer',
    defaultVoice: 'conversational',
    houseDomains: [],
    linkChecks: false,
    description: 'Checks the writing itself for any kind of text. No house link domains, and link checks are off unless you turn them on.'
  }
];

/** Checklist items that only apply when link checks are on for the document type. */
export const LINK_CHECKLIST_IDS = ['outbound-links', 'internal-links', 'descriptive-anchors'];

export const HOUSE_VOICES = [
  {
    id: 'authoritative',
    label: 'Authoritative',
    description: 'Direct, reported, grounded in evidence. Confident claims without hype.'
  },
  {
    id: 'conversational',
    label: 'Conversational',
    description: 'Clear, candid, human-to-human prose with contractions and sharp rhythm.'
  },
  {
    id: 'academic',
    label: 'Academic',
    description: 'Rigorous and precise while avoiding inflated jargon and robotic symmetry.'
  },
  {
    id: 'playful',
    label: 'Playful',
    description: 'Witty, brisk, and voice-forward with unexpected details and punchy turns.'
  }
];

export const TELL_CATEGORIES = {
  opener: {
    id: 'opener',
    label: 'Hollow openers',
    shortLabel: 'Openers',
    section: '1.1',
    description: 'Warm-up filler models generate before reaching a real claim, fact, or scene.'
  },
  powerWord: {
    id: 'powerWord',
    label: 'Power-word inflation',
    shortLabel: 'Power words',
    section: '1.2 & 2',
    description: 'Overheated marketing verbs, clichés, and vague intensifiers readers tune out as noise.'
  },
  rhythm: {
    id: 'rhythm',
    label: 'Uniform rhythm',
    shortLabel: 'Rhythm',
    section: '1.3 & 3',
    description: 'Stacked sentences of similar length (18–22 words) lacking human burstiness.'
  },
  symmetry: {
    id: 'symmetry',
    label: 'Symmetric structure',
    shortLabel: 'Symmetry',
    section: '1.4',
    description: 'Tricolons, "not just X — it\'s Y" pairs, parallel paragraph openers, and em-dash stacks.'
  },
  voice: {
    id: 'voice',
    label: 'Voice, hedging & sourcing',
    shortLabel: 'Voice & facts',
    section: '1.5, 4 & 5',
    description: 'Hedging, vague attributions, generic anchor text, and stretches missing lived detail.'
  },
  repetition: {
    id: 'repetition',
    label: 'Repeated phrasing',
    shortLabel: 'Repetition',
    section: 'Originality',
    description: 'Repeated multi-word phrases or duplicated sentences inside the draft.'
  }
};

/**
 * Section 1.1 & 6: Hollow openers to cut or replace with a specific claim, fact, or scene.
 */
export const HOLLOW_OPENER_PATTERNS = [
  {
    id: 'in-todays-world',
    regex: /\bIn today['’]?s (?:fast[- ]paced |rapidly[- ]changing |global |modern |digital |interconnected |competitive )*(?:digital )?(?:world|era|landscape|economy|society|market)[ \t]*,?/gi,
    label: "In today's fast-paced / global world",
    advice: 'Cut this warm-up clause. Open directly on a specific fact, number, scene, or claim.',
    replacements: [{ label: 'Cut filler', value: '', safe: true }]
  },
  {
    id: 'ever-evolving',
    regex: /\bIn (?:the|an) ever[- ]evolving (?:landscape|world|era|field|realm|space|industry|market)(?: of [^,.;\n]{2,45})?[ \t]*,?/gi,
    label: 'In the ever-evolving landscape',
    advice: 'Token warm-up filler. Name the actual shift with a date, company, or metric instead.',
    replacements: [{ label: 'Cut filler', value: '', safe: true }]
  },
  {
    id: 'important-to-note',
    regex: /\bIt (?:is|should be) (?:important|worth|crucial|essential|vital|noted|evident|clear|observed) (?:to (?:note|remember|mention|recognize|understand) )?that\b/gi,
    label: 'It is important / evident to note that',
    advice: 'Cut this throat-clearing lead-in. State the claim directly.',
    replacements: [
      { label: 'Cut lead-in', value: '', safe: true },
      { label: 'Note that', value: 'Note that', safe: false }
    ]
  },
  {
    id: 'whether-beginner-expert',
    regex: /\bWhether you['’]re a (?:beginner|novice|newcomer|seasoned pro|small business) or an? (?:expert|veteran|pro|enterprise|seasoned professional)[ \t]*,?/gi,
    label: "Whether you're a beginner or an expert",
    advice: 'Pick one real audience and speak to them directly instead of hedging for everyone.',
    replacements: [{ label: 'Cut hedge', value: '', safe: false }]
  },
  {
    id: 'in-recent-years',
    regex: /^(?:In recent years|Over the past few years|Throughout history|Since the dawn of)[ \t]*,/gim,
    label: 'Generic throat-clearing opener',
    advice: 'Replace with a concrete year, event, or specific opening scene.',
    replacements: [{ label: 'Cut opener', value: '', safe: false }]
  }
];

/**
 * Section 2: Multi-word phrases to retire (matched before single power words to avoid overlap).
 */
export const RETIRED_PHRASES = [
  {
    id: 'leverage-cutting-edge',
    regex: /\bleverag(?:e|ing|ed|es) cutting[- ]edge (?:strategies|solutions|technologies|tools|approaches)\b/gi,
    label: 'Leverage cutting-edge strategies',
    advice: 'Replace with "use" plus the actual named tool, policy, or method.',
    replacements: [
      { label: 'use [specific method]', value: 'use [specific method]', safe: false }
    ]
  },
  {
    id: 'drive-meaningful-results',
    regex: /\bdriv(?:e|ing|es|en) (?:meaningful|tangible|impactful|measurable) results\b/gi,
    label: 'Drive meaningful results',
    advice: 'State the real outcome with a concrete number (e.g., "cut churn by 18%", "shipped two weeks early").',
    replacements: [
      { label: '[state concrete outcome]', value: '[state concrete outcome]', safe: false }
    ]
  },
  {
    id: 'delve-into',
    regex: /\b(?:delv(?:e|ing|es|ed)|div(?:e|ing|es|ed) deep) into\b/gi,
    label: 'Delve into / dive deep into',
    advice: 'Classic AI tell. Use plain verbs: "look at", "examine", or "take apart".',
    replacements: [
      { label: 'examine', value: 'examine', safe: true },
      { label: 'look at', value: 'look at', safe: true },
      { label: 'take apart', value: 'take apart', safe: true }
    ]
  },
  {
    id: 'testament-to',
    regex: /\b(?:is |serves as |stands as )?a testament to\b/gi,
    label: 'A testament to',
    advice: 'Replace with "shows", "proves", or "is evidence of".',
    replacements: [
      { label: 'shows', value: 'shows', safe: true },
      { label: 'proves', value: 'proves', safe: true },
      { label: 'is evidence of', value: 'is evidence of', safe: true }
    ]
  },
  {
    id: 'navigating-complexities',
    regex: /\bnavigat(?:e|ing|ed|es) the complexit(?:y|ies) of\b/gi,
    label: 'Navigating the complexities of',
    advice: 'Replace with "working through" or "handling".',
    replacements: [
      { label: 'working through', value: 'working through', safe: true },
      { label: 'handling', value: 'handling', safe: true }
    ]
  },
  {
    id: 'unlock-power-of',
    regex: /\bunlock(?:ing|ed|s)? the (?:full )?(?:power|potential) of\b/gi,
    label: 'Unlock the power of',
    advice: 'Replace with "use" or "apply".',
    replacements: [
      { label: 'use', value: 'use', safe: true },
      { label: 'apply', value: 'apply', safe: true }
    ]
  },
  {
    id: 'indispensable-tool',
    regex: /\bhas become an indispensable (?:tool|part|asset|component)\b/gi,
    label: 'Has become an indispensable tool',
    advice: 'Say directly why it matters in fewer words (e.g., "matters" or name what breaks without it).',
    replacements: [
      { label: 'matters', value: 'matters', safe: true }
    ]
  },
  {
    id: 'tapestry-of',
    regex: /\b(?:rich |intricate |complex )?tapestry of\b/gi,
    label: 'Tapestry of',
    advice: 'Overused LLM metaphor. Use "mix of" or describe the actual elements.',
    replacements: [
      { label: 'mix of', value: 'mix of', safe: true }
    ]
  },
  {
    id: 'in-order-to',
    regex: /\bin order to\b/gi,
    label: 'In order to',
    advice: 'Wordy AI filler. Tighten directly to "to".',
    replacements: [{ label: 'to', value: 'to', safe: true }]
  },
  {
    id: 'due-to-the-fact',
    regex: /\bdue to the fact that\b/gi,
    label: 'Due to the fact that',
    advice: 'Wordy boilerplate. Replace with "because".',
    replacements: [{ label: 'because', value: 'because', safe: true }]
  },
  {
    id: 'myriad-plethora',
    regex: /\ba (?:myriad|plethora) of\b/gi,
    label: 'A myriad / plethora of',
    advice: 'Classic AI academic inflation. Use "many" or give the exact count.',
    replacements: [{ label: 'many', value: 'many', safe: true }]
  },
  {
    id: 'plays-pivotal-role',
    regex: /\bplay(?:s|ed|ing)? a (?:pivotal|crucial|vital|key|central|significant) role in\b/gi,
    label: 'Plays a pivotal/crucial role in',
    advice: 'Replace inflated verb phrase with a direct verb like "shapes" or "drives".',
    replacements: [
      { label: 'shapes', value: 'shapes', safe: true },
      { label: 'drives', value: 'drives', safe: false }
    ]
  },
  {
    id: 'underscores-importance',
    regex: /\bunderscor(?:e|es|ed|ing) the importance of\b/gi,
    label: 'Underscores the importance of',
    advice: 'Overused AI academic cliché. Replace with "shows why" or "highlights".',
    replacements: [{ label: 'highlights', value: 'highlights', safe: true }]
  }
];

/**
 * Section 1.2 & 6: Single power words & inflated academic verbs to retire / replace with specifics.
 */
export const POWER_WORDS = [
  { word: 'revolutionize', regex: /\brevolutioniz(?:e|es|ed|ing)\b/gi, replacements: ['reshape', 'change'], safe: true, advice: 'Name the actual operational change instead of claiming a revolution.' },
  { word: 'revolutionary', regex: /\brevolutionary\b/gi, replacements: ['new', 'unusual'], safe: false, advice: 'Name the actual change in concrete terms.' },
  { word: 'game-changer', regex: /\bgame[- ]changers?\b/gi, replacements: ['turning point', 'major shift'], safe: false, advice: 'Name the actual change in concrete terms.' },
  { word: 'game-changing', regex: /\bgame[- ]changing\b/gi, replacements: ['major', 'far-reaching'], safe: false, advice: 'Name the actual change in concrete terms.' },
  { word: 'cutting-edge', regex: /\bcutting[- ]edge\b/gi, replacements: ['modern', 'new'], safe: false, advice: 'Name the specific technology, release, or method.' },
  { word: 'unlock', regex: /\bunlock(?:s|ed|ing)?\b/gi, replacements: ['open up', 'use'], safe: true, advice: 'Replace hype verb with what actually happens.' },
  { word: 'leverage', regex: /\bleverag(?:e|es|ed|ing)\b/gi, replacements: ['use', 'apply'], safe: true, advice: 'Use plain English: "use" or "apply".' },
  { word: 'utilize', regex: /\butiliz(?:e|es|ed|ing)\b/gi, replacements: ['use', 'apply'], safe: true, advice: 'Academic AI favorite. "Use" is cleaner and more human than "utilize".' },
  { word: 'facilitate', regex: /\bfacilitat(?:e|es|ed|ing)\b/gi, replacements: ['support', 'enable'], safe: true, advice: 'Prefer direct verbs like "support", "enable", or "help".' },
  { word: 'seamlessly', regex: /\bseamlessly\b/gi, replacements: ['smoothly'], safe: true, advice: 'Describe what works, for whom, and in what conditions.' },
  { word: 'seamless', regex: /\bseamless\b/gi, replacements: ['smooth', 'direct'], safe: true, advice: 'Describe what works, for whom, and in what conditions.' },
  { word: 'robust', regex: /\brobust\b/gi, replacements: ['reliable', 'durable'], safe: true, advice: 'Describe what makes it hold up under load or stress.' },
  { word: 'scalable', regex: /\bscalable\b/gi, replacements: ['adaptable', 'expandable'], safe: true, advice: 'Specify the scale (e.g., "handles 10x traffic" or "works across 12 markets").' },
  { word: 'pivotal', regex: /\bpivotal\b/gi, replacements: ['key', 'central'], safe: true, advice: 'Show why the moment mattered instead of labeling it pivotal.' },
  { word: 'transformative', regex: /\btransformative\b/gi, replacements: ['far-reaching', 'major'], safe: true, advice: 'Explain what changed before and after.' },
  { word: 'multifaceted', regex: /\bmultifaceted\b/gi, replacements: ['complex', 'varied'], safe: true, advice: 'High-frequency AI academic adjective. Name the actual dimensions instead.' },
  { word: 'holistic', regex: /\bholistic\b/gi, replacements: ['broad', 'integrated'], safe: true, advice: 'Overused LLM buzzword. Say what specific parts are combined.' },
  { word: 'foster', regex: /\bfoster(?:s|ed|ing)?\b/gi, replacements: ['encourage', 'build'], safe: true, advice: 'Frequent AI verb. Use "build", "encourage", or "support".' },
  { word: 'bolster', regex: /\bbolster(?:s|ed|ing)?\b/gi, replacements: ['strengthen', 'back'], safe: true, advice: 'Frequent AI verb. Use "strengthen" or "support".' },
  { word: 'delve', regex: /\bdelv(?:e|es|ed|ing)\b/gi, replacements: ['examine', 'look'], safe: true, advice: 'Use "examine", "look at", or "dig into".' },
  { word: 'navigate', regex: /\bnavigat(?:e|es|ed|ing)\b/gi, replacements: ['handle', 'work through'], safe: false, advice: 'Unless talking about ships or maps, use "handle" or "work through".' },
  { word: 'testament', regex: /\btestament\b/gi, replacements: ['proof', 'evidence'], safe: true, advice: 'Replace with "proof" or "evidence".' }
];

/**
 * Section 6 Checklist: Vague intensifiers ("very", "really", "incredibly", etc.).
 */
export const VAGUE_INTENSIFIERS = [
  { word: 'very', regex: /\bvery\s+(?=[a-z]+)/gi, advice: 'Cut "very" or pick a stronger, more specific word.' },
  { word: 'really', regex: /\breally\s+(?=[a-z]+)/gi, advice: 'Cut "really" unless used for deliberate conversational emphasis.' },
  { word: 'incredibly', regex: /\bincredibly\s+(?=[a-z]+)/gi, advice: 'Replace "incredibly" with a concrete detail or cut it.' },
  { word: 'truly', regex: /\btruly\s+(?=[a-z]+)/gi, advice: 'Usually filler. Cut it and let the noun or verb carry the weight.' },
  { word: 'extremely', regex: /\bextremely\s+(?=[a-z]+)/gi, advice: 'Quantify the extreme or cut the adverb.' }
];

/**
 * Section 2 & 3 Note: Formal AI transitions.
 * "Furthermore" used once is fine; used 3+ times per 600 words (or "In conclusion" at the end) is a tell.
 */
export const FORMAL_TRANSITIONS = /\b(Furthermore|Moreover|In conclusion|Additionally|Consequently|In summary|To summarize|Ultimately)\s*,/gi;

/**
 * Section 1.4 & 6: Symmetric constructions ("Not just X — it's Y", "It's not about X. It's about Y.").
 */
export const SYMMETRY_PATTERNS = [
  {
    id: 'not-just-its',
    regex: /\b(?:it['’]s |is |was |are |were )?not (?:just|merely|only) [^.!?\n—–]{2,65}(?:—|--|–|,|;)\s*(?:it['’]s|they['’]re|that['’]s|but(?: also)?)\s+[^.!?\n—–]{1,64}[^.!?\n—–\s]/gi,
    label: "Not just X — it's Y",
    advice: 'High-leverage AI symmetry tell. Pick one concrete claim or rewrite without the mirrored flip.'
  },
  {
    id: 'not-about-its-about',
    regex: /\bIt['’]s not about [^.!?\n]{2,60}[.;—–-]\s*It['’]s about [^.!?\n]{2,60}/gi,
    label: "It's not about X. It's about Y.",
    advice: 'Classic AI rhetorical symmetry. State what it IS about directly.'
  }
];

/**
 * Section 4.2: Hedging / survey-of-both-sides phrases.
 */
export const HEDGING_PATTERNS = [
  /\bOn the other hand\b/gi,
  /\bThere are (?:both )?(?:pros and cons|advantages and disadvantages|benefits and drawbacks)\b/gi,
  /\bWhile (?:it is true that|there are challenges|some argue)\b/gi,
  /\bIt remains to be seen\b/gi,
  /\bOnly time will tell\b/gi,
  /\bUltimately, it depends on\b/gi
];

/**
 * Section 5 & 6: Vague attributions that must be replaced with a named source or cut.
 */
export const VAGUE_ATTRIBUTIONS = [
  /\b(?:studies|research|reports|surveys|data) (?:show|shows|suggest|suggests|indicate|indicates|reveal|reveals|prove|proves)\b/gi,
  /\b(?:experts|analysts|researchers|observers|critics|many people|insiders) (?:say|agree|believe|argue|note|warn|predict|suggest)\b/gi,
  /\baccording to (?:experts|analysts|studies|research|reports|many|some)\b/gi,
  /\bit is widely (?:believed|known|accepted|recognized)\b/gi
];

/**
 * Section 4.5 & 6: Non-descriptive anchor texts.
 */
export const BAD_ANCHOR_PATTERNS = /^(?:click here|here|read more|learn more|more info|this link|link|source|website|article|check it out|see more)$/i;

/**
 * Section 6 Final Pass: AI-default headline templates.
 */
export const AI_HEADLINE_PATTERNS = [
  /\bthe ultimate guide to\b/i,
  /\beverything you need to know about\b/i,
  /\bunlocking the (?:power|future|secrets?) of\b/i,
  /\bnavigating the (?:future|landscape|complexities) of\b/i,
  /\bhow .+ is revolutionizing\b/i,
  /\b\d+ game[- ]changing\b/i,
  /\bdelving into\b/i,
  /:\s*a comprehensive guide\b/i
];

/**
 * Section 6: All 25 boxes of "The ship-ready checklist" from pages 6-7.
 */
export const CHECKLIST_SPEC = [
  // Structure & openers
  { id: 'opener-specific', group: 'Structure & openers', auto: true, text: 'Opening line is a specific claim, fact, or scene — not "in today\'s…" or "in the ever-evolving…"' },
  { id: 'point-by-p2', group: 'Structure & openers', auto: false, text: 'The point of the piece is clear by the end of paragraph two' },
  { id: 'no-flat-trio', group: 'Structure & openers', auto: true, text: 'No three consecutive sentences of similar length' },
  { id: 'no-parallel-paras', group: 'Structure & openers', auto: true, text: 'No three consecutive paragraphs that open the same way' },

  // Word choice
  { id: 'no-power-words', group: 'Word choice', auto: true, text: 'Searched for and removed: revolutionize, leverage, unlock, delve, navigate, seamless, robust, scalable, cutting-edge, game-changer, transformative, pivotal, testament' },
  { id: 'no-filler-phrases', group: 'Word choice', auto: true, text: 'Searched for and removed: "it is important to note," "in today\'s," "in the ever-evolving," "furthermore," "moreover," "in conclusion"' },
  { id: 'no-not-just-symmetry', group: 'Word choice', auto: true, text: 'No "not just X — it\'s Y" or "it\'s not about X, it\'s about Y" constructions' },
  { id: 'em-dash-budget', group: 'Word choice', auto: true, text: 'Em-dashes used sparingly — fewer than three per 500 words' },
  { id: 'no-vague-intensifiers', group: 'Word choice', auto: true, text: 'Every adjective earns its place; vague intensifiers ("very," "really," "incredibly") cut or replaced' },

  // Voice & experience
  { id: 'experiential-detail', group: 'Voice & experience', auto: true, text: 'At least one concrete, specific detail per 300 words (number, name, place, date, anecdote)' },
  { id: 'visible-pov', group: 'Voice & experience', auto: true, text: 'The piece has a visible point of view, not a survey of all sides' },
  { id: 'spoken-sentence', group: 'Voice & experience', auto: false, text: 'At least one sentence reads like the author actually said it out loud' },
  { id: 'matches-house-voice', group: 'Voice & experience', auto: false, text: 'Voice matches a recent piece from the same brand or author' },

  // Rhythm
  { id: 'read-aloud-pass', group: 'Rhythm', auto: false, text: 'Read the whole piece aloud once. Fix any sentence you stumble on' },
  { id: 'short-punch-sentence', group: 'Rhythm', auto: true, text: 'At least one sentence under eight words' },
  { id: 'long-clean-sentence', group: 'Rhythm', auto: true, text: 'At least one sentence over 25 words that still reads cleanly' },
  { id: 'varied-paragraphs', group: 'Rhythm', auto: true, text: 'Paragraphs vary in length; no wall of identical blocks' },

  // Facts & sourcing
  { id: 'stats-verified', group: 'Facts & sourcing', auto: false, text: 'Every statistic traced to a primary source' },
  { id: 'quotes-verified', group: 'Facts & sourcing', auto: false, text: 'Every direct quote verified verbatim' },
  { id: 'entities-confirmed', group: 'Facts & sourcing', auto: false, text: 'Every named person, company, study, and product confirmed real and described correctly' },
  { id: 'no-vague-attributions', group: 'Facts & sourcing', auto: true, text: 'Vague attributions ("studies show," "experts say") replaced with a named source or cut' },
  { id: 'outbound-links', group: 'Facts & sourcing', auto: true, text: 'Three to six outbound hyperlinks added, pointing to authoritative primary sources' },
  { id: 'internal-links', group: 'Facts & sourcing', auto: true, text: 'At least one or two internal links added to existing articles on The African Exponent or Africa Rebirth' },
  { id: 'descriptive-anchors', group: 'Facts & sourcing', auto: true, text: 'All anchor text is descriptive — no "click here" or "read more"' },

  // Final pass
  { id: 'headline-rewritten', group: 'Final pass', auto: true, text: 'Headline rewritten — AI defaults like "The Ultimate Guide to…" replaced' },
  { id: 'subheads-story', group: 'Final pass', auto: false, text: 'Subheads scanned alone tell a coherent story' },
  { id: 'conclusion-clean', group: 'Final pass', auto: true, text: 'Conclusion doesn\'t start with "In conclusion" or summarize what was just said' },
  { id: 'first-sentence-skim', group: 'Final pass', auto: false, text: 'If you read only the first sentence of each paragraph, the piece still makes sense' }
];

/**
 * Built-in sample AI-drafted article so users can test detection + humanization in one click.
 */
export const SAMPLE_AI_DRAFT = `# The Ultimate Guide to Navigating the Future of Mobile Payments in Africa

In today's fast-paced digital world, mobile payments have become an indispensable tool for businesses across Africa. Leveraging cutting-edge strategies allows fintech founders to build seamless, robust, and scalable payment rails for millions of merchants. It is important to note that mobile wallets are not just convenient — they're a game-changer for financial inclusion.

## Unlocking the Power of Cross-Border Commerce

Furthermore, navigating the complexities of regional settlement remains a pivotal challenge for growing companies across the continent. Studies show that cross-border transfers still cost small traders very high fees every single quarter. Experts agree that interoperable clearing networks could revolutionize how regional invoices settle between neighboring markets.

Moreover, it's not about replacing cash overnight. It's about building trust with everyday shopkeepers who value reliability. Whether you're a beginner or an expert, understanding local liquidity is truly essential for long-term survival — and it is a testament to the resilience of local operators — who continue to delve into difficult infrastructure problems every day.

## Looking Ahead

Additionally, there are both pros and cons to rapid regulatory harmonization across African central banks. On the other hand, regulators must balance innovation with consumer protection while encouraging foreign investment. You can [click here](https://example.com/report) to read more about regional payment corridors.

In conclusion, mobile money is a transformative force that will continue to drive meaningful results across African economies. Ultimately, only time will tell which fintech platforms capture the next wave of adoption across the region.`;

export const SAMPLE_DISSERTATION_DRAFT = `# Chapter 2: Literature Review — Digital Credit Adoption Among Smallholder Traders

In today's fast-paced digital world, mobile lending platforms have become an indispensable tool for micro-enterprises operating across Sub-Saharan Africa (Okafor, 2023). Leveraging cutting-edge strategies allows digital lenders to build seamless, robust, and scalable credit-scoring pipelines for previously unbanked merchants. It is important to note that alternative credit data is not just convenient — it's a game-changer for rural financial inclusion.

## Empirical Evidence on Repayment Behavior

Furthermore, navigating the complexities of informal cash-flow volatility remains a pivotal challenge for commercial microfinance institutions (Adeyemi & Mensah, 2022). Studies show that short-tenor digital loans carry very high effective interest rates during post-harvest months. Experts agree that transparent repayment schedules could revolutionize borrower retention across regional lending cooperatives.

Moreover, it's not about expanding credit volume alone. It's about designing repayment terms that reflect seasonal household income — and it is a testament to the resilience of market traders — who continue to delve into informal rotating savings clubs alongside digital wallets (World Bank, 2024).

In conclusion, empirical scholarship suggests that digital credit is a transformative mechanism that will drive meaningful results when paired with stronger consumer protection frameworks.`;

