import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { io } from "socket.io-client";

function request(socket, event, payload = {}) {
  return new Promise((resolve, reject) => {
    socket.timeout(2000).emit(event, payload, (error, result) => error ? reject(error) : resolve(result));
  });
}

async function service(t) {
  const port = 33000 + Math.floor(Math.random() * 10000);
  const url = `http://127.0.0.1:${port}`;
  const server = spawn(process.env.BUN_BIN ?? "bun", ["index.ts"], {
    cwd: "mini-services/racing-service",
    env: { ...process.env, RACING_PORT: String(port), RACING_HOST: "127.0.0.1", RACING_GRACE_MS: "1000" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let startupError;
  server.on("error", error => { startupError = error; });
  server.stdout.on("data", chunk => { output += chunk; });
  server.stderr.on("data", chunk => { output += chunk; });
  t.after(() => server.kill("SIGTERM"));
  let ready = false;
  for (let attempt = 0; attempt < 40; attempt++) {
    if (startupError || server.exitCode != null) break;
    try {
      ready = (await fetch(`${url}/health`)).ok;
      if (ready) break;
    } catch { /* service is still starting */ }
    await delay(100);
  }
  assert.ok(ready, `racing service should start: ${startupError ?? output}`);
  return async () => {
    const socket = io(url, { transports: ["websocket"], reconnection: false, timeout: 1000, autoConnect: false });
    t.after(() => socket.disconnect());
    const connected = once(socket, "connect", { signal: AbortSignal.timeout(2000) });
    socket.connect();
    await connected;
    return socket;
  };
}

test("socket routing, hostile state, and reconnection during a race", { timeout: 15000 }, async (t) => {
  const connect = await service(t);
  let socket = await connect();
  const created = await request(socket, "mp:create", { name: "Racer" });
  assert.equal(created.ok, true);
  const cityRoom = once(socket, "mp:room");
  assert.equal((await request(socket, "mp:settings", { map: "city" })).ok, true);
  assert.equal((await cityRoom)[0].room.map, "city");
  assert.equal((await request(socket, "mp:settings", { map: "unknown" })).ok, false);
  assert.equal((await request(socket, "mp:ready", { ready: true })).ok, true);
  const go = once(socket, "mp:go");
  assert.equal((await request(socket, "mp:start", { laps: 1, trackLength: 500 })).ok, true);
  await go;

  // The old repeated-subtraction normalizer never terminated for this value.
  socket.emit("mp:state", { yaw: 1e308, prog: 0 });
  const pong = once(socket, "mp:pong");
  socket.emit("mp:ping", { t0: Date.now() });
  await Promise.race([pong, delay(2000).then(() => { throw new Error("server blocked on state"); })]);

  socket.disconnect();
  await delay(100);
  socket = await connect();
  const joined = await request(socket, "mp:join", { code: created.code, token: created.token });
  assert.equal(joined.ok, true);
  assert.equal(typeof joined.room.startAt, "number", "racing snapshots retain the original GO deadline");
  assert.ok(joined.room.startAt <= Date.now());
  let ended = false;
  socket.on("mp:results", () => { ended = true; });
  await delay(1400);
  assert.equal(ended, false, "a reconnecting racer must cancel pending all-disconnected results");
  const refreshed = await request(socket, "mp:join", { code: created.code, token: created.token, resumeRace: false });
  assert.equal(refreshed.room.players[0].racing, false);
  assert.equal(refreshed.room.players[0].forfeit, true, "a page reload cannot restart the same racer from zero");
});

test("repeated joins preserve the room, roster, readiness, and host", { timeout: 10000 }, async (t) => {
  const connect = await service(t);
  const host = await connect();
  const created = await request(host, "mp:create", { name: "Host" });
  await request(host, "mp:ready", { ready: true });
  await request(host, "mp:car", { model: "falcon", color: 2 });

  for (const payload of [
    { code: created.code, token: created.token },
    { code: created.code, name: "Retry" },
    { code: created.code, token: created.token },
  ]) {
    const joined = await request(host, "mp:join", payload);
    assert.equal(joined.ok, true);
    assert.equal(joined.pid, created.pid);
    assert.equal(joined.token, created.token);
    assert.equal(joined.room.hostId, created.pid);
    assert.equal(joined.room.players.length, 1);
    assert.equal(joined.room.players[0].name, "Host");
    assert.equal(joined.room.players[0].ready, true);
    assert.equal(joined.room.players[0].car, "falcon");
  }

  const guest = await connect();
  const joined = await request(guest, "mp:join", { code: created.code, name: "Guest" });
  assert.equal(joined.ok, true, "a second client must still find the room after host retries");
  assert.equal(joined.room.players.length, 2);
  assert.equal((await request(host, "mp:settings", { laps: 2 })).ok, true);
  const cooldown = await request(host, "mp:create", { name: "Host" });
  assert.equal(cooldown.ok, false, "joining must not erase the room creation cooldown");
});

test("token takeover keeps the player connected and malformed callbacks cannot crash the server", { timeout: 10000 }, async (t) => {
  const connect = await service(t);
  const previous = await connect();
  const created = await request(previous, "mp:create", { name: "Host" });
  const next = await connect();
  const disconnected = once(previous, "disconnect");
  const joined = await request(next, "mp:join", { code: created.code, token: created.token });
  assert.equal(joined.ok, true);
  await disconnected;

  // Extra Socket.IO event arguments are data, not necessarily ACK callbacks.
  next.emit("mp:ready", { ready: true }, "not-a-callback");
  next.emit("mp:join", { code: created.code, token: created.token }, { invalid: true });
  next.emit("mp:lap", { lap: 1, lapMs: 20000 }, "not-a-callback");
  const state = await request(next, "mp:join", { code: created.code, token: created.token });
  assert.equal(state.ok, true, "malformed packets must not stop the service");
  assert.equal(state.room.players.length, 1);
  assert.equal(state.room.players[0].connected, true);
  assert.equal(state.room.players[0].ready, true);

  const oldPhase = await request(next, "mp:finish", { totalMs: 60000 });
  assert.equal(oldPhase.ok, false);
  assert.equal(oldPhase.retryable, false, "closed-race reports must receive a terminal ACK");
});

test("delayed reports, refreshed spectators, and finish retries preserve results", { timeout: 65000 }, async (t) => {
  const connect = await service(t);
  const socket = await connect();
  const created = await request(socket, "mp:create", { name: "Racer" });
  const guest = await connect();
  const guestJoined = await request(guest, "mp:join", { code: created.code, name: "Guest" });
  await request(socket, "mp:ready", { ready: true });
  await request(guest, "mp:ready", { ready: true });
  const go = once(socket, "mp:go");
  await request(socket, "mp:start", { laps: 2 });
  socket.emit("mp:state", { prog: 0 }); // countdown anchor survives a delayed first race packet
  await go;
  const refreshedGuest = await connect();
  const spectating = await request(refreshedGuest, "mp:join", { code: created.code, token: guestJoined.token, resumeRace: false });
  const guestState = spectating.room.players.find(player => player.id === guestJoined.pid);
  assert.equal(guestState.racing, false);
  assert.equal(guestState.forfeit, true);
  assert.equal(guestState.connected, true);

  const invalidLap = await request(socket, "mp:lap", { lap: 3, lapMs: 20000, prog: 6900 });
  assert.equal(invalidLap.ok, false);
  assert.equal(invalidLap.retryable, false);
  const shortLap = await request(socket, "mp:lap", { lap: 1, lapMs: 1000, prog: 2298 });
  assert.equal(shortLap.ok, false);
  assert.equal(shortLap.retryable, false);

  // A reconnect may deliver the latest state before reliable queued lap reports.
  // Wait for two plausible laps so the test exercises the real server clock.
  await delay(40100);
  socket.emit("mp:state", { prog: 4700 });
  assert.equal((await request(socket, "mp:lap", { lap: 1, lapMs: 20000, prog: 2298 })).ok, true);
  assert.equal((await request(socket, "mp:lap", { lap: 2, lapMs: 20000, prog: 4596 })).ok, true);
  assert.equal((await request(socket, "mp:lap", { lap: 2, lapMs: 20000, prog: 4596 })).ok, true);
  const inconsistent = await request(socket, "mp:finish", { totalMs: 40500 });
  assert.equal(inconsistent.ok, false);
  assert.equal(inconsistent.retryable, false);

  const compiled = once(refreshedGuest, "mp:results", { signal: AbortSignal.timeout(12000) });
  const finish = await request(socket, "mp:finish", { totalMs: 40000, topSpeedKmh: 150, driftScore: 200 });
  assert.equal(finish.ok, true);
  const refreshedWinner = await connect();
  const winningSession = await request(refreshedWinner, "mp:join", { code: created.code, token: created.token, resumeRace: false });
  const winnerState = winningSession.room.players.find(player => player.id === created.pid);
  assert.equal(winnerState.racing, false);
  assert.equal(winnerState.forfeit, false, "a finish earned before reload must be retained");
  const [result] = await compiled;
  assert.equal(result.results.length, 2);
  assert.equal(result.results[0].pid, created.pid);
  assert.equal(result.results[0].pos, 1);
  assert.equal(result.results[0].totalMs, 40000);
  assert.equal(result.results[0].bestLapMs, 20000);
  assert.equal(result.results[1].pid, guestJoined.pid);
  assert.equal(result.results[1].finished, false);
  assert.equal(result.results[1].pos, null);
  const retry = await request(refreshedWinner, "mp:finish", { totalMs: 40000 });
  assert.equal(retry.ok, true, "a lost finish ACK can be retried after results are compiled");
});
