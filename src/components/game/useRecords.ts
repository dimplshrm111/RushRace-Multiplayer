"use client";

import { useEffect, useState } from "react";
import type { MapId, RaceRecord } from "@/game/types";

export const RECORDS_UPDATED_EVENT = "canyonrush:records-updated";

type RecordsState = {
  key: string;
  records: RaceRecord[];
  status: "ready" | "error";
};

/** Keep unavailable records distinct from an empty leaderboard. */
export function useRecords(laps: number, map: MapId) {
  const key = `${map}:${laps}`;
  const [state, setState] = useState<RecordsState | null>(null);

  useEffect(() => {
    if (map === "city") return;
    let alive = true;
    let request: AbortController | null = null;
    const refresh = async () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      try {
        const response = await fetch(`/api/records?laps=${laps}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Records unavailable");
        const data: { records?: RaceRecord[] } = await response.json();
        if (!Array.isArray(data.records)) throw new Error("Invalid records response");
        if (alive && !controller.signal.aborted) {
          setState({ key, records: data.records, status: "ready" });
        }
      } catch {
        if (alive && !controller.signal.aborted) {
          setState({ key, records: [], status: "error" });
        }
      }
    };
    void refresh();
    const onRecordsUpdated = () => void refresh();
    window.addEventListener(RECORDS_UPDATED_EVENT, onRecordsUpdated);
    return () => {
      alive = false;
      request?.abort();
      window.removeEventListener(RECORDS_UPDATED_EVENT, onRecordsUpdated);
    };
  }, [laps, map, key]);

  if (map === "city") return { records: [], status: "ready" as const };
  if (state?.key !== key) return { records: [], status: "loading" as const };
  return { records: state.records, status: state.status };
}
