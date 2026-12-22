import { useEffect, useMemo, useState } from 'react';

function isAndroid() {
  return /Android/i.test(navigator.userAgent || '');
}

function isIos() {
  return /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
}

export function AppInstallPrompt() {
  const [installEvent, setInstallEvent] = useState<any>(null);
  const [hidden, setHidden] = useState(() => localStorage.getItem('mezzo_install_prompt_closed') === 'yes');
  const [standalone, setStandalone] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const android = useMemo(() => isAndroid(), []);
  const ios = useMemo(() => isIos(), []);

  useEffect(() => {
    setStandalone(window.matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true);
    const register = async () => {
      if (!('serviceWorker' in navigator)) return;
      try {
        const registration = await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
        void registration.update().catch(() => undefined);
        const refreshWorker = () => { if (document.visibilityState === 'visible') void registration.update().catch(() => undefined); };
        window.addEventListener('focus', refreshWorker);
        document.addEventListener('visibilitychange', refreshWorker);
        return () => {
          window.removeEventListener('focus', refreshWorker);
          document.removeEventListener('visibilitychange', refreshWorker);
        };
      } catch { return undefined; }
    };
    let cleanupWorker: (() => void) | undefined;
    void register().then(cleanup => { cleanupWorker = cleanup; });
    const showUpdate = () => setUpdateReady(true);
    navigator.serviceWorker?.addEventListener('controllerchange', showUpdate);
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event);
      setHidden(false);
    };
    window.addEventListener('beforeinstallprompt', handler as any);
    return () => {
      window.removeEventListener('beforeinstallprompt', handler as any);
      navigator.serviceWorker?.removeEventListener('controllerchange', showUpdate);
      cleanupWorker?.();
    };
  }, []);

  if (updateReady) return <div className="install-prompt" role="status">
    <div><strong>Mezzo Staff has been updated</strong>
      <span>Reload to see the latest meeting and attendance features.</span></div>
    <button className="primary small-button" type="button"
      onClick={() => window.location.reload()}>Reload App</button>
  </div>;

  if (hidden || standalone) return null;

  async function install() {
    if (!installEvent) return;
    installEvent.prompt();
    await installEvent.userChoice;
    setInstallEvent(null);
    setHidden(true);
  }

  function close() {
    localStorage.setItem('mezzo_install_prompt_closed', 'yes');
    setHidden(true);
  }

  const manualText = ios
    ? 'On iPhone: Safari → Share → Add to Home Screen. Delete the old shortcut first if it still shows the old M icon.'
    : android
      ? 'On older Android phones: open in Chrome → menu ⋮ → Add to Home screen. Update Chrome if the Install button does not appear.'
      : 'Use browser menu → Add to Home Screen.';

  return <div className="install-prompt">
    <div><strong>Add Mezzo Staff to your phone</strong><span>Install it as a shortcut for faster access.</span><small>{manualText}</small></div>
    {installEvent ? <button className="primary small-button" onClick={install}>Install</button> : <span className="hint">Manual install</span>}
    <button className="small-button" onClick={close}>Later</button>
  </div>;
}
