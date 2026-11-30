// Camera barcode scanning. Uses the browser's own BarcodeDetector where it exists,
// otherwise the bundled ZXing-based copy (iPhone Safari has no built-in detector).
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let detectorPromise = null;

async function createDetector() {
  if ('BarcodeDetector' in globalThis) {
    try {
      const supported = await globalThis.BarcodeDetector.getSupportedFormats();
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.length) return new globalThis.BarcodeDetector({ formats });
    } catch {
      // Fall through to the bundled detector.
    }
  }
  const { BarcodeDetector } = await import('../vendor/barcode-detector.js');
  return new BarcodeDetector({ formats: FORMATS });
}

export function getDetector() {
  detectorPromise ??= createDetector().catch((err) => {
    detectorPromise = null;
    throw err;
  });
  return detectorPromise;
}

export function cameraAvailable() {
  return Boolean(navigator.mediaDevices?.getUserMedia) && globalThis.isSecureContext;
}

// Starts the camera into `video` and calls onCode(barcode) once. Returns a stop function.
export async function startScanner(video, onCode) {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: { ideal: 'environment' } },
    audio: false,
  });
  let stopped = false;
  const stop = () => {
    stopped = true;
    stream.getTracks().forEach((t) => t.stop());
    video.srcObject = null;
  };
  try {
    video.setAttribute('playsinline', '');
    video.muted = true;
    video.srcObject = stream;
    await video.play();
    const detector = await getDetector();
    const tick = async () => {
      if (stopped) return;
      if (video.readyState >= 2) {
        try {
          const codes = await detector.detect(video);
          const code = codes.find((c) => /^\d{6,14}$/.test(c.rawValue));
          if (code && !stopped) {
            stop();
            onCode(code.rawValue);
            return;
          }
        } catch {
          // A frame that can't be read is normal; keep trying.
        }
      }
      setTimeout(tick, 200);
    };
    tick();
  } catch (err) {
    stop();
    throw err;
  }
  return stop;
}
