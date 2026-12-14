import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { build } from "vite";

// Builds only into dist-checks/, which desktop staging never copies, so no check page or model ships
// in the app. Run after `tsc -b src/diagnostic-checks/tsconfig.json`; see the `checks` script.

// Camera effects check pages (BL-068). PixiJS and MediaPipe are bundled in, one file per page,
// and MediaPipe's WASM runtime and the pinned models are served beside them; nothing loads from a CDN.
for (const page of ["control", "pipeline", "receiver", "barcode"]) {
  await build({ configFile: false, publicDir: false, logLevel: "warn", build: {
    outDir: "dist-checks/camera-effects-check/app", emptyOutDir: false, minify: true, chunkSizeWarningLimit: 4096,
    lib: { entry: resolve("src/diagnostic-checks/camera-effects-check", `${page}-page.ts`), formats: ["es"], fileName: () => `${page}.js` },
    rolldownOptions: { output: { codeSplitting: false } }
  } });
}
{
  const target = "dist-checks/camera-effects-check/app/mediapipe";
  await mkdir(target, { recursive: true });
  const wasm = resolve(createRequire(import.meta.url).resolve("@mediapipe/tasks-vision"), "../wasm");
  for (const name of ["vision_wasm_internal.js", "vision_wasm_internal.wasm"]) await copyFile(resolve(wasm, name), `${target}/${name}`);
  // Models are committed; refuse to serve one that does not match its pinned digest.
  const models = JSON.parse(await readFile("assets/camera-effects-check/models.json", "utf8"));
  for (const model of models) {
    const bytes = await readFile(`assets/camera-effects-check/${model.file}`);
    if (createHash("sha256").update(bytes).digest("hex") !== model.sha256) throw new Error(`${model.file} does not match its pinned SHA-256`);
    await copyFile(`assets/camera-effects-check/${model.file}`, `${target}/${model.file}`);
  }
}
