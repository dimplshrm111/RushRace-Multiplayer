import { closeSync, mkdirSync, openSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

// Next's standalone server changes cwd to .next/standalone. Keep data outside
// disposable build output, including when it is launched directly.
export function databasePath(cwd = process.cwd(), configured = process.env.RUSHRACE_DB_PATH) {
  if (configured) {
    if (!isAbsolute(configured)) throw new Error("RUSHRACE_DB_PATH must be an absolute file path");
    return resolve(configured);
  }
  const root = basename(cwd) === "standalone" && basename(dirname(cwd)) === ".next"
    ? resolve(cwd, "../..") : cwd;
  return resolve(root, "db/custom.db");
}

const columns = "id, racerName, laps, timeMs, bestLapMs, topSpeedKmh, driftScore, createdAt";
const required = columns.split(", ");

function reserveFile(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  closeSync(openSync(path, "wx", 0o600));
}

function initialize(sqlite) {
  sqlite.exec("PRAGMA busy_timeout = 1500; PRAGMA foreign_keys = ON;");
  sqlite.exec("BEGIN IMMEDIATE");
  try {
    const version = sqlite.prepare("PRAGMA user_version").get().user_version;
    if (version !== 0 && version !== 1) throw new Error("Unsupported records database schema version");
    const tables = sqlite.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    const hasRecords = tables.some((table) => table.name === "RaceRecord");
    if (!hasRecords && (version !== 0 || tables.length > 0)) {
      throw new Error("Database is not a recognized RushRace records file");
    }
    sqlite.exec(`CREATE TABLE IF NOT EXISTS RaceRecord (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      racerName TEXT NOT NULL DEFAULT 'RACER' CHECK(length(racerName) BETWEEN 1 AND 24),
      laps INTEGER NOT NULL CHECK(laps BETWEEN 1 AND 5),
      timeMs INTEGER NOT NULL CHECK(timeMs BETWEEN 10000 * laps AND 3600000),
      bestLapMs INTEGER NOT NULL CHECK(bestLapMs >= 10000 AND bestLapMs * laps <= timeMs + laps),
      topSpeedKmh INTEGER NOT NULL CHECK(topSpeedKmh BETWEEN 0 AND 500),
      driftScore INTEGER NOT NULL CHECK(driftScore BETWEEN 0 AND 10000000),
      createdAt TEXT NOT NULL
    )`);
    // A compatible legacy Prisma SQLite table is adopted without replacing rows.
    const actual = sqlite.prepare("PRAGMA table_info('RaceRecord')").all();
    if (!required.every((name) => actual.some((column) => column.name === name)) ||
        !actual.some((column) => column.name === "id" && column.pk === 1 && column.type.toUpperCase() === "INTEGER")) {
      throw new Error("Incompatible RaceRecord table; back up and migrate it manually");
    }
    sqlite.exec("CREATE INDEX IF NOT EXISTS RaceRecord_laps_time_id ON RaceRecord(laps, timeMs, id); PRAGMA user_version = 1; COMMIT");
  } catch (error) {
    sqlite.exec("ROLLBACK");
    throw error;
  }
  sqlite.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL;");
}

function normalize(row) {
  // Prisma's original SQLite adapter may have stored DateTime as epoch ms.
  const value = row.createdAt;
  const timestamp = typeof value === "string" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
    ? value.replace(" ", "T") + "Z" : value;
  const date = new Date(timestamp);
  return { ...row, createdAt: Number.isFinite(date.getTime()) ? date.toISOString() : String(value) };
}

export function openRecordsDatabase(path = databasePath(), { create = true } = {}) {
  // O_EXCL never truncates an existing database. New files are private.
  if (create) {
    try { reserveFile(path); } catch (error) { if (error.code !== "EEXIST") throw error; }
  } else if (!statSync(path).isFile()) {
    throw new Error("Records database path is not a file");
  }
  const sqlite = new DatabaseSync(path);
  try {
    initialize(sqlite);
    const list = sqlite.prepare(`SELECT ${columns} FROM RaceRecord WHERE laps = ? ORDER BY timeMs ASC, id ASC LIMIT ?`);
    const insert = sqlite.prepare(`INSERT INTO RaceRecord (racerName, laps, timeMs, bestLapMs, topSpeedKmh, driftScore, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING ${columns}`);
    return {
      path,
      list(laps, limit = 8) { return list.all(laps, limit).map(normalize); },
      create(data) {
        return normalize(insert.get(data.racerName, data.laps, data.timeMs, data.bestLapMs,
          data.topSpeedKmh, data.driftScore, new Date().toISOString()));
      },
      check() {
        const rows = sqlite.prepare("PRAGMA quick_check").all();
        if (rows.some((row) => row.quick_check !== "ok")) throw new Error("SQLite integrity check failed");
        return { path, records: sqlite.prepare("SELECT COUNT(*) AS count FROM RaceRecord").get().count };
      },
      backup(destination) {
        const target = resolve(destination);
        // VACUUM INTO includes committed WAL data; never copy an active .db alone.
        reserveFile(target);
        try { sqlite.prepare("VACUUM INTO ?").run(target); }
        catch (error) { unlinkSync(target); throw error; }
        return target;
      },
      close() { sqlite.close(); },
    };
  } catch (error) {
    sqlite.close();
    throw error;
  }
}

// Lazy initialization keeps build-time imports and solo gameplay independent
// of disk availability. A failed open is not cached and can be retried.
const key = Symbol.for("rushrace.records.database");
function current() {
  return globalThis[key] ??= openRecordsDatabase();
}
export function closeRecordsDatabase() {
  const connection = globalThis[key];
  if (connection) { delete globalThis[key]; connection.close(); }
}
export const db = {
  raceRecord: {
    findMany({ where, take }) { return current().list(where.laps, take); },
    create({ data }) { return current().create(data); },
  },
};
