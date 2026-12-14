import { isAbsolute, join } from "node:path";
import { isInsideOrEqual, productionAppName, productionElectronProfile } from "@stream-jams/core/runtime-profile-rules";
import type { RuntimeProfileName } from "@stream-jams/server/runtime-profile";
import { appUserModelId, devAppUserModelId } from "./app-identity.js";

export const devAppName = "Stream Jams Dev";

export interface DesktopProfileIdentity {
  readonly appName: string;
  readonly appUserModelId: string;
  readonly trayLabel: string;
  readonly isolated: boolean;
}

/** Dev and test share one identity, so they never group with, or take the lock of, the installed app. */
export function desktopProfileIdentity(profile: RuntimeProfileName): DesktopProfileIdentity {
  return profile === "production"
    ? { appName: productionAppName, appUserModelId, trayLabel: "Stream Jams", isolated: false }
    : { appName: devAppName, appUserModelId: devAppUserModelId, trayLabel: "Stream Jams (Dev)", isolated: true };
}

/**
 * Chooses the Electron profile. An explicit override wins (it must be absolute); otherwise
 * dev and test get `%APPDATA%\Stream Jams Dev`. Dev and test refuse the production profile, also when a link or junction leads to it.
 */
export function resolveDesktopUserData(profile: RuntimeProfileName, appData: string, override: string | undefined, platform: NodeJS.Platform = process.platform): string | undefined {
  if (override !== undefined && (override.trim() === "" || !isAbsolute(override))) throw new Error("STREAM_JAMS_DESKTOP_USER_DATA_PATH must be absolute.");
  if (profile === "production") return override;
  const chosen = override ?? join(appData, devAppName);
  const production = productionElectronProfile(appData);
  if (isInsideOrEqual(chosen, production, platform)) {
    throw new Error(`The ${profile} profile refuses the production Electron profile (${production}).`);
  }
  return chosen;
}

/**
 * Dev may place the desktop overlay only on the dev display (the Parsec virtual display by
 * default), so dev overlays cannot appear on a monitor production OBS captures. No match means
 * no display: the overlay cannot be enabled. Test runs keep every display, because overlay tests
 * need one on any runner, unless STREAM_JAMS_DEV_DISPLAY_LABEL confines them as well.
 */
export function allowedDesktopDisplays<T extends { readonly label: string }>(displays: readonly T[], profile: RuntimeProfileName, environment: NodeJS.ProcessEnv = process.env): T[] {
  const configured = environment.STREAM_JAMS_DEV_DISPLAY_LABEL?.trim();
  if (profile === "production" || (profile === "test" && !configured)) return [...displays];
  const wanted = (configured || "Parsec").toLowerCase();
  return displays.filter(display => display.label.toLowerCase().includes(wanted));
}
