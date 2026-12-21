// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { useSettingsStore } from "../../stores/useSettingsStore";
import { render } from "../../test/render";
import { ConnectionLink, connectionPose } from "./Lookout";

it("keeps a routine check quiet, including the first connection", () => {
  expect(connectionPose("testing")).toBe("checking");
  expect(connectionPose("connected", "checking")).toBe("connected");
  expect(connectionPose("connected", "reconnecting")).toBe("restored");
});

afterEach(() => {
  vi.useRealTimers();
  useSettingsStore.setState(useSettingsStore.getInitialState(), true);
});

it("does not replay a restoration after another probe, a profile change or hiding the spirit", async () => {
  vi.useFakeTimers();
  const store=useSettingsStore;
  store.setState({serverBaseUrl:"http://localhost:45791",connectionStatus:"connected",mockMode:false,showReadingSpirit:true});
  const view=await render(<MemoryRouter><ConnectionLink managed /></MemoryRouter>);
  const pose=()=>view.container.querySelector(".lookout")?.getAttribute("data-pose");
  const state=(change:Partial<ReturnType<typeof store.getState>>)=>act(()=>{store.setState(change)});
  try {
    expect(pose()).toBe("connected");
    expect(view.container.querySelector("a")?.getAttribute("href")).toBe("/settings/connection");
    await state({connectionStatus:"testing"});
    expect(pose()).toBe("checking");
    await state({connectionStatus:"error"});
    await state({connectionStatus:"testing"});
    expect(pose()).toBe("reconnecting");
    await state({connectionStatus:"connected"});
    expect(pose()).toBe("restored");
    await act(()=>{vi.advanceTimersByTime(300)});
    await state({connectionStatus:"error"});
    await act(()=>{vi.advanceTimersByTime(400)});
    expect(pose()).toBe("disconnected");
    await state({connectionStatus:"testing"});
    await state({activeProfileId:"another",connectionStatus:"connected"});
    expect(pose()).toBe("connected");
    await state({connectionStatus:"error"});
    await state({serverBaseUrl:"http://localhost:45792",connectionStatus:"connected"});
    expect(pose()).toBe("connected");
    await state({connectionStatus:"error"});
    await state({showReadingSpirit:false});
    expect(view.container.querySelector(".lookout-spirit")).toBeNull();
    await state({connectionStatus:"connected",showReadingSpirit:true});
    expect(pose()).toBe("connected");
    await act(()=>{store.getState().updateExperience({incognito:true})});
    expect(view.container.querySelector(".lookout-spirit")).toBeNull();
  } finally { await view.unmount(); }
});
