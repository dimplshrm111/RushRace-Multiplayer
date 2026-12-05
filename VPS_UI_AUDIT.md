# SQLite follow-up (supersedes earlier PostgreSQL instructions)

The user clarified that no managed database is wanted. The current revision uses Node's built-in SQLite with the default `db/custom.db`. Prisma, PostgreSQL migrations and their dependency chain have been removed. The prior audit below is historical; its database and dependency findings describe the earlier revision, not the current design.

Eleven real SQLite/API tests passed in Node 22.16.0: initialization, validation, sorting, process restart persistence, legacy compatibility, failure recovery, streamed body limits, backups and stable paths. The exact tested database/API/test source blobs are used in this follow-up. Full Next.js build, Bun frozen install and dependency audit could not be rerun in the current offline environment. The VPS deployment has not been performed.

# RushRace / Canyon Rush — VPS and UI repair audit

Reviewed 2 December 2026, starting from `main` commit `9241fbc`.

This revision prepares the existing game for a single VPS with PostgreSQL and a same-origin reverse proxy. No VPS deployment or merge into `main` was performed. The detailed installation commands are in [DEPLOYMENT.md](./DEPLOYMENT.md).

## Fixed issues, in review order

| # | Area | Gap found | Result of the fix |
| --- | --- | --- | --- |
| 1 | VPS networking | Production clients dialed public port 3003, conflicting with normal HTTPS proxy deployment. | Production defaults to the game origin and `/socket.io/`; Nginx/Caddy route that path to the private multiplayer service. Explicit endpoint overrides and development routing remain supported. |
| 2 | Startup | The web process could inherit the machine's `HOSTNAME`; racing port variables were inconsistent. | Web and racing processes default to loopback, with documented `WEB_HOST`, `PORT`, `RACING_HOST`, and `RACING_PORT` settings. |
| 3 | Process lifecycle | Starting/stopping the foreground runner could leave one service running after its sibling failed. | The runner checks prerequisites, tracks child processes, propagates failures, and stops both services on termination. It does not install or rebuild on startup. |
| 4 | Database deployment | Earlier deployment guidance described SQLite despite a PostgreSQL Prisma schema. | Documentation uses PostgreSQL and the committed migrations; `db:deploy` runs `prisma migrate deploy`. |
| 5 | Socket robustness | A malformed acknowledgement argument could throw and terminate the multiplayer process. | Runtime callback checks protect all reply paths; the integration suite reproduces the malformed calls and checks service survival. |
| 6 | Room membership | Repeating a join on the same socket could detach the player from their own room. | Repeated fresh/token joins preserve membership, identity, host status, car, and readiness. Creation cooldown metadata survives joins. |
| 7 | Lap reporting | A delayed lap report could be checked against a newer position snapshot and rejected incorrectly. | Validation uses the report's progress and a countdown grid anchor for the first lap. |
| 8 | Finish reporting | Inconsistent total times and repeated rejected reports could leave the result queue stuck. | Accepted lap times constrain finish totals; finish acknowledgements are idempotent. Permanent report failures stop retrying and show a useful error; transient failures can retry. |
| 9 | Race timing | Multiplayer countdown/time followed a capped graphics timestep and slowed on low-frame-rate devices. Recovery also omitted time from race totals. | Multiplayer uses a monotonic deadline aligned to the server's GO time, while physics retains bounded steps. Late countdowns retain elapsed time. Solo recovery counts toward time; solo pause still freezes it. |
| 10 | Room expiry | An expired room could remain visible in connected clients. | The server explicitly closes membership and notifies clients, which return to multiplayer home with a reason. |
| 11 | Page refresh | Rejoining after a full reload could restart a participant from the grid during an active race. | A refreshed unfinished driver forfeits that round and rejoins as a spectator. A transport reconnect with the live engine preserves progress. An already accepted finish remains valid. |
| 12 | Solo pause | The pause menu did not reliably stop simulation. | Menu state now controls the engine pause state, and controls release when overlays open. |
| 13 | Multiplayer menu | Local pause wording implied that a shared race stopped. | The online menu explains that racing continues, and it never pauses the shared clock. End-of-race/title transitions clear stale menu state. |
| 14 | Input and accessibility | Global key handling blocked menu navigation; mouse clicks on UI could accelerate the car. | Tab and native control activation work; UI clicks do not accelerate. Editable focus, blur, and touch cancellation release controls. |
| 15 | Mobile controls | Chat could overlap the accelerator and leave touch input held while a menu was open. | Chat sits between pedal groups; opening chat removes/releases driving controls. Touch capture loss, cancellation, blur, and unmount also release inputs. |
| 16 | Mobile menus | A shell-wide touch rule prevented menu scrolling, and portrait warnings blocked non-racing menus. | Menus can scroll naturally. Rotation prompts appear only during active driving/countdown, allowing portrait setup and lobby use. |
| 17 | Tutorial | Reopening instructions could retain the last step, and completing HOW TO could unexpectedly start a race. | Reopened tutorials start at step one; HOW TO returns to title, while the first-race tutorial continues into the requested race. |
| 18 | Results/rematches | DNF entries could look like unfinished loading or show misleading ranks/times; hosts lacked a clear rematch action in the lobby. | Final non-finishers show DNF without invented finish times/ranks. No completed lap means no best-lap time. The result card has an opaque, readable background. Hosts can start the next countdown with START REMATCH from the results lobby. |
| 19 | Clipboard/chat feedback | Clipboard denial could be reported as success; chat draft/unread handling had edge cases. | Copy failure is truthful and the code remains selectable. Chat enforces its cap, prevents concurrent sends, and keeps appropriate drafts/unread state. |
| 20 | Personal records | Track/lap classes shared record/ghost keys, allowing a one-lap run to contaminate a longer race. | Bests and ghosts are scoped by track and lap count; matching legacy records remain readable, corrupt values are rejected, and reset clears only the selected track. |
| 21 | Stored settings | Invalid persisted settings could break rendering or produce invalid control values. | Loading normalizes enums, booleans, finite numbers, and numeric bounds. Race length/difficulty/reset actions are restricted while racing. |
| 22 | Shared records | Database failures could appear as an empty leaderboard or a silently saved result. | Reads distinguish loading, empty, failure, and success; failed database operations return a generic 503. Save status is visible, successful saves refresh lists, and stale responses cannot overwrite a newer race's status. |
| 23 | Graphics failure | Failed WebGL initialization could leave an endless loading screen. | The game displays a usable graphics error and reload action. |
| 24 | Dependencies | The dependency audits reported affected framework, WebSocket, and tooling packages; unused scaffold dependencies enlarged the tree. | Compatible upgrades and lockfile refreshes address the available same-major fixes. Sixteen unreferenced direct dependencies were removed. The remaining tooling advisory is documented below. |
| 25 | Modal keyboard focus | Tab could reach covered controls, nested Escape could resume a paused race, and a focused HUD button could block arrow-key driving. | Modal overlays trap focus and restore it safely; Escape closes only the focused dialog. Modal keyboard input cannot drive the online car. Ordinary HUD buttons retain native activation while allowing arrow-key driving. |
| 26 | Automatic hosting integration | Publishing the review branch triggered the repository's existing Vercel Git integration. | `vercel.json` now disables automatic Git deployments for branches containing this revision, so the VPS workflow does not keep generating previews. Existing deployments are separate from this configuration change. |

## Verification

- Production Next.js standalone build completed successfully with Next.js **16.4.6**, React **19.3.1**, Bun **1.4.5**, and Node.js **24.22.3**.
- Automated suites: **38 tests passed** — four real Socket.IO integration tests and 34 Bun tests across seven files, including 3,975 Bun assertions. The multiplayer suite takes approximately 61 seconds because it exercises real lap timing.
- Application lint and TypeScript checks passed; the racing service also passed a separate strict TypeScript check.
- Both projects passed frozen-lockfile installation checks. Shell scripts and the PM2 configuration passed syntax checks.
- The production runner was exercised with custom bindings/ports, invalid port configurations, sibling failure, and SIGTERM; the process cleanup checks passed.
- A room-expiry probe verified that clients receive a close notification and are removed from the expired room.
- Browser verification uses the production standalone server and actual racing service behind a local same-origin HTTP/WebSocket proxy. Desktop and mobile viewport checks cover menus, pause, tutorial, room creation/joining, clipboard errors, chat, results, rematches, refreshed spectators, and WebGL failure handling.

The test database boundary is mocked for records success/failure cases. There was no PostgreSQL server connected in this workspace, so a real migration and successful database persistence remain deployment checks. The browser's real disconnected-database path returned the expected 503 and showed an unavailable message.

### Reproduce source checks

```bash
bun install --frozen-lockfile
(cd mini-services/racing-service && bun install --frozen-lockfile)
bun run lint
bun run typecheck
bun run test
bun run build
```

For a separate strict service check:

```bash
node_modules/.bin/tsc --noEmit --target ES2022 --module ESNext \
  --moduleResolution bundler --esModuleInterop --skipLibCheck --strict \
  mini-services/racing-service/index.ts
```

## Dependency audit and remaining advisory

The final racing-service audit reports no affected packages. The root audit retains one affected package, **`deepmerge-ts@7.1.5`**, through:

```text
prisma@6.19.3 → @prisma/config@6.19.3 → deepmerge-ts@7.1.5
```

The maintainer's [GHSA-ggr8-5vv4-36mx advisory](https://github.com/RebeccaStevens/deepmerge-ts/security/advisories/GHSA-ggr8-5vv4-36mx) describes stack exhaustion from recursive object graphs and identifies version 8.0.0 as patched. The advisory states that plain JSON alone cannot meet that recursive-graph condition. A major-version override was not forced onto Prisma's pinned dependency.

Application and racing-service source do not import this configuration package. The checked standalone output contains 73 package manifests, including Next.js 16.4.6, and includes neither `@prisma/config` nor `deepmerge-ts`. Building from a full source checkout still leaves the Prisma CLI dependency installed for tooling. The audit is therefore not completely clean; artifact inspection is not an exploitation test or a claim that the VPS is vulnerability-free.

Framework/WebSocket release references:

- [Next.js November 2026 security release](https://nextjs.org/blog/november-2026-security-release)
- [Next.js 16.4.6 release](https://github.com/vercel/next.js/releases/tag/v16.4.6)
- [ws GHSA-37g9-w4hg-h9qr](https://github.com/websockets/ws/security/advisories/GHSA-37g9-w4hg-h9qr) — the lockfiles resolve `ws` to 8.23.1.

## Before the VPS goes live

1. Configure the actual PostgreSQL connection, back up any existing database, and run the committed migrations. Confirm both a successful leaderboard read and a saved completed race.
2. Configure the public domain, certificate, and Nginx/Caddy proxy. Check a real HTTPS/WebSocket connection from two devices; the local browser check does not validate public DNS, TLS, or the VPS firewall.
3. Run exactly one multiplayer process. Active rooms/reconnect tokens are in memory and end on restart; PostgreSQL records persist independently.
4. Smoke-test graphics and touch controls on physical Android/iOS devices. Emulated touch and software-rendered Chromium do not establish device frame rate or browser-specific installation behavior.
5. Treat shared records as casual game scores. Client-side physics and client-submitted race records are not an authenticated, cheat-proof competitive ranking system.

## Publication note

The repository's pre-existing Vercel Git integration automatically created a preview for commit `7ec0ff8` during the initial publication of this review branch. It was already `READY` when inspected and targeted the review branch, not production. The added `git.deploymentEnabled: false` setting prevents future automatic Git deployments on branches containing this configuration; see the [official Git configuration documentation](https://vercel.com/docs/project-configuration/git-configuration#gitdeploymentenabled). This setting does not delete the completed preview, affect older deployments, or revoke the integration's repository access.

No VPS deployment, manually initiated production migration, or merge is included in this revision.
