// Only send invalidation, never the book ID or title.
export const visibilityChannel = "yomikura-history-visibility";
export function historyVisibilityChanged() {
  try {
    const changes = new BroadcastChannel(visibilityChannel);
    changes.postMessage(null);
    changes.close();
  } catch {
    try { localStorage.setItem(visibilityChannel, String(Date.now())); } catch { /* refresh on focus */ }
  }
}
