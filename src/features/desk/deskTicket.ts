import type { ChapterProgressIdentity } from "../../api/suwayomi/backendIdentity";

// Only the ticket goes into browser history. A replay after reload must
// never authorize a different chapter just because its numeric ID matches.
type Guard = (chapter: ChapterProgressIdentity, offline: boolean) => Promise<void>;
let next: { ticket: string; check: Guard } | undefined;

export function deskTicket(check: Guard) {
  const ticket = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  next = {ticket, check};
  return {deskTicket: ticket};
}

export function deskGuard(ticket: unknown): Guard | undefined {
  if (ticket === undefined) return;
  if (next && next.ticket === ticket) return next.check;
  return async () => { throw Error("Reopen this book from the reading desk."); };
}
