import { DEFAULT_SETTINGS, type GameSettings } from "./types";

function finiteNumber(value: unknown, fallback: number, min: number, max: number, integer = false): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, integer ? Math.round(value) : value));
}

/** Saved browser data can outlive a release or be corrupted. Only accept known settings. */
export function normalizeSettings(value: unknown): GameSettings {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_SETTINGS };
  }
  const saved = value as Record<string, unknown>;
  const boolean = (key: "assist" | "mouseSteer" | "highParticles" | "shadows") =>
    typeof saved[key] === "boolean" ? saved[key] : DEFAULT_SETTINGS[key];

  return {
    map: saved.map === "canyon" || saved.map === "city" ? saved.map : DEFAULT_SETTINGS.map,
    difficulty: saved.difficulty === "easy" || saved.difficulty === "medium" || saved.difficulty === "hard"
      ? saved.difficulty : DEFAULT_SETTINGS.difficulty,
    assist: boolean("assist"),
    mouseSteer: boolean("mouseSteer"),
    highParticles: boolean("highParticles"),
    shadows: boolean("shadows"),
    cameraMode: finiteNumber(saved.cameraMode, DEFAULT_SETTINGS.cameraMode, 0, 2, true) as GameSettings["cameraMode"],
    laps: finiteNumber(saved.laps, DEFAULT_SETTINGS.laps, 1, 5, true),
    musicVol: finiteNumber(saved.musicVol, DEFAULT_SETTINGS.musicVol, 0, 1),
    sfxVol: finiteNumber(saved.sfxVol, DEFAULT_SETTINGS.sfxVol, 0, 1),
  };
}
