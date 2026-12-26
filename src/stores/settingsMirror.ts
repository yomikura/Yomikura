// Loaded only by Desktop. Never read a staged file as a committed snapshot.
import { BaseDirectory, exists, mkdir, readTextFile, remove, rename, writeTextFile } from "@tauri-apps/plugin-fs";

export async function readMirror(name: string) {
  const path = name + ".json", options = { baseDir: BaseDirectory.AppConfig };
  return await exists(path, options) ? (await readTextFile(path, options)).replace(/^\uFEFF/, "") : null;
}

export async function writeMirror(name: string, value: string) {
  const baseDir = BaseDirectory.AppConfig;
  if (!await exists("", { baseDir })) await mkdir("", { baseDir, recursive: true });
  const staged = `${name}.json.pending`;
  await writeTextFile(staged, value, { baseDir });
  if (await readTextFile(staged, { baseDir }) !== value) throw new Error("The staged settings could not be verified.");
  await rename(staged, `${name}.json`, { oldPathBaseDir: baseDir, newPathBaseDir: baseDir });
}

export async function removeMirror(name: string) {
  const options = { baseDir: BaseDirectory.AppConfig };
  for (const file of [`${name}.json.pending`, `${name}.json`]) {
    if (await exists(file, options)) await remove(file, options);
  }
}
