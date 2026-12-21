import { useCallback, useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export type InstallOutcome = 'accepted' | 'dismissed' | 'unavailable';

// Capture beforeinstallprompt at module load so we never miss it before React mounts
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();

function notifyListeners() {
  promptListeners.forEach((fn) => fn());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });
  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null;
    notifyListeners();
  });
}

function checkStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export function usePWAInstall() {
  const [hasPrompt, setHasPrompt] = useState<boolean>(() => Boolean(globalDeferredPrompt));
  const [isInstalled, setIsInstalled] = useState<boolean>(checkStandalone);
  const [isIOS, setIsIOS] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? /iphone|ipad|ipod/i.test(navigator.userAgent) : false
  );

  useEffect(() => {
    setIsInstalled(checkStandalone());
    setIsIOS(/iphone|ipad|ipod/i.test(window.navigator.userAgent));

    const sync = () => {
      setHasPrompt(Boolean(globalDeferredPrompt));
      setIsInstalled(checkStandalone());
    };
    const handleInstalled = () => {
      globalDeferredPrompt = null;
      setHasPrompt(false);
      setIsInstalled(true);
    };

    promptListeners.add(sync);
    window.addEventListener('appinstalled', handleInstalled);
    const mq = window.matchMedia('(display-mode: standalone)');
    const handleMq = () => setIsInstalled(checkStandalone());
    mq.addEventListener?.('change', handleMq);

    return () => {
      promptListeners.delete(sync);
      window.removeEventListener('appinstalled', handleInstalled);
      mq.removeEventListener?.('change', handleMq);
    };
  }, []);

  const install = useCallback(async (): Promise<InstallOutcome> => {
    const promptEvent = globalDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      globalDeferredPrompt = null;
      setHasPrompt(false);
      if (outcome === 'accepted') {
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  }, []);

  return {
    isInstallable: hasPrompt,
    isInstalled,
    isIOS,
    install,
  };
}
