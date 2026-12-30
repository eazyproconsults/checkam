import test from 'node:test';
import assert from 'node:assert/strict';

import { analyzeHumanTouch } from '../analyzer.mjs';
import { CHECKLIST_SPEC, LINK_CHECKLIST_IDS, SAMPLE_AI_DRAFT, SAMPLE_DISSERTATION_DRAFT } from '../blueprint.mjs';
import {
  applyFix,
  autoSweepSafeTells,
  buildHumanTouchPrompt,
  computeWordDiff,
  extractInteractionText,
  localHumanizePass,
  normalizeGeminiModel,
  splitIntoChunks
} from '../humanizer.mjs';
import { createReport } from '../report.mjs';
import { createWordBytes } from '../word.mjs';
import { strFromU8, unzipSync } from '../vendor/fflate.mjs';

test('detects all five Human Touch AI tell categories on sample AI draft', () => {
  const analysis = analyzeHumanTouch(SAMPLE_AI_DRAFT);

  assert.ok(analysis.words > 200, 'sample draft should have > 200 words');
  assert.ok(analysis.humanScore !== null && analysis.humanScore < 45, `expected low Human Touch score on heavy AI draft, got ${analysis.humanScore}`);
  assert.ok(analysis.countsByCategory.opener >= 2, 'should flag AI headline and hollow opener');
  assert.ok(analysis.countsByCategory.powerWord >= 8, 'should flag power words, retired phrases, and formal transitions');
  assert.ok(analysis.countsByCategory.symmetry >= 2, 'should flag tricolons and "not just / not about" symmetry');
  assert.ok(analysis.countsByCategory.voice >= 3, 'should flag hedging, vague attributions, and bad anchor text');
  assert.ok(analysis.factCheck.vague.length >= 2, 'should extract "Studies show" and "Experts agree"');
  assert.equal(analysis.links.badAnchors.length, 1, 'should catch "click here" generic anchor');
  assert.equal(analysis.checklist.length, CHECKLIST_SPEC.length, 'should evaluate all 28 checklist items');

  const byId = Object.fromEntries(analysis.checklist.map(item => [item.id, item]));
  assert.equal(byId['headline-rewritten'].status, 'fail');
  assert.equal(byId['opener-specific'].status, 'fail');
  assert.equal(byId['no-power-words'].status, 'fail');
  assert.equal(byId['no-not-just-symmetry'].status, 'fail');
  assert.equal(byId['conclusion-clean'].status, 'fail');
  assert.equal(byId['descriptive-anchors'].status, 'fail');
});

test('rewards grounded, bursty, well-sourced human prose with high Human Touch score', () => {
  const humanDraft = `# Why Lagos Merchants Still Keep Cash Drawers Open

On a humid Tuesday in March 2025, Adaobi counted ₦420,000 in crisp notes behind her Balogun Market stall while her POS terminal blinked red for the fourth time that morning. Instant transfers fail when telecom towers lose diesel. That single hiccup costs market traders real sales.

Wait until Friday afternoon and the gap becomes impossible to ignore. According to the [Central Bank of Nigeria 2024 payments report](https://www.cbn.gov.ng/payments-2024), electronic transfer volume climbed 31% year over year, yet settlement disputes rose alongside peak-hour timeouts. Look at [World Bank Findex data](https://www.worldbank.org/en/publication/globalfindex) or the [GSMA Mobile Money report](https://www.gsma.com/sotir) and you see the same pattern across West Africa.

We covered similar grid and settlement bottlenecks in [The African Exponent's analysis of Nigerian fintech rails](https://www.africanexponent.com/nigeria-fintech-rails) and [Africa Rebirth's field report from Accra](https://www.africarebirth.com/accra-mobile-traders).

## What actually earns trader trust

But shopkeepers don't care about slide decks or central bank memos. They want money settled in ten seconds flat, even when rain knocks out a neighborhood mast and twenty customers are queued outside holding plastic bags of fabric and spare parts.

Zero jargon fixes a failed transfer. Only uptime does.`;

  const analysis = analyzeHumanTouch(humanDraft);
  assert.ok(analysis.humanScore >= 85, `expected high score >= 85 for human prose, got ${analysis.humanScore}`);
  assert.equal(analysis.rhythm.hasShortSentence, true);
  assert.equal(analysis.rhythm.hasLongSentence, true);
  assert.equal(analysis.links.external.length, 3);
  assert.equal(analysis.links.internal.length, 2);
  assert.equal(analysis.links.badAnchors.length, 0);
  assert.equal(analysis.emDashes.overBudget, false);

  const byId = Object.fromEntries(analysis.checklist.map(item => [item.id, item]));
  assert.equal(byId['opener-specific'].status, 'pass');
  assert.equal(byId['no-power-words'].status, 'pass');
  assert.equal(byId['outbound-links'].status, 'pass');
  assert.equal(byId['internal-links'].status, 'pass');
  assert.equal(byId['descriptive-anchors'].status, 'pass');
  assert.equal(byId['headline-rewritten'].status, 'pass');
  assert.equal(byId['conclusion-clean'].status, 'pass');
});

test('autoSweepSafeTells removes mechanical tells cleanly and raises Human Touch score', () => {
  const before = analyzeHumanTouch(SAMPLE_AI_DRAFT);
  const { text: swept, changes } = autoSweepSafeTells(SAMPLE_AI_DRAFT, before);
  const after = analyzeHumanTouch(swept);

  assert.ok(changes.length >= 6, `expected at least 6 safe sweeps, got ${changes.length}`);
  assert.ok(after.humanScore > before.humanScore, `expected score to improve (${before.humanScore} -> ${after.humanScore})`);
  assert.ok(!/In today's fast-paced digital world/i.test(swept), 'should strip hollow opener');
  assert.ok(!/It is important to note that/i.test(swept), 'should strip "It is important to note that"');
  assert.ok(!/\bdelve into\b/i.test(swept), 'should replace "delve into"');
  assert.ok(!/\bIn conclusion,/i.test(swept), 'should cut "In conclusion,"');
  // Check capitalization preserved after cutting sentence-initial filler
  assert.match(swept, /\nMobile payments have become/);
});

test('applyFix preserves verb inflection and em-dash spacing', () => {
  const text = 'Teams are leveraging new rails — and cutting costs — while moving faster — every week.';
  const analysis = analyzeHumanTouch(text);
  const lev = analysis.findings.find(f => f.ruleId === 'pw-leverage');
  assert.ok(lev, 'should find "leveraging"');
  const fixed = applyFix(text, lev, 'use');
  assert.ok(fixed.includes('Teams are using new rails'), `got: ${fixed}`);
});

test('detects flat 3-sentence runs and internal n-gram repetition', () => {
  const flatText = [
    'This company builds software tools for small local retailers across several busy urban districts today.',
    'That platform tracks daily inventory counts for store owners operating across multiple regional supply chains.',
    'Every merchant reviews weekly profit reports inside the mobile dashboard before ordering fresh market stock.',
    'This company builds software tools for small local retailers across several busy urban districts today.'
  ].join(' ');

  const analysis = analyzeHumanTouch(flatText);
  assert.ok(analysis.rhythm.flatRuns.length >= 1, 'should detect 3+ consecutive similar-length sentences');
  assert.ok(analysis.countsByCategory.repetition >= 1, 'should detect repeated 6-word n-gram');
});

test('computeWordDiff, buildHumanTouchPrompt, and createReport work end-to-end', async () => {
  const ops = computeWordDiff('Delve into the fast world.', 'Examine the real world.');
  assert.ok(ops.some(o => o.type === 'del' && o.value.includes('Delve')));
  assert.ok(ops.some(o => o.type === 'add' && o.value.includes('Examine')));

  const analysis = analyzeHumanTouch(SAMPLE_AI_DRAFT);
  const prompt = buildHumanTouchPrompt(SAMPLE_AI_DRAFT, analysis, {
    voice: 'conversational',
    houseDomains: ['africanexponent.com']
  });
  assert.match(prompt, /Conversational/);
  assert.match(prompt, /NEVER invent statistics/i);

  const blob = await createReport({
    text: SAMPLE_AI_DRAFT,
    analysis,
    neuralResult: null,
    filename: 'sample.txt'
  });
  const html = await blob.text();
  assert.match(html, /Checkam Editorial & AI Integrity Report/);
  assert.match(html, /Ship-Ready Checklist/);
});

test('dissertation mode detects academic citations and skips blog link penalties', () => {
  const analysis = analyzeHumanTouch(SAMPLE_DISSERTATION_DRAFT, { docType: 'dissertation' });
  assert.equal(analysis.docType, 'dissertation');
  assert.equal(analysis.citations.count, 3, 'should detect (Okafor, 2023), (Adeyemi & Mensah, 2022), (World Bank, 2024)');

  const byId = Object.fromEntries(analysis.checklist.map(item => [item.id, item]));
  assert.equal(byId['outbound-links'].status, 'pass', 'academic citations should satisfy sourcing check');
  assert.equal(byId['internal-links'].status, 'pass', 'blog internal links should not fail dissertations');

  const prompt = buildHumanTouchPrompt(SAMPLE_DISSERTATION_DRAFT, analysis, { docType: 'dissertation' });
  assert.match(prompt, /Preserve EVERY in-text citation verbatim/);
});

test('localHumanizePass cleans tells and tricolons while preserving academic citations, and splitIntoChunks chunks cleanly', () => {
  const before = analyzeHumanTouch(SAMPLE_DISSERTATION_DRAFT, { docType: 'dissertation' });
  const { text: afterText, changes } = localHumanizePass(SAMPLE_DISSERTATION_DRAFT, before, {
    trimTricolons: true,
    breakRhythm: true
  });
  const after = analyzeHumanTouch(afterText, { docType: 'dissertation' });

  assert.ok(changes.length >= 6);
  assert.ok(after.humanScore > before.humanScore, `expected score lift (${before.humanScore} -> ${after.humanScore})`);
  assert.ok(afterText.includes('(Okafor, 2023)'), 'must preserve Okafor citation');
  assert.ok(afterText.includes('(Adeyemi & Mensah, 2022)'), 'must preserve Adeyemi & Mensah citation');
  assert.ok(afterText.includes('(World Bank, 2024)'), 'must preserve World Bank citation');

  const bigDoc = Array.from({ length: 12 }, (_, i) => `Paragraph ${i + 1}: ` + 'word '.repeat(140)).join('\n\n');
  const chunks = splitIntoChunks(bigDoc, 500);
  assert.ok(chunks.length >= 4, `expected >= 4 chunks, got ${chunks.length}`);
  assert.equal(chunks.join('\n\n'), bigDoc, 'rejoined chunks must match original text exactly');
});

test('normalizeGeminiModel upgrades deprecated models and extractInteractionText reads trailing model_output steps', () => {
  assert.equal(normalizeGeminiModel('gemini-2.5-flash'), 'gemini-helium');
  assert.equal(normalizeGeminiModel('gemini-2.5-pro'), 'gemini-helium');
  assert.equal(normalizeGeminiModel('gemini-3.5-flash-lite'), 'gemini-3.5-flash-lite');
  assert.equal(normalizeGeminiModel('gemini-helium'), 'gemini-helium');
  assert.equal(normalizeGeminiModel('gemini-4-neon'), 'gemini-4-neon');

  const sampleInteraction = {
    status: 'completed',
    steps: [
      { type: 'thought', signature: 'abc', summary: [{ type: 'text', text: 'internal reasoning' }] },
      { type: 'model_output', content: [{ type: 'text', text: 'Clean rewritten paragraph.' }] }
    ]
  };
  assert.equal(extractInteractionText(sampleInteraction), 'Clean rewritten paragraph.');
});

test('dissertation mode ignores APA DOI URLs and cleans academic wordiness locally', () => {
  const draft = [
    'In todays global economy, FMCG firms utilize robust platforms in order to facilitate supply continuity (Pettit et al., 2019).',
    'References: https://doi.org/10.1000/xyz123'
  ].join('\n\n');
  const before = analyzeHumanTouch(draft, { docType: 'dissertation' });
  assert.equal(before.links.badAnchors.length, 0, 'bare DOI reference URLs must not be flagged as bad anchors in dissertation mode');
  const { text: swept, changes } = localHumanizePass(draft, before);
  assert.ok(changes.length >= 4, `expected >= 4 academic local edits, got ${changes.length}`);
  assert.ok(!/In todays global economy/i.test(swept));
  assert.ok(!/\bin order to\b/i.test(swept));
  assert.ok(swept.includes('(Pettit et al., 2019)'));
});

test('createWordBytes builds valid OOXML .docx archives with headings, escaping, tabs, and mode styling', () => {
  const sample = [
    '# Chapter One: Introduction',
    '## 1.1 Background & Context',
    '### Research Scope',
    'Supply chains face <critical> shocks & "volatility" (Adeyemi & Mensah, 2022).\nLine two\twith tab and \'quotes\'.'
  ].join('\n\n');

  const academicBytes = createWordBytes(sample, { docType: 'dissertation' });
  assert.ok(academicBytes instanceof Uint8Array && academicBytes.length > 200);
  // PK zip magic header
  assert.equal(academicBytes[0], 0x50);
  assert.equal(academicBytes[1], 0x4b);

  const files = unzipSync(academicBytes);
  const expectedEntries = [
    '[Content_Types].xml',
    '_rels/.rels',
    'word/_rels/document.xml.rels',
    'word/styles.xml',
    'word/document.xml'
  ];
  for (const name of expectedEntries) {
    assert.ok(files[name], `missing required OOXML entry: ${name}`);
  }

  const docXml = strFromU8(files['word/document.xml']);
  const stylesXml = strFromU8(files['word/styles.xml']);

  assert.match(docXml, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(docXml, /<w:pStyle w:val="Heading2"\/>/);
  assert.match(docXml, /<w:pStyle w:val="Heading3"\/>/);
  assert.match(docXml, /&lt;critical&gt; shocks &amp; &quot;volatility&quot; \(Adeyemi &amp; Mensah, 2022\)/);
  assert.match(docXml, /<w:br\/>/);
  assert.match(docXml, /<w:tab\/>/);
  assert.match(docXml, /&apos;quotes&apos;/);
  assert.match(stylesXml, /Times New Roman/);
  assert.match(stylesXml, /w:line="360"/);

  const articleBytes = createWordBytes('Simple editorial paragraph.', { docType: 'article' });
  const articleStyles = strFromU8(unzipSync(articleBytes)['word/styles.xml']);
  assert.match(articleStyles, /Georgia/);
  assert.match(articleStyles, /w:line="288"/);

  assert.throws(() => createWordBytes('   '), /no text to export/i);
});

const sweep = text => autoSweepSafeTells(text, analyzeHumanTouch(text)).text;

test('power-word swaps match the part of speech they replace', () => {
  assert.equal(
    sweep('Payments settle seamlessly on a seamless network.'),
    'Payments settle smoothly on a smooth network.'
  );
  assert.equal(sweep('Seamlessly built.'), 'Smoothly built.');

  const text = 'It was a game-changing launch.';
  const finding = analyzeHumanTouch(text).findings.find(f => f.ruleId === 'pw-game-changing');
  assert.equal(applyFix(text, finding, finding.replacements[0].value), 'It was a major launch.');
});

test('cutting a hollow opener never removes a line break or joins a heading to the next paragraph', () => {
  assert.equal(
    sweep("# Lending in Today's Fast-Paced World\n\nBanks lost ground in 2024."),
    '# Lending\n\nBanks lost ground in 2024.'
  );
  assert.equal(sweep("# In today's world, lenders win\n\nBanks lost."), '# Lenders win\n\nBanks lost.');

  // A heading that is nothing but the opener is left for a human to rewrite
  const wholeHeading = "# In Today's Fast-Paced World\n\nBanks lost ground.";
  assert.equal(sweep(wholeHeading), wholeHeading);

  for (const text of [
    'We lend in the ever-evolving landscape of finance\n\nBanks lost ground.',
    "In today's world\r\nbanks lost ground.",
    "Shops opened.\nIn today's economy\n\n\nBanks lost ground."
  ]) {
    assert.equal(sweep(text).split('\n').length, text.split('\n').length, JSON.stringify(text));
  }

  // Even a finding whose range covers line breaks keeps them
  const text = 'Lending filler\n\nBanks lost.';
  assert.equal(applyFix(text, { ruleId: 'x', start: 8, end: 16 }, ''), 'Lending\n\nBanks lost.');
});

test('mid-sentence cuts keep one space between words', () => {
  assert.equal(sweep('Rates are very high here.'), 'Rates are high here.');
  assert.equal(sweep('Rates rose (very fast) here.'), 'Rates rose (fast) here.');
});

test('General writer has no house domains and leaves link checks off by default', () => {
  const draft = `${'Shops open early and people come in to buy bread. '.repeat(30)}\n\nRead https://www.africanexponent.com/x or [click here](https://example.com).`;
  const general = analyzeHumanTouch(draft, { docType: 'general' });
  assert.equal(general.docType, 'general');
  assert.deepEqual(general.links.houseDomains, []);
  assert.equal(general.links.internal.length, 0);
  assert.equal(general.links.badAnchors.length, 0);
  assert.equal(general.checklist.length, CHECKLIST_SPEC.length - LINK_CHECKLIST_IDS.length);
  assert.ok(!general.checklist.some(item => LINK_CHECKLIST_IDS.includes(item.id)));

  const prompt = buildHumanTouchPrompt(draft.replace('africanexponent', 'example'), general, { docType: 'general', houseDomains: [] });
  assert.doesNotMatch(prompt, /africanexponent|africarebirth|INTERNAL LINK/);

  const ids = options => analyzeHumanTouch(draft, { docType: 'general', linkChecks: true, ...options }).checklist.map(i => i.id);
  assert.ok(ids().includes('outbound-links'));
  assert.ok(!ids().includes('internal-links'), 'no domains means nothing to check internal links against');
  assert.ok(ids({ houseDomains: ['example.com'] }).includes('internal-links'));
});

test('tricolons are advisory in dissertation mode and still scored in articles', () => {
  const withList = 'The survey covered farmers, traders, and brokers in Lagos (Okafor, 2023).';
  const withoutList = 'The survey covered farmers traders and also brokers in Lagos (Okafor, 2023).';
  const run = (text, docType) => analyzeHumanTouch(text, { docType });

  const flag = run(withList, 'dissertation').findings.find(f => f.ruleId === 'tricolon');
  assert.equal(flag.advisory, true);
  assert.match(flag.advice, /not counted in the score/);
  assert.equal(run(withList, 'dissertation').humanScore, run(withoutList, 'dissertation').humanScore);
  assert.ok(run(withList, 'article').humanScore < run(withoutList, 'article').humanScore);

  const prompt = buildHumanTouchPrompt(withList, run(withList, 'dissertation'), { docType: 'dissertation' });
  assert.doesNotMatch(prompt, /tricolon/i);
});

test('localHumanizePass trims tricolons by default in articles but not in dissertations', () => {
  const text = 'The survey covered farmers, traders, and brokers in Lagos (Okafor, 2023).';
  const run = (docType, options) => localHumanizePass(text, analyzeHumanTouch(text, { docType }), options).text;
  assert.equal(run('dissertation'), text);
  assert.match(run('dissertation', { trimTricolons: true }), /farmers and brokers/);
  assert.match(run('article'), /farmers and brokers/);
});

test('phrasal verb replacements and consonant+y verbs inflect grammatically', () => {
  assert.equal(sweep('Clinics are unlocking new revenue.'), 'Clinics are opening up new revenue.');
  assert.equal(sweep('Clinics unlocked new revenue.'), 'Clinics opened up new revenue.');
  assert.equal(sweep('The portal unlocks new revenue.'), 'The portal opens up new revenue.');

  const navText = 'Teams are navigating tough rules.';
  const nav = analyzeHumanTouch(navText).findings.find(f => f.ruleId === 'pw-navigate');
  assert.equal(applyFix(navText, nav, 'work through'), 'Teams are working through tough rules.');

  const levPast = 'Teams leveraged the grant.';
  const levPastF = analyzeHumanTouch(levPast).findings.find(f => f.ruleId === 'pw-leverage');
  assert.equal(applyFix(levPast, levPastF, 'apply'), 'Teams applied the grant.');

  const levPres = 'The clinic leverages the grant.';
  const levPresF = analyzeHumanTouch(levPres).findings.find(f => f.ruleId === 'pw-leverage');
  assert.equal(applyFix(levPres, levPresF, 'apply'), 'The clinic applies the grant.');
});

test('tricolon detector skips proper nouns, acronyms, and function words, and General writer leaves lists intact by default', () => {
  const realLists = [
    'Reconciliation spanned Twa, Hutu, and Tutsi communities alongside Yoruba, Akan, and Kongo traditions.',
    'Grant partners included Good, DRK, and Rockefeller, serving schools, NGOs, and corporates.',
    'Review indemnity, documentation, and the contract before any test, scan, and any follow-up.'
  ].join('\n\n');

  const art = analyzeHumanTouch(realLists, { docType: 'article' });
  assert.equal(art.findings.filter(f => f.ruleId === 'tricolon').length, 0);

  // Lowercase / sentence-initial AI tricolons are still caught, and General writer keeps them unless opted in
  const aiList = 'Fast, clean, and modern clinics serve patients every day.';
  const genAnalysis = analyzeHumanTouch(aiList, { docType: 'general' });
  assert.equal(genAnalysis.findings.filter(f => f.ruleId === 'tricolon').length, 1);
  assert.equal(localHumanizePass(aiList, genAnalysis).text, aiList);
  assert.match(localHumanizePass(aiList, genAnalysis, { trimTricolons: true }).text, /Fast and modern/);
});

test('protects Title-Cased rating labels ("Very High Priority") and statistical "robust" terms while still catching prose tells', () => {
  const tableAndStats = [
    'Risk Tier: Very High Priority',
    'Survey Scale: Very Likely to return',
    'Models used robust standard errors and robust regression checks.',
    'However, costs are very high and this robust platform needs work.'
  ].join('\n\n');

  const analysis = analyzeHumanTouch(tableAndStats, { docType: 'dissertation' });
  const swept = localHumanizePass(tableAndStats, analysis).text;

  assert.ok(swept.includes('Very High Priority'), 'must preserve Title-Cased priority tier');
  assert.ok(swept.includes('Very Likely to return'), 'must preserve Title-Cased Likert scale');
  assert.ok(swept.includes('robust standard errors'), 'must preserve statistical term');
  assert.ok(swept.includes('robust regression'), 'must preserve statistical term');
  assert.ok(swept.includes('costs are high'), 'must still cut prose "very"');
  assert.ok(swept.includes('reliable platform'), 'must still replace hype "robust"');
});

test('not-just-its symmetry match stops at em-dashes and does not swallow a later tricolon', () => {
  const text = "It's not just software — it's a revolution — and it's fast, clean, and modern.";
  const analysis = analyzeHumanTouch(text, { docType: 'article' });
  const sym = analysis.findings.find(f => f.ruleId === 'not-just-its');
  const tri = analysis.findings.find(f => f.ruleId === 'tricolon');
  assert.ok(sym && sym.matchedText === "It's not just software — it's a revolution");
  assert.ok(tri && tri.matchedText === 'fast, clean, and modern');
});

