import { alertBackupPart } from "../alerts/alert-backup-part.js";
import { assetBackupPart } from "../assets/asset-backup-part.js";
import { audioRouteBackupPart } from "../audio/audio-route-backup-part.js";
import { dataOverlayBackupPart, dataTemplateBackupPart } from "../data-overlays/data-overlay-backup-parts.js";
import { eventBusSettingsBackupPart } from "../events/event-bus-settings-backup-part.js";
import { moderationBackupPart } from "../moderation/moderation-backup-part.js";
import { moduleConfigBackupPart } from "../overlay-modules/module-config-backup-part.js";
import { surfaceBackupPart } from "../overlay-surfaces/surface-backup-part.js";
import { providerBackupPart } from "../providers/provider-backup-part.js";
import { screenEffectBackupPart, screenEffectSetBackupPart } from "../screen-effects/screen-effect-backup-parts.js";
import { timerBackupPart } from "../timers/timer-backup-part.js";
import type { BackupPart } from "./backup-part.js";

/** Everything a portable backup holds. Restore inserts in this order, so a part comes after the parts it refers to. */
export const backupParts: readonly BackupPart[] = [
  moduleConfigBackupPart,
  surfaceBackupPart,
  assetBackupPart,
  providerBackupPart,
  audioRouteBackupPart,
  alertBackupPart,
  timerBackupPart,
  screenEffectBackupPart,
  screenEffectSetBackupPart,
  eventBusSettingsBackupPart,
  moderationBackupPart,
  dataOverlayBackupPart,
  dataTemplateBackupPart
];
