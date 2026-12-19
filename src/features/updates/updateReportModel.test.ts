import {expect,it} from "vitest";
import {MangaJobStatus as Job} from "../../api/graphql/generated/graphql";
import {failedBooks, finishedRun, sameRun} from "./updateReportModel";

const run={start:1234,total:2,skipped:1};
const status={lastUpdateTimestamp:{timestamp:"1234"},libraryUpdateStatus:{jobsInfo:{
  totalJobs:2,finishedJobs:2,skippedMangasCount:1,isRunning:false,
}}};
const report=(...states:Job[])=>({libraryUpdateStatus:{
  jobsInfo:{isRunning:false,skippedMangasCount:1},
  mangaUpdates:states.map((status,i)=>({status,manga:{id:i+1,title:"Same"}})),
}});

it("counts skipped titles independently, including servers which omit their rows",()=>{
  expect(finishedRun(status)).toEqual(run);
  for(const result of [report(Job.Complete,Job.Failed),report(Job.Complete,Job.Failed,Job.Skipped)]){
    expect(failedBooks(run,result)).toEqual([{id:2,title:"Same"}]);
  }
});
it("does not report a stopped, replaced or malformed run as finished",()=>{
  for(const patch of [{isRunning:true},{finishedJobs:1},{totalJobs:0},{skippedMangasCount:-1}]){
    expect(finishedRun({...status,libraryUpdateStatus:{jobsInfo:{...status.libraryUpdateStatus.jobsInfo,...patch}}})).toBeUndefined();
  }
  expect(sameRun(run,{...status,lastUpdateTimestamp:{timestamp:"1235"}})).toBe(false);
  const duplicate=report(Job.Complete,Job.Failed);
  duplicate.libraryUpdateStatus.mangaUpdates[1].manga.id=1;
  for(const data of [duplicate,report(Job.Failed),report(Job.Pending,Job.Complete),report(Job.Complete,Job.Running)]){
    expect(()=>failedBooks(run,data)).toThrow();
  }
});
