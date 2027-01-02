import { useEffect, useState } from 'react';
import { shouldRedirectLegacyDomain } from '../components/DomainRedirectPage.jsx';

const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.30';
const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : 'main';

let deferredInstallPrompt = null;
let updateServiceWorkerFn = null;
let swRegistration = null;

const listeners = new Set();

function detectPlatform() {
  if (typeof navigator === 'undefined') return 'other';
  const uaDataPlatform = String(navigator.userAgentData?.platform || '').toLowerCase();
  const ua = String(navigator.userAgent || '').toLowerCase();
  if (/android/.test(ua) || uaDataPlatform === 'android') return 'android';
  if (/win/.test(uaDataPlatform) || /windows/.test(ua)) return 'windows';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/mac/.test(uaDataPlatform) || /macintosh/.test(ua)) return 'macos';
  return 'other';
}

function detectBrowser() {
  if (typeof navigator === 'undefined') return 'other';
  const ua = String(navigator.userAgent || '');
  if (/Edg\//i.test(ua) || /EdgA\//i.test(ua)) return 'edge';
  if (/SamsungBrowser\//i.test(ua)) return 'samsung';
  if (/Firefox\//i.test(ua)) return 'firefox';
  if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) return 'chrome';
  if (/Safari\//i.test(ua)) return 'safari';
  return 'other';
}

function checkIsStandalone() {
  if (typeof window === 'undefined') return false;
  return Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
      window.matchMedia?.('(display-mode: window-controls-overlay)')?.matches ||
      window.navigator?.standalone === true
  );
}

let state = {
  canPromptInstall: false,
  isStandalone: checkIsStandalone(),
  isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
  needRefresh: false,
  offlineReady: false,
  appInstalled: false,
  checkingUpdate: false,
  platform: detectPlatform(),
  browser: detectBrowser(),
  appVersion: APP_VERSION,
  appCommit: APP_COMMIT,
};

function emitChange() {
  const snapshot = { ...state };
  listeners.forEach((fn) => fn(snapshot));
}

function updateState(partial) {
  state = { ...state, ...partial };
  emitChange();
}

let initialized = false;

export function initPwaRuntime() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Never register or retain an app install/SW on legacy redirect host
  if (shouldRedirectLegacyDomain()) {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
    return;
  }

  const handleBeforeInstallPrompt = (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updateState({ canPromptInstall: !checkIsStandalone(), appInstalled: false });
  };

  const handleAppInstalled = () => {
    deferredInstallPrompt = null;
    updateState({
      canPromptInstall: false,
      appInstalled: true,
      isStandalone: checkIsStandalone() || true,
    });
  };

  const handleOnline = () => updateState({ isOnline: true });
  const handleOffline = () => updateState({ isOnline: false });

  window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
  window.addEventListener('appinstalled', handleAppInstalled);
  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  const standaloneMedia = window.matchMedia?.('(display-mode: standalone)');
  if (standaloneMedia?.addEventListener) {
    standaloneMedia.addEventListener('change', () => {
      const standaloneNow = checkIsStandalone();
      updateState({
        isStandalone: standaloneNow,
        canPromptInstall: !standaloneNow && Boolean(deferredInstallPrompt),
      });
    });
  }

  if ('serviceWorker' in navigator) {
    import('virtual:pwa-register')
      .then(({ registerSW }) => {
        updateServiceWorkerFn = registerSW({
          immediate: true,
          onNeedRefresh() {
            updateState({ needRefresh: true });
          },
          onOfflineReady() {
            updateState({ offlineReady: true });
          },
          onRegisteredSW(_swUrl, registration) {
            swRegistration = registration || null;
          },
          onRegisterError() {
            // Silent fallback: normal browser operation continues even if SW registration fails
          },
        });
      })
      .catch(() => {});
  }
}

export async function promptPwaInstall() {
  if (!deferredInstallPrompt) {
    return { status: 'unavailable' };
  }
  const promptEvent = deferredInstallPrompt;
  try {
    await promptEvent.prompt();
    const choiceResult = await promptEvent.userChoice;
    deferredInstallPrompt = null;
    const accepted = choiceResult?.outcome === 'accepted';
    updateState({
      canPromptInstall: false,
      appInstalled: accepted ? true : state.appInstalled,
    });
    return { status: accepted ? 'accepted' : 'dismissed' };
  } catch {
    return { status: 'error' };
  }
}

export async function applyPwaUpdate() {
  if (typeof updateServiceWorkerFn === 'function') {
    await updateServiceWorkerFn(true);
    return true;
  }
  if (swRegistration?.waiting) {
    swRegistration.waiting.postMessage({ type: 'SKIP_WAITING' });
    window.location.reload();
    return true;
  }
  return false;
}

export async function checkForPwaUpdate() {
  if (!swRegistration?.update) return false;
  updateState({ checkingUpdate: true });
  try {
    await swRegistration.update();
    return Boolean(swRegistration.waiting || state.needRefresh);
  } catch {
    return false;
  } finally {
    updateState({ checkingUpdate: false });
  }
}

export function notifyPwaAuthReset() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    navigator.serviceWorker.controller?.postMessage({ type: 'QMS_AUTH_RESET' });
  } catch {
    // Ignore postMessage failures
  }
}

export function usePwaState() {
  const [snapshot, setSnapshot] = useState(() => ({ ...state }));

  useEffect(() => {
    initPwaRuntime();
    setSnapshot({ ...state });
    listeners.add(setSnapshot);
    return () => {
      listeners.delete(setSnapshot);
    };
  }, []);

  return snapshot;
}
