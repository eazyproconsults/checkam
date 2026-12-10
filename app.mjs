import { createReport, findings, percent } from './report.mjs';

const element = id => document.getElementById(id);
const writing = element('writing');
const upload = element('document');
const dataset = element('dataset');
const run = element('run');
const cancel = element('cancel');
const status = element('status');
const report = element('report');
const progress = element('progress');
let mode = 'scan';
let worker;

const format = new Intl.NumberFormat();
const add = (parent, tag, value, className) => {
  const node = document.createElement(tag);
  node.textContent = value;
  if (className) node.className = className;
  parent.append(node);
  return node;
};

function updateInput() {
  const file = upload.files[0];
  element('count').textContent = `${format.format(writing.value.length)} characters`;
  writing.disabled = Boolean(file);
  element('selected').hidden = !file;
  element('selected').textContent = file ? `${file.name} · ${format.format(file.size)} bytes` : '';
  element('dataset-name').hidden = !dataset.files.length;
  element('dataset-name').textContent = dataset.files[0]?.name ?? '';
}
writing.addEventListener('input', updateInput);
upload.addEventListener('change', updateInput);
dataset.addEventListener('change', updateInput);
element('clear').onclick = () => {
  writing.value = '';
  upload.value = '';
  updateInput();
  writing.focus();
};

function setBusy(busy) {
  run.disabled = busy;
  element('scan-tab').disabled = busy;
  element('bench-tab').disabled = busy;
  element('clear').disabled = busy;
  writing.readOnly = busy;
  upload.disabled = busy;
  dataset.disabled = busy;
  cancel.hidden = !busy;
  progress.hidden = !busy;
}
function select(next) {
  mode = next;
  const bench = mode === 'benchmark';
  element('scan-tab').setAttribute('aria-pressed', String(!bench));
  element('bench-tab').setAttribute('aria-pressed', String(bench));
  element('scan-panel').hidden = bench;
  element('benchmark-panel').hidden = !bench;
  element('headline').replaceChildren(document.createTextNode(bench ? 'Benchmark Checkam' : 'AI writing checker'));
  add(element('headline'), 'span', '.');
  element('subhead').textContent = bench ? 'Measure false positives, false negatives and uncertain results against known labels.' : 'Check a passage or a long document for AI-writing signals. Your text stays in your browser.';
  run.textContent = bench ? 'Run benchmark' : 'Check writing';
  element('input-hint').textContent = bench ? 'The first run downloads the model. All test documents stay in this browser.' : 'Use at least 100 words for a document-level signal. The first scan downloads the model.';
  status.textContent = 'Your results will appear here.';
  report.replaceChildren();
}
element('scan-tab').onclick = () => select('scan');
element('bench-tab').onclick = () => select('benchmark');

function metric(label, value) {
  const row = add(report, 'div', '', 'metric');
  add(row, 'span', label);
  add(row, 'strong', value);
}
function showScan(result, source, filename) {
  add(report, 'div', findings[result.label], 'finding');
  if (result.short) add(report, 'p', 'At least 100 words are needed for a document-level signal.');
  else metric('Average model score', percent(result.score));
  metric('Passages analyzed', format.format(result.count));
  metric('Characters processed', format.format(result.chars));
  if (!result.short && result.strongest.length) {
    const details = add(report, 'details', '');
    add(details, 'summary', 'Highest-scoring passages');
    const list = add(details, 'ol', '');
    for (const item of result.strongest) add(list, 'li', `Passage ${item.number} · ${percent(item.score)} · ${item.excerpt}`);
  }
  const download = add(report, 'button', 'Download report', 'primary download-report');
  download.type = 'button';
  download.onclick = async () => {
    download.disabled = true;
    try {
      const blob = await createReport(source, result, filename);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'checkam-report.html';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (download.isConnected) status.textContent = 'Could not create the report. Try downloading it again.';
    } finally {
      download.disabled = false;
    }
  };
}
function showBenchmark(result) {
  const { human, ai, falsePositive, falseNegative, humanUncertain, aiUncertain } = result;
  const strictHuman = (falsePositive + humanUncertain) / human;
  const strictAi = (falseNegative + aiUncertain) / ai;
  add(report, 'div', strictHuman < 0.1 && strictAi < 0.1 ? 'Target met on this set' : 'Target missed on this set', 'finding');
  metric('False positives', `${percent(falsePositive / human)} (${falsePositive}/${human})`);
  metric('False negatives', `${percent(falseNegative / ai)} (${falseNegative}/${ai})`);
  metric('Uncertain human documents', `${humanUncertain}/${human}`);
  metric('Uncertain AI documents', `${aiUncertain}/${ai}`);
  metric('Decisive results', percent(1 - (humanUncertain + aiUncertain) / (human + ai)));
  metric('Human errors including uncertain', percent(strictHuman));
  metric('AI errors including uncertain', percent(strictAi));
  add(report, 'p', 'The target check counts uncertain results against both classes. Performance applies to this test set.');
}
function fail(message) {
  status.textContent = message;
  setBusy(false);
}
cancel.onclick = () => {
  worker?.terminate();
  worker = undefined;
  fail('Analysis cancelled.');
};
run.onclick = async () => {
  let source = mode === 'benchmark' ? dataset.files[0] : upload.files[0] ?? writing.value;
  const filename = source instanceof File ? source.name : 'Pasted text';
  report.replaceChildren();
  if (!source || (typeof source === 'string' ? !source.trim() : source.size === 0)) {
    fail(mode === 'benchmark' ? 'Choose a non-empty JSON Lines file.' : 'Paste English prose or upload a non-empty .txt or .docx file.');
    return;
  }
  setBusy(true);
  progress.removeAttribute('value');
  try {
    if (mode === 'scan' && source instanceof File && !/\.txt$/i.test(source.name)) {
      if (!/\.docx$/i.test(source.name)) throw new Error('Choose a .txt or .docx file. For an older .doc file, save a copy as .docx in Word.');
      status.textContent = 'Reading the Word document…';
      cancel.hidden = true;
      const { readWord } = await import('./word.mjs');
      source = await readWord(source);
      cancel.hidden = false;
    }
    worker ??= new Worker('./worker.mjs', { type: 'module' });
    status.textContent = 'Preparing the detector…';
    worker.onerror = event => {
      worker.terminate();
      worker = undefined;
      fail(event.message || 'The browser could not start the detector.');
    };
    worker.onmessage = ({ data }) => {
      switch (data.type) {
        case 'download':
          if (Number.isFinite(data.percent)) {
            progress.max = 100;
            progress.value = data.percent;
            status.textContent = `Downloading detector · ${Math.round(data.percent)}%`;
          }
          break;
        case 'ready':
          progress.removeAttribute('value');
          status.textContent = 'Analyzing locally…';
          break;
        case 'scanProgress':
          status.textContent = `Analyzing locally · ${format.format(data.count)} passages processed`;
          break;
        case 'benchmarkProgress':
          status.textContent = `Testing locally · ${format.format(data.documents)} documents scored`;
          break;
        case 'result':
          status.textContent = mode === 'benchmark' ? 'Benchmark complete' : 'Scan complete';
          if (mode === 'benchmark') showBenchmark(data.result);
          else showScan(data.result, source, filename);
          setBusy(false);
          break;
        case 'error':
          fail(data.message);
          break;
      }
    };
    worker.postMessage({ mode, source });
  } catch (error) {
    fail(error.message);
  }
};

