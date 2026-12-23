/**
 * Turns Page Visibility changes into session boundaries. A tab hidden for longer than the
 * service's session timeout begins a new session on return; `pagehide` is the last reliable
 * moment to flush analytics.
 */
export function attachVisibilitySession(
  target: { onAppPaused(): void; onAppResumed(): void },
  doc: Document = document,
  win: Window = window,
): () => void {
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') target.onAppPaused();
    else target.onAppResumed();
  };
  const onPageHide = () => target.onAppPaused();
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', onPageHide);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', onPageHide);
  };
}
