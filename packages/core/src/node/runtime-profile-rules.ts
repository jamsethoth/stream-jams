import { existsSync, realpathSync } from "node:fs";
import path from "node:path";

/**
 * The one rule that keeps dev and test runs off the production install (BL-077): where
 * production lives, how a path is compared against it, and which credential prefixes a test
 * run may use. Node-only; the server, the desktop host and test-support all import it.
 */
export const productionPort = 39187;
export const productionCredentialPrefix = "stream-jams";
export const productionAppName = "Stream Jams";
export const testCredentialPrefixPattern = /^stream-jams-test-[A-Za-z0-9_-]{1,64}$/u;

/** `~/.stream-jams`: config, database, assets, backups and logs. */
export function productionRoot(homeDirectory: string): string {
  return path.join(homeDirectory, ".stream-jams");
}

/** `%APPDATA%\Stream Jams`: the installed app's Electron profile. */
export function productionElectronProfile(appData: string): string {
  return path.join(appData, productionAppName);
}

/**
 * Canonical form for containment checks: the nearest existing ancestor is resolved through
 * links and junctions, and Windows paths compare case-insensitively.
 */
export function canonicalPath(target: string, platform: NodeJS.Platform = process.platform): string {
  let existing = path.resolve(target);
  const rest: string[] = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  let resolved: string;
  try { resolved = realpathSync.native(existing); }
  // error-provenance: allow expected -- an unreadable ancestor is compared by its resolved spelling instead
  catch { resolved = existing; }
  const joined = path.join(resolved, ...rest);
  return platform === "win32" ? joined.toLowerCase() : joined;
}

export function isInsideOrEqual(child: string, parent: string, platform: NodeJS.Platform = process.platform): boolean {
  const relative = path.relative(canonicalPath(parent, platform), canonicalPath(child, platform));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}
