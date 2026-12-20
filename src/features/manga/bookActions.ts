export { safeExternalUrl as safeSourceUrl, openExternalInDesktop as openSourceInDesktop } from "../../utils/externalNavigation";

type RefreshSdk = Pick<import("../../api/graphql/client").SuwayomiSdk, "RefreshMigrationTarget">;
export async function refreshBookFromSource(sdk: RefreshSdk, mangaId: number, chaptersOnly = false, signal?: AbortSignal) {
  const variables = { input: { id: mangaId, fetchManga: !chaptersOnly, fetchChapters: true } };
  const result = signal ? await sdk.RefreshMigrationTarget(variables, undefined, signal) : await sdk.RefreshMigrationTarget(variables);
  const refreshed = result.fetchMangaAndChapters;
  if (refreshed?.manga.id !== mangaId || !Array.isArray(refreshed.chapters)) throw new Error("The source did not confirm this book's refresh. Your saved reading progress is kept.");
  return refreshed.chapters;
}

// Count additions to the stored list, independently of filters and release dates.
// A partial or mismatched readback must not produce an "up to date" message.
export function addedChapters(previous: {id:number|string}[], reported: {id:number}[], stored: {id:number}[]) {
  const before = new Set(previous.map(row=>Number(row.id)));
  const after = new Set(stored.map(row=>row.id));
  const expected = new Set(reported.map(row=>row.id));
  if (after.size !== stored.length || expected.size !== reported.length || after.size !== expected.size ||
      stored.some(row=>!Number.isSafeInteger(row.id) || !expected.has(row.id))) throw Error("Unconfirmed chapter list");
  return stored.reduce((total,row)=>total + Number(!before.has(row.id)),0);
}
