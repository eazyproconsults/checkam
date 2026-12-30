import { analyzeHumanTouch } from './analyzer.mjs';
import {
  CHECKLIST_SPEC,
  DEFAULT_HOUSE_DOMAINS,
  DOCUMENT_TYPES,
  HOUSE_VOICES,
  SAMPLE_AI_DRAFT,
  SAMPLE_DISSERTATION_DRAFT,
  TELL_CATEGORIES
} from './blueprint.mjs';
import {
  applyFix,
  autoSweepSafeTells,
  buildHumanTouchPrompt,
  computeWordDiff,
  DEFAULT_GEMINI_MODEL,
  localHumanizePass,
  normalizeGeminiModel,
  rewriteWithGeminiChunked
} from './humanizer.mjs';
import { createReport, findings as neuralFindings, percent } from './report.mjs';

const $ = id => document.getElementById(id);
const fmtInt = new Intl.NumberFormat();

const STORAGE_PREFS_KEY = 'checkam_v2_prefs';
const STORAGE_KEY_LOCAL = 'checkam_v2_gemini_key';
const STORAGE_KEY_SESSION = 'checkam_v2_gemini_key_session';

const state = {
  text: '',
  filename: 'Pasted draft',
  analysis: analyzeHumanTouch(''),
  activeView: 'studio',
  editorView: 'write',
  inspectorView: 'tells',
  tellFilter: 'all',
  checklistFilter: 'all',
  selectedFindingId: null,
  selectedSentenceIndex: null,
  undoStack: [],
  diffBefore: null,
  diffSummary: '',
  diffChanges: [],
  manualChecklist: {},
  verifiedFacts: {},
  neuralResult: null,
  neuralWorker: null,
  neuralBusy: false,
  benchBusy: false,
  aiAbortController: null,
  speaking: false,
  prefs: {
    theme: 'studio',
    docType: 'article',
    voice: 'authoritative',
    houseDomains: [...DEFAULT_HOUSE_DOMAINS],
    generalHouseDomains: [],
    generalLinkChecks: false,
    houseSample: '',
    geminiModel: DEFAULT_GEMINI_MODEL,
    rememberKey: false
  },
  geminiKey: ''
};

/* ==================== PREFERENCES & STORAGE ==================== */
function loadPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_PREFS_KEY) || '{}');
    if (saved.theme === 'paper' || saved.theme === 'studio') state.prefs.theme = saved.theme;
    if (DOCUMENT_TYPES.some(t => t.id === saved.docType)) state.prefs.docType = saved.docType;
    if (HOUSE_VOICES.some(v => v.id === saved.voice)) state.prefs.voice = saved.voice;
    if (Array.isArray(saved.houseDomains) && saved.houseDomains.length) {
      state.prefs.houseDomains = saved.houseDomains;
    }
    if (Array.isArray(saved.generalHouseDomains)) state.prefs.generalHouseDomains = saved.generalHouseDomains;
    state.prefs.generalLinkChecks = Boolean(saved.generalLinkChecks);
    if (typeof saved.houseSample === 'string') state.prefs.houseSample = saved.houseSample;
    if (typeof saved.geminiModel === 'string') {
      state.prefs.geminiModel = normalizeGeminiModel(saved.geminiModel);
    }
    state.prefs.rememberKey = Boolean(saved.rememberKey);
    state.geminiKey =
      (state.prefs.rememberKey ? localStorage.getItem(STORAGE_KEY_LOCAL) : null) ||
      sessionStorage.getItem(STORAGE_KEY_SESSION) ||
      '';
  } catch {
    // Ignore restricted storage contexts
  }
  applyTheme(state.prefs.theme);
  syncDocTypeUI();
  syncQuickAiFields();
}

function savePreferences() {
  try {
    localStorage.setItem(STORAGE_PREFS_KEY, JSON.stringify(state.prefs));
    if (state.prefs.rememberKey && state.geminiKey) {
      localStorage.setItem(STORAGE_KEY_LOCAL, state.geminiKey);
      sessionStorage.removeItem(STORAGE_KEY_SESSION);
    } else {
      localStorage.removeItem(STORAGE_KEY_LOCAL);
      if (state.geminiKey) sessionStorage.setItem(STORAGE_KEY_SESSION, state.geminiKey);
      else sessionStorage.removeItem(STORAGE_KEY_SESSION);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

function applyTheme(theme) {
  state.prefs.theme = theme;
  document.documentElement.setAttribute('data-theme', theme);
  $('theme-label').textContent = theme === 'studio' ? 'Paper mode' : 'Studio mode';
}

/** House domains for the current document type; General writer keeps its own list, empty by default. */
function activeHouseDomains() {
  return state.prefs.docType === 'general' ? state.prefs.generalHouseDomains : state.prefs.houseDomains;
}

function syncDocTypeUI() {
  for (const btn of document.querySelectorAll('[data-doc-type]')) {
    const active = btn.dataset.docType === state.prefs.docType;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
  // Off by default for dissertations and general writing, where trimming could drop real list items
  $('opt-trim-tricolons').checked = state.prefs.docType === 'article';
}

function syncQuickAiFields() {
  const keyEl = $('quick-gemini-key');
  const modelEl = $('quick-gemini-model');
  if (keyEl && keyEl.value !== state.geminiKey) keyEl.value = state.geminiKey;
  if (modelEl && modelEl.value !== state.prefs.geminiModel) modelEl.value = state.prefs.geminiModel;
}

/* ==================== STATUS & BANNER HELPERS ==================== */
let bannerTimer;
function showBanner(message, tone = 'info', duration = 5000) {
  const banner = $('action-banner');
  banner.textContent = message;
  banner.className = `action-banner${tone === 'success' ? ' is-success' : tone === 'error' ? ' is-error' : ''}`;
  banner.hidden = false;
  $('live-announcer').textContent = message;
  clearTimeout(bannerTimer);
  if (duration > 0) {
    bannerTimer = setTimeout(() => {
      banner.hidden = true;
    }, duration);
  }
}

/* ==================== ACCESSIBLE TAB HELPERS ==================== */
function wireTablist(selector, onSelect) {
  const tabs = Array.from(document.querySelectorAll(selector));
  for (const tab of tabs) {
    tab.addEventListener('click', () => onSelect(tab));
    tab.addEventListener('keydown', event => {
      const idx = tabs.indexOf(tab);
      let nextIdx = idx;
      if (event.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
      else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
      else if (event.key === 'Home') nextIdx = 0;
      else if (event.key === 'End') nextIdx = tabs.length - 1;
      else return;
      event.preventDefault();
      tabs[nextIdx].focus();
      onSelect(tabs[nextIdx]);
    });
  }
}

function setPrimaryView(view) {
  state.activeView = view;
  const map = {
    studio: ['tab-studio', 'panel-studio', 'Checkam — AI Writing Checker & Human Touch Studio'],
    checklist: ['tab-checklist', 'panel-checklist', 'Ship-Ready Checklist — Checkam'],
    benchmark: ['tab-benchmark', 'panel-benchmark', 'Benchmark — Checkam']
  };
  for (const [key, [tabId, panelId]] of Object.entries(map)) {
    const active = key === view;
    const tab = $(tabId);
    const panel = $(panelId);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = active ? false : 'until-found';
  }
  document.title = map[view][2];
}

function setEditorView(view) {
  state.editorView = view;
  const views = ['write', 'annotated', 'diff', 'skim'];
  for (const key of views) {
    const active = key === view;
    const tab = $(`subtab-${key}`);
    const panel = $(`editor-view-${key}`);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = active ? false : 'until-found';
  }
  if (view === 'annotated') renderAnnotatedView();
  if (view === 'diff') renderDiffView();
  if (view === 'skim') renderSkimView();
}

function setInspectorView(view) {
  state.inspectorView = view;
  const views = ['tells', 'humanize', 'facts', 'neural'];
  for (const key of views) {
    const active = key === view;
    const tab = $(`insptab-${key}`);
    const panel = $(`inspector-${key}`);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    panel.hidden = active ? false : 'until-found';
  }
}

// Keep tab state synced if browser Find-in-Page reveals a hidden="until-found" panel
document.addEventListener('beforematch', event => {
  const panel = event.target.closest('[role="tabpanel"]');
  if (!panel) return;
  if (panel.id === 'panel-studio') setPrimaryView('studio');
  else if (panel.id === 'panel-checklist') setPrimaryView('checklist');
  else if (panel.id === 'panel-benchmark') setPrimaryView('benchmark');
  else if (panel.id.startsWith('editor-view-')) setEditorView(panel.id.replace('editor-view-', ''));
  else if (panel.id.startsWith('inspector-')) setInspectorView(panel.id.replace('inspector-', ''));
});

/* ==================== TEXT & ANALYSIS PIPELINE ==================== */
function pushUndoSnapshot(prevText) {
  if (state.undoStack.at(-1) === prevText) return;
  state.undoStack.push(prevText);
  if (state.undoStack.length > 30) state.undoStack.shift();
}

function setDraftText(nextText, { recordUndo = false, diffBaseline = null, diffNote = '', diffChanges = [], filename } = {}) {
  if (recordUndo && nextText !== state.text) pushUndoSnapshot(state.text);
  if (diffBaseline !== null) {
    state.diffBefore = diffBaseline;
    state.diffSummary = diffNote;
    state.diffChanges = diffChanges;
  }
  if (filename !== undefined) {
    state.filename = filename;
  }
  state.text = nextText;
  if ($('writing').value !== nextText) {
    $('writing').value = nextText;
  }
  state.selectedFindingId = null;
  // Clear stale neural score when text changes
  state.neuralResult = null;
  updateNeuralScoreCard();
  runLiveAnalysis();
}

function runLiveAnalysis() {
  state.analysis = analyzeHumanTouch(state.text, {
    docType: state.prefs.docType,
    houseDomains: activeHouseDomains(),
    linkChecks: state.prefs.docType === 'general' ? state.prefs.generalLinkChecks : undefined
  });
  renderAll();
}

function renderAll() {
  const a = state.analysis;
  const hasText = a.words > 0;

  // Word / reading time
  $('word-count').textContent = `${fmtInt.format(a.words)} words`;
  $('read-time').textContent = hasText ? `${a.readingMinutes} min read` : '0 min read';

  // Toolbar & Humanizer panel enable/disable
  const safeCount = a.findings.filter(f => f.replacements?.some(r => r.safe)).length;
  $('auto-sweep').disabled = safeCount === 0;
  $('sweep-count').hidden = safeCount === 0;
  $('sweep-count').textContent = String(safeCount);
  $('ai-rewrite-btn').disabled = !hasText;
  $('run-local-humanize').disabled = !hasText;
  $('run-chunked-ai').disabled = !hasText || Boolean(state.aiAbortController);
  $('hum-copy-prompt').disabled = !hasText;
  $('apply-paste-back').disabled = !hasText || !$('paste-back-input').value.trim();
  $('read-aloud-btn').disabled = !hasText || !('speechSynthesis' in window);
  $('copy-prompt-btn').disabled = !hasText;
  $('copy-text-btn').disabled = !hasText;
  $('download-docx-btn').disabled = !hasText;
  $('download-txt-btn').disabled = !hasText;
  $('export-report-btn').disabled = !hasText;
  $('undo-btn').disabled = state.undoStack.length === 0;

  // Score strip
  $('human-score-val').textContent = a.humanScore === null ? '—' : String(a.humanScore);
  $('human-score-bar').style.setProperty('--pct', `${a.humanScore ?? 0}%`);
  const verdictPill = $('verdict-pill');
  verdictPill.textContent = a.verdict;
  verdictPill.className = `verdict-pill tone-${a.verdictTone}`;

  const totalTells = a.findings.length + a.rhythm.flatRuns.length;
  $('tells-count-val').textContent = String(totalTells);
  $('annotated-count').textContent = String(a.findings.length);
  $('insp-tells-count').textContent = String(totalTells);
  $('tells-sub').textContent = hasText
    ? `${a.countsByCategory.opener} openers · ${a.countsByCategory.powerWord} words · ${a.countsByCategory.symmetry} symmetry`
    : 'Openers, clichés, symmetry, hedging';

  $('burstiness-val').textContent = a.sentences.length >= 2 ? a.rhythm.burstiness.toFixed(2) : '—';
  const emDashLabel =
    a.words < 500
      ? `${a.emDashes.count} em-dash${a.emDashes.count === 1 ? '' : 'es'}`
      : `${a.emDashes.per500.toFixed(1)} em-dashes/500w`;
  $('burstiness-sub').textContent = hasText
    ? `${a.rhythm.flatRuns.length} flat runs · ${emDashLabel}`
    : 'Target ≥ 0.35 · 0 flat runs';

  // Checklist counts
  const { passedCount, totalCount } = getChecklistTotals();
  $('nav-checklist-badge').textContent = `${passedCount}/${totalCount}`;

  // Fact-check badge count
  const factTotal =
    a.factCheck.vague.length +
    a.factCheck.stats.length +
    a.factCheck.quotes.length +
    a.factCheck.entities.length;
  $('insp-facts-count').textContent = String(factTotal);

  renderRhythmChart();
  renderTellsInspector();
  renderFactCheckInspector();
  renderChecklistPanel();

  if (state.editorView === 'annotated') renderAnnotatedView();
  if (state.editorView === 'diff') renderDiffView();
  if (state.editorView === 'skim') renderSkimView();
}

function getChecklistTotals() {
  let passedCount = 0;
  for (const item of state.analysis.checklist) {
    if (item.auto && item.status === 'pass') passedCount++;
    if (!item.auto && state.manualChecklist[item.id]) passedCount++;
  }
  return { passedCount, totalCount: state.analysis.checklist.length };
}

/* ==================== ANNOTATED VIEW & INLINE FIX DRAWER ==================== */
function renderAnnotatedView() {
  const canvas = $('annotated-canvas');
  const drawer = $('inline-fix-drawer');
  canvas.replaceChildren();

  if (!state.text.trim()) {
    const empty = document.createElement('p');
    empty.className = 'detail';
    empty.textContent = 'Paste a draft in Write mode or click "Load sample AI draft" to inspect highlighted AI tells.';
    canvas.append(empty);
    drawer.hidden = true;
    return;
  }

  const sorted = [...state.analysis.findings].sort((a, b) => a.start - b.start);
  let cursor = 0;

  for (const item of sorted) {
    if (item.start < cursor) continue;
    if (item.start > cursor) {
      canvas.append(document.createTextNode(state.text.slice(cursor, item.start)));
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tell-mark cat-${item.category}${state.selectedFindingId === item.id ? ' is-active' : ''}`;
    btn.textContent = state.text.slice(item.start, item.end);
    btn.setAttribute('aria-label', `${item.label}. Click for Human Touch fix.`);
    btn.addEventListener('click', () => {
      state.selectedFindingId = item.id;
      renderAnnotatedView();
      renderInlineFixDrawer(item);
    });
    canvas.append(btn);
    cursor = item.end;
  }

  if (cursor < state.text.length) {
    canvas.append(document.createTextNode(state.text.slice(cursor)));
  }

  const active = sorted.find(f => f.id === state.selectedFindingId);
  if (active) renderInlineFixDrawer(active);
  else drawer.hidden = true;
}

function renderInlineFixDrawer(finding) {
  const drawer = $('inline-fix-drawer');
  drawer.replaceChildren();
  drawer.hidden = false;

  const top = document.createElement('div');
  top.className = 'fix-drawer-top';
  const titleWrap = document.createElement('div');
  const title = document.createElement('div');
  title.className = 'fix-drawer-title';
  title.textContent = `${finding.label} (Guide §${finding.section})`;
  const advice = document.createElement('p');
  advice.className = 'detail';
  advice.textContent = finding.advice;
  titleWrap.append(title, advice);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'btn btn-ghost btn-xs';
  closeBtn.textContent = 'Close';
  closeBtn.addEventListener('click', () => {
    state.selectedFindingId = null;
    drawer.hidden = true;
    renderAnnotatedView();
  });
  top.append(titleWrap, closeBtn);
  drawer.append(top);

  if (finding.replacements?.length) {
    const chips = document.createElement('div');
    chips.className = 'fix-chip-row';
    for (const rep of finding.replacements) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-accent btn-xs';
      btn.textContent = rep.label;
      btn.addEventListener('click', () => {
        const before = state.text;
        const next = applyFix(state.text, finding, rep.value);
        setDraftText(next, {
          recordUndo: true,
          diffBaseline: before,
          diffNote: `Applied fix for "${finding.matchedText}"`
        });
        showBanner(`Replaced "${finding.matchedText}"`, 'success');
      });
      chips.append(btn);
    }
    drawer.append(chips);
  }

  // Custom replacement box
  const customRow = document.createElement('div');
  customRow.className = 'fix-custom-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'text-input';
  input.value = finding.matchedText;
  input.setAttribute('aria-label', 'Custom replacement text');
  const applyBtn = document.createElement('button');
  applyBtn.type = 'button';
  applyBtn.className = 'btn btn-secondary btn-sm';
  applyBtn.textContent = 'Apply custom edit';
  applyBtn.addEventListener('click', () => {
    const before = state.text;
    const next = applyFix(state.text, finding, input.value);
    setDraftText(next, {
      recordUndo: true,
      diffBaseline: before,
      diffNote: `Edited "${finding.matchedText}"`
    });
    showBanner('Custom edit applied.', 'success');
  });
  customRow.append(input, applyBtn);
  drawer.append(customRow);
}

/* ==================== DIFF VIEW ==================== */
function appendWordDiffOps(target, ops) {
  for (const op of ops) {
    if (op.type === 'same') {
      target.append(document.createTextNode(op.value));
    } else if (op.type === 'del') {
      const del = document.createElement('del');
      del.className = 'diff-del';
      del.textContent = op.value;
      target.append(del);
    } else {
      const ins = document.createElement('ins');
      ins.className = 'diff-add';
      ins.textContent = op.value;
      target.append(ins);
    }
  }
}

function renderDiffView() {
  const canvas = $('diff-canvas');
  const summary = $('diff-summary');
  const revertBtn = $('revert-diff-btn');
  const diffDocxBtn = $('diff-download-docx-btn');
  const changeListEl = $('diff-change-list');
  const onlyChanged = $('diff-only-changed')?.checked ?? true;
  canvas.replaceChildren();
  changeListEl.replaceChildren();

  if (state.diffBefore === null || state.diffBefore === state.text) {
    summary.textContent = 'Apply Local Humanize, an inline fix, or AI Humanize to inspect a word-by-word before/after diff.';
    revertBtn.hidden = true;
    diffDocxBtn.hidden = true;
    changeListEl.hidden = true;
    const p = document.createElement('p');
    p.className = 'detail';
    p.textContent = 'No pending edits to compare yet.';
    canvas.append(p);
    return;
  }

  summary.textContent = state.diffSummary || 'Comparing previous draft against your humanized version.';
  revertBtn.hidden = false;
  diffDocxBtn.hidden = false;

  if (state.diffChanges?.length) {
    changeListEl.hidden = false;
    for (const ch of state.diffChanges.slice(0, 40)) {
      const chip = document.createElement('span');
      chip.className = 'diff-chip';
      const arrow = document.createElement('b');
      arrow.textContent = ` → ${ch.to}`;
      chip.append(document.createTextNode(`"${ch.from}"`), arrow);
      changeListEl.append(chip);
    }
    if (state.diffChanges.length > 40) {
      const more = document.createElement('span');
      more.className = 'diff-chip';
      more.textContent = `+${state.diffChanges.length - 40} more edits`;
      changeListEl.append(more);
    }
  } else {
    changeListEl.hidden = true;
  }

  if (onlyChanged) {
    const beforeParas = state.diffBefore.split(/\n{2,}/);
    const afterParas = state.text.split(/\n{2,}/);
    const maxLen = Math.max(beforeParas.length, afterParas.length);
    let shown = 0;

    for (let i = 0; i < maxLen; i++) {
      const bPara = beforeParas[i] ?? '';
      const aPara = afterParas[i] ?? '';
      if (bPara === aPara) continue;
      shown++;
      const card = document.createElement('div');
      card.className = 'diff-para';
      const label = document.createElement('div');
      label.className = 'diff-para-label';
      label.textContent = `Changed passage ${shown} (Paragraph ${i + 1})`;
      const body = document.createElement('div');
      appendWordDiffOps(body, computeWordDiff(bPara, aPara));
      card.append(label, body);
      canvas.append(card);
    }

    if (shown > 0) return;
  }

  appendWordDiffOps(canvas, computeWordDiff(state.diffBefore, state.text));
}

/* ==================== SKIM CHECK VIEW (FINAL PASS §6) ==================== */
function renderSkimView() {
  const container = $('skim-canvas');
  container.replaceChildren();
  const a = state.analysis;

  if (!a.words) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Paste a draft to run the Final Pass skim test (Headline, Subheads outline, and First-Sentence test).';
    container.append(empty);
    return;
  }

  // 1. Headline
  const hBlock = document.createElement('div');
  hBlock.className = 'skim-block';
  const hTitle = document.createElement('h3');
  hTitle.textContent = 'Headline check (§6 Final pass)';
  const hVal = document.createElement('p');
  hVal.textContent = a.headline
    ? `"${a.headline.headingText}"`
    : 'No standalone headline detected. Put your headline on line 1 (e.g. # Your Headline) to check it.';
  hBlock.append(hTitle, hVal);
  container.append(hBlock);

  // 2. Subheads story test
  const sBlock = document.createElement('div');
  sBlock.className = 'skim-block';
  const sTitle = document.createElement('h3');
  sTitle.textContent = `Subheads scanned alone (${a.subheads.length})`;
  sBlock.append(sTitle);
  if (a.subheads.length) {
    const ol = document.createElement('ol');
    ol.className = 'skim-list';
    for (const sh of a.subheads) {
      const li = document.createElement('li');
      li.textContent = sh.headingText;
      ol.append(li);
    }
    sBlock.append(ol);
  } else {
    const p = document.createElement('p');
    p.className = 'detail';
    p.textContent = 'No subheads (## Heading) detected yet. Use subheads that tell a coherent story on their own.';
    sBlock.append(p);
  }
  container.append(sBlock);

  // 3. First-sentence of each paragraph test
  const fBlock = document.createElement('div');
  fBlock.className = 'skim-block';
  const fTitle = document.createElement('h3');
  fTitle.textContent = 'First sentence of each paragraph — does the piece still make sense?';
  fBlock.append(fTitle);
  if (a.firstSentences.length) {
    const ol = document.createElement('ol');
    ol.className = 'skim-list';
    for (const fs of a.firstSentences) {
      const li = document.createElement('li');
      li.textContent = `${fs.text} (${fs.words} words)`;
      ol.append(li);
    }
    fBlock.append(ol);
  } else {
    const p = document.createElement('p');
    p.className = 'detail';
    p.textContent = 'No body paragraphs found yet.';
    fBlock.append(p);
  }
  container.append(fBlock);
}

/* ==================== SENTENCE RHYTHM VISUALIZER (§3) ==================== */
function renderRhythmChart() {
  const chart = $('rhythm-chart');
  const summary = $('rhythm-summary');
  const focusBox = $('rhythm-focus');
  chart.replaceChildren();

  const { sentences, rhythm } = state.analysis;
  if (!sentences.length) {
    const empty = document.createElement('span');
    empty.className = 'rhythm-empty';
    empty.textContent = 'Sentence rhythm bars will appear here as you write.';
    chart.append(empty);
    summary.textContent = 'Each bar shows a sentence\'s word count. Never stack three similar-length sentences back-to-back.';
    focusBox.hidden = true;
    return;
  }

  const maxLen = Math.max(28, ...sentences.map(s => s.words));
  summary.textContent = `Avg ${rhythm.avgSentenceLen.toFixed(1)}w · Shortest ${rhythm.shortestSentence}w · Longest ${rhythm.longestSentence}w · Burstiness ${rhythm.burstiness.toFixed(2)} (${rhythm.flatRuns.length} flat run${rhythm.flatRuns.length === 1 ? '' : 's'})`;

  for (const s of sentences) {
    const bar = document.createElement('button');
    bar.type = 'button';
    const pct = Math.max(12, Math.round((s.words / maxLen) * 100));
    bar.style.setProperty('--bar-h', `${pct}%`);
    const classes = ['r-bar'];
    if (rhythm.flatSentenceIndices.has(s.index)) classes.push('is-flat');
    else if (s.words < 8) classes.push('is-short');
    else if (s.words > 25) classes.push('is-long');
    if (state.selectedSentenceIndex === s.index) classes.push('is-selected');
    bar.className = classes.join(' ');
    bar.setAttribute('aria-label', `Sentence ${s.index + 1}: ${s.words} words`);
    bar.addEventListener('click', () => {
      state.selectedSentenceIndex = s.index;
      renderRhythmChart();
      showFocusedSentence(s);
    });
    chart.append(bar);
  }

  if (state.selectedSentenceIndex !== null && sentences[state.selectedSentenceIndex]) {
    showFocusedSentence(sentences[state.selectedSentenceIndex]);
  } else {
    focusBox.hidden = true;
  }
}

function showFocusedSentence(sentence) {
  const focusBox = $('rhythm-focus');
  const isFlat = state.analysis.rhythm.flatSentenceIndices.has(sentence.index);
  focusBox.replaceChildren();
  focusBox.hidden = false;

  const meta = document.createElement('div');
  meta.className = 'rhythm-focus-meta';
  meta.textContent = `Sentence ${sentence.index + 1} · ${sentence.words} words${isFlat ? ' · Inside a flat 3+ sentence run — shorten under 8 words or combine two sentences' : ''}`;

  const body = document.createElement('div');
  body.textContent = sentence.text;

  const jumpBtn = document.createElement('button');
  jumpBtn.type = 'button';
  jumpBtn.className = 'btn btn-ghost btn-xs';
  jumpBtn.style.alignSelf = 'flex-start';
  jumpBtn.textContent = 'Select in editor';
  jumpBtn.addEventListener('click', () => jumpToRange(sentence.start, sentence.end));

  focusBox.append(meta, body, jumpBtn);
}

function jumpToRange(start, end) {
  setEditorView('write');
  const ta = $('writing');
  ta.focus();
  ta.setSelectionRange(start, end);
}

/* ==================== INSPECTOR 1: TELLS & FIXES ==================== */
function renderTellsInspector() {
  const filters = $('tell-filters');
  const list = $('tells-list');
  filters.replaceChildren();
  list.replaceChildren();

  const a = state.analysis;
  const allItems = [
    ...a.findings,
    ...a.rhythm.flatRuns.map((run, idx) => ({
      id: `flat-run-${idx}`,
      category: 'rhythm',
      section: '1.3 & 3',
      label: `Flat rhythm run (Sentences ${run.startSentence + 1}–${run.endSentence + 1})`,
      matchedText: `Lengths: ${run.lengths.join('w, ')}w`,
      start: run.start,
      end: run.end,
      advice: 'Three or more consecutive sentences share nearly the same length. Break the pattern with a punch under 8 words or fold two sentences into a longer compound.',
      replacements: []
    }))
  ];

  const filterDefs = [
    { id: 'all', label: `All (${allItems.length})` },
    ...Object.values(TELL_CATEGORIES)
      .map(cat => {
        const count = allItems.filter(item => item.category === cat.id).length;
        return { id: cat.id, label: `${cat.shortLabel} (${count})`, count };
      })
      .filter(f => f.count > 0)
  ];

  if (!filterDefs.some(f => f.id === state.tellFilter)) state.tellFilter = 'all';

  for (const def of filterDefs) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `chip${state.tellFilter === def.id ? ' active' : ''}`;
    btn.textContent = def.label;
    btn.addEventListener('click', () => {
      state.tellFilter = def.id;
      renderTellsInspector();
    });
    filters.append(btn);
  }

  const visible = state.tellFilter === 'all' ? allItems : allItems.filter(i => i.category === state.tellFilter);

  if (!a.words) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Paste English prose or upload a .txt / .docx file to scan all 5 Human Touch AI tells immediately.';
    list.append(empty);
    return;
  }

  if (!visible.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Clean pass! No deterministic AI tells flagged in this category. Check Fact-Check and Run RoBERTa Scan next.';
    list.append(empty);
    return;
  }

  for (const item of visible) {
    const card = document.createElement('article');
    card.className = 'tell-card';

    const head = document.createElement('div');
    head.className = 'tell-card-head';
    const tag = document.createElement('span');
    tag.className = `tell-tag cat-${item.category}`;
    tag.textContent = TELL_CATEGORIES[item.category]?.shortLabel ?? item.category;
    const sec = document.createElement('span');
    sec.className = 'tell-sec';
    sec.textContent = `§${item.section}`;
    head.append(tag, sec);

    const quote = document.createElement('div');
    quote.className = 'tell-quote';
    quote.textContent = item.matchedText;

    const advice = document.createElement('p');
    advice.className = 'tell-advice';
    advice.textContent = item.advice;

    const actions = document.createElement('div');
    actions.className = 'tell-actions';

    for (const rep of item.replacements ?? []) {
      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = rep.safe ? 'btn btn-accent btn-xs' : 'btn btn-secondary btn-xs';
      applyBtn.textContent = rep.label;
      applyBtn.addEventListener('click', () => {
        const before = state.text;
        const next = applyFix(state.text, item, rep.value);
        setDraftText(next, {
          recordUndo: true,
          diffBaseline: before,
          diffNote: `Replaced "${item.matchedText}" → ${rep.value === '' ? '[cut]' : `"${rep.value}"`}`
        });
        showBanner(`Applied fix: ${rep.label}`, 'success');
      });
      actions.append(applyBtn);
    }

    const locateBtn = document.createElement('button');
    locateBtn.type = 'button';
    locateBtn.className = 'btn btn-ghost btn-xs';
    locateBtn.textContent = 'Locate';
    locateBtn.addEventListener('click', () => jumpToRange(item.start, item.end));
    actions.append(locateBtn);

    card.append(head, quote, advice, actions);
    list.append(card);
  }
}

/* ==================== INSPECTOR 2: FACT-CHECK & LINKS (§4.5 & §5) ==================== */
function renderFactCheckInspector() {
  const linksEl = $('links-audit');
  const queueEl = $('fact-queue');
  linksEl.replaceChildren();
  queueEl.replaceChildren();

  const a = state.analysis;

  // Link audit summary
  const addAuditRow = (label, value, tone) => {
    const row = document.createElement('div');
    row.className = 'audit-row';
    const left = document.createElement('span');
    left.textContent = label;
    const right = document.createElement('span');
    right.className = `verdict-pill tone-${tone}`;
    right.textContent = value;
    row.append(left, right);
    linksEl.append(row);
  };

  if (a.docType === 'dissertation') {
    addAuditRow(
      'Academic in-text citations',
      `${a.citations?.count ?? 0} detected`,
      (a.citations?.count ?? 0) >= 2 ? 'good' : a.words ? 'warn' : 'neutral'
    );
    addAuditRow(
      'Section headings',
      `${a.subheads.length} detected`,
      a.subheads.length >= 1 ? 'good' : 'neutral'
    );
  } else if (!a.linkChecks) {
    addAuditRow('Link checks', 'Off (turn on in settings)', 'neutral');
  } else {
    addAuditRow(
      'Outbound authoritative links',
      `${a.links.external.length} / 3–6 target`,
      a.links.external.length >= 3 ? 'good' : a.words ? 'danger' : 'neutral'
    );
    if (a.links.houseDomains.length) {
      addAuditRow(
        `Internal links (${a.links.houseDomains.join(', ')})`,
        `${a.links.internal.length} / 1–2 target`,
        a.links.internal.length >= 1 ? 'good' : a.words ? 'warn' : 'neutral'
      );
    }
    addAuditRow(
      'Descriptive anchor text',
      a.links.badAnchors.length ? `${a.links.badAnchors.length} generic/bare` : a.links.all.length ? 'All descriptive' : 'No links yet',
      a.links.badAnchors.length ? 'danger' : a.links.all.length ? 'good' : 'neutral'
    );
  }
  addAuditRow(
    'Experiential specifics (§4.1)',
    `${a.voiceSignals.specificity.count} (${a.voiceSignals.specificity.per300.toFixed(1)} / 300w)`,
    a.voiceSignals.specificity.meetsFloor ? 'good' : a.words ? 'warn' : 'neutral'
  );

  if (!a.words) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'Stats, dates, direct quotes, vague attributions, and named entities will be extracted here for verification.';
    queueEl.append(empty);
    return;
  }

  const renderFactGroup = (title, items, renderItem) => {
    const sec = document.createElement('section');
    sec.className = 'fact-section';
    const h = document.createElement('h3');
    h.textContent = `${title} (${items.length})`;
    sec.append(h);

    if (!items.length) {
      const p = document.createElement('p');
      p.className = 'detail';
      p.textContent = 'None detected.';
      sec.append(p);
      queueEl.append(sec);
      return;
    }

    for (const item of items) {
      const key = `${title}:${item.value}`;
      const checked = Boolean(state.verifiedFacts[key]);
      const label = document.createElement('label');
      label.className = `fact-item${checked ? ' is-verified' : ''}`;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = checked;
      cb.addEventListener('change', () => {
        state.verifiedFacts[key] = cb.checked;
        label.classList.toggle('is-verified', cb.checked);
      });
      const textWrap = document.createElement('div');
      renderItem(textWrap, item);
      label.append(cb, textWrap);
      sec.append(label);
    }
    queueEl.append(sec);
  };

  renderFactGroup('Vague attributions to replace or cut', a.factCheck.vague, (wrap, item) => {
    const val = document.createElement('span');
    val.className = 'fact-val';
    val.textContent = `"${item.value}"`;
    const ctx = document.createElement('span');
    ctx.className = 'fact-ctx';
    ctx.textContent = 'Replace with a named primary source or cut the claim.';
    wrap.append(val, ctx);
  });

  renderFactGroup('Numbers, stats & dates to trace', a.factCheck.stats, (wrap, item) => {
    const val = document.createElement('span');
    val.className = 'fact-val';
    val.textContent = item.value;
    const ctx = document.createElement('span');
    ctx.className = 'fact-ctx';
    ctx.textContent = item.context;
    wrap.append(val, ctx);
  });

  renderFactGroup('Direct quotes to verify verbatim', a.factCheck.quotes, (wrap, item) => {
    const val = document.createElement('span');
    val.className = 'fact-val';
    val.textContent = item.value;
    wrap.append(val);
  });

  renderFactGroup('Named entities to confirm', a.factCheck.entities, (wrap, item) => {
    const val = document.createElement('span');
    val.className = 'fact-val';
    val.textContent = `${item.value}${item.count > 1 ? ` (${item.count}×)` : ''}`;
    wrap.append(val);
  });
}

/* ==================== SHIP-READY CHECKLIST PANEL (§6) ==================== */
function renderChecklistPanel() {
  const container = $('checklist-groups');
  container.replaceChildren();

  const { passedCount, totalCount } = getChecklistTotals();
  const pct = totalCount ? Math.round((passedCount / totalCount) * 100) : 0;
  $('checklist-score-text').textContent = `${passedCount} of ${totalCount} checks ready (${pct}%)`;
  $('checklist-meter-fill').style.setProperty('--pct', `${pct}%`);
  $('checklist-status-sub').textContent =
    passedCount === totalCount
      ? 'Every box is checked — this draft is ready to ship.'
      : state.analysis.words
        ? `${totalCount - passedCount} remaining before publish.`
        : `Paste a draft in Studio to auto-evaluate ${state.analysis.checklist.filter(i => i.auto).length} checks instantly.`;

  const groups = new Map();
  for (const item of state.analysis.checklist) {
    const resolvedStatus = item.auto ? item.status : state.manualChecklist[item.id] ? 'pass' : 'manual';
    if (state.checklistFilter === 'pass' && resolvedStatus !== 'pass') continue;
    if (state.checklistFilter === 'attention' && resolvedStatus === 'pass') continue;
    if (!groups.has(item.group)) groups.set(item.group, []);
    groups.get(item.group).push({ ...item, resolvedStatus });
  }

  if (!groups.size) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No checklist items match this filter.';
    container.append(empty);
    return;
  }

  for (const [groupName, items] of groups.entries()) {
    const card = document.createElement('section');
    card.className = 'card cl-group';

    const head = document.createElement('div');
    head.className = 'cl-group-head';
    const h3 = document.createElement('h3');
    h3.textContent = groupName;
    const passInGroup = items.filter(i => i.resolvedStatus === 'pass').length;
    const count = document.createElement('span');
    count.className = 'mini-count';
    count.textContent = `${passInGroup}/${items.length}`;
    head.append(h3, count);
    card.append(head);

    for (const item of items) {
      const row = document.createElement(item.auto ? 'div' : 'label');
      row.className = 'cl-item';

      if (item.auto) {
        const badge = document.createElement('span');
        badge.className = `cl-status-badge ${item.resolvedStatus}`;
        badge.textContent = item.resolvedStatus === 'pending' ? 'WAIT' : item.resolvedStatus;
        row.append(badge);
      } else {
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = Boolean(state.manualChecklist[item.id]);
        cb.addEventListener('change', () => {
          state.manualChecklist[item.id] = cb.checked;
          renderChecklistPanel();
          const totals = getChecklistTotals();
          $('nav-checklist-badge').textContent = `${totals.passedCount}/${totals.totalCount}`;
        });
        row.append(cb);
      }

      const content = document.createElement('div');
      const mainText = document.createElement('div');
      mainText.className = 'cl-item-text';
      mainText.textContent = item.text;
      const detail = document.createElement('div');
      detail.className = 'cl-item-detail';
      detail.textContent = item.auto ? item.detail : state.manualChecklist[item.id] ? 'Verified by human editor.' : 'Manual editorial check — tick when confirmed.';
      content.append(mainText, detail);
      row.append(content);
      card.append(row);
    }

    container.append(card);
  }
}

/* ==================== READ ALOUD (WEB SPEECH API, §3 & §6) ==================== */
function stopReadAloud() {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  state.speaking = false;
  $('read-aloud-btn').textContent = 'Read aloud';
  $('read-aloud-bar').hidden = true;
}

function startReadAloud() {
  if (!('speechSynthesis' in window)) {
    showBanner('Read Aloud is not supported in this browser.', 'error');
    return;
  }
  if (state.speaking) {
    stopReadAloud();
    return;
  }
  const sentences = state.analysis.sentences;
  if (!sentences.length) return;

  window.speechSynthesis.cancel();
  state.speaking = true;
  $('read-aloud-btn').textContent = 'Stop reading';
  $('read-aloud-bar').hidden = false;

  let idx = 0;
  const speakNext = () => {
    if (!state.speaking || idx >= sentences.length) {
      stopReadAloud();
      return;
    }
    const s = sentences[idx];
    $('read-aloud-sentence').textContent = `S${idx + 1}/${sentences.length} (${s.words}w): ${s.text}`;
    state.selectedSentenceIndex = idx;
    renderRhythmChart();

    const utterance = new SpeechSynthesisUtterance(s.text);
    utterance.rate = Number($('speech-rate').value) || 1;
    utterance.onend = () => {
      idx++;
      speakNext();
    };
    utterance.onerror = () => stopReadAloud();
    window.speechSynthesis.speak(utterance);
  };

  speakNext();
}

/* ==================== NEURAL AI DETECTOR & BENCHMARK (WEB WORKER) ==================== */
function updateNeuralScoreCard() {
  const badge = $('neural-badge');
  const val = $('neural-score-val');
  const r = state.neuralResult;
  if (!r) {
    badge.textContent = state.neuralBusy ? 'Scanning…' : 'Not run';
    badge.className = 'verdict-pill tone-neutral';
    val.textContent = '—';
    return;
  }
  if (r.short) {
    badge.textContent = 'Short (<100w)';
    badge.className = 'verdict-pill tone-warn';
    val.textContent = 'N/A';
    return;
  }
  const tone = r.label === 'ai' ? 'danger' : r.label === 'human' ? 'good' : 'warn';
  badge.textContent = neuralFindings[r.label];
  badge.className = `verdict-pill tone-${tone}`;
  val.textContent = percent(r.score);
}

function setNeuralBusy(busy) {
  state.neuralBusy = busy;
  $('run-neural').disabled = busy;
  $('run-neural-quick').disabled = busy;
  $('cancel-neural').hidden = !busy;
  $('cancel-neural-quick').hidden = !busy;
  $('neural-progress').hidden = !busy;
  updateNeuralScoreCard();
}

function setBenchBusy(busy) {
  state.benchBusy = busy;
  $('run-bench').disabled = busy;
  $('cancel-bench').hidden = !busy;
  $('bench-progress').hidden = !busy;
}

function cancelWorker(isBench) {
  state.neuralWorker?.terminate();
  state.neuralWorker = null;
  if (isBench) {
    setBenchBusy(false);
    $('bench-status').textContent = 'Benchmark cancelled.';
  } else {
    setNeuralBusy(false);
    $('neural-status').textContent = 'Neural scan cancelled.';
  }
}

function startNeuralScan() {
  if (!state.text.trim()) {
    showBanner('Paste or upload a draft before running the neural scan.', 'error');
    return;
  }
  setInspectorView('neural');
  setNeuralBusy(true);
  $('neural-report').replaceChildren();
  $('neural-progress').removeAttribute('value');
  $('neural-status').textContent = 'Preparing local TMR RoBERTa detector…';

  state.neuralWorker ??= new Worker('./worker.mjs', { type: 'module' });
  state.neuralWorker.onerror = event => {
    state.neuralWorker?.terminate();
    state.neuralWorker = null;
    setNeuralBusy(false);
    $('neural-status').textContent = event.message || 'Could not start the neural detector worker.';
  };
  state.neuralWorker.onmessage = ({ data }) => {
    switch (data.type) {
      case 'download':
        if (Number.isFinite(data.percent)) {
          $('neural-progress').max = 100;
          $('neural-progress').value = data.percent;
          $('neural-status').textContent = `Downloading RoBERTa model · ${Math.round(data.percent)}%`;
        }
        break;
      case 'ready':
        $('neural-progress').removeAttribute('value');
        $('neural-status').textContent = 'Scoring passages locally…';
        break;
      case 'scanProgress':
        $('neural-status').textContent = `Scoring locally · ${fmtInt.format(data.count)} passages analyzed`;
        break;
      case 'result':
        state.neuralResult = data.result;
        setNeuralBusy(false);
        $('neural-status').textContent = 'Local neural scan complete.';
        renderNeuralReport(data.result);
        updateNeuralScoreCard();
        break;
      case 'error':
        setNeuralBusy(false);
        $('neural-status').textContent = data.message;
        break;
    }
  };

  state.neuralWorker.postMessage({ mode: 'scan', source: state.text });
}

function renderNeuralReport(result) {
  const container = $('neural-report');
  container.replaceChildren();

  const heading = document.createElement('div');
  heading.className = 'finding-headline';
  heading.textContent = neuralFindings[result.label];
  container.append(heading);

  const addMetric = (label, value) => {
    const row = document.createElement('div');
    row.className = 'metric-row';
    const s = document.createElement('span');
    s.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value;
    row.append(s, strong);
    container.append(row);
  };

  if (result.short) {
    const p = document.createElement('p');
    p.className = 'detail';
    p.textContent = 'At least 100 words are required for a document-level neural score.';
    container.append(p);
  } else {
    addMetric('Average RoBERTa AI score', percent(result.score));
    addMetric('Passages above threshold (≥65%)', `${result.highlights.length} / ${result.count}`);
  }
  addMetric('Passages analyzed', fmtInt.format(result.count));
  addMetric('Characters processed', fmtInt.format(result.chars));

  if (!result.short && result.strongest.length) {
    const details = document.createElement('details');
    details.className = 'guide-accordion';
    details.open = true;
    const sum = document.createElement('summary');
    sum.textContent = 'Highest-scoring passages';
    const ol = document.createElement('ol');
    ol.className = 'passage-list';
    for (const item of result.strongest) {
      const li = document.createElement('li');
      li.textContent = `Passage ${item.number} · ${percent(item.score)} · ${item.excerpt}`;
      ol.append(li);
    }
    details.append(sum, ol);
    container.append(details);
  }
}

function startBenchmark() {
  const file = $('dataset').files[0];
  if (!file || file.size === 0) {
    $('bench-status').textContent = 'Choose a non-empty .jsonl file first.';
    return;
  }
  setBenchBusy(true);
  $('bench-report').replaceChildren();
  $('bench-progress').removeAttribute('value');
  $('bench-status').textContent = 'Preparing local TMR RoBERTa detector…';

  state.neuralWorker ??= new Worker('./worker.mjs', { type: 'module' });
  state.neuralWorker.onerror = event => {
    state.neuralWorker?.terminate();
    state.neuralWorker = null;
    setBenchBusy(false);
    $('bench-status').textContent = event.message || 'Could not start the detector worker.';
  };
  state.neuralWorker.onmessage = ({ data }) => {
    switch (data.type) {
      case 'download':
        if (Number.isFinite(data.percent)) {
          $('bench-progress').max = 100;
          $('bench-progress').value = data.percent;
          $('bench-status').textContent = `Downloading detector · ${Math.round(data.percent)}%`;
        }
        break;
      case 'ready':
        $('bench-progress').removeAttribute('value');
        $('bench-status').textContent = 'Benchmarking locally…';
        break;
      case 'benchmarkProgress':
        $('bench-status').textContent = `Scoring test set · ${fmtInt.format(data.documents)} documents scored`;
        break;
      case 'result':
        setBenchBusy(false);
        $('bench-status').textContent = 'Benchmark complete.';
        renderBenchmarkReport(data.result);
        break;
      case 'error':
        setBenchBusy(false);
        $('bench-status').textContent = data.message;
        break;
    }
  };
  state.neuralWorker.postMessage({ mode: 'benchmark', source: file });
}

function renderBenchmarkReport(result) {
  const container = $('bench-report');
  container.replaceChildren();
  const { human, ai, falsePositive, falseNegative, humanUncertain, aiUncertain } = result;
  const strictHuman = (falsePositive + humanUncertain) / human;
  const strictAi = (falseNegative + aiUncertain) / ai;

  const heading = document.createElement('div');
  heading.className = 'finding-headline';
  heading.textContent = strictHuman < 0.1 && strictAi < 0.1 ? 'Target met on this set' : 'Target missed on this set';
  container.append(heading);

  const addMetric = (label, value) => {
    const row = document.createElement('div');
    row.className = 'metric-row';
    const s = document.createElement('span');
    s.textContent = label;
    const strong = document.createElement('strong');
    strong.textContent = value;
    row.append(s, strong);
    container.append(row);
  };

  addMetric('False positives', `${percent(falsePositive / human)} (${falsePositive}/${human})`);
  addMetric('False negatives', `${percent(falseNegative / ai)} (${falseNegative}/${ai})`);
  addMetric('Uncertain human documents', `${humanUncertain}/${human}`);
  addMetric('Uncertain AI documents', `${aiUncertain}/${ai}`);
  addMetric('Decisive results', percent(1 - (humanUncertain + aiUncertain) / (human + ai)));
  addMetric('Human errors incl. uncertain', percent(strictHuman));
  addMetric('AI errors incl. uncertain', percent(strictAi));
}

/* ==================== SETTINGS DIALOG & AI HUMANIZE ==================== */
function renderVoiceOptions() {
  const wrap = $('voice-options');
  wrap.replaceChildren();
  for (const voice of HOUSE_VOICES) {
    const label = document.createElement('label');
    label.className = 'voice-option';
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'house-voice';
    radio.value = voice.id;
    radio.checked = state.prefs.voice === voice.id;
    const info = document.createElement('div');
    const strong = document.createElement('strong');
    strong.textContent = voice.label;
    const desc = document.createElement('span');
    desc.textContent = voice.description;
    info.append(strong, desc);
    label.append(radio, info);
    wrap.append(label);
  }
}

function openSettingsDialog() {
  renderVoiceOptions();
  const isGeneral = state.prefs.docType === 'general';
  $('house-domains-input').value = activeHouseDomains().join(', ');
  $('domains-hint').textContent = isGeneral
    ? 'Comma-separated domains counted as internal links in General writer mode. Empty by default.'
    : 'Comma-separated domains counted as internal links. Pre-loaded with The African Exponent and Africa Rebirth.';
  $('general-link-checks-row').hidden = !isGeneral;
  $('general-link-checks').checked = state.prefs.generalLinkChecks;
  $('house-sample-input').value = state.prefs.houseSample;
  $('gemini-key-input').value = state.geminiKey;
  $('gemini-model-select').value = state.prefs.geminiModel;
  $('remember-key-checkbox').checked = state.prefs.rememberKey;
  $('settings-dialog').showModal();
}

function commitSettingsFromDialog() {
  const chosenVoice = document.querySelector('input[name="house-voice"]:checked')?.value;
  if (chosenVoice) state.prefs.voice = chosenVoice;
  const parsedDomains = $('house-domains-input')
    .value.split(',')
    .map(d => d.trim())
    .filter(Boolean);
  if (state.prefs.docType === 'general') {
    state.prefs.generalHouseDomains = parsedDomains;
    state.prefs.generalLinkChecks = $('general-link-checks').checked;
  } else {
    state.prefs.houseDomains = parsedDomains.length ? parsedDomains : [...DEFAULT_HOUSE_DOMAINS];
  }
  state.prefs.houseSample = $('house-sample-input').value.trim();
  state.prefs.geminiModel = $('gemini-model-select').value;
  state.prefs.rememberKey = $('remember-key-checkbox').checked;
  state.geminiKey = $('gemini-key-input').value.trim();
  savePreferences();
  syncQuickAiFields();
  runLiveAnalysis();
  $('settings-dialog').close();
  showBanner('Saved house voice & AI Assist preferences.', 'success');
}

async function copyTailoredPrompt() {
  if (!state.text.trim()) {
    showBanner('Paste a draft first so Checkam can tailor the Human Touch prompt.', 'error');
    return;
  }
  const prompt = buildHumanTouchPrompt(state.text, state.analysis, {
    docType: state.prefs.docType,
    voice: state.prefs.voice,
    houseSample: state.prefs.houseSample,
    houseDomains: activeHouseDomains()
  });
  try {
    await navigator.clipboard.writeText(prompt);
    showBanner(
      `Copied tailored ${state.prefs.docType === 'dissertation' ? 'Academic / Dissertation' : 'Human Touch'} rewrite prompt to clipboard.`,
      'success'
    );
  } catch {
    showBanner('Could not access clipboard — check browser permissions.', 'error');
  }
}

function runLocalHumanize() {
  if (!state.text.trim()) return;
  const before = state.text;
  const trimTricolons = $('opt-trim-tricolons')?.checked;
  const breakRhythm = $('opt-break-rhythm')?.checked ?? true;
  const { text: humanized, changes } = localHumanizePass(state.text, state.analysis, {
    trimTricolons,
    breakRhythm
  });
  if (!changes.length) {
    showBanner('No remaining mechanical tells to clean locally. Use Option 2 (Full AI Humanize) or Option 3 (Zero-Key Prompt) to rewrite full sentence structure.', 'info', 6000);
    return;
  }
  setDraftText(humanized, {
    recordUndo: true,
    diffBaseline: before,
    diffNote: `Local Humanize applied ${changes.length} edit${changes.length === 1 ? '' : 's'} (100% offline).`,
    diffChanges: changes
  });
  setEditorView('diff');
  showBanner(`Local Humanize applied ${changes.length} edits! Showing changed passages below.`, 'success', 6000);
}

async function runChunkedAiHumanize() {
  if (!state.text.trim()) return;
  const quickKey = $('quick-gemini-key')?.value.trim();
  const quickModel = $('quick-gemini-model')?.value;
  if (quickKey) {
    state.geminiKey = quickKey;
    if (quickModel) state.prefs.geminiModel = quickModel;
    savePreferences();
  }
  if (!state.geminiKey) {
    setInspectorView('humanize');
    $('quick-gemini-key')?.focus();
    showBanner('Paste your free Gemini API key in step 2 (or use step 1 offline / step 3 zero-key prompt).', 'info', 6500);
    return;
  }

  const controller = new AbortController();
  state.aiAbortController = controller;
  const btn = $('run-chunked-ai');
  const topBtn = $('ai-rewrite-btn');
  const cancelBtn = $('cancel-chunked-ai');
  const statusEl = $('ai-humanize-status');
  const progEl = $('ai-humanize-progress');

  btn.disabled = true;
  topBtn.disabled = true;
  cancelBtn.hidden = false;
  statusEl.hidden = false;
  progEl.hidden = false;
  statusEl.textContent = 'Preparing chunked Human Touch rewrite…';
  progEl.removeAttribute('value');

  try {
    const before = state.text;
    const { text: rewritten, chunksProcessed, modelUsed } = await rewriteWithGeminiChunked({
      apiKey: state.geminiKey,
      model: state.prefs.geminiModel,
      text: state.text,
      analysis: state.analysis,
      voice: state.prefs.voice,
      docType: state.prefs.docType,
      houseSample: state.prefs.houseSample,
      houseDomains: activeHouseDomains(),
      signal: controller.signal,
      onStatus(msg) {
        statusEl.textContent = msg;
      },
      onProgress({ current, total, model }) {
        progEl.max = total;
        progEl.value = current - 1;
        statusEl.textContent =
          total > 1
            ? `Humanizing section ${current} of ${total} via ${model} (${state.prefs.docType === 'dissertation' ? 'preserving citations' : 'Human Touch rules'})…`
            : `Humanizing draft via ${model}…`;
      }
    });
    progEl.value = progEl.max || 1;
    setDraftText(rewritten, {
      recordUndo: true,
      diffBaseline: before,
      diffNote: `AI Humanize (${modelUsed} · ${chunksProcessed} section${chunksProcessed === 1 ? '' : 's'} · ${state.prefs.voice})`
    });
    setEditorView('diff');
    statusEl.textContent = `Done! Humanized ${chunksProcessed} section${chunksProcessed === 1 ? '' : 's'} via ${modelUsed}. Review the Diff and re-run RoBERTa scan.`;
    showBanner(`Draft humanized via ${modelUsed}! Review the Diff and re-run RoBERTa scan.`, 'success', 7000);
  } catch (err) {
    if (err.name === 'AbortError') {
      statusEl.textContent = 'AI Humanize cancelled.';
      showBanner('AI Humanize cancelled.', 'info');
    } else {
      statusEl.textContent = err.message || 'AI Humanize failed.';
      showBanner(err.message || 'AI Humanize failed.', 'error', 7000);
    }
  } finally {
    state.aiAbortController = null;
    cancelBtn.hidden = true;
    progEl.hidden = true;
    btn.disabled = !state.analysis.words;
    topBtn.disabled = !state.analysis.words;
  }
}

/* ==================== ACCESSIBLE "i" INFO EXPLAINERS (TOGGLETIPS) ==================== */
function initInfoTips() {
  // Safari fallback: where popover="hint" is unsupported, promote to popover="auto" on open
  const probe = document.createElement('div');
  probe.setAttribute('popover', 'hint');
  if (probe.popover !== 'hint') {
    document.addEventListener(
      'beforetoggle',
      ({ target, newState }) => {
        const isToggletip =
          target instanceof HTMLElement &&
          target.classList.contains('info-popover') &&
          target.getAttribute('popover') === 'hint';
        if (newState === 'open' && isToggletip) {
          target.setAttribute('popover', 'auto');
        }
      },
      true
    );
  }

  const supportsAnchor = CSS.supports('position-area', 'block-end');
  const supportsInterest = 'interestForElement' in HTMLButtonElement.prototype;
  const triggers = Array.from(document.querySelectorAll('.info-btn[popovertarget]'));

  const positionFallback = (btn, tip) => {
    if (supportsAnchor) return;
    const rect = btn.getBoundingClientRect();
    const tipWidth = Math.min(310, window.innerWidth - 24);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - tipWidth - 12));
    const top = Math.min(rect.bottom + 8, window.innerHeight - 160);
    tip.style.position = 'fixed';
    tip.style.margin = '0';
    tip.style.inset = 'auto';
    tip.style.left = `${left}px`;
    tip.style.top = `${Math.max(12, top)}px`;
  };

  // Sync aria-expanded from popover toggle state (capturing because toggle does not bubble)
  document.addEventListener(
    'toggle',
    event => {
      const tip = event.target;
      if (!(tip instanceof HTMLElement) || !tip.classList.contains('info-popover')) return;
      const open = event.newState === 'open';
      for (const btn of triggers) {
        if (btn.getAttribute('popovertarget') === tip.id) {
          btn.setAttribute('aria-expanded', String(open));
          if (open) positionFallback(btn, tip);
        }
      }
    },
    true
  );

  for (const btn of triggers) {
    const tipId = btn.getAttribute('popovertarget');
    const tip = tipId ? $(tipId) : null;
    if (!tip) continue;
    btn.setAttribute('aria-expanded', 'false');

    // Cross-browser hover + keyboard focus fallback when native interestfor is unavailable
    if (!supportsInterest) {
      let hideTimer;
      const openTip = () => {
        clearTimeout(hideTimer);
        if (!tip.matches(':popover-open')) {
          try {
            positionFallback(btn, tip);
            tip.showPopover();
          } catch {
            // ignore if already open
          }
        }
      };
      const scheduleClose = () => {
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => {
          if (!btn.matches(':hover, :focus') && !tip.matches(':hover')) {
            try {
              if (tip.matches(':popover-open')) tip.hidePopover();
            } catch {
              // ignore
            }
          }
        }, 160);
      };
      btn.addEventListener('pointerenter', openTip);
      btn.addEventListener('focus', openTip);
      btn.addEventListener('pointerleave', scheduleClose);
      btn.addEventListener('blur', scheduleClose);
      tip.addEventListener('pointerenter', () => clearTimeout(hideTimer));
      tip.addEventListener('pointerleave', scheduleClose);
    }
  }
}

/* ==================== FILE UPLOAD & EXPORT ==================== */
async function handleDocumentUpload(file) {
  if (!file) return;
  try {
    let text;
    if (/\.txt$/i.test(file.name)) {
      text = await file.text();
    } else if (/\.docx$/i.test(file.name)) {
      showBanner('Reading Word (.docx) document locally…', 'info', 0);
      const { readWord } = await import('./word.mjs');
      text = await readWord(file);
    } else {
      throw new Error('Choose a .txt or .docx file. For older .doc files, save a copy as .docx first.');
    }
    $('selected-file').textContent = `Loaded: ${file.name} (${fmtInt.format(file.size)} bytes)`;
    $('selected-file').hidden = false;
    setDraftText(text, { recordUndo: Boolean(state.text), filename: file.name });
    showBanner(`Loaded "${file.name}" locally.`, 'success');
  } catch (error) {
    showBanner(error.message || 'Could not read that file.', 'error');
  }
}

async function handleDownloadDocx() {
  if (!state.text.trim()) return;
  const btn = $('download-docx-btn');
  const diffBtn = $('diff-download-docx-btn');
  btn.disabled = true;
  if (diffBtn) diffBtn.disabled = true;
  try {
    const { writeWord } = await import('./word.mjs');
    const base = state.filename.replace(/\.(docx|txt)$/i, '').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'checkam-draft';
    const blob = writeWord(state.text, { docType: state.prefs.docType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${base}-humanized.docx`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner(`Downloaded ${base}-humanized.docx (ready for Microsoft Word & Google Docs).`, 'success');
  } catch (error) {
    showBanner(error.message || 'Could not generate the Word (.docx) file.', 'error');
  } finally {
    btn.disabled = !state.analysis.words;
    if (diffBtn) diffBtn.disabled = false;
  }
}

function handleDownloadTxt() {
  if (!state.text.trim()) return;
  const base = state.filename.replace(/\.(docx|txt)$/i, '').replace(/[^a-z0-9-_]+/gi, '-').toLowerCase() || 'checkam-draft';
  const blob = new Blob([state.text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${base}-humanized.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showBanner(`Downloaded ${base}-humanized.txt`, 'success');
}

async function handleExportReport() {
  const btn = $('export-report-btn');
  btn.disabled = true;
  try {
    const blob = await createReport({
      text: state.text,
      analysis: state.analysis,
      neuralResult: state.neuralResult,
      manualChecks: state.manualChecklist,
      filename: state.filename
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'checkam-human-touch-report.html';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showBanner('Downloaded standalone HTML editorial report.', 'success');
  } catch {
    showBanner('Could not generate the HTML report.', 'error');
  } finally {
    btn.disabled = !state.analysis.words;
  }
}

/* ==================== EVENT WIRING ==================== */
function init() {
  loadPreferences();
  initInfoTips();

  // Primary tabs
  wireTablist('.primary-tabs [role="tab"]', tab => setPrimaryView(tab.dataset.view));
  // Manuscript sub-tabs
  wireTablist('.workbench [role="tab"]', tab => setEditorView(tab.dataset.editorView));
  // Inspector sub-tabs
  wireTablist('.inspector [role="tab"]', tab => setInspectorView(tab.dataset.inspector));

  // Document Mode switcher (Article, Dissertation, or General writer)
  for (const btn of document.querySelectorAll('[data-doc-type]')) {
    btn.addEventListener('click', () => {
      const next = btn.dataset.docType;
      if (state.prefs.docType === next) return;
      state.prefs.docType = next;
      state.prefs.voice = DOCUMENT_TYPES.find(t => t.id === next).defaultVoice;
      syncDocTypeUI();
      savePreferences();
      runLiveAnalysis();
      showBanner(
        next === 'dissertation'
          ? 'Switched to Dissertation / Academic mode (citations protected, blog link checks off).'
          : next === 'general'
            ? `Switched to General writer mode (no house domains preset, link checks ${state.prefs.generalLinkChecks ? 'on' : 'off'}).`
            : 'Switched to Article / Blog mode (full Human Touch editorial & link checks).',
        'info',
        5000
      );
    });
  }

  // Theme toggle
  $('theme-toggle').addEventListener('click', () => {
    applyTheme(state.prefs.theme === 'studio' ? 'paper' : 'studio');
    savePreferences();
  });

  // Live debounced typing analysis
  let inputTimer;
  $('writing').addEventListener('input', event => {
    state.text = event.target.value;
    state.filename = 'Pasted draft';
    state.neuralResult = null;
    updateNeuralScoreCard();
    clearTimeout(inputTimer);
    inputTimer = setTimeout(runLiveAnalysis, 120);
  });

  // Sample draft (smart per Document Mode)
  $('load-sample').addEventListener('click', () => {
    $('selected-file').hidden = true;
    const isDiss = state.prefs.docType === 'dissertation';
    setDraftText(isDiss ? SAMPLE_DISSERTATION_DRAFT : SAMPLE_AI_DRAFT, {
      recordUndo: Boolean(state.text),
      diffBaseline: null,
      filename: isDiss
        ? 'Sample Dissertation Excerpt (Digital Credit)'
        : 'Sample AI Draft (African Mobile Payments)'
    });
    setEditorView('annotated');
    showBanner('Loaded sample AI draft. Click any highlight, or open the Humanize tab.', 'success', 6000);
  });

  // Clear draft
  $('clear-draft').addEventListener('click', () => {
    if (!state.text) return;
    stopReadAloud();
    $('document').value = '';
    $('selected-file').hidden = true;
    setDraftText('', { recordUndo: true, diffBaseline: null, filename: 'Pasted draft' });
    setEditorView('write');
  });

  // Upload .txt / .docx
  $('document').addEventListener('change', event => {
    const file = event.target.files?.[0];
    if (file) handleDocumentUpload(file);
  });

  // 1-click Auto-Sweep Safe Tells
  $('auto-sweep').addEventListener('click', () => {
    const before = state.text;
    const { text: swept, changes } = autoSweepSafeTells(state.text, state.analysis);
    if (!changes.length) {
      setInspectorView('humanize');
      showBanner('Mechanical tells are clean! Use the Humanize tab for full paragraph rewriting.', 'info');
      return;
    }
    setDraftText(swept, {
      recordUndo: true,
      diffBaseline: before,
      diffNote: `Auto-Sweep cleaned ${changes.length} mechanical AI tell${changes.length === 1 ? '' : 's'}.`,
      diffChanges: changes
    });
    setEditorView('diff');
    showBanner(`Auto-Sweep cleaned ${changes.length} AI tells! Showing changed passages below.`, 'success', 6000);
  });

  // Guided Humanizer tab controls
  $('ai-rewrite-btn').addEventListener('click', () => {
    setInspectorView('humanize');
    if (state.geminiKey) {
      runChunkedAiHumanize();
    } else {
      showBanner('Choose Local Humanize (offline), paste a free Gemini key for full chunked rewrite, or Copy Prompt.', 'info', 6000);
    }
  });
  $('run-local-humanize').addEventListener('click', runLocalHumanize);
  $('run-chunked-ai').addEventListener('click', runChunkedAiHumanize);
  $('cancel-chunked-ai').addEventListener('click', () => state.aiAbortController?.abort());
  $('quick-gemini-key').addEventListener('change', () => {
    state.geminiKey = $('quick-gemini-key').value.trim();
    savePreferences();
  });
  $('quick-gemini-model').addEventListener('change', () => {
    state.prefs.geminiModel = $('quick-gemini-model').value;
    savePreferences();
  });
  $('hum-copy-prompt').addEventListener('click', copyTailoredPrompt);
  $('paste-back-input').addEventListener('input', () => {
    $('apply-paste-back').disabled = !state.analysis.words || !$('paste-back-input').value.trim();
  });
  $('apply-paste-back').addEventListener('click', () => {
    const pasted = $('paste-back-input').value.trim();
    if (!pasted) return;
    const before = state.text;
    setDraftText(pasted, {
      recordUndo: true,
      diffBaseline: before,
      diffNote: 'Applied pasted humanized revision'
    });
    $('paste-back-input').value = '';
    $('apply-paste-back').disabled = true;
    setEditorView('diff');
    showBanner('Applied humanized revision! Inspect the Diff and re-run RoBERTa scan.', 'success', 6000);
  });

  // Diff filter toggle
  $('diff-only-changed').addEventListener('change', renderDiffView);

  // Undo
  $('undo-btn').addEventListener('click', () => {
    if (!state.undoStack.length) return;
    const previous = state.undoStack.pop();
    setDraftText(previous, { recordUndo: false, diffBaseline: null });
    showBanner('Reverted last edit.', 'info');
  });

  // Revert from Diff View
  $('revert-diff-btn').addEventListener('click', () => {
    if (state.diffBefore === null) return;
    const restored = state.diffBefore;
    setDraftText(restored, { recordUndo: true, diffBaseline: null });
    setEditorView('write');
    showBanner('Restored draft to before the last sweep/rewrite.', 'info');
  });

  // Read aloud
  $('read-aloud-btn').addEventListener('click', startReadAloud);
  $('read-aloud-stop').addEventListener('click', stopReadAloud);

  // Copy text & prompt & export
  $('copy-text-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(state.text);
      showBanner('Copied current draft to clipboard.', 'success');
    } catch {
      showBanner('Could not copy to clipboard.', 'error');
    }
  });
  $('copy-prompt-btn').addEventListener('click', copyTailoredPrompt);
  $('download-docx-btn').addEventListener('click', handleDownloadDocx);
  $('diff-download-docx-btn').addEventListener('click', handleDownloadDocx);
  $('download-txt-btn').addEventListener('click', handleDownloadTxt);
  $('export-report-btn').addEventListener('click', handleExportReport);

  // Neural scan controls
  $('run-neural').addEventListener('click', startNeuralScan);
  $('run-neural-quick').addEventListener('click', startNeuralScan);
  $('cancel-neural').addEventListener('click', () => cancelWorker(false));
  $('cancel-neural-quick').addEventListener('click', () => cancelWorker(false));

  // Checklist view controls
  $('checklist-back-studio').addEventListener('click', () => setPrimaryView('studio'));
  $('checklist-reset-manual').addEventListener('click', () => {
    state.manualChecklist = {};
    renderChecklistPanel();
    const totals = getChecklistTotals();
    $('nav-checklist-badge').textContent = `${totals.passedCount}/${totals.totalCount}`;
    showBanner('Reset manual checklist ticks.', 'info');
  });
  for (const btn of document.querySelectorAll('#checklist-filters .chip')) {
    btn.addEventListener('click', () => {
      state.checklistFilter = btn.dataset.clFilter;
      for (const b of document.querySelectorAll('#checklist-filters .chip')) {
        b.classList.toggle('active', b === btn);
      }
      renderChecklistPanel();
    });
  }

  // Benchmark controls
  $('dataset').addEventListener('change', () => {
    const file = $('dataset').files?.[0];
    $('dataset-name').hidden = !file;
    $('dataset-name').textContent = file ? `Selected: ${file.name} (${fmtInt.format(file.size)} bytes)` : '';
  });
  $('run-bench').addEventListener('click', startBenchmark);
  $('cancel-bench').addEventListener('click', () => cancelWorker(true));

  // Settings dialog (including backdrop-click fallback for browsers without closedby="any")
  const dialog = $('settings-dialog');
  $('open-settings').addEventListener('click', openSettingsDialog);
  $('close-settings').addEventListener('click', () => dialog.close());
  $('save-settings').addEventListener('click', commitSettingsFromDialog);
  $('modal-copy-prompt').addEventListener('click', copyTailoredPrompt);
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });

  // Initial render
  runLiveAnalysis();
}

init();
