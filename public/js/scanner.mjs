// Camera barcode reader (zxing, loaded only when the scan screen opens).
let loading = null;
function loadLib() {
  if (window.ZXingBrowser) return Promise.resolve(window.ZXingBrowser);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/zxing-browser.min.js';
      s.onload = () => resolve(window.ZXingBrowser);
      s.onerror = () => { loading = null; reject(new Error('leitor não carregou')); };
      document.head.append(s);
    });
  }
  return loading;
}

// Starts reading into `video`; calls onCode(text) for each new code. Returns a stop() function.
export async function startScanner(video, onCode) {
  const Z = await loadLib();
  const hints = new Map();
  if (Z.DecodeHintType && Z.BarcodeFormat) {
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'].map((f) => Z.BarcodeFormat[f]));
  }
  const reader = new Z.BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 100 });
  let last = '';
  const controls = await reader.decodeFromConstraints(
    { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
    video,
    (result) => {
      if (!result) return;
      const text = result.getText();
      if (text === last) return; // same code still in view
      last = text;
      setTimeout(() => { if (last === text) last = ''; }, 2500);
      onCode(text);
    },
  );
  return () => controls.stop();
}

export function cameraErrorMessage(err) {
  if (err && (err.name === 'NotAllowedError' || err.name === 'SecurityError')) {
    return 'Sem acesso à câmara. Em Definições › Safari › Câmara, permite o acesso. Podes escrever o código à mão.';
  }
  if (err && err.name === 'NotFoundError') return 'Não há câmara disponível. Escreve o código à mão.';
  return 'Não foi possível abrir a câmara. Escreve o código à mão.';
}

// The barcode in a still photo (a shelf label), read on the phone. → the code text, or null.
export async function decodeImage(blob) {
  const Z = await loadLib();
  const hints = new Map();
  if (Z.DecodeHintType && Z.BarcodeFormat) {
    hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, ['EAN_13', 'EAN_8', 'UPC_A', 'UPC_E'].map((f) => Z.BarcodeFormat[f]));
    if (Z.DecodeHintType.TRY_HARDER) hints.set(Z.DecodeHintType.TRY_HARDER, true);
  }
  const reader = new Z.BrowserMultiFormatReader(hints);
  const url = URL.createObjectURL(blob);
  try { return (await reader.decodeFromImageUrl(url)).getText(); } catch { return null; } finally { URL.revokeObjectURL(url); }
}
