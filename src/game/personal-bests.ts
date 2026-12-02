import type { MapId } from "./types";

export interface BestData {
  totalMs: number;
  bestLapMs: number;
  splits: number[];
  laps: number;
}

type StorageAccess = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function personalBestKeys(map: MapId, laps: number) {
  // Keep the extended city circuit separate from its original shorter route.
  const suffix = map === "city" ? ".city.v2" : "";
  const legacyBest = `canyonrush.best.v1${suffix}`;
  const legacyGhost = `canyonrush.ghost.v1${suffix}`;
  return {
    best: `${legacyBest}.laps.${laps}`,
    ghost: `${legacyGhost}.laps.${laps}`,
    legacyBest,
    legacyGhost,
  };
}

function validBest(value: unknown, laps: number): value is BestData {
  if (!value || typeof value !== "object") return false;
  const data = value as Partial<BestData>;
  return data.laps === laps && Number.isInteger(laps) && laps >= 1 && laps <= 5 &&
    typeof data.totalMs === "number" && Number.isFinite(data.totalMs) && data.totalMs > 0 &&
    typeof data.bestLapMs === "number" && Number.isFinite(data.bestLapMs) && data.bestLapMs > 0 &&
    data.bestLapMs * laps <= data.totalMs + laps &&
    Array.isArray(data.splits) && data.splits.every((split) =>
      typeof split === "number" && Number.isFinite(split) && split >= 0);
}

/** Read only the selected track and lap class, preserving a valid legacy record. */
export function loadPersonalBest(map: MapId, laps: number, storage: StorageAccess = localStorage): BestData | null {
  const keys = personalBestKeys(map, laps);
  for (const key of [keys.best, keys.legacyBest]) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const data: unknown = JSON.parse(raw);
      if (validBest(data, laps)) return data;
    } catch {
      // Corrupt or unavailable browser storage must not stop a race.
    }
  }
  return null;
}

export function savePersonalBest(map: MapId, data: BestData, storage: StorageAccess = localStorage): void {
  if (!validBest(data, data.laps)) return;
  try {
    storage.setItem(personalBestKeys(map, data.laps).best, JSON.stringify(data));
  } catch {
    // Private browsing or a full storage quota should not prevent playing.
  }
}

/** Reset this track's records and ghosts without erasing the other track. */
export function clearPersonalBests(map: MapId, storage: StorageAccess = localStorage): void {
  try {
    for (let laps = 1; laps <= 5; laps++) {
      const keys = personalBestKeys(map, laps);
      storage.removeItem(keys.best);
      storage.removeItem(keys.ghost);
    }
    const keys = personalBestKeys(map, 1);
    storage.removeItem(keys.legacyBest);
    storage.removeItem(keys.legacyGhost);
  } catch {
    // Storage may be disabled by the browser.
  }
}
