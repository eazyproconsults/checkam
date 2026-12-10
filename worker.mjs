import { analyze, benchmark } from './detector.mjs';

let modelPromise;
function loadModel() {
  modelPromise ??= (async () => {
    const { env, pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2');
    env.allowLocalModels = false;
    env.backends.onnx.wasm.numThreads = 1;
    const classify = await pipeline('text-classification', 'onnx-community/tmr-ai-text-detector-ONNX', {
      device: 'wasm',
      dtype: 'q8',
      progress_callback(event) {
        if (event.status === 'progress' && event.file?.endsWith('.onnx')) {
          self.postMessage({ type: 'download', percent: event.progress });
        }
      }
    });
    return {
      tokenize: text => classify.tokenizer.encode(text),
      async predict(text) {
        const results = await classify(text, { top_k: null });
        return results.find(item => item.label.toLowerCase() === 'ai')?.score;
      }
    };
  })().catch(error => {
    modelPromise = undefined;
    throw error;
  });
  return modelPromise;
}

self.onmessage = async ({ data }) => {
  try {
    const model = await loadModel();
    self.postMessage({ type: 'ready' });
    const result = data.mode === 'benchmark'
      ? await benchmark(data.source, model, documents => self.postMessage({ type: 'benchmarkProgress', documents }))
      : await analyze(data.source, model, progress => self.postMessage({ type: 'scanProgress', ...progress }), true);
    self.postMessage({ type: 'result', result });
  } catch (error) {
    self.postMessage({ type: 'error', message: error.message || String(error) });
  }
};
