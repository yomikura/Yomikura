export function validateExtensionRepositoryUrl(value: string): { valid: true; url: string; host: string } | { valid: false; issue: "json" | "https" | "privateAddress" } {
  let parsed: URL;
  try {
    parsed = new URL(value.trim());
  } catch {
    return { valid: false, issue: "json" };
  }
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1" || parsed.hostname === "[::1]";
  if (parsed.protocol !== "https:" && !(local && parsed.protocol === "http:")) {
    return { valid: false, issue: "https" };
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { valid: false, issue: "privateAddress" };
  }
  if (!parsed.pathname.toLowerCase().endsWith(".json")) {
    return { valid: false, issue: "json" };
  }
  return { valid: true, url: parsed.toString(), host: parsed.host };
}

const SNAPSHOT_KEY = "yomikura-extension-repositories-v1";

export type ExtensionRepositorySnapshot = { serverBaseUrl: string; libraryId?: string; repositories: string[]; savedAt: number };

export function readRepositorySnapshots(storage: Pick<Storage, "getItem">): ExtensionRepositorySnapshot[] {
  try {
    const parsed = JSON.parse(storage.getItem(SNAPSHOT_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is ExtensionRepositorySnapshot =>
      typeof item?.serverBaseUrl === "string" &&
      (item.libraryId === undefined || typeof item.libraryId === "string") &&
      typeof item?.savedAt === "number" &&
      Array.isArray(item?.repositories) &&
      item.repositories.every((url: unknown) => typeof url === "string"),
    );
  } catch {
    return [];
  }
}

export function saveRepositorySnapshot(
  storage: Pick<Storage, "getItem" | "setItem">,
  serverBaseUrl: string,
  libraryId: string,
  repositories: string[],
  savedAt = Date.now(),
) {
  const normalizedServer = serverBaseUrl.replace(/\/+$/, "");
  const snapshots = readRepositorySnapshots(storage).filter((item) => item.serverBaseUrl !== normalizedServer || item.libraryId !== libraryId);
  if (repositories.length) snapshots.push({ serverBaseUrl: normalizedServer, libraryId, repositories: [...new Set(repositories)], savedAt });
  try { storage.setItem(SNAPSHOT_KEY, JSON.stringify(snapshots.slice(-8))); } catch { /* The live catalogue still works without local snapshots. */ }
}

export function getRepositorySnapshot(storage: Pick<Storage, "getItem">, serverBaseUrl: string, libraryId: string) {
  const normalizedServer = serverBaseUrl.replace(/\/+$/, "");
  return readRepositorySnapshots(storage).find((item) => item.serverBaseUrl === normalizedServer && item.libraryId === libraryId) ?? null;
}
