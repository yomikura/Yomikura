export type UpdatePhase = "checking" | "installing" | "restarting";

export class UpdateDownloadCheckpointError extends Error {}

export function updateFailure(error: unknown, phase: UpdatePhase) {
  const details = (error instanceof Error ? error.message : String(error)).slice(0, 4000);
  if (error instanceof UpdateDownloadCheckpointError) return { key: "room_checkpoint" as const, message: "The update stopped before installation because a download could not be paused safely. Reopen Yomikura, let the download resume, then try the update again.", details };
  if (phase === "restarting") return { key: "room_reopen" as const, message: "Yomikura could not reopen automatically. Open it from your usual shortcut and check the version in About.", details };
  if (phase === "checking") return { key: "room_check_failed" as const, message: "Updates could not be checked. Check your internet connection, then try again. You can also view releases on the official download page.", details };
  if (/signature|checksum|verification|verify|hash mismatch/i.test(details)) return { key: "room_unverified" as const, message: "The update could not be verified. Try downloading it again. If this repeats, use the official release page and report the verification error; do not install an unverified file.", details };
  if (/disk.*full|no space|not enough.*space|os error 112/i.test(details)) return { key: "room_space" as const, message: "There is not enough space to install the update. Free some disk space and try again. Keep your library folder.", details };
  if (/permission|access.*denied|os error 5/i.test(details)) return { key: "room_access" as const, message: "Windows prevented the update from being installed. Close other Yomikura windows and try again, or use the official installer. Keep your existing library folder.", details };
  return { key: "room_failed" as const, message: "The update could not be downloaded or installed. Check your connection and free disk space, then try again. The official release page also provides a manual installer.", details };
}
