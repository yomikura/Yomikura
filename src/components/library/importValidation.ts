export class ImportSelectionError extends Error {
  constructor(readonly reason: "format" | "duplicateArchive" | "archiveLimits", message: string) {
    super(message);
  }
}

const formats = /\.(cbz|zip|epub)$/i;
export function validateImportSelection(files: { name: string; size: number }[], supportsEpub: boolean) {
  if (!files.length) throw new Error("Choose at least one archive.");
  const names = new Set<string>(); let size = 0;
  for (const file of files) {
    if (!formats.test(file.name) || (!supportsEpub && /\.epub$/i.test(file.name))) {
      throw new ImportSelectionError("format", `${file.name} needs to be unpacked here. Extract the images into a chapter folder or make a CBZ.`);
    }
    if (names.has(file.name.toLowerCase())) throw new ImportSelectionError("duplicateArchive", "Choose unique archive names; letter case does not make a separate destination.");
    names.add(file.name.toLowerCase()); size += file.size;
    if (!file.size || file.size > 128 * 1024 * 1024 || size > 256 * 1024 * 1024) throw new ImportSelectionError("archiveLimits", "Choose nonempty archives up to 128 MiB each and 256 MiB per batch. Larger archives can be copied on the server.");
  }
}

/** The native copier publishes files in order and stops at the first failure.
 * An incomplete success or unexpected filename leaves the whole selection for review. */
export function confirmedCopies(names: string[], result: { imported: string[]; error: string | null }) {
  if (!names.length || !Array.isArray(result?.imported)) return;
  const copied = result.imported.length;
  if (copied > names.length) return;
  for (let i = 0; i < copied; i++) if (result.imported[i] !== names[i]) return;
  if (result.error === null) return copied === names.length ? copied : undefined;
  if (typeof result.error === "string" && result.error.trim() && copied < names.length) return copied;
}
