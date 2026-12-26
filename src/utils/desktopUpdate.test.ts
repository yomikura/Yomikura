// @vitest-environment happy-dom
import { afterEach, expect, it } from "vitest";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { checkStableDesktopUpdate, trackTransfer, type UpdateProgress } from "./desktopUpdate";

afterEach(() => clearMocks());

it("uses the native offer with the real updater wrapper and releases the right handles", async () => {
  const calls: string[] = [];
  mockIPC((command, payload) => {
    calls.push(command);
    switch (command) {
      case "check_stable_desktop_update":
        expect(payload).toEqual({});
        return { rid: 42, version: "1.1.0", currentVersion: "1.0.26", rawJson: { channel: "stable" } };
      case "plugin:updater|download":
        expect(payload).toMatchObject({ rid: 42 });
        return 73;
      case "plugin:updater|install":
        expect(payload).toEqual({ updateRid: 42, bytesRid: 73 });
        return;
      case "plugin:resources|close":
        expect(payload).toEqual({ rid: 42 });
        return;
      default:
        throw new Error("Unexpected updater request: " + command);
    }
  });
  const offer = await checkStableDesktopUpdate();
  expect(offer?.version).toBe("1.1.0");
  await offer!.download();
  await offer!.install();
  await offer!.close();
  expect(calls).toEqual([
    "check_stable_desktop_update", "plugin:updater|download",
    "plugin:updater|install", "plugin:resources|close",
  ]);
});

it("keeps unknown and inconsistent download lengths indeterminate and rejects late events",()=>{
  const seen:UpdateProgress[]=[];
  const transfer=trackTransfer(value=>seen.push(value));
  transfer.event({event:"Started",data:{contentLength:0}});
  transfer.event({event:"Progress",data:{chunkLength:150}});
  expect(seen[seen.length - 1]).toEqual({step:"download",loaded:150,total:undefined});
  transfer.event({event:"Started",data:{contentLength:300}});
  transfer.event({event:"Progress",data:{chunkLength:-2}});
  transfer.event({event:"Progress",data:{chunkLength:100}});
  expect(seen[seen.length - 1]).toEqual({step:"download",loaded:100,total:300});
  transfer.event({event:"Progress",data:{chunkLength:500}});
  expect(seen[seen.length - 1]).toEqual({step:"download",loaded:600,total:undefined});
  transfer.event({event:"Finished"});
  expect(seen[seen.length - 1]?.step).toBe("verify");
  transfer.advance("installing");
  transfer.event({event:"Started",data:{contentLength:300}});
  expect(seen[seen.length - 1]?.step).toBe("install");
  transfer.advance("restarting");
  expect(seen[seen.length - 1]?.step).toBe("restart");
});
