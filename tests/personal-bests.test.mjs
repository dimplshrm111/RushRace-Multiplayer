import { describe, expect, test } from "bun:test";
import { clearPersonalBests, loadPersonalBest, personalBestKeys, savePersonalBest } from "../src/game/personal-bests.ts";

function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}
const best = (laps, totalMs = 60000 * laps) => ({ laps, totalMs, bestLapMs: 60000, splits: [10000, 30000] });

describe("personal best race classes", () => {
  test("one-lap records cannot replace three-lap or other-track records", () => {
    const db = storage();
    savePersonalBest("canyon", best(1), db);
    expect(loadPersonalBest("canyon", 3, db)).toBeNull();
    savePersonalBest("canyon", best(3), db);
    savePersonalBest("city", best(3, 210000), db);
    expect(loadPersonalBest("canyon", 1, db).totalMs).toBe(60000);
    expect(loadPersonalBest("canyon", 3, db).totalMs).toBe(180000);
    expect(loadPersonalBest("city", 3, db).totalMs).toBe(210000);
  });

  test("legacy records are read only for the recorded lap count", () => {
    const db = storage();
    db.setItem(personalBestKeys("city", 1).legacyBest, JSON.stringify(best(1)));
    expect(loadPersonalBest("city", 1, db)).toEqual(best(1));
    expect(loadPersonalBest("city", 3, db)).toBeNull();
    expect(loadPersonalBest("canyon", 1, db)).toBeNull();
  });

  test("corrupt JSON and totals previously contaminated by another lap count are ignored", () => {
    const db = storage();
    const keys = personalBestKeys("canyon", 3);
    db.setItem(keys.best, "broken JSON");
    db.setItem(keys.legacyBest, JSON.stringify(best(3, 60000)));
    expect(loadPersonalBest("canyon", 3, db)).toBeNull();
    expect(() => loadPersonalBest("city", 1, { getItem() { throw new Error("Storage disabled"); } })).not.toThrow();
  });

  test("reset removes all classes and ghosts only for the chosen track", () => {
    const db = storage();
    for (const map of ["canyon", "city"]) {
      for (const laps of [1, 3, 5]) {
        const keys = personalBestKeys(map, laps);
        savePersonalBest(map, best(laps), db);
        db.setItem(keys.ghost, "[]");
        db.setItem(keys.legacyBest, JSON.stringify(best(laps)));
        db.setItem(keys.legacyGhost, "[]");
      }
    }
    clearPersonalBests("city", db);
    for (const laps of [1, 3, 5]) {
      expect(loadPersonalBest("city", laps, db)).toBeNull();
      expect(db.getItem(personalBestKeys("city", laps).ghost)).toBeNull();
      expect(loadPersonalBest("canyon", laps, db)).not.toBeNull();
    }
    expect(db.getItem(personalBestKeys("city", 1).legacyGhost)).toBeNull();
    expect(db.getItem(personalBestKeys("canyon", 1).legacyGhost)).toBe("[]");
  });
});
