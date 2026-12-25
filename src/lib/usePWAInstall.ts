import { useEffect, useState, useCallback } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

declare global {
  interface Window {
    __deferredPwaPrompt?: BeforeInstallPromptEvent | null;
  }
}

type Listener = () => void;

const listeners = new Set<Listener>();

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

let sharedPrompt: BeforeInstallPromptEvent | null =
  typeof window !== 'undefined' ? window.__deferredPwaPrompt || null : null;
let sharedInstalled: boolean = checkStandalone();
let initialized = false;

function notifyAll() {
  listeners.forEach((fn) => fn());
}

function initGlobalListeners() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  if (window.__deferredPwaPrompt && !sharedPrompt) {
    sharedPrompt = window.__deferredPwaPrompt;
  }

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedPrompt = e as BeforeInstallPromptEvent;
    window.__deferredPwaPrompt = sharedPrompt;
    notifyAll();
  });

  window.addEventListener('appinstalled', () => {
    sharedInstalled = true;
    sharedPrompt = null;
    window.__deferredPwaPrompt = null;
    notifyAll();
  });

  const mql = window.matchMedia('(display-mode: standalone)');
  const onModeChange = () => {
    sharedInstalled = checkStandalone();
    notifyAll();
  };
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', onModeChange);
  }
}

initGlobalListeners();

export function usePWAInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initGlobalListeners();
    if (typeof window !== 'undefined' && window.__deferredPwaPrompt && !sharedPrompt) {
      sharedPrompt = window.__deferredPwaPrompt;
    }
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const isIOS =
    typeof window !== 'undefined' &&
    /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const install = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = sharedPrompt || (typeof window !== 'undefined' ? window.__deferredPwaPrompt : null);
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        sharedInstalled = true;
        sharedPrompt = null;
        if (typeof window !== 'undefined') window.__deferredPwaPrompt = null;
        notifyAll();
        return 'accepted';
      }
      // Browser consumes the prompt once shown; clear until next beforeinstallprompt
      sharedPrompt = null;
      if (typeof window !== 'undefined') window.__deferredPwaPrompt = null;
      notifyAll();
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, []);

  const hasPrompt = Boolean(sharedPrompt || (typeof window !== 'undefined' && window.__deferredPwaPrompt));

  return {
    isInstallable: hasPrompt && !sharedInstalled,
    isInstalled: sharedInstalled,
    isIOS,
    isInIframe,
    install,
  };
}
