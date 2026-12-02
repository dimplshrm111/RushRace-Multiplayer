import { describe, expect, test } from "bun:test";
import { GameEngine } from "../src/game/engine.ts";
import { DEFAULT_SETTINGS } from "../src/game/types.ts";

const input = { steer: 0, throttle: 1, brake: 0, handbrake: false, boost: false };

// Run the engine's real lifecycle/update methods without constructing WebGL,
// audio, or track geometry. Record physics dt separately from race elapsed time.
function engineFixture(multiplayer = true) {
  const physicsSteps = [];
  const countdown = [];
  const beeps = [];
  const finishes = [];
  const noop = () => {};
  const engine = Object.assign(Object.create(GameEngine.prototype), {
    phase: "title", mpActive: multiplayer, mpSpectating: false, paused: false,
    mpStartAt: null, raceTime: 0, lapStart: 0, recoverT: 0, time: 0,
    countdownT: 0, countdownShown: -99, ghost: [], opponents: [], remotes: [],
    settings: { ...DEFAULT_SETTINGS }, wallWarned: new Set(),
    track: { N: 100, length: 2298, gates: [], resetCityBikes: noop, setActiveStacks: noop },
    physics: { progressS: 0, wrongWay: false, topSpeed: 0, driftScore: 0, nearMisses: 0, place: noop, update: (_input, dt) => physicsSteps.push(dt) },
    car: { group: { visible: true } }, ghostCar: { group: { visible: false } },
    particles: { clearSkids: noop }, scene: { remove: noop },
    audio: { startMusic: noop, setDucked: noop, countdownBeep: go => beeps.push(go) },
    cbs: { onPhaseChange: noop, onCountdown: value => countdown.push(value), onFinish: result => finishes.push(result) },
    loadBest: noop, placeRaceGrid: noop, gateAbs: () => 100, pushStandings: noop,
    updateOpponents: noop, resolveCarCollisions: noop, updateStandings: noop,
    syncCarVisual: noop, emitEffects: noop, recordGhost: noop, playGhost: noop,
    checkGates: noop, applySettings: noop, scatterOpponentsOnTrack: noop,
  });
  return { engine, physicsSteps, countdown, beeps, finishes };
}

describe("race timing independent of rendering and recovery", () => {
  test("a sparse multiplayer frame crosses the server GO deadline and retains missed elapsed time", () => {
    const { engine, countdown, beeps } = engineFixture();
    engine.startMultiplayerRace(3, 0, 4200);
    const start = engine.mpStartAt;
    engine.updateCountdown(1 / 30, start - 1500);
    expect(engine.phase).toBe("countdown");
    expect(countdown.at(-1)).toBe(2);

    // The next frame arrives ten seconds after GO; bounded physics dt must not
    // stretch the 4.2-second countdown or reset this elapsed time to zero.
    engine.updateCountdown(1 / 30, start + 10000);
    expect(engine.phase).toBe("racing");
    expect(engine.raceTime).toBe(10000);
    expect(engine.lapStart).toBe(0);
    expect(countdown.at(-1)).toBe(0);
    expect(beeps.at(-1)).toBe(true);
  });

  test("online race time includes throttled frames, recovery, and pauses without unbounded physics steps", () => {
    const { engine, physicsSteps } = engineFixture();
    engine.startMultiplayerRace(2, 0, 4200);
    const start = engine.mpStartAt;
    engine.updateCountdown(1 / 30, start);
    engine.updateRacing(1 / 30, input, start + 20000);
    expect(engine.raceTime).toBe(20000);
    expect(physicsSteps).toEqual([1 / 30]);

    engine.recoverT = 0.85;
    engine.updateRacing(1 / 30, input, start + 20850);
    expect(engine.raceTime).toBe(20850);
    expect(physicsSteps).toHaveLength(1); // car is still frozen during recovery

    engine.setPaused(true);
    engine.updateRacing(0, input, start + 25000);
    expect(engine.raceTime).toBe(25000); // multiplayer has no local clock pause
    expect(physicsSteps).toHaveLength(1);
  });

  test("late countdown delivery starts at the elapsed server race time", () => {
    const { engine, countdown } = engineFixture();
    const before = performance.now();
    engine.startMultiplayerRace(1, 0, -1200);
    expect(engine.mpStartAt).toBeLessThan(before);
    expect(engine.countdownT).toBeLessThan(0);
    engine.updateCountdown(1 / 30, engine.mpStartAt + 1200);
    expect(engine.phase).toBe("racing");
    expect(engine.raceTime).toBe(1200);
    expect(countdown.at(-1)).toBe(0);
  });

  test("solo countdown and race pause freeze, while recovery remains part of the total", () => {
    const { engine, physicsSteps } = engineFixture(false);
    engine.startRace(3);
    engine.setPaused(true);
    engine.updateCountdown(0, performance.now() + 30000);
    expect(engine.phase).toBe("countdown");
    expect(engine.countdownT).toBe(3);
    engine.setPaused(false);
    engine.updateCountdown(3);
    engine.updateRacing(0.03, input);
    expect(engine.raceTime).toBe(30);

    engine.recoverT = 0.85;
    engine.updateRacing(0.03, input);
    expect(engine.raceTime).toBe(60);
    expect(physicsSteps).toEqual([0.03]);
    engine.setPaused(true);
    engine.updateRacing(0, input, performance.now() + 30000);
    expect(engine.raceTime).toBe(60);
    expect(physicsSteps).toHaveLength(1);
  });

  test("leaving multiplayer or starting solo cannot reuse an old online deadline", () => {
    const { engine } = engineFixture();
    engine.startMultiplayerRace(1, 0, 4200);
    engine.setMultiplayerSession(false);
    expect(engine.mpStartAt).toBeNull();
    engine.mpStartAt = -10000; // stale prior-session state must also be cleared by solo start
    engine.startRace(1);
    expect(engine.mpStartAt).toBeNull();
    engine.updateCountdown(3);
    engine.updateRacing(0.02, input, 100000);
    expect(engine.raceTime).toBe(20);
  });

  test("an aborted race with no completed lap does not invent a best lap from elapsed time", () => {
    const { engine, finishes } = engineFixture();
    engine.startMultiplayerRace(3, 0, 0);
    engine.updateCountdown(1 / 30, engine.mpStartAt + 120000);
    engine.mpAbortRace();
    expect(engine.phase).toBe("finished");
    expect(finishes).toHaveLength(1);
    expect(finishes[0].dnf).toBe(true);
    expect(finishes[0].totalMs).toBe(120000);
    expect(finishes[0].bestLapMs).toBe(0);
    expect(finishes[0].isNewRecord).toBe(false);
  });

  test("an aborted race preserves the fastest completed lap", () => {
    const { engine, finishes } = engineFixture();
    engine.startMultiplayerRace(3, 0, 0);
    engine.updateCountdown(1 / 30, engine.mpStartAt + 120000);
    engine.lapTimes = [64000, 52000];
    engine.lapsDone = 2;
    engine.mpAbortRace();
    expect(finishes).toHaveLength(1);
    expect(finishes[0].dnf).toBe(true);
    expect(finishes[0].bestLapMs).toBe(52000);
    expect(finishes[0].totalMs).toBe(120000);
  });
});
