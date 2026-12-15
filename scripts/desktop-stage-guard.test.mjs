import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { assertStagedPackageSafe } from "./desktop-stage-guard.mjs";

const cleanFiles = ["dist/main.js", "dist/audio/player.html", "web/index.html", "node_modules/zod/package.json", "assets/tray.ico"];

async function withStage(extra, run) {
  const stage = await mkdtemp(join(tmpdir(), "stream-jams-stage-guard-"));
  try {
    for (const file of [...cleanFiles, ...extra]) {
      await mkdir(dirname(join(stage, file)), { recursive: true });
      await writeFile(join(stage, file), "fixture");
    }
    await run(stage);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
}

test("a clean staged package passes", async () => {
  await withStage([], (stage) => assertStagedPackageSafe(stage));
});

for (const [label, file, reported] of [
  ["check code in dist", "dist/camera-effects-check/check-main.js", "dist/camera-effects-check"],
  ["the check entry folder", "dist/diagnostic-checks/check-entry.js", "dist/diagnostic-checks"],
  ["leftover check build output", "dist-checks/check-entry.js", "dist-checks"],
  ["a MediaPipe model", "web/face_landmarker.task", "web/face_landmarker.task"],
  ["a TFLite model at any depth", "node_modules/some-package/models/selfie.TFLITE", "selfie.TFLITE"],
  ["the MediaPipe WASM runtime", "node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm", "node_modules/@mediapipe"]
]) {
  test(`refuses ${label}`, async () => {
    await withStage([file], (stage) => assert.rejects(assertStagedPackageSafe(stage), (error) => {
      assert.match(error.message, /diagnostic check code or models/);
      assert.ok(error.message.replaceAll("\\", "/").includes(reported), error.message);
      return true;
    }));
  });
}

test("refuses a link", async () => {
  await withStage([], async (stage) => {
    // A junction on Windows needs no Developer Mode; elsewhere the type is ignored.
    await symlink(join(stage, "web"), join(stage, "linked"), "junction");
    await assert.rejects(assertStagedPackageSafe(stage), /contains a link: linked/);
  });
});
