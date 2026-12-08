import { Capacitor } from '@capacitor/core';

export const isTauri = () => '__TAURI_INTERNALS__' in window;

/** Opens a URL in the system browser on desktop, Android and web. */
export async function openExternal(url: string): Promise<void> {
  if (isTauri()) {
    await (await import('@tauri-apps/api/core')).invoke('open_link', { url });
  } else if (Capacitor.isNativePlatform()) {
    // Capacitor hands navigation to an external host over to the system browser.
    window.location.href = url;
  } else {
    window.open(url, '_blank', 'noopener');
  }
}
