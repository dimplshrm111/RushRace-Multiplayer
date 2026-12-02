import { expect, test } from "bun:test";
import { normalizeSettings } from "../src/game/settings.ts";
import { DEFAULT_SETTINGS, DIFFICULTIES } from "../src/game/types.ts";

test("corrupted saved settings cannot supply invalid UI or physics values", () => {
  for (const invalid of [null, false, 7, "old-format", ["hard"]]) {
    expect(normalizeSettings(invalid)).toEqual(DEFAULT_SETTINGS);
  }
  const normalized = normalizeSettings({
    difficulty: "bogus", map: "missing", assist: "false", mouseSteer: 1,
    highParticles: null, shadows: [], laps: 200, cameraMode: -5,
    musicVol: -0.5, sfxVol: 2, unknown: "discard me",
  });
  expect(normalized).toEqual({ ...DEFAULT_SETTINGS, laps: 5, cameraMode: 0, musicVol: 0, sfxVol: 1 });
  expect(typeof DIFFICULTIES[normalized.difficulty].hint).toBe("string");
  expect(normalizeSettings({ laps: NaN, cameraMode: Infinity, musicVol: "1", sfxVol: -Infinity })).toEqual(DEFAULT_SETTINGS);
  expect(normalizeSettings({ laps: 2.6, cameraMode: 1.6 })).toMatchObject({ laps: 3, cameraMode: 2 });
});

test("valid saved preferences survive loading and defaults remain unchanged", () => {
  const saved = {
    map: "city", difficulty: "hard", assist: false, mouseSteer: true,
    highParticles: false, shadows: false, laps: 4, cameraMode: 2,
    musicVol: 0, sfxVol: 0.35,
  };
  expect(normalizeSettings(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
  const defaults = normalizeSettings({});
  defaults.difficulty = "easy";
  expect(DEFAULT_SETTINGS.difficulty).toBe("medium");
  expect(normalizeSettings({ map: "city" })).toEqual({ ...DEFAULT_SETTINGS, map: "city" });
});
