import type {TranslationKey} from "./translations";

export const alertPrompts = {
  // OS actions can arrive before the selected language has loaded.
  alerts_openPrompt: "Open this notification?",
  alerts_open: "Open",
  alert_read: "Read now",
  alerts_finish: "Finish this dialog before opening activity.",
  alerts_ask: "Open the saved chapter?",
  alerts_leave: "Leaving this screen may discard unfinished edits.",
  alerts_changed: "That activity has changed. Check Updates or Downloads.",
  alerts_failed: "Action unconfirmed. Review activity before trying again.",
  alerts_paused: "Downloads paused.",
  alerts_seen: "Marked these releases as seen.",
  reader_stay_here: "Stay here",
};

export function promptText(t:(key:TranslationKey)=>string,key:keyof typeof alertPrompts){
  const text=t(key);
  return text===key?alertPrompts[key]:text;
}
