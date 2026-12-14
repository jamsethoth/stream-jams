import { app, dialog } from "electron";
import { runVideoMirrorCheck, videoMirrorCheckGpuSwitch, videoMirrorCheckSwitch } from "./video-mirror-check/check-main.js";
import { cameraEffectsCheckSwitch, runCameraEffectsCheck } from "./camera-effects-check/check-main.js";

/*
 * Electron entry for the Videos mirror and camera effects feasibility checks. It is built into
 * dist-checks/, never into dist/, so the app's main process and the installer carry no check code.
 * Run it from a dev checkout: `corepack pnpm desktop:checks --video-mirror-check` or `--camera-effects-check`.
 */

const videoMirrorCheck = process.argv.includes(videoMirrorCheckSwitch);
const cameraEffectsCheck = !videoMirrorCheck && process.argv.includes(cameraEffectsCheckSwitch);

if (!videoMirrorCheck && !cameraEffectsCheck) {
  console.error(`Choose a check: ${videoMirrorCheckSwitch} [${videoMirrorCheckGpuSwitch}] or ${cameraEffectsCheckSwitch}.`);
  app.exit(2);
} else {
  // The video mirror check runs without the GPU unless asked. The camera effects check always
  // asks for the GPU and reports itself blocked if Chromium cannot use it.
  if (videoMirrorCheck && !process.argv.includes(videoMirrorCheckGpuSwitch)) app.disableHardwareAcceleration();
  const [name, run] = videoMirrorCheck ? ["Video mirror", runVideoMirrorCheck] : ["Camera effects", runCameraEffectsCheck];
  void run().catch((error: unknown) => {
    dialog.showErrorBox(`${name} check failed to start`, error instanceof Error ? error.message : String(error));
    app.quit();
  });
}
