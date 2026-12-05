import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import { mkdtempSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { closeRecordsDatabase, databasePath, openRecordsDatabase } from "../src/lib/db.mjs";
import { GET, POST } from "../src/app/api/records/route.ts";

const root = mkdtempSync(join(tmpdir(), "rushrace-records-"));
const originalPath = process.env.RUSHRACE_DB_PATH;
let file;
let sequence = 0;
beforeEach(() => {
  closeRecordsDatabase();
  file = join(root, `test-${++sequence}.db`);
  process.env.RUSHRACE_DB_PATH = file;
});
after(() => {
  closeRecordsDatabase();
  if (originalPath === undefined) delete process.env.RUSHRACE_DB_PATH;
  else process.env.RUSHRACE_DB_PATH = originalPath;
  rmSync(root, { recursive: true, force: true });
});
const race = { laps: 3, timeMs: 180000, bestLapMs: 59000, topSpeedKmh: 151.6, driftScore: 123.4 };
const request = (body) => new Request("http://localhost/api/records", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const get = (laps = 3) => GET(new Request(`http://localhost/api/records?laps=${laps}`));

test("invalid filters and malformed submissions are rejected before opening a file", async () => {
  for (const laps of [0, 6, "3.5", "invalid"]) assert.equal((await get(laps)).status, 400);
  for (const body of [null, [], { ...race, bestLapMs: 70000 }, { ...race, topSpeedKmh: 10000 }, { ...race, racerName: "x".repeat(25) }, { ...race, racerName: "a\u0000b" }]) {
    assert.equal((await POST(request(body))).status, 400);
  }
  assert.equal((await POST(new Request("http://localhost/api/records", { method: "POST", body: "{" }))).status, 400);
  assert.throws(() => statSync(file), { code: "ENOENT" });
});

test("first request creates a private database and returns an empty leaderboard", async () => {
  const response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { records: [] });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("real records normalize stats, use prepared statements and survive a fresh process", async () => {
  const name = "Racer '); DROP TABLE --";
  const response = await POST(request({ ...race, racerName: ` ${name} ` }));
  assert.equal(response.status, 201);
  const { record } = await response.json();
  assert.equal(record.racerName, name);
  assert.equal(record.topSpeedKmh, 152);
  assert.equal(record.driftScore, 123);
  assert.ok(Number.isFinite(Date.parse(record.createdAt)));
  closeRecordsDatabase();
  const child = spawnSync(process.execPath, ["--input-type=module", "-e", `import {openRecordsDatabase} from ${JSON.stringify(new URL("../src/lib/db.mjs", import.meta.url).href)}; const db=openRecordsDatabase(); console.log(JSON.stringify(db.list(3))); db.close();`], { encoding: "utf8" });
  assert.equal(child.status, 0, child.stderr);
  assert.deepEqual(JSON.parse(child.stdout), [record]);
  assert.deepEqual((await (await get()).json()).records, [record]);
});

test("ranking returns eight fastest in the requested lap class with stable ties", async () => {
  for (let i = 0; i < 12; i++) {
    assert.equal((await POST(request({ ...race, racerName: `R${i}`, timeMs: 180000 - i * 1000, bestLapMs: 50000 }))).status, 201);
  }
  await POST(request({ ...race, racerName: "Tie", timeMs: 169000, bestLapMs: 50000 }));
  await POST(request({ ...race, laps: 1, timeMs: 60000, bestLapMs: 60000 }));
  const rows = (await (await get()).json()).records;
  assert.equal(rows.length, 8);
  assert.deepEqual(rows.map((r) => r.racerName), ["R11", "Tie", "R10", "R9", "R8", "R7", "R6", "R5"]);
  assert.equal((await (await get(1)).json()).records.length, 1);
});

test("an inaccessible or corrupt database yields 503 and recovers when corrected", async () => {
  mkdirSync(file);
  for (const response of [await get(), await POST(request(race))]) {
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("retry-after"), "30");
    assert.ok(!(await response.text()).includes(root));
  }
  rmSync(file, { recursive: true });
  writeFileSync(file, "not a SQLite database");
  assert.equal((await get()).status, 503);
  rmSync(file);
  assert.equal((await POST(request(race))).status, 201);
});

test("oversized declared and streamed bodies are rejected without opening the database", async () => {
  const declared = new Request("http://localhost/api/records", { method: "POST", headers: { "Content-Length": "5000" }, body: "{}" });
  assert.equal((await POST(declared)).status, 413);
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(4097)); controller.close(); } });
  const streamed = new Request("http://localhost/api/records", { method: "POST", body: stream, duplex: "half" });
  assert.equal((await POST(streamed)).status, 413);
  assert.throws(() => statSync(file), { code: "ENOENT" });
});

test("compatible legacy SQLite records are preserved and normalized", async () => {
  const legacy = new DatabaseSync(file);
  legacy.exec(`CREATE TABLE RaceRecord (id INTEGER PRIMARY KEY AUTOINCREMENT, racerName TEXT NOT NULL, laps INTEGER NOT NULL, timeMs INTEGER NOT NULL, bestLapMs INTEGER NOT NULL, topSpeedKmh INTEGER NOT NULL, driftScore INTEGER NOT NULL, createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO RaceRecord (racerName,laps,timeMs,bestLapMs,topSpeedKmh,driftScore,createdAt) VALUES ('Legacy',3,180000,60000,120,0,1700000000000);`);
  legacy.close();
  const rows = (await (await get()).json()).records;
  assert.equal(rows[0].racerName, "Legacy");
  assert.equal(rows[0].createdAt, new Date(1700000000000).toISOString());
  assert.equal((await POST(request(race))).status, 201);
  assert.equal((await (await get()).json()).records.length, 2);
});

test("unrelated and unsupported databases are not silently overwritten", async () => {
  const other = new DatabaseSync(file);
  other.exec("CREATE TABLE other (id INTEGER); INSERT INTO other VALUES (7)");
  other.close();
  assert.equal((await get()).status, 503);
  const read = new DatabaseSync(file);
  assert.equal(read.prepare("SELECT id FROM other").get().id, 7);
  assert.equal(read.prepare("PRAGMA user_version").get().user_version, 0);
  read.close();
});

test("a consistent online backup includes WAL data and refuses to overwrite files", async () => {
  const db = openRecordsDatabase(file);
  const target = join(root, `backup-${sequence}.db`);
  try {
    db.create({ ...race, racerName: "Backup", topSpeedKmh: 152, driftScore: 123 });
    assert.equal(db.check().records, 1);
    assert.equal(db.backup(target), target);
    assert.throws(() => db.backup(target), { code: "EEXIST" });
    const snapshot = openRecordsDatabase(target);
    try { assert.equal(snapshot.list(3)[0].racerName, "Backup"); } finally { snapshot.close(); }
    assert.equal(statSync(target).mode & 0o777, 0o600);
  } finally { db.close(); }
});

test("standalone and source start resolve to the same file, absolute overrides only", () => {
  assert.equal(databasePath("/app/rushrace", ""), "/app/rushrace/db/custom.db");
  assert.equal(databasePath("/app/rushrace/.next/standalone", ""), "/app/rushrace/db/custom.db");
  assert.equal(databasePath("/app/rushrace", "/var/lib/rushrace/data.db"), "/var/lib/rushrace/data.db");
  assert.throws(() => databasePath("/app/rushrace", "relative.db"), /absolute/);
});

test("check and backup cannot create a missing database", () => {
  assert.throws(() => openRecordsDatabase(file, { create: false }), { code: "ENOENT" });
  assert.throws(() => statSync(file), { code: "ENOENT" });
});
