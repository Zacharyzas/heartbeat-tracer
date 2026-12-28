/**
 * Saves the app on this device so it opens without internet.
 * Calls `ready` once everything is saved and this page is running from the saved copy.
 */
export async function saveForOffline(ready: () => void): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  try {
    await sw.register('./sw.js');
    await sw.ready;
    if (!sw.controller) await new Promise((done) => sw.addEventListener('controllerchange', done, { once: true }));
    ready();
  } catch {
    // Private windows and some settings block this. The app still works online.
  }
}
