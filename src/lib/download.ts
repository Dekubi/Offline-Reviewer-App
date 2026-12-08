/** Saves a JSON object as a file download (desktop browsers and WebView2). */
export function downloadJson(data: unknown, fileName: string): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/**
 * Shares a JSON file: the system share sheet on Android (Messenger, Drive, …),
 * a normal file download on desktop/web. Android WebView ignores blob downloads.
 */
export async function shareJson(data: unknown, fileName: string, title: string): Promise<void> {
  const { Capacitor } = await import('@capacitor/core');
  if (!Capacitor.isNativePlatform()) return downloadJson(data, fileName);
  const { Filesystem, Directory, Encoding } = await import('@capacitor/filesystem');
  const { Share } = await import('@capacitor/share');
  const { uri } = await Filesystem.writeFile({
    path: fileName,
    data: JSON.stringify(data),
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
  });
  await Share.share({ title, files: [uri] });
}
