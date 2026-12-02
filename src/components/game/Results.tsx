"use client";

import { Loader2, RotateCcw, Users } from "lucide-react";
import { useGameStore } from "@/game/store";
import { useMPStore } from "@/game/net-store";
import {
  DIFFICULTIES,
  MAP_NAMES,
  formatTime,
  type ResultsData,
  type StandingEntry,
} from "@/game/types";
import { useRecords } from "./useRecords";

function Stat({ label, value, big = false }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="rounded-lg border-2 border-[#2b1c12] bg-[rgba(255,246,230,0.9)] px-3 py-2 text-center shadow">
      <div className="text-[9px] font-black tracking-[0.25em] text-[#8a6a4e]">{label}</div>
      <div className={`font-[family-name:var(--font-bungee)] leading-tight text-[#2b1c12] ${big ? "text-2xl" : "text-lg"}`}>{value}</div>
    </div>
  );
}

function StandingsRow({ entry, final = false }: { entry: StandingEntry; final?: boolean }) {
  return (
    <div
      className={`flex items-center gap-2 rounded px-2 py-1 text-xs font-bold ${
        entry.isPlayer ? "bg-[rgba(240,100,30,0.25)] text-[#fff6e6]" : "text-[#fff6e6]"
      }`}
    >
      <span className="w-4 text-right font-[family-name:var(--font-bungee)] text-[#ffb020]">{final && entry.timeMs == null ? "—" : entry.pos}</span>
      <span className="h-3 w-3 shrink-0 rounded-full border border-[#fff6e6]" style={{ backgroundColor: entry.color }} />
      <span className="flex-1 truncate">{entry.name}</span>
      <span className="tabular-nums text-[11px]">
        {entry.timeMs != null ? formatTime(entry.timeMs) : <span className="text-[#c9a06a]">{final ? "DNF" : "RACING…"}</span>}
      </span>
    </div>
  );
}

export interface ResultsMPProps {
  isMultiplayer: boolean;
  isHost: boolean;
  roomPhase: string;
  onRematch: () => void;
  onLobby: () => void;
}

export function Results({
  data,
  onRetry,
  onTitle,
  mp,
  recordSaveStatus = "idle",
}: {
  data: ResultsData;
  onRetry: () => void;
  onTitle: () => void;
  mp?: ResultsMPProps;
  recordSaveStatus?: "idle" | "saving" | "saved" | "error";
}) {
  const settings = useGameStore((s) => s.settings);
  const standings = useGameStore((s) => s.standings);
  const finalResults = useMPStore((s) => s.finalResults);
  const myId = useMPStore((s) => s.myId);
  const { records, status: recordsStatus } = useRecords(data.laps, settings.map);

  const isMP = !!mp?.isMultiplayer;
  const finalRows: StandingEntry[] = isMP
    ? (finalResults ?? []).map((r, i) => ({
        pos: r.pos ?? i + 1,
        name: r.name,
        isPlayer: r.pid === myId,
        color: r.color,
        timeMs: r.totalMs ?? null,
      }))
    : [];

  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center overflow-y-auto bg-[rgba(43,28,18,0.55)] p-4 backdrop-blur-[2px]">
      <div className="result-anim my-auto max-h-[92vh] overflow-y-auto settings-scroll w-full max-w-lg rounded-xl border-[3px] border-[#2b1c12] bg-[#fff6e6] bg-gradient-to-b from-[#ffb020]/25 to-[#fff6e6] p-4 sm:p-5 shadow-2xl">
        <div className="text-center">
          {data.isNewRecord && (
            <div className="mx-auto mb-2 inline-block -rotate-2 rounded bg-[#2f9e63] px-3 py-1 text-xs font-black tracking-[0.25em] text-[#fff6e6] shadow-lg">
              ★ NEW RECORD ★
            </div>
          )}
          {data.dnf && (
            <div className="mx-auto mb-2 inline-block -rotate-1 rounded bg-[#d64530] px-3 py-1 text-xs font-black tracking-[0.25em] text-[#fff6e6] shadow-lg">
              DID NOT FINISH
            </div>
          )}
          <h2 className="font-[family-name:var(--font-bungee)] text-5xl leading-none text-[#f0641e] [text-shadow:0_3px_0_#2b1c12]">
            {data.dnf ? "RACE OVER" : data.position === 1 ? "VICTORY!" : "FINISH!"}
          </h2>
          <div className="mt-1 flex items-center justify-center gap-2 text-[10px] font-black tracking-[0.3em] text-[#8a6a4e]">
            <span
              className="inline-block rounded bg-[#2b1c12] px-2 py-0.5 font-[family-name:var(--font-bungee)] text-sm tracking-normal text-[#ffb020]"
              aria-label={data.dnf ? "Did not finish" : `Finished position ${data.position} of ${data.totalCars}`}
            >
              {data.dnf ? "DNF" : `P${data.position}/${data.totalCars}`}
            </span>
            <span>
              {MAP_NAMES[settings.map]} ·{" "}
              {isMP ? "MULTIPLAYER" : DIFFICULTIES[settings.difficulty].label} · {data.laps} LAP{data.laps > 1 ? "S" : ""}
            </span>
          </div>
        </div>

        {/* live / final race standings */}
        <div className="mt-3 rounded-lg border-2 border-[#2b1c12] bg-[rgba(43,28,18,0.82)] p-2 text-[#fff6e6]">
          <div className="mb-1 flex items-center justify-between px-1">
            <span className="text-[10px] font-black tracking-[0.25em] text-[#ffb020]">
              {isMP ? (finalResults ? "FINAL RESULTS" : "RACE STANDINGS") : "RACE STANDINGS"}
            </span>
            {isMP && !finalResults && (
              <span className="flex items-center gap-1 text-[9px] font-bold text-[#c9a06a]">
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden /> waiting for the field…
              </span>
            )}
          </div>
          <div className="flex flex-col gap-0.5">
            {(isMP && finalRows.length ? finalRows : standings).map((e, i) => (
              <StandingsRow key={e.name + i} entry={e} final={isMP && finalResults != null} />
            ))}
          </div>
          {isMP && finalResults && finalResults.some((r) => !r.finished) && (
            <div className="mt-1 px-1 text-[9px] font-bold text-[#c9a06a]">DNF = did not finish</div>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
          <div className="col-span-2 sm:col-span-3">
            <Stat label="TOTAL TIME" value={data.dnf ? "—" : formatTime(data.totalMs)} big />
          </div>
          <Stat label="BEST LAP" value={data.bestLapMs > 0 ? formatTime(data.bestLapMs) : "—"} />
          <Stat label="TOP SPEED" value={`${data.topSpeedKmh} KM/H`} />
          <Stat label="DRIFT SCORE" value={String(data.driftScore)} />
          <Stat label="NEAR MISSES" value={String(data.nearMisses)} />
          <Stat label="BIG AIRS" value={String(data.bigAirCount)} />
          <Stat label="BEST SET" value={isMP ? "ONLINE" : settings.laps === data.laps ? "THIS CLASS" : `${settings.laps}L`} />
        </div>

        <div className="mt-3 rounded-lg border-2 border-[#2b1c12] bg-[rgba(43,28,18,0.82)] p-3 text-[#fff6e6]">
          <div className="mb-1 text-[10px] font-black tracking-[0.25em] text-[#ffb020]">CASUAL RECORDS — {data.laps} LAP{data.laps > 1 ? "S" : ""}</div>
          <div className="max-h-28 overflow-y-auto settings-scroll pr-1">
            {settings.map === "city" ? (
              <div className="py-1 text-xs font-bold text-[#c9a06a]">CITY PERSONAL BESTS ARE SAVED ON THIS DEVICE</div>
            ) : recordsStatus === "loading" ? (
              <div className="py-1 text-xs font-bold text-[#c9a06a]">LOADING…</div>
            ) : recordsStatus === "error" ? (
              <div role="status" className="py-1 text-xs font-bold text-[#c9a06a]">ONLINE RECORDS ARE TEMPORARILY UNAVAILABLE</div>
            ) : records.length === 0 ? (
              <div className="py-1 text-xs font-bold text-[#c9a06a]">NO RECORDS</div>
            ) : (
              records.slice(0, 5).map((r, i) => (
                <div key={r.id} className="flex items-baseline justify-between gap-2 py-0.5 text-xs font-bold">
                  <span className="text-[#ffb020]">{i + 1}.</span>
                  <span className="flex-1 truncate">{r.racerName}</span>
                  <span className="tabular-nums">{formatTime(r.timeMs)}</span>
                </div>
              ))
            )}
          </div>
          {settings.map === "canyon" && recordSaveStatus === "saving" && <p role="status" className="mt-2 text-[11px] font-bold text-[#c9a06a]">Saving your online record…</p>}
          {settings.map === "canyon" && recordSaveStatus === "error" && <p role="status" className="mt-2 text-[11px] font-bold text-[#ffb0a5]">Your online record could not be saved. Personal bests remain on this device.</p>}
        </div>

        {/* actions */}
        {isMP && mp ? (
          <div className="mt-4 flex flex-col items-center gap-2">
            <div className="flex flex-wrap items-center justify-center gap-3">
              {mp.isHost ? (
                <button
                  type="button"
                  onClick={mp.onRematch}
                  disabled={mp.roomPhase !== "results"}
                  className="-skew-x-6 rounded-md border-2 border-[#2b1c12] bg-[#f0641e] px-6 py-3 font-[family-name:var(--font-bungee)] text-xl text-[#fff6e6] shadow-[0_5px_0_#2b1c12] transition-all hover:translate-y-0.5 hover:shadow-[0_3px_0_#2b1c12] active:translate-y-1 active:shadow-none disabled:opacity-50"
                >
                  <span className="flex skew-x-6 items-center gap-2">
                    <RotateCcw className="h-5 w-5" aria-hidden /> REMATCH
                  </span>
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-md border-2 border-dashed border-[rgba(43,28,18,0.4)] px-4 py-3 text-xs font-bold text-[#5a3c28]">
                  <Users className="h-4 w-4" aria-hidden />
                  {mp.roomPhase === "results"
                    ? "Host can launch the rematch"
                    : "Waiting for the race to wrap up…"}
                </div>
              )}
              <button
                type="button"
                onClick={mp.onLobby}
                className="-skew-x-6 rounded-md border-2 border-[#2b1c12] bg-[#fff6e6] px-6 py-3 text-sm font-black tracking-wider text-[#2b1c12] shadow-[0_5px_0_#2b1c12] transition-all hover:translate-y-0.5 hover:shadow-[0_3px_0_#2b1c12] active:translate-y-1 active:shadow-none"
              >
                <span className="block skew-x-6">LOBBY</span>
              </button>
            </div>
            <p className="text-[10px] font-semibold text-[#5a3c28]/80">
              The room stays open — same code, same drivers.
            </p>
          </div>
        ) : (
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onRetry}
              className="-skew-x-6 rounded-md border-2 border-[#2b1c12] bg-[#f0641e] px-6 py-3 font-[family-name:var(--font-bungee)] text-xl text-[#fff6e6] shadow-[0_5px_0_#2b1c12] transition-all hover:translate-y-0.5 hover:shadow-[0_3px_0_#2b1c12] active:translate-y-1 active:shadow-none"
            >
              <span className="block skew-x-6">RETRY</span>
            </button>
            <button
              type="button"
              onClick={onTitle}
              className="-skew-x-6 rounded-md border-2 border-[#2b1c12] bg-[#fff6e6] px-6 py-3 text-sm font-black tracking-wider text-[#2b1c12] shadow-[0_5px_0_#2b1c12] transition-all hover:translate-y-0.5 hover:shadow-[0_3px_0_#2b1c12] active:translate-y-1 active:shadow-none"
            >
              <span className="block skew-x-6">TITLE</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
