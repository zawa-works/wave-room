'use strict';

self.createHandDetector = (() => {
  const workerThread = typeof importScripts === 'function';
  const assetFolder = workerThread ? '' : 'HandVision/';
  const version = workerThread ? '?v=2' : '';
  let handAssets;

  async function loadScript(name) {
    if (workerThread) {
      importScripts(name);
      return;
    }
    const path = assetFolder + name;
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL(path, document.baseURI);
      script.onload = () => { script.remove(); resolve(); };
      script.onerror = () => { script.remove(); reject(new Error('Could not load ' + path)); };
      document.head.append(script);
    });
  }

  function readPackedAsset(key, type) {
    const chunks = self[key];
    delete self[key];
    const decoded = chunks.map((chunk) => {
      const binary = atob(chunk);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return bytes;
    });
    return new Blob(decoded, { type });
  }

  async function prepareHandAssets() {
    if (!self.HandVision) await loadScript('Vision.js' + version);
    const { HandLandmarker, FilesetResolver } = self.HandVision;
    const simd = await FilesetResolver.isSimdSupported();
    await Promise.all([
      loadScript('Model.js' + version),
      loadScript((simd ? 'Wasm.js' : 'WasmBasic.js') + version)
    ]);
    return {
      HandLandmarker,
      runtime: simd ? 'Runtime.js' : 'RuntimeBasic.js',
      wasm: readPackedAsset('handVisionWasm', 'application/wasm'),
      model: new Uint8Array(await readPackedAsset('handVisionModel', 'application/octet-stream').arrayBuffer())
    };
  }

  return async function openDetector() {
    handAssets ??= prepareHandAssets().catch((error) => {
      handAssets = undefined;
      throw error;
    });
    const { HandLandmarker, runtime, wasm, model } = await handAssets;
    // Load the classic script locally. A blob supplies the WASM when opened via file://.
    await loadScript(runtime);
    const wasmBinaryPath = URL.createObjectURL(wasm);
    try {
      return await HandLandmarker.createFromOptions({ wasmBinaryPath }, {
        baseOptions: { delegate: 'CPU', modelAssetBuffer: model },
        runningMode: 'VIDEO',
        numHands: 1
      });
    } finally {
      URL.revokeObjectURL(wasmBinaryPath);
    }
  };
})();
