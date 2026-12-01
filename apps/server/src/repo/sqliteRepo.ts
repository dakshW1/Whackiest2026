import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { MemoryRepo } from "./memoryRepo";

/**
 * SQLite storage: one file on disk, no server, no extra package (Node's built-in node:sqlite).
 *
 * It is MemoryRepo with write-through persistence. Every collection in MemoryRepo is a Map, so each
 * one is swapped for a SavedMap that mirrors set / delete / clear into a `docs` table
 * (collection, key, JSON). Reads stay in memory and are as fast as before; on start-up the maps are
 * loaded back in their original order (rowid), so "latest consent" and audit order survive a restart.
 *
 * Privacy: secure_delete overwrites removed rows, so "Delete all data" and the 24-hour transcript
 * purge don't leave old text in free pages of the file.
 */
class Store {
  private readonly db: DatabaseSync;
  private readonly upsert: StatementSync;
  private readonly remove: StatementSync;
  private readonly wipe: StatementSync;
  private readonly load: StatementSync;

  constructor(readonly file: string) {
    if (file !== ":memory:") mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA secure_delete = ON;
      CREATE TABLE IF NOT EXISTS docs (
        coll TEXT NOT NULL,
        k    TEXT NOT NULL,
        v    TEXT NOT NULL,
        PRIMARY KEY (coll, k)
      );
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      INSERT OR IGNORE INTO meta (key, value) VALUES ('schema', '1');
    `);
    // ON CONFLICT … DO UPDATE keeps the row's rowid, matching Map.set on an existing key (order unchanged).
    this.upsert = this.db.prepare("INSERT INTO docs (coll, k, v) VALUES (?, ?, ?) ON CONFLICT (coll, k) DO UPDATE SET v = excluded.v");
    this.remove = this.db.prepare("DELETE FROM docs WHERE coll = ? AND k = ?");
    this.wipe = this.db.prepare("DELETE FROM docs WHERE coll = ?");
    this.load = this.db.prepare("SELECT k, v FROM docs WHERE coll = ? ORDER BY rowid");
  }

  put(coll: string, k: string, v: unknown) { this.upsert.run(coll, k, JSON.stringify(v)); }
  del(coll: string, k: string) { this.remove.run(coll, k); }
  clear(coll: string) { this.wipe.run(coll); }
  rows(coll: string) { return this.load.all(coll) as { k: string; v: string }[]; }
  count() { return (this.db.prepare("SELECT COUNT(*) AS n FROM docs").get() as { n: number }).n; }
  close() { if (this.db.isOpen) this.db.close(); }
}

/** A Map that writes every change through to SQLite. */
class SavedMap<V> extends Map<string, V> {
  private store?: Store;
  private coll = "";

  attach(store: Store, coll: string) {
    this.store = store; this.coll = coll;
    for (const { k, v } of store.rows(coll)) super.set(k, JSON.parse(v) as V);
    return this;
  }
  override set(k: string, v: V) {
    super.set(k, v);
    this.store?.put(this.coll, k, v);
    return this;
  }
  override delete(k: string) {
    const had = super.delete(k);
    if (had) this.store?.del(this.coll, k);
    return had;
  }
  override clear() {
    super.clear();
    this.store?.clear(this.coll);
  }
}

export class SqliteRepo extends MemoryRepo {
  private readonly store: Store;

  constructor(file: string) {
    super();
    const store = new Store(file === ":memory:" ? file : resolve(file));
    // Swap each of MemoryRepo's Maps for a SavedMap loaded from the file. The field name is the collection name.
    const self = this as unknown as Record<string, unknown>;
    for (const [name, value] of Object.entries(self)) {
      if (value instanceof Map && !(value instanceof SavedMap)) self[name] = new SavedMap().attach(store, name);
    }
    this.store = store;
    process.once("exit", () => store.close());
  }

  /** Path of the database file (for the health check and logs). */
  get file() { return this.store.file; }
  /** Rows across every collection. */
  size() { return this.store.count(); }
  close() { this.store.close(); }
}
