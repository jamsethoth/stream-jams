import type { ConfigurationBackupArchive } from "@stream-jams/core";
import type { BackupScratch } from "./backup-scratch.js";

export type BackupTables = ConfigurationBackupArchive["configuration"]["tables"];
export type BackupRow = Record<string, unknown>;

/**
 * One table of the backup map. Null rules, value ranges, unique keys and references are left out on purpose: the
 * migrated schema owns them, and the scratch database applies them.
 */
export interface BackupTable {
  readonly name: string;
  /** Written by hand, never read from the database, so a new column stays out of archives until someone decides. */
  readonly columns: readonly string[];
  readonly json?: readonly string[];
  /** Row order in an archive. The first column, if left out. */
  readonly orderBy?: readonly string[];
  /** SQL that replaces a column's value on export, for values that mean nothing on another PC. */
  readonly exported?: Readonly<Record<string, string>>;
  /** Archives may omit the table. The migrated database already holds its default rows. */
  readonly optional?: true;
  /** Columns that older archives of the current schema may omit. */
  readonly optionalColumns?: readonly string[];
  /** Retired columns that an archive may still carry. */
  readonly ignoredColumns?: readonly string[];
  /** Columns that never leave this PC, with a placeholder where the schema needs a value. */
  readonly localColumns?: Readonly<Record<string, ((row: BackupRow) => string) | null>>;
  /** Better words than "duplicates the unique key (…)", by the key's columns. */
  readonly duplicate?: Readonly<Record<string, (row: BackupRow) => string>>;
}

/** What one module puts in a backup. It lives beside the repository that owns the tables. */
export interface BackupPart {
  readonly tables: readonly BackupTable[];
  /** Set when an archive must hold all of the tables or none. Returns the blocker for the missing ones. */
  readonly together?: (missing: readonly string[]) => string;
  /** Rules the schema can't hold, plus a read through the module's own code. */
  readonly check?: (scratch: BackupScratch) => void;
}
