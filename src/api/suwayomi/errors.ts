import { GraphqlError } from "../graphql/transport";

export type SourceProblem = {
  title: string;
  detail: string;
  owner: "source" | "network" | "server" | "app";
  kind: "dns" | "cloudflare" | "source-down" | "source-missing" | "access-denied" | "rate-limit" | "not-found" | "certificate" | "timeout" | "browser-runtime" | "app-network" | "library-access" | "unknown";
};

function getDiagnosticMessage(error: unknown): string {
  if (error instanceof GraphqlError) {
    const graphQlMessage = error.response.errors?.map((item) => item.message).join("; ");
    return graphQlMessage || error.message;
  }

  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === "string") {
    return error;
  }

  return "Unknown error";
}

export function classifySourceProblem(error: unknown): SourceProblem {
  const message = getDiagnosticMessage(error);
  const lower = message.toLowerCase();
  // A transport rejection comes from the library request. It does not
  // establish that an individual reading source needs authentication.
  if (error instanceof GraphqlError && error.response.status >= 400) {
    if ([401,403].includes(error.response.status)) return {
      title: "Library access was denied",
      detail: "Check your sign-in and library permissions in Connection settings.",
      owner: "server", kind: "library-access",
    };
    return {
      title: "The library request failed",
      detail: "Check the connection to your library and try again.",
      owner: "server", kind: "app-network",
    };
  }
  // Source IDs and chapter URLs can contain the same digits as HTTP codes.
  const status = /(?:\bhttp(?:\/[\d.]+)?(?: error)?|\b(?:status|response)(?: code)?|\bcode)\s*[:=]?\s*(\d{3})\b|^(\d{3})(?:\s|$)/.exec(lower);
  const code = Number(status?.[1] ?? status?.[2]);

  if (/\b(?:source not installed|missing source):? \d+\b/.test(lower)) {
    return {
      title: "This title’s source is missing",
      detail: "Suwayomi needs the original extension to load chapters from this source.",
      owner: "server",
      kind: "source-missing",
    };
  }

  if (/\b(?:certificate|pkix|ssl|tls|sslhandshakeexception)\b/.test(lower)) {
    return {
      title: "The secure connection failed",
      detail: "A secure connection couldn’t be established. Try again later.",
      owner: "source",
      kind: "certificate",
    };
  }

  if (lower.includes("timeout") || lower.includes("timed out") || lower.includes("etimedout") || lower.includes("deadline exceeded")) {
    return {
      title: "The request timed out",
      detail: "The request took too long. Wait a moment before trying again.",
      owner: "network",
      kind: "timeout",
    };
  }

  if (code === 429 || lower.includes("too many requests") || lower.includes("rate limit")) {
    return {
      title: "The source is rate-limiting requests",
      detail: "Wait a little before retrying, or use another source for now.",
      owner: "source",
      kind: "rate-limit",
    };
  }

  if (code === 404 || lower.includes("not found") || lower.includes("no longer exists")) {
    return {
      title: "This source page was not found",
      detail: "The source may have changed its URL or removed this title.",
      owner: "source",
      kind: "not-found",
    };
  }

  if (lower.includes("non null type") && lower.includes("chapter")) {
    return {
      title: "The chapter couldn’t be loaded",
      detail: "Open Book details and refresh the chapter list.",
      owner: "server",
      kind: "not-found",
    };
  }

  if (lower.includes("no such host") || /\bdns\b/.test(lower) || lower.includes("unknownhost")) {
    return {
      title: "The address couldn’t be found",
      detail: "The address didn’t resolve. Try again later.",
      owner: "network",
      kind: "dns",
    };
  }

  if (lower.includes("cloudflare") || lower.includes("captcha") || lower.includes("ddos-guard")) {
    return {
      title: "Source protection blocked the request",
      detail: "The site requested a browser check. Try again later or check for extension updates.",
      owner: "source",
      kind: "cloudflare",
    };
  }

  if ([401,403,451].includes(code) || lower.includes("forbidden") || lower.includes("unauthorized")) {
    return {
      title: "The source denied this request",
      detail: "Check whether this source requires sign-in.",
      owner: "source",
      kind: "access-denied",
    };
  }

  if (lower.includes("glprofile") || lower.includes("gluegen") || lower.includes("kcef")) {
    return {
      title: "The built-in browser couldn’t open",
      detail: "The library had trouble opening the built-in browser. Check for a source update or try again later.",
      owner: "server",
      kind: "browser-runtime",
    };
  }

  if (code >= 500 && code < 600) {
    return {
      title: "The request failed",
      detail: "The server couldn’t complete the request. Try again later.",
      owner: "source",
      kind: "source-down",
    };
  }

  if (lower.includes("failed to fetch") || lower.includes("networkerror") || /\bcors\b/.test(lower)) {
    return {
      title: "Your library couldn’t be reached",
      detail: "Check your library connection and try again. You can check Downloads for saved chapters.",
      owner: "app",
      kind: "app-network",
    };
  }

  return {
    title: "Source request failed",
    detail: "The request couldn’t be completed. Try again later.",
    owner: "server",
    kind: "unknown",
  };
}

// UI code must never print upstream GraphQL, Java, or network stack traces.
// Keep the diagnostic extractor private and expose only recovery-oriented copy.
type RecoveryKey = "recovery_library_access" | "request_connection" | "request_limit" | "request_timeout" | "request_unknown";

export function getErrorMessage(error: unknown, t?: (key: RecoveryKey) => string): string {
  const problem = classifySourceProblem(error);
  // This helper also serves collection edits, notes and other writes.
  // A failed response alone cannot establish the outcome of a write.
  const message = (key: RecoveryKey, fallback: string) => {
    const text = t?.(key);
    return text && text !== key ? text : fallback;
  };
  switch (problem.kind) {
    case "library-access": return message("recovery_library_access", problem.detail);
    case "app-network": return message("request_connection", "Check the connection and the result before retrying.");
    case "rate-limit": return message("request_limit", "Too many requests. Try again later.");
    case "timeout": return message("request_timeout", "Request timed out. Check the result before retrying.");
    default: return message("request_unknown", "The request couldn’t be confirmed. Check before retrying.");
  }
}
