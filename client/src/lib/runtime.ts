/** The two browser entry points intentionally use different storage and engines. */
export const isStaticWeb = import.meta.env.MODE === 'web-static';

export const runtimeCapabilities = {
  importByPath: !isStaticWeb,
  manageStorageDirectories: !isStaticWeb,
  linkOriginalFile: isStaticWeb,
  keepOfflineCopy: isStaticWeb,
};

export function getDesktopDownloadUrl(): string | undefined {
  if (!isStaticWeb) return;
  const value = document.querySelector<HTMLMetaElement>('meta[name="cutaway-desktop-download-url"]')?.content.trim();
  if (!value) return;
  try {
    const url = new URL(value, document.baseURI);
    const localPreview = url.protocol === 'http:' && url.origin === location.origin && window.isSecureContext;
    if ((url.protocol === 'https:' || localPreview) && !url.username && !url.password) return url.href;
  } catch { /* An invalid host-provided destination hides the optional action. */ }
}
