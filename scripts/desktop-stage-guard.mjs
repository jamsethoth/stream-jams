import { readdir } from "node:fs/promises";
import { join, relative } from "node:path";

// Feasibility checks are dev-only (apps/desktop/src/diagnostic-checks, built into dist-checks/).
const checkDirectories = new Set(["diagnostic-checks", "video-mirror-check", "camera-effects-check", "dist-checks", "mediapipe"]);
const isCheckFile = (name) => /\.(task|tflite)$/i.test(name) || name.startsWith("vision_wasm_internal.");

/** Throws when the staged desktop package holds a link, or any diagnostic check code or model. */
export async function assertStagedPackageSafe(stage, directory = stage) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Staged package contains a link: ${relative(stage, path)}`);
    if (entry.isDirectory() ? checkDirectories.has(entry.name) : isCheckFile(entry.name)) {
      throw new Error(`Staged package contains diagnostic check code or models: ${relative(stage, path)}. Delete apps/desktop/dist and rebuild if it is left over from an older build.`);
    }
    if (entry.isDirectory()) await assertStagedPackageSafe(stage, path);
  }
}
