import { db } from "../../../lib/db.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MIN_LAPS = 1;
const MAX_LAPS = 5;
const MIN_TIME_MS = 10_000;
const MAX_TIME_MS = 3_600_000;
const MAX_NAME_LENGTH = 24;
const MAX_BODY_BYTES = 4096;
const LEADERBOARD_SIZE = 8;

function badRequest(error: string) {
  return Response.json({ ok: false, error }, { status: 400 });
}
function unavailable() {
  return Response.json(
    { ok: false, error: "Shared records are temporarily unavailable. Please try again later." },
    { status: 503, headers: { "Cache-Control": "no-store", "Retry-After": "30" } },
  );
}
function isIntInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}
function finiteInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

// Limit streamed bodies too, not only client-provided Content-Length.
async function readBody(request: Request): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new Error("Missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let length = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        throw new RangeError("Body too large");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return JSON.parse(text);
  } finally {
    reader.releaseLock();
  }
}

/** GET /api/records?laps=3 — eight fastest times, stable order for ties. */
export async function GET(request: Request) {
  const lapsParam = new URL(request.url).searchParams.get("laps");
  const laps = lapsParam === null || lapsParam === "" ? 3 : Number(lapsParam);
  if (!isIntInRange(laps, MIN_LAPS, MAX_LAPS)) {
    return badRequest("Query param 'laps' must be an integer between 1 and 5.");
  }
  try {
    const records = db.raceRecord.findMany({ where: { laps }, take: LEADERBOARD_SIZE });
    return Response.json({ records }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[records] Database read failed");
    return unavailable();
  }
}

/** POST /api/records — casual, client-submitted Canyon scores. */
export async function POST(request: Request) {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    return Response.json({ ok: false, error: "Request body is too large." }, { status: 413 });
  }
  let body: unknown;
  try { body = await readBody(request); }
  catch (error) {
    if (error instanceof RangeError) {
      return Response.json({ ok: false, error: "Request body is too large." }, { status: 413 });
    }
    return badRequest("Request body must be valid JSON.");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return badRequest("Request body must be a JSON object.");
  }
  const { laps, timeMs, bestLapMs, topSpeedKmh, driftScore, racerName: name } = body as Record<string, unknown>;
  if (!isIntInRange(laps, MIN_LAPS, MAX_LAPS)) return badRequest("'laps' must be an integer between 1 and 5.");
  if (!isIntInRange(timeMs, MIN_TIME_MS * laps, MAX_TIME_MS)) return badRequest("'timeMs' is outside the valid race-time range.");
  if (!isIntInRange(bestLapMs, MIN_TIME_MS, MAX_TIME_MS) || bestLapMs * laps > timeMs + laps) {
    return badRequest("'bestLapMs' is inconsistent with the total time.");
  }
  if (!finiteInRange(topSpeedKmh, 0, 500)) return badRequest("'topSpeedKmh' must be between 0 and 500.");
  if (!finiteInRange(driftScore, 0, 10_000_000)) return badRequest("'driftScore' must be between 0 and 10000000.");
  if (name != null && typeof name !== "string") return badRequest("'racerName' must be a string.");
  const racerName = (typeof name === "string" ? name.trim() : "") || "RACER";
  if (racerName.length > MAX_NAME_LENGTH || Array.from(racerName).some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) {
    return badRequest("'racerName' must be at most 24 characters and contain no control characters.");
  }
  try {
    const record = db.raceRecord.create({ data: {
      racerName, laps, timeMs, bestLapMs, topSpeedKmh: Math.round(topSpeedKmh), driftScore: Math.round(driftScore),
    } });
    return Response.json({ ok: true, record }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    console.error("[records] Database write failed");
    return unavailable();
  }
}
