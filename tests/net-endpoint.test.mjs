import { describe, expect, test } from "bun:test";
import { multiplayerEndpoint } from "../src/game/net-endpoint.ts";

const page = { origin: "https://race.example.com", protocol: "https:", hostname: "race.example.com", port: "" };

describe("multiplayer endpoint", () => {
  test("an HTTPS VPS connects through the same-origin Socket.IO proxy", () => {
    expect(multiplayerEndpoint(page, { production: true })).toEqual({
      url: page.origin, path: "/socket.io/", transports: ["websocket", "polling"],
    });
  });
  test("a configured multiplayer host overrides the production default", () => {
    expect(multiplayerEndpoint(page, { production: true, url: " https://socket.example.com " }).url)
      .toBe("https://socket.example.com");
  });
  test("local development connects directly to the racing service", () => {
    expect(multiplayerEndpoint({ ...page, origin: "http://localhost:3000", protocol: "http:", hostname: "localhost", port: "3000" }, { production: false }).url)
      .toBe("http://localhost:3003");
  });
  test("IPv6 development hosts retain URL brackets", () => {
    expect(multiplayerEndpoint({ ...page, protocol: "http:", hostname: "::1", port: "3000" }, { production: false }).url)
      .toBe("http://[::1]:3003");
  });
  test("existing preview gateway and explicitly selected legacy routing still work", () => {
    expect(multiplayerEndpoint({ ...page, port: "81" }, { production: false }).url).toBe("/?XTransformPort=3003");
    expect(multiplayerEndpoint(page, { production: true, mode: "vercel" }).path).toBe("/api/racing");
  });
});
