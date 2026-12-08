import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera, CameraOff, CheckCircle2, ScanBarcode, Upload, X } from 'lucide-react';

const SUPPORTED_FORMATS = [
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'ean_13',
  'ean_8',
  'itf',
  'upc_a',
  'upc_e',
  'qr_code',
  'data_matrix',
  'aztec',
  'pdf417',
];

export function normalizeScannedProductId(raw = '') {
  return String(raw ?? '')
    .replace(/\s+/g, '')
    .toUpperCase();
}

function playScanBeep(success = true) {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = success ? 1046 : 330;
    gain.gain.value = 0.06;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (success ? 0.09 : 0.18));
    setTimeout(() => ctx.close().catch(() => {}), 260);
  } catch {
    // Ignore audio context restriction errors
  }
}

export default function BarcodeScannerModal({
  open,
  title = 'Scan Product ID Barcode',
  targetLabel = '',
  continuous = false,
  onClose,
  onDetected,
}) {
  const [scanMode, setScanMode] = useState('usb'); // 'usb' | 'camera'
  const [manualValue, setManualValue] = useState('');
  const [cameras, setCameras] = useState([]);
  const [selectedCameraId, setSelectedCameraId] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [feedback, setFeedback] = useState(null); // { type: 'ok' | 'err', text: string }

  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const detectTimerRef = useRef(null);
  const lastScanRef = useRef({ code: '', at: 0 });
  const manualInputRef = useRef(null);
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;

  const hasCameraApi =
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  const hasBarcodeDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;

  function stopCamera() {
    if (detectTimerRef.current) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }

  useEffect(() => {
    if (!open) {
      stopCamera();
      setManualValue('');
      setFeedback(null);
      setCameraError('');
      lastScanRef.current = { code: '', at: 0 };
      return undefined;
    }

    const timer = window.setTimeout(() => {
      if (scanMode === 'usb') {
        manualInputRef.current?.focus({ preventScroll: true });
      }
    }, 60);

    return () => {
      window.clearTimeout(timer);
    };
  }, [open, scanMode]);

  useEffect(() => () => stopCamera(), []);

  async function submitCode(rawCode, source = 'scanner') {
    const normalized = normalizeScannedProductId(rawCode);
    if (!normalized) return;

    // Prevent rapid duplicate frame triggers from live camera on the same barcode
    const now = Date.now();
    if (
      source === 'camera' &&
      lastScanRef.current.code === normalized &&
      now - lastScanRef.current.at < 1500
    ) {
      return;
    }
    lastScanRef.current = { code: normalized, at: now };

    const outcome = await Promise.resolve(onDetectedRef.current?.(normalized));
    if (outcome && outcome.ok === false) {
      playScanBeep(false);
      setFeedback({ type: 'err', text: outcome.message || `Rejected "${normalized}".` });
      if (source === 'usb') {
        setManualValue('');
        manualInputRef.current?.focus({ preventScroll: true });
      }
      return;
    }

    playScanBeep(true);
    setFeedback({
      type: 'ok',
      text: outcome?.message || `Captured Product ID: ${normalized}`,
    });
    setManualValue('');

    if (!continuous || outcome?.done) {
      stopCamera();
      window.setTimeout(() => {
        onClose?.();
      }, 140);
    } else {
      window.setTimeout(() => {
        manualInputRef.current?.focus({ preventScroll: true });
      }, 40);
    }
  }

  async function startCamera(preferredDeviceId = selectedCameraId) {
    setCameraError('');
    if (!hasCameraApi) {
      setCameraError(
        'Camera access is unavailable in this browser/context (requires HTTPS or localhost).'
      );
      return;
    }
    if (!hasBarcodeDetector) {
      setCameraError(
        'Live camera barcode decoding requires Chrome / Edge BarcodeDetector. Use Handheld Scanner or Image Upload.'
      );
      return;
    }

    stopCamera();
    try {
      const constraints = {
        audio: false,
        video: preferredDeviceId
          ? { deviceId: { exact: preferredDeviceId } }
          : { facingMode: { ideal: 'environment' } },
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      if (navigator.mediaDevices.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const videoDevs = devs.filter((d) => d.kind === 'videoinput');
        setCameras(videoDevs);
        if (!preferredDeviceId && videoDevs[0]?.deviceId) {
          setSelectedCameraId(videoDevs[0].deviceId);
        }
      }

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);

      let detector;
      try {
        detector = new window.BarcodeDetector({ formats: SUPPORTED_FORMATS });
      } catch {
        detector = new window.BarcodeDetector();
      }

      detectTimerRef.current = window.setInterval(async () => {
        const videoEl = videoRef.current;
        if (!videoEl || videoEl.readyState < 2) return;
        try {
          const codes = await detector.detect(videoEl);
          const match = Array.isArray(codes)
            ? codes.find((c) => String(c?.rawValue || '').trim())
            : null;
          if (match?.rawValue) {
            await submitCode(match.rawValue, 'camera');
          }
        } catch {
          // ignore transient frame read errors
        }
      }, 180);
    } catch (err) {
      stopCamera();
      setCameraError(
        err?.message || 'Unable to start camera. Check camera permissions and try again.'
      );
    }
  }

  async function handleImageFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCameraError('');
    if (!hasBarcodeDetector) {
      setCameraError(
        'Barcode image decoding requires Chrome / Edge BarcodeDetector support.'
      );
      return;
    }
    try {
      const bitmap = await createImageBitmap(file);
      let detector;
      try {
        detector = new window.BarcodeDetector({ formats: SUPPORTED_FORMATS });
      } catch {
        detector = new window.BarcodeDetector();
      }
      const codes = await detector.detect(bitmap);
      bitmap.close?.();
      const match = Array.isArray(codes)
        ? codes.find((c) => String(c?.rawValue || '').trim())
        : null;
      if (!match?.rawValue) {
        setFeedback({ type: 'err', text: 'No readable barcode or QR code found in image.' });
        return;
      }
      await submitCode(match.rawValue, 'image');
    } catch (err) {
      setFeedback({ type: 'err', text: err?.message || 'Failed to read barcode image.' });
    }
  }

  if (!open) return null;

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          stopCamera();
          onClose?.();
        }
      }}
    >
      <div className="modal-card" style={{ maxWidth: 540, width: '94vw' }}>
        <div className="modal-header">
          <div>
            <div className="ncr-card-refs" style={{ marginBottom: 6 }}>
              <span className="tm-iir-badge">
                <ScanBarcode size={12} style={{ marginRight: 4, verticalAlign: 'text-bottom' }} />
                Barcode Reader
              </span>
              {continuous && <span className="iir-balance-pill is-valid">Continuous Mode</span>}
            </div>
            <h3>{title}</h3>
            {targetLabel && (
              <p className="panel-subtitle" style={{ marginTop: 2 }}>
                Target: <strong>{targetLabel}</strong>
              </p>
            )}
          </div>
          <button
            type="button"
            className="modal-close-icon-btn"
            aria-label="Close barcode reader"
            onClick={() => {
              stopCamera();
              onClose?.();
            }}
          >
            <X size={16} strokeWidth={2} />
          </button>
        </div>

        <div style={{ padding: '16px 20px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="tm-assign-mode-tabs" role="tablist" aria-label="Scanner input mode">
            <button
              type="button"
              role="tab"
              aria-selected={scanMode === 'usb'}
              className={`tm-assign-mode-btn ${scanMode === 'usb' ? 'is-active' : ''}`}
              onClick={() => {
                stopCamera();
                setScanMode('usb');
              }}
            >
              <ScanBarcode size={13} strokeWidth={1.9} />
              <span>Handheld / USB Scanner</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scanMode === 'camera'}
              className={`tm-assign-mode-btn ${scanMode === 'camera' ? 'is-active' : ''}`}
              onClick={() => {
                setScanMode('camera');
                startCamera();
              }}
            >
              <Camera size={13} strokeWidth={1.9} />
              <span>Camera Reader</span>
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={feedback.type === 'err' ? 'auth-error' : 'notice-info'}
              style={{ margin: 0 }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                {feedback.type === 'ok' && <CheckCircle2 size={14} />}
                <span>{feedback.text}</span>
              </span>
            </div>
          )}

          {scanMode === 'usb' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitCode(manualValue, 'usb');
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <div className="iir-cell-field">
                <label htmlFor="barcode-scanner-manual-input">
                  Scan with USB / Bluetooth Barcode Reader (or type ID)
                </label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input
                    ref={manualInputRef}
                    id="barcode-scanner-manual-input"
                    type="text"
                    autoComplete="off"
                    placeholder="Focus here and scan barcode (auto-CAPS, no spaces)..."
                    style={{ textTransform: 'uppercase', flex: 1 }}
                    value={manualValue}
                    onChange={(e) =>
                      setManualValue(normalizeScannedProductId(e.target.value))
                    }
                    onKeyDown={(e) => {
                      if (e.key === ' ') e.preventDefault();
                    }}
                  />
                  <button
                    id="barcode-scanner-apply-btn"
                    type="submit"
                    className="btn btn-primary"
                    disabled={!manualValue}
                  >
                    Apply
                  </button>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  paddingTop: 4,
                }}
              >
                <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Hardware barcode scanners automatically trigger Enter on each scan.
                </span>
                <label
                  htmlFor="barcode-image-upload"
                  className="btn btn-ghost tm-btn-icon"
                  style={{ cursor: 'pointer', flexShrink: 0 }}
                >
                  <Upload size={13} />
                  <span>Scan Image</span>
                  <input
                    id="barcode-image-upload"
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleImageFile}
                  />
                </label>
              </div>
            </form>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {cameraError && (
                <div className="auth-error" role="alert" style={{ margin: 0 }}>
                  {cameraError}
                </div>
              )}

              <div
                style={{
                  position: 'relative',
                  width: '100%',
                  height: 260,
                  background: '#0f172a',
                  borderRadius: 10,
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                {cameraActive ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: '20% 14%',
                      border: '2px solid #22c55e',
                      borderRadius: 8,
                      boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.35)',
                      pointerEvents: 'none',
                    }}
                  />
                ) : (
                  <span style={{ position: 'absolute', color: '#cbd5e1', fontSize: '0.85rem' }}>
                    {cameraError ? 'Camera offline' : 'Starting camera...'}
                  </span>
                )}
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                {cameras.length > 1 ? (
                  <select
                    aria-label="Select camera"
                    value={selectedCameraId}
                    onChange={(e) => {
                      setSelectedCameraId(e.target.value);
                      startCamera(e.target.value);
                    }}
                    style={{ height: 34, fontSize: '0.82rem' }}
                  >
                    {cameras.map((cam, idx) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                    Align the barcode inside the green frame.
                  </span>
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  {cameraActive ? (
                    <button
                      type="button"
                      className="btn btn-ghost tm-btn-icon"
                      onClick={stopCamera}
                    >
                      <CameraOff size={14} />
                      <span>Stop</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary tm-btn-icon"
                      onClick={() => startCamera(selectedCameraId)}
                    >
                      <Camera size={14} />
                      <span>Start Camera</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
