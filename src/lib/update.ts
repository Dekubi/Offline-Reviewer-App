import { Capacitor } from '@capacitor/core';

const LATEST_URL = 'https://api.github.com/repos/Dekubi/Offline-Reviewer-App/releases/latest';

export interface UpdateInfo {
  version: string;
  downloadUrl: string;
}

/** True when version a (e.g. "0.1.2") is newer than b. */
export function isNewer(a: string, b: string): boolean {
  const pa = a.replace(/^v/, '').split('.').map(Number);
  const pb = b.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

/** Asks GitHub for the latest release; returns it only if newer than this build. */
export async function checkForUpdate(current = __APP_VERSION__): Promise<UpdateInfo | null> {
  const res = await fetch(LATEST_URL, { headers: { Accept: 'application/vnd.github+json' } });
  if (!res.ok) return null;
  const rel: { tag_name: string; html_url: string; assets: { name: string; browser_download_url: string }[] } =
    await res.json();
  if (!isNewer(rel.tag_name, current)) return null;
  const wanted = Capacitor.getPlatform() === 'android' ? '.apk' : '-setup.exe';
  const asset = rel.assets.find((a) => a.name.endsWith(wanted));
  return { version: rel.tag_name.replace(/^v/, ''), downloadUrl: asset?.browser_download_url ?? rel.html_url };
}
