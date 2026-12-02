import { afterEach, describe, expect, mock, test } from "bun:test";
import { NextRequest } from "next/server";

const findMany = mock(async () => []);
const create = mock(async ({ data }) => ({ id: 1, ...data }));
mock.module("@/lib/db", () => ({ db: { raceRecord: { findMany, create } } }));
const { GET, POST } = await import("../src/app/api/records/route.ts");

afterEach(() => {
  findMany.mockClear();
  create.mockClear();
});

const race = { laps: 3, timeMs: 180000, bestLapMs: 59000, topSpeedKmh: 151.6, driftScore: 123.4 };
const request = (body) => new NextRequest("http://localhost/api/records", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

describe("records API contract", () => {
  test("invalid lap filters do not reach the database", async () => {
    for (const laps of ["0", "6", "3.5", "invalid"]) {
      expect((await GET(new NextRequest(`http://localhost/api/records?laps=${laps}`))).status).toBe(400);
    }
    expect(findMany).not.toHaveBeenCalled();
  });

  test("empty database is a successful empty leaderboard", async () => {
    const response = await GET(new NextRequest("http://localhost/api/records?laps=3"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ records: [] });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  test("invalid submissions cannot create records", async () => {
    for (const body of [null, [], { ...race, bestLapMs: 70000 }, { ...race, topSpeedKmh: 10000 }, { ...race, racerName: "x".repeat(25) }]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(create).not.toHaveBeenCalled();
  });

  test("valid submissions normalize the name and numeric statistics", async () => {
    const response = await POST(request({ ...race, racerName: "  Racer  " }));
    expect(response.status).toBe(201);
    const data = await response.json();
    expect(data.ok).toBe(true);
    expect(data.record).toMatchObject({ racerName: "Racer", topSpeedKmh: 152, driftScore: 123 });
  });

  test("database read failures are a retryable service response, not an empty leaderboard", async () => {
    findMany.mockRejectedValueOnce(new Error("private database details"));
    const response = await GET(new NextRequest("http://localhost/api/records"));
    expect(response.status).toBe(503);
    expect(response.headers.get("retry-after")).toBe("30");
    expect(await response.text()).not.toContain("private database details");
  });

  test("database write failures cannot report a saved score", async () => {
    create.mockRejectedValueOnce(new Error("private database details"));
    const response = await POST(request(race));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ ok: false });
  });
});
