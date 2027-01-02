import { useEffect } from 'react';
import {
  CheckCircle2,
  Download,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { applyPwaUpdate, checkForPwaUpdate, promptPwaInstall } from '../utils/pwaManager.js';
import { notifyToast } from '../utils/toastBus.js';

export default function PwaInstallModal({ pwa, onClose }) {
  useEffect(() => {
    function handleKeyDown(e) {
      if (e.key === 'Escape') onClose?.();
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  async function handleInstallClick() {
    const res = await promptPwaInstall();
    if (res.status === 'accepted') {
      notifyToast({
        type: 'success',
        title: 'IKIN QMS Installed',
        message: 'You can now launch IKIN QMS directly in its standalone window.',
      });
      onClose?.();
    } else if (res.status === 'dismissed') {
      notifyToast({
        type: 'info',
        title: 'Install Cancelled',
        message: 'You can install IKIN QMS anytime from My Account or your browser menu.',
      });
    }
  }

  async function handleCheckUpdates() {
    const found = await checkForPwaUpdate();
    if (!found && !pwa.needRefresh) {
      notifyToast({
        type: 'info',
        title: 'Up to Date',
        message: `Running IKIN QMS v${pwa.appVersion} (${pwa.appCommit}).`,
      });
    }
  }

  const browserLabel =
    pwa.browser === 'edge'
      ? 'Microsoft Edge'
      : pwa.browser === 'chrome'
        ? 'Google Chrome'
        : pwa.browser === 'samsung'
          ? 'Samsung Internet'
          : 'your browser';

  return (
    <div
      className="modal-backdrop pwa-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div className="modal pwa-modal">
        <div className="modal-header">
          <div>
            <h3 id="pwa-modal-title">Install &amp; App Info · IKIN QMS</h3>
            <p className="panel-subtitle" style={{ marginTop: 2 }}>
              Run IKIN QMS as a standalone app on Android and Windows with live sync &amp; safe
              offline notices.
            </p>
          </div>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="pwa-modal-body">
          {/* Status Summary Strip */}
          <div className="pwa-status-strip">
            <div className="pwa-status-chip">
              <ShieldCheck size={15} aria-hidden="true" />
              <span>
                {pwa.isStandalone
                  ? 'Running as Installed App (Standalone)'
                  : 'Running in Browser Window'}
              </span>
            </div>
            <div className="pwa-status-chip">
              <span>{`Version v${pwa.appVersion} (${pwa.appCommit})`}</span>
            </div>
            {!pwa.isOnline && (
              <div className="pwa-status-chip is-offline">
                <WifiOff size={14} aria-hidden="true" />
                <span>Offline</span>
              </div>
            )}
          </div>

          {/* Native One-Click Prompt (Only when supported & available) */}
          {!pwa.isStandalone && pwa.canPromptInstall && (
            <div className="pwa-action-box is-installable">
              <div>
                <strong>Ready for one-click installation</strong>
                <p>
                  Install IKIN QMS on this device via {browserLabel} for instant app launcher
                  access without browser toolbars.
                </p>
              </div>
              <button type="button" className="btn btn-primary" onClick={handleInstallClick}>
                <Download size={15} aria-hidden="true" />
                <span>Install IKIN QMS</span>
              </button>
            </div>
          )}

          {!pwa.isStandalone && !pwa.canPromptInstall && (
            <div className="pwa-action-box">
              <div>
                <strong>Install from {browserLabel} menu or address bar</strong>
                <p>
                  When a one-click banner is not active (for example in the address bar app icon,
                  after a dismissed prompt, or on non-Chromium browsers), follow the 2-step guide
                  below for your device.
                </p>
              </div>
            </div>
          )}

          {pwa.isStandalone && (
            <div className="pwa-action-box is-installed">
              <CheckCircle2 size={18} aria-hidden="true" />
              <div>
                <strong>Installed on this device</strong>
                <p>You are currently using the standalone IKIN QMS application.</p>
              </div>
            </div>
          )}

          {pwa.needRefresh ? (
            <div className="pwa-action-box is-update">
              <div>
                <strong>Update available</strong>
                <p>Save any ongoing inspection edits, then reload to activate the latest build.</p>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => applyPwaUpdate()}>
                <RefreshCw size={15} aria-hidden="true" />
                <span>Update &amp; Reload</span>
              </button>
            </div>
          ) : (
            <div className="pwa-update-row">
              <span>
                {pwa.offlineReady
                  ? 'App shell & offline fallback page are cached cleanly (API records remain network-live).'
                  : 'Service Worker active for fast shell startup and update safety.'}
              </span>
              <button
                type="button"
                className="btn"
                disabled={pwa.checkingUpdate}
                onClick={handleCheckUpdates}
              >
                <RefreshCw size={14} className={pwa.checkingUpdate ? 'qms-spin' : ''} />
                <span>{pwa.checkingUpdate ? 'Checking...' : 'Check for Updates'}</span>
              </button>
            </div>
          )}

          {/* Android & Windows Instructions */}
          <div className="pwa-guides-grid">
            <div className={`pwa-guide-card ${pwa.platform === 'android' ? 'is-highlighted' : ''}`}>
              <div className="pwa-guide-head">
                <Smartphone size={16} aria-hidden="true" />
                <strong>Android (Phone &amp; Tablet)</strong>
              </div>
              <ol className="pwa-guide-steps">
                <li>Open <strong>https://ikinqms.poovendran.in</strong> in <strong>Google Chrome</strong> or <strong>Microsoft Edge</strong>.</li>
                <li>Tap <strong>Install App</strong> when prompted, or open the browser menu (<strong>⋮</strong>).</li>
                <li>Select <strong>Add to Home screen</strong> → <strong>Install app</strong>.</li>
                <li>Launch <strong>IKIN QMS</strong> from your home screen in full standalone mode.</li>
              </ol>
            </div>

            <div className={`pwa-guide-card ${pwa.platform === 'windows' ? 'is-highlighted' : ''}`}>
              <div className="pwa-guide-head">
                <Laptop size={16} aria-hidden="true" />
                <strong>Windows 10 / 11 (Desktop &amp; Laptop)</strong>
              </div>
              <ol className="pwa-guide-steps">
                <li>Open <strong>https://ikinqms.poovendran.in</strong> in <strong>Microsoft Edge</strong> or <strong>Google Chrome</strong>.</li>
                <li>Click the <strong>Install app</strong> icon in the address bar (or click <strong>⋮ / ⋯</strong> → <strong>Apps</strong> → <strong>Install this site as an app</strong>).</li>
                <li>Pin to Start Menu or create a Desktop shortcut when prompted.</li>
                <li>Open <strong>IKIN QMS</strong> in a dedicated desktop window.</li>
              </ol>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
