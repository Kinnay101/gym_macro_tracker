// Barcode-Scanner mit der Kamera.
// Nutzt den eingebauten BarcodeDetector des Browsers (Android/Chrome), sonst zxing-wasm aus vendor/ (z. B. iPhone).
// Die Kamera funktioniert nur über https oder localhost.
import { t } from './i18n.js';
import { esc, icon, I } from './util.js';
import { validBarcode } from './foods.js';

let zxing = null;
async function zxingReader() {
  if (zxing) return zxing;
  const mod = await import('../vendor/zxing/reader/index.js');
  const wasmUrl = new URL('../vendor/zxing/zxing_reader.wasm', import.meta.url).href;
  await mod.prepareZXingModule({
    overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
    fireImmediately: true,
  });
  zxing = mod;
  return mod;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('ean_13')) return null;
    return new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'].filter((f) => formats.includes(f)) });
  } catch {
    return null;
  }
}

/** Barcode aus einem Bild/Canvas lesen (für Scanner und Tests). */
export async function decodeImageData(imageData) {
  const z = await zxingReader();
  const res = await z.readBarcodesFromImageData(imageData, { formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE'], tryHarder: true, maxNumberOfSymbols: 1 });
  return res.find((r) => r.isValid && r.text)?.text || null;
}

/**
 * Kamera-Steuerung (Feedback Janis, Galaxy S24+: Scanner stellt teils nicht scharf).
 * - Schärfe: Manche Android-Kameras/WebViews starten mit festem Fokus → Dauer-Autofokus, wenn die Kamera es kann.
 *   Antippen des Bilds stellt an dieser Stelle scharf (danach wieder Dauer-Fokus).
 * - Linse: Handys mit mehreren Kameras hinten (Haupt, Ultraweitwinkel ohne Autofokus, Tele erst ab ~50 cm scharf) geben
 *   bei „Rückkamera“ nicht immer die Hauptkamera. Android: Hauptkamera = „camera2 0“ bevorzugen. Knopf „Linse“ wechselt
 *   reihum; die gewählte Linse merkt sich dieses Gerät.
 * - Licht: Taschenlampe, wenn die Kamera sie anbietet.
 * iPhone/Safari kennt Fokus/Licht-Einstellungen nicht – dort fokussiert die Kamera selbst; die Knöpfe fehlen dann.
 */
const CAM_KEY = 'gmt-scan-cam';
const camNo = (label) => { const m = /camera2 (\d+)/.exec(label || ''); return m ? Number(m[1]) : 99; };
const savedCam = () => { try { return localStorage.getItem(CAM_KEY); } catch { return null; } };
const saveCam = (id) => { try { localStorage.setItem(CAM_KEY, id); } catch { /* egal */ } };
const camConstraints = (deviceId) => ({
  // Full HD: mehr Bildpunkte für den Barcode, wenn man das Handy weiter weg hält (nah stellen viele Kameras nicht scharf)
  video: { ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'environment' } }), width: { ideal: 1920 }, height: { ideal: 1080 } },
  audio: false,
});
/** Kameras auf der Rückseite (Beschriftung erst nach der Erlaubnis lesbar), Android nach Nummer sortiert. */
async function backCameras() {
  try {
    const all = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId);
    return all.filter((d) => /back|rear|environment|rück/i.test(d.label)).sort((a, b) => camNo(a.label) - camNo(b.label));
  } catch {
    return [];
  }
}

function cameraControl(root, video) {
  let track = null;
  let caps = {};
  let back = null;
  let torch = false;
  const modes = () => caps.focusMode || [];
  const continuous = () => { if (modes().includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {}); };
  const torchBtn = root.querySelector('[data-scan="torch"]');
  const showTorch = () => { torchBtn.hidden = !caps.torch; torchBtn.setAttribute('aria-pressed', String(torch)); };
  torchBtn.onclick = () => {
    torch = !torch;
    track?.applyConstraints({ advanced: [{ torch }] }).catch(() => { torch = false; });
    showTorch();
  };
  root.addEventListener('click', (e) => {
    if (!track || e.target.closest('button, form, input')) return;
    const poi = 'pointsOfInterest' in caps;
    if (!modes().includes('single-shot') && !poi) return;
    const r = video.getBoundingClientRect();
    const p = { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
    track.applyConstraints({ advanced: [{ ...(modes().includes('single-shot') ? { focusMode: 'single-shot' } : {}), ...(poi ? { pointsOfInterest: [p] } : {}) }] }).catch(() => {});
    clearTimeout(back);
    back = setTimeout(continuous, 2500);
  });
  return {
    set(tr) {
      track = tr;
      caps = tr?.getCapabilities?.() || {};
      torch = false;
      continuous();
      showTorch();
    },
  };
}

/**
 * Öffnet den Scanner als Vollbild. onCode(code) wird mit dem erkannten Barcode aufgerufen.
 * Unten gibt es immer ein Feld zum Eintippen (falls keine Kamera oder Barcode schlecht lesbar).
 */
export function openScanner(onCode) {
  const root = document.createElement('div');
  root.className = 'scanner';
  root.innerHTML = `
    <video playsinline muted poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>
    <div class="scan-frame" aria-hidden="true"></div>
    <div class="scan-top"><span class="grow">${esc(t('scan.title'))}</span>
      <button class="btn sm scan-lens" data-scan="lens" hidden></button>
      <button class="icon-btn" data-scan="torch" hidden aria-pressed="false" aria-label="${esc(t('scan.torch'))}">${icon('<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>')}</button>
      <button class="icon-btn" data-scan="close" aria-label="${esc(t('common.close'))}">${icon(I.x)}</button></div>
    <div class="scan-bottom">
      <div class="scan-msg small" role="status">${esc(t('scan.starting'))}</div>
      <form class="row" data-scan="form"><input class="input grow" inputmode="numeric" pattern="[0-9]*" placeholder="${esc(t('scan.manualPh'))}" aria-label="${esc(t('scan.manualPh'))}"><button class="btn primary">${esc(t('common.ok'))}</button></form>
    </div>`;
  document.body.append(root);
  const video = root.querySelector('video');
  // Android-WebView zeigt ohne Bild einen grossen grauen „Play“-Kreis (AA5) → leeres Vorschaubild, Video erst zeigen, wenn es läuft
  video.addEventListener('playing', () => video.classList.add('on'));
  const msg = root.querySelector('.scan-msg');
  let stream = null;
  let stopped = false;
  let timer = null;

  const close = () => {
    stopped = true;
    clearTimeout(timer);
    stream?.getTracks().forEach((tr) => tr.stop());
    root.remove();
    document.removeEventListener('keydown', onKey);
  };
  const done = (code) => { close(); onCode(code); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  root.querySelector('[data-scan="close"]').onclick = close;
  root.querySelector('[data-scan="form"]').onsubmit = (e) => {
    e.preventDefault();
    const code = e.target.querySelector('input').value.replace(/\D/g, '');
    if (!validBarcode(code)) { msg.textContent = t('scan.invalid'); return; }
    done(code);
  };

  (async () => {
    if (!navigator.mediaDevices?.getUserMedia) { msg.textContent = t('scan.noCamera'); return; }
    const saved = savedCam();
    try {
      stream = await navigator.mediaDevices.getUserMedia(camConstraints(saved)).catch((e) => {
        if (saved && e.name !== 'NotAllowedError') return navigator.mediaDevices.getUserMedia(camConstraints(null)); // gemerkte Linse gibt es nicht mehr
        throw e;
      });
    } catch (e) {
      msg.textContent = e.name === 'NotAllowedError' ? t('scan.denied') : t('scan.noCamera');
      return;
    }
    if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
    const cam = cameraControl(root, video);
    const curId = () => stream?.getVideoTracks()[0]?.getSettings?.().deviceId || null;
    const show = async () => {
      cam.set(stream.getVideoTracks()[0]);
      video.srcObject = stream;
      await video.play().catch(() => {});
    };
    await show();
    // Linse wechseln: alte Kamera zuerst freigeben (viele Handys können nur eine gleichzeitig öffnen)
    let switching = false;
    const switchTo = async (id) => {
      if (switching || stopped) return;
      switching = true;
      const old = stream;
      try {
        old.getTracks().forEach((tr) => tr.stop());
        stream = await navigator.mediaDevices.getUserMedia(camConstraints(id));
        if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        await show();
      } catch (e) {
        console.warn('Kamera wechseln', e);
        stream = await navigator.mediaDevices.getUserMedia(camConstraints(null)).catch(() => null);
        if (stream) await show();
      } finally {
        switching = false;
        lensLabel();
      }
    };
    const cams = await backCameras();
    const lensBtn = root.querySelector('[data-scan="lens"]');
    const lensLabel = () => {
      const i = cams.findIndex((c) => c.deviceId === curId());
      lensBtn.textContent = t('scan.lens', { i: i >= 0 ? i + 1 : 1, n: cams.length });
    };
    if (cams.length > 1) {
      lensBtn.hidden = false;
      lensLabel();
      lensBtn.onclick = () => {
        const i = cams.findIndex((c) => c.deviceId === curId());
        const next = cams[(i + 1) % cams.length];
        saveCam(next.deviceId);
        switchTo(next.deviceId);
      };
      // Noch nichts gewählt: auf Android die Hauptkamera („camera2 0“) nehmen, falls „Rückkamera“ eine andere gab
      const main = cams.find((c) => camNo(c.label) === 0);
      if (!saved && main && main.deviceId !== curId()) await switchTo(main.deviceId);
    }
    const native = await nativeDetector();
    if (!native) {
      msg.textContent = t('scan.loading');
      try { await zxingReader(); } catch (e) { console.warn(e); msg.textContent = t('scan.libError'); return; }
    }
    if (stopped) return;
    msg.textContent = t('scan.hint');
    const canvas = document.createElement('canvas');
    const ctx2d = canvas.getContext('2d', { willReadFrequently: true });
    let last = null;
    const tick = async () => {
      if (stopped) return;
      try {
        if (video.readyState >= 2) {
          let code = null;
          if (native) {
            const found = await native.detect(video);
            code = found[0]?.rawValue || null;
          } else {
            // Mittleren Ausschnitt auswerten (schneller, Barcode liegt meist im Rahmen)
            const vw = video.videoWidth; const vh = video.videoHeight;
            const w = Math.round(vw * 0.8); const h = Math.round(vh * 0.5);
            canvas.width = w; canvas.height = h;
            ctx2d.drawImage(video, (vw - w) / 2, (vh - h) / 2, w, h, 0, 0, w, h);
            code = await decodeImageData(ctx2d.getImageData(0, 0, w, h));
          }
          // Zweimal gleich gelesen = sicher (verhindert Fehllesungen)
          if (code && validBarcode(code)) {
            if (code === last) { navigator.vibrate?.(60); done(code); return; }
            last = code;
          }
        }
      } catch (e) {
        console.warn('Scan-Fehler', e);
      }
      timer = setTimeout(tick, native ? 120 : 200);
    };
    tick();
  })();

  return close;
}
