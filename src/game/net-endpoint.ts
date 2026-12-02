/** Resolve the public Socket.IO endpoint without exposing a VPS's internal port. */
export function multiplayerEndpoint(
  location: Pick<Location, "origin" | "hostname" | "port" | "protocol">,
  options: { url?: string; mode?: string; production: boolean },
): { url: string; path: string; transports: ("websocket" | "polling")[] } {
  const legacyServices = options.mode === "vercel";
  const host = location.hostname.includes(":") && !location.hostname.startsWith("[")
    ? `[${location.hostname}]`
    : location.hostname;
  const url = options.url?.trim() || (
    legacyServices || options.production
      ? location.origin
      : location.port === "81"
        ? "/?XTransformPort=3003"
        : `${location.protocol}//${host}:3003`
  );
  return {
    url,
    path: legacyServices ? "/api/racing" : "/socket.io/",
    transports: legacyServices ? ["websocket"] : ["websocket", "polling"],
  };
}
