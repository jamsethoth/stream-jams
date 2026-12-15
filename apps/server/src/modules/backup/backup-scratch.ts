import type { SQLInputValue } from "node:sqlite";
import { createInMemoryStreamJamsDatabase, type StreamJamsDatabase } from "../db/database.js";
import type { BackupPart, BackupRow, BackupTable, BackupTables } from "./backup-part.js";

/**
 * Checks archive tables by loading them into an in-memory migrated database and reading them back through the modules.
 * Nothing touches the real database. Returns every blocker found; an empty list means the archive can be restored.
 */
export function validateBackupTables(parts: readonly BackupPart[], tables: BackupTables): readonly string[] {
  const database = createInMemoryStreamJamsDatabase();
  try {
    const scratch = new BackupScratch(database, tables);
    const known = new Set(parts.flatMap(part => part.tables.map(table => table.name)));
    for (const name of Object.keys(tables)) if (!known.has(name)) scratch.errors.push(`Unknown backup table "${name}".`);
    // Off during the load, so tables load in any order and every broken reference is reported.
    database.connection.exec("PRAGMA foreign_keys = OFF; BEGIN");
    for (const part of parts) {
      const missing = part.tables.filter(table => tables[table.name] === undefined);
      if (part.together !== undefined && missing.length > 0 && missing.length < part.tables.length) scratch.errors.push(part.together(missing.map(table => table.name)));
      else for (const table of missing) if (table.optional !== true) scratch.errors.push(`Required backup table "${table.name}" is missing.`);
      for (const table of part.tables) scratch.load(table);
    }
    scratch.checkReferences();
    database.connection.exec("COMMIT; PRAGMA foreign_keys = ON");
    for (const part of parts) part.check?.(scratch);
    return scratch.errors;
  } finally { database.close(); }
}

export class BackupScratch {
  readonly errors: string[] = [];
  readonly #loaded = new Map<string, Set<number>>();

  constructor(readonly database: StreamJamsDatabase, readonly tables: BackupTables) {}

  /** The archive rows that are in the scratch database. The others already have a blocker. */
  rows(table: string): { readonly row: BackupRow; readonly at: string }[] {
    const loaded = this.#loaded.get(table);
    return (this.tables[table] ?? []).flatMap((row, index) => loaded?.has(index) === true ? [{ row, at: `${table}[${index}]` }] : []);
  }

  /** The stored row for a module's own row mapper, whose row types hold only unknown values. */
  stored(table: string, key: string, id: unknown): never {
    return this.database.connection.prepare(`SELECT * FROM ${table} WHERE ${key} = ?`).get(id as SQLInputValue) as never;
  }

  /** Runs a module's own read and turns a failure into one blocker that lists everything the module complained about. */
  attempt<T>(at: string, read: () => T): T | null {
    try { return read(); }
    catch (error) { this.errors.push(`${at} failed domain validation: ${describe(error)}.`); return null; }
  }

  load(table: BackupTable): void {
    const rows = this.tables[table.name];
    if (rows === undefined) return;
    const db = this.database.connection;
    const { names, values } = insertShape(table);
    const schema = new Map(db.prepare(`PRAGMA table_info(${table.name})`).all().map(column => [String(column.name), {
      type: String(column.type),
      // SQLite fills in an empty INTEGER PRIMARY KEY, and accepts an empty TEXT one.
      required: column.notnull === 1 || Number(column.pk) > 0
    }]));
    const loaded = new Set<number>();
    this.#loaded.set(table.name, loaded);
    db.prepare(`DELETE FROM ${table.name}`).run();
    const insert = db.prepare(`INSERT INTO ${table.name} (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})`);

    const unusable = rows.map((row, index) => this.#checkValues(table, schema, row, `${table.name}[${index}]`));
    const refused = new Map<number, unknown>();
    for (const [index, row] of rows.entries()) {
      if (unusable[index]!.loadable === false) continue;
      try { insert.run(...values(row)); loaded.add(index); }
      catch (error) {
        refused.set(index, error);
        // Load it without the value rules if possible: the module can then report what else is wrong with the row.
        if (this.#insertIgnoringChecks(() => insert.run(...values(row)))) loaded.add(index);
      }
    }
    if (refused.size === 0 && unusable.every(({ columns }) => columns.size === 0)) return;

    // The insert above decides. This only explains, so a gap here can't block a good archive or let a bad one through.
    const explained = this.#brokenRules(table, unusable.map(({ columns }) => columns));
    this.errors.push(...explained.map(({ text }) => text));
    for (const [index, error] of refused) {
      if (unusable[index]!.columns.size > 0 || explained.some(found => found.index === index)) continue;
      this.errors.push(`${table.name}[${index}] could not be loaded: ${describe(error)}.`);
    }
  }

  /** Reads the archive rows, not the loaded ones, so a row refused for another reason still reports its references. */
  checkReferences(): void {
    const db = this.database.connection;
    for (const table of this.#loaded.keys()) {
      for (const key of db.prepare(`PRAGMA foreign_key_list(${table})`).all()) {
        const [from, parent, to] = [String(key.from), String(key.table), String(key.to)];
        const parents: readonly BackupRow[] = this.tables[parent] ?? db.prepare(`SELECT ${to} FROM ${parent}`).all();
        const known = new Set(parents.map(row => row[to]));
        for (const [index, row] of this.tables[table]!.entries()) {
          if (isBindable(row[from]) && row[from] !== null && !known.has(row[from])) this.errors.push(`${table}[${index}].${from} references missing ${parent} "${String(row[from])}".`);
        }
      }
    }
    // The database has the last word here too.
    if (this.errors.length > 0) return;
    for (const { table, parent } of db.prepare("PRAGMA foreign_key_check").all()) this.errors.push(`${String(table)} references a missing ${String(parent)} row.`);
  }

  /** Reports malformed values. SQLite would silently turn "1" into 1, or keep "" in an INTEGER column. */
  #checkValues(table: BackupTable, schema: ReadonlyMap<string, { readonly type: string; readonly required: boolean }>, row: BackupRow, at: string): { readonly columns: ReadonlySet<string>; readonly loadable: boolean } {
    const missing = table.columns.filter(column => !(column in row) && table.optionalColumns?.includes(column) !== true).sort();
    const extra = Object.keys(row).filter(column => !table.columns.includes(column) && table.ignoredColumns?.includes(column) !== true).sort();
    if (missing.length > 0) this.errors.push(`${at} is missing columns: ${missing.join(", ")}.`);
    if (extra.length > 0) this.errors.push(`${at} contains unsupported columns: ${extra.join(", ")}.`);
    for (const [column, value] of Object.entries(row)) {
      if (!table.columns.includes(column) && !isBindable(value)) this.errors.push(`${at}.${column} must be a string, number, or null.`);
    }
    const columns = new Set(missing);
    let loadable = missing.length === 0;
    for (const column of table.columns) {
      const value = row[column] ?? null;
      if (value === null) {
        if (schema.get(column)?.required !== true || columns.has(column)) continue;
        this.errors.push(`${at}.${column} must not be empty.`);
        loadable = false;
      } else if (!isBindable(value)) {
        this.errors.push(`${at}.${column} must be a string, number, or null.`);
        loadable = false;
      } else if (schema.get(column)?.type === "INTEGER" ? !Number.isSafeInteger(value) : typeof value !== "string") {
        this.errors.push(`${at}.${column} has the wrong value type.`);
        // JSON rules in the schema can't run on a number.
        if (table.json?.includes(column) === true) loadable = false;
      } else if (table.json?.includes(column) === true && !isJson(String(value))) {
        this.errors.push(`${at}.${column} must contain valid JSON.`);
        loadable = false;
      } else continue;
      columns.add(column);
    }
    return { columns, loadable };
  }

  #insertIgnoringChecks(insert: () => unknown): boolean {
    const db = this.database.connection;
    db.exec("PRAGMA ignore_check_constraints = ON");
    try { insert(); return true; }
    // error-provenance: allow expected -- the row breaks another rule too; the caller reports every broken rule
    catch { return false; }
    finally { db.exec("PRAGMA ignore_check_constraints = OFF"); }
  }

  /**
   * SQLite stops at the first rule a row breaks and can't list the rest. A copy of the table without rules holds every
   * row, so each rule of the real table can be asked which rows break it. Unusable values are left empty in the copy,
   * because they are already reported.
   */
  #brokenRules(table: BackupTable, unusable: readonly ReadonlySet<string>[]): { readonly index: number; readonly text: string }[] {
    const db = this.database.connection;
    const rows = this.tables[table.name]!;
    const found: { index: number; text: string }[] = [];
    const at = (index: number) => `${table.name}[${index}]`;
    const info = db.prepare(`PRAGMA table_info(${table.name})`).all().map(column => ({ name: String(column.name), type: String(column.type), key: Number(column.pk) > 0 }));
    const sql = (name: string) => String(db.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(name)?.sql ?? "");

    const { names, values } = insertShape(table);
    db.exec(`CREATE TEMP TABLE staged AS SELECT * FROM ${table.name} WHERE 0`);
    const insert = db.prepare(`INSERT INTO staged (rowid, ${names.join(", ")}) VALUES (?, ${names.map(() => "?").join(", ")})`);
    for (const [index, row] of rows.entries()) insert.run(index, ...values(Object.fromEntries(Object.entries(row).filter(([column]) => !unusable[index]!.has(column)))));

    for (const check of checkExpressions(sql(table.name))) {
      const mentioned = new Set(check.match(/\w+/gu));
      for (const hit of db.prepare(`SELECT rowid AS id FROM staged WHERE NOT (${check})`).all()) {
        const index = Number(hit.id);
        // A rule about an unusable value would only repeat the blocker that value already has.
        if (![...unusable[index]!].some(column => mentioned.has(column))) found.push({ index, text: explainCheck(at(index), check) });
      }
    }

    const keys = db.prepare(`PRAGMA index_list(${table.name})`).all().filter(index => index.unique === 1).map(index => ({
      columns: db.prepare(`PRAGMA index_xinfo(${String(index.name)})`).all().filter(column => column.key === 1).map(column => ({ name: String(column.name), collation: String(column.coll) })),
      where: index.partial === 1 ? sql(String(index.name)).replace(/^[\s\S]*?\bWHERE\b/iu, "") : "1"
    }));
    // A lone INTEGER PRIMARY KEY is the rowid itself, so SQLite lists no index for it.
    const primary = info.filter(column => column.key);
    if (primary.length === 1 && primary[0]!.type === "INTEGER") keys.push({ columns: [{ name: primary[0]!.name, collation: "BINARY" }], where: "1" });
    for (const { columns, where } of keys) {
      const key = columns.map(column => column.name).join(", ");
      const repeats = db.prepare(`SELECT id FROM (
          SELECT rowid AS id, row_number() OVER (PARTITION BY ${columns.map(column => `${column.name} COLLATE ${column.collation}`).join(", ")} ORDER BY rowid) AS nth
          FROM staged WHERE (${where}) AND ${columns.map(column => `${column.name} IS NOT NULL`).join(" AND ")}
        ) WHERE nth > 1`).all();
      for (const hit of repeats) {
        const index = Number(hit.id);
        found.push({ index, text: `${at(index)} ${table.duplicate?.[key]?.(rows[index]!) ?? `duplicates the unique key (${key})`}.` });
      }
    }
    db.exec("DROP TABLE staged");
    return found.sort((left, right) => left.index - right.index);
  }
}

function insertShape(table: BackupTable): { readonly names: readonly string[]; readonly values: (row: BackupRow) => SQLInputValue[] } {
  const local = Object.entries(table.localColumns ?? {}).flatMap(([name, value]) => value === null ? [] : [{ name, value }]);
  return {
    names: [...table.columns, ...local.map(({ name }) => name)],
    values: row => [...table.columns.map(column => (row[column] ?? null) as SQLInputValue), ...local.map(({ value }) => value(row))]
  };
}

/** The text inside each CHECK (...) of a CREATE TABLE statement. Quoted text and comments may hold brackets. */
function checkExpressions(sql: string): string[] {
  const tokens = [...sql.matchAll(/'(?:[^']|'')*'|"[^"]*"|--[^\n]*|\bCHECK\s*\(|[()]/giu)];
  return tokens.flatMap((token, position) => {
    if (!/^CHECK/iu.test(token[0])) return [];
    let depth = 1;
    for (const next of tokens.slice(position + 1)) {
      if (next[0] === ")") depth -= 1;
      else if (next[0].endsWith("(")) depth += 1;
      if (depth === 0) return [sql.slice(token.index + token[0].length, next.index)];
    }
    return [];
  });
}

/** Puts the common rule shapes in plain words. Any other rule is shown as the schema states it. */
function explainCheck(at: string, expression: string): string {
  const check = expression.replace(/\s+/gu, " ").trim();
  const document = /^json_extract\((\w+), '\$\.([\w.]+)'\) IS (\w+)$/u.exec(check);
  if (document !== null) return `${at}.${document[3]} does not match ${document[2]} in its ${document[1]}.`;
  const oneOf = /^(\w+) IN \(([^()]+)\)$/u.exec(check);
  if (oneOf !== null) return `${at}.${oneOf[1]} must be one of: ${oneOf[2]!.replace(/'/gu, "")}.`;
  const range = /^(\w+) BETWEEN (\d+) AND (\d+)$/u.exec(check);
  if (range !== null) return `${at}.${range[1]} must be from ${range[2]} to ${range[3]}.`;
  const compare = /^(\w+) (>=|>|=) (\d+)$/u.exec(check);
  if (compare !== null) return `${at}.${compare[1]} must ${compare[2] === ">=" ? "be at least" : compare[2] === ">" ? "be greater than" : "equal"} ${compare[3]}.`;
  return `${at} breaks the saved-data rule: ${check}.`;
}

function describe(error: unknown): string {
  // The parser quotes the text it failed on, and a stored value may be private.
  if (error instanceof SyntaxError) return "it contains invalid JSON";
  const issues = typeof error === "object" && error !== null && "issues" in error ? error.issues as readonly { readonly path: readonly PropertyKey[]; readonly message: string }[] : [];
  const text = issues.length > 0
    ? issues.map(issue => `${issue.path.length === 0 ? "" : `${issue.path.map(String).join(".")}: `}${issue.message.replace(/\.$/u, "")}`).join("; ")
    : error instanceof Error ? error.message : String(error);
  return text.replace(/\.$/u, "");
}

function isBindable(value: unknown): value is string | number | null {
  return value === null || typeof value === "string" || typeof value === "number";
}

function isJson(value: string): boolean {
  try { JSON.parse(value); return true; }
  // error-provenance: allow expected -- invalid JSON becomes a blocker in the caller
  catch { return false; }
}
