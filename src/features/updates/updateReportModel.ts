import type { SuwayomiSdk } from "../../api/graphql/client";
import type { GetLibraryUpdateStatusQuery as Status, GetLibraryUpdateResultsQuery as Results } from "../../api/graphql/generated/graphql";
import { libraryCheckStartedAt } from "../../api/suwayomi/libraryUpdateState";
import { refreshBookFromSource } from "../manga/bookActions";

export type FailedBook = { id:number; title:string };
export type Run = { start:number; total:number; skipped:number };

export function finishedRun(data?: Status): Run | undefined {
  const info=data?.libraryUpdateStatus?.jobsInfo;
  const start=libraryCheckStartedAt(data?.lastUpdateTimestamp?.timestamp);
  if (!start || info?.isRunning!==false || info.finishedJobs!==info.totalJobs ||
      !Number.isSafeInteger(info.totalJobs) || info.totalJobs<=0 ||
      !Number.isSafeInteger(info.skippedMangasCount) || info.skippedMangasCount<0) return;
  return {start,total:info.totalJobs,skipped:info.skippedMangasCount};
}

export function sameRun(run:Run,data?:Status) {
  const now=finishedRun(data);
  return !!now && now.start===run.start && now.total===run.total && now.skipped===run.skipped;
}

// Suwayomi counts both failures and successes as finished. The skipped
// total is separate and not all server versions return rows for it.
export function failedBooks(run:Run, result:Results):FailedBook[] {
  const {jobsInfo,mangaUpdates}=result.libraryUpdateStatus;
  if (jobsInfo.isRunning!==false || jobsInfo.skippedMangasCount!==run.skipped) throw Error();
  const failed:FailedBook[]=[];
  const ids=new Set<number>();
  let omitted=0;
  for (const {status,manga} of mangaUpdates) {
    if (!Number.isSafeInteger(manga.id) || manga.id<=0 || ids.has(manga.id)) throw Error();
    ids.add(manga.id);
    if (status==="SKIPPED") omitted++;
    else if (status==="FAILED" && typeof manga.title==="string" && manga.title.trim()) failed.push({id:manga.id,title:manga.title});
    else if (status!=="COMPLETE") throw Error();
  }
  if (omitted>run.skipped || ids.size-omitted!==run.total) throw Error();
  return failed;
}

type Client=Pick<SuwayomiSdk,"GetLibraryUpdateResults"|"GetLibraryUpdateStatus"|"GetFailedEditions"|"RefreshMigrationTarget">;
export type Edition=FailedBook & {sourceId:string; source?:string; url:string};

export async function readFailures(client:Client,run:Run) {
  const results=await client.GetLibraryUpdateResults();
  if (!sameRun(run,await client.GetLibraryUpdateStatus())) throw Error();
  return failedBooks(run,results);
}

// Fetch a bounded slice only when the reader expands the report. Never
// trust an ID alone if a library was restored or a title was replaced.
export async function readEditions(client:Client,books:FailedBook[]):Promise<Edition[]> {
  const {mangas}=await client.GetFailedEditions({ids:books.map(b=>b.id)});
  const rows=new Map(mangas.nodes.map(m=>[m.id,m]));
  if (rows.size!==mangas.nodes.length) throw Error();
  return books.map(book=>{
    const manga=rows.get(book.id);
    if (!manga || manga.title!==book.title || typeof manga.url!=="string" || !manga.url ||
        typeof manga.sourceId!=="string" || !manga.sourceId) throw Error();
    return {...book,sourceId:manga.sourceId,source:manga.source?.name,url:manga.url};
  });
}

export async function retryBook(client:Client,run:Run,book:Edition,current:()=>boolean,verify:()=>Promise<void>) {
  const [latest]=await readEditions(client,[book]);
  if (latest.sourceId!==book.sourceId || latest.url!==book.url || !current() ||
      !sameRun(run,await client.GetLibraryUpdateStatus()) || !current()) throw Error();
  await refreshBookFromSource(client,book.id);
  if (!current() || !sameRun(run,await client.GetLibraryUpdateStatus())) throw Error();
  await verify();
  if (!current()) throw Error();
}
