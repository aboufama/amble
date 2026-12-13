# Amble

[Open Amble](https://amble-virid.vercel.app/) · [Guide for contributors and agents](AGENTS.md)

Describe a game on Home, choose its size, then pick 2D or 3D and an art direction. Play it on the stage, select a character on the map to change it, or describe a change to the whole game. Versions lets you revisit earlier builds.

The desktop editor opens on the **character map**. Old screenshots of the blocks workspace and historical theme previews describe a retired interface. Saved games still use the underlying project format.

## Run locally

Use Node 22.12+ and npm. Run these commands in the directory containing this README.

```sh
npm ci
npm run dev
```

Open the URL Vite prints. To build games locally, put a provider key in the ignored `.env.local` file using `.env.example` as a guide, then restart Vite. The local server also supports the Codex bridge in `server/codexBridge.ts`. You can run the tests and open prebuilt demos without buying model calls.

The default is **GPT-6.2 Sol with low reasoning**. Presets live in [models.ts](src/compiler/models.ts). Existing custom settings can override them. See [the hosted handler](api/amble.ts) for provider routing and limits.

## Canvas 2D trial

[Open the experimental player](https://amble-virid.vercel.app/?engine=canvas#home) and create a **new 2D game**. The URL opts in for new ideas. Each compiled game remembers its player for later edits, sharing and HTML export. Opening a Phaser game keeps its existing player. Three.js games keep their page runtime.

The Canvas player supports small arcade games with an animated SVG cast, keyboard and pointer input, platform or top-down movement, static platforms and rectangular contacts. Each drawing can have pivoted limbs. The player generates the poses from that drawing and interpolates positions between fixed physics steps. The regular 2D player remains the default for broader games and existing scripts.

## Projects and sharing

- **Your projects** saves online through the account API. Projects, versions and covers are encrypted in Blob. Signed-in projects follow the passkey account. Guests start immediately with a private library linked to an HttpOnly cookie. Clearing that cookie or letting it expire after a year loses access. Existing browser saves are read only. Choose **Earlier projects on this device → Copy online** to import one private copy.
- Online saves require a connection. Keep the tab open until a failed save succeeds. Returning online retries pending edits. Stale edits can become a separate private copy. A file download requires an explicit export action.
- **Public** is the default for a new idea. Name your game before selecting 2D or 3D. The first successful build publishes an editable copy including the idea. Switch the eye to **Private** to opt out before building. Later edits stay private until you use **Share** to update the link and optionally add a nickname. Removing a publication requires the browser that shared it. Making a project private retires its public links but cannot recall copies already made.
- **Remix** opens an independent editable copy. Imports, remixes, existing private projects and restored copies do not inherit automatic publishing. Logging out restores the separate guest library.
- **Log in → Create account** registers a passkey. **Save to account → Save a copy** creates a private snapshot. **Saved projects** restores it under a fresh ID. Keep your passkey available. There is no password or email recovery. The server allows 25 copies up to 4 MB compressed each. The local preview uses temporary in-memory accounts.
- **More → Export playable web page** creates a standalone game. A public link looks like `#play/<id>`. The local development hub uses `.hub/`. Vercel uses Blob storage. Reports and removals can hide entries.

## Debug a play session

Filter Vercel runtime logs by `amble` and the session ID. The editor batches actions, game input categories, build stages, version IDs, and error types and line numbers. The model proxy associates timings and task names with the same session and build. Session IDs reset on reload. Network failures, request limits and log retention can leave gaps.

**More → Record a debug session** asks before sending future prompts, replies, error details and version source from this tab to Vercel, including private game content. Use test data. Select **Stop recording** or reload to end it. Filter by `recording` and session, then join each item's `text` by zero-based `part`. Large asset data is referenced by hash in versions. Raw keystrokes and account credentials are excluded. Raw build traces are kept in memory for this tab only. The developer build history export includes recent traces. Set `AMBLE_LOG=0` to disable hosted diagnostics.

### Follow a request

- Search the runtime logs for a session, then group by `build` and `call`. An `http` line gives the operation, response status and milliseconds to response headers. Match `requestId` to the response header `x-amble-request`. Deployment and region are included when available.
- For a streamed model call, HTTP 200 only means the stream opened. Read the final `proxy` line for the outcome, in-flight and queued counts, queue time, time to headers and first byte, chunks, bytes, cancellation and timeout. A 499 means the reader left. A 504 means the model deadline elapsed. Check `refused` for capacity, queue expiration, quota or an unavailable shared limiter.
- `events` batches carry a sequence number and elapsed milliseconds per event. A model response can include token counts and microdollars (reported when available, otherwise estimated from known prices). Other signals include slow browser tasks, asset failures, preview timeouts, trial warnings, save retries and failures. An accepted batch generates its own line. Filter failures on the events endpoint separately.
- Each tab queues up to 256 ordinary events and sends up to two batches concurrently. A later batch reports the count lost after transport errors or overflow in `dropped`. A closed tab or disconnected device can leave gaps. Debug recordings have a separate 4 million character backlog cap. Restrict access to logs and use a retention policy appropriate for game contents.

## Local stress test

Run `npm run stress -- 10000 1024` for a short burst or `npm run stress -- 5000 512 45000 1500 4` for a longer workload. Arguments are sessions, maximum HTTP connections, arrival ramp in ms, simulated provider latency in ms, and sequential calls per build. Defaults are 3000, 256, 2000, 100 and 1.

The runner starts a separate loopback process with no production credentials. It exercises the handlers for config, anonymous account status, gallery, two covers, opening a game and one batch of eight events. Every twentieth session likes a shared game and every tenth starts a simulated build. It uses 40 sessions per address, 300 gallery entries, in-memory storage and a synthetic streaming provider. It checks completions, likes, event and trace counts, response contents and the peak provider concurrency. The command exits nonzero on a mismatch. Latencies include client connection wait.

Before a public test, use a separate deployment, isolated storage, a provider simulator or budgeted test key, and an independent log destination with sufficient retention. Start small, verify request IDs against the logs, then ramp in steps. Watch 429s, 5xx, queue time, event loss, storage conflicts and provider spending. Stop on lost writes, unexpected charges or sustained failures. Local results do not establish hosted capacity, real generation time, passkey or upload throughput, or log delivery.

### Hosted model limits

A single instance admits 64 model calls at once by default. Up to 768 more wait in order for up to 8 seconds, sharing a 16 MB request-body allowance. A full queue returns 429 with Retry-After. A wait expiring after a stream opens returns an in-stream 429. Generation has a 270 second deadline including queue time. See [.env.example](.env.example) for controls.

For a fleet-wide ceiling, set `AMBLE_REDIS_REST_URL`, `AMBLE_REDIS_REST_TOKEN` and `AMBLE_GLOBAL_CONCURRENCY` together on the server. Use a separate HTTPS Redis REST database per environment with EVAL and sorted-set support. This enables atomic admission across instances for paid POSTs, including the rolling hourly `AMBLE_SITE_LIMIT`. The local in-flight cap remains, and excess calls retry without occupying a local queue. A crashed worker's lease expires after 310 seconds. Partial configuration or a failed admission check returns 503 before contacting the model. Investigate `releaseFailed` if slots remain occupied after a stream ends. Leave all three unset to use per-instance limits only. Per-address limits and browser event limits remain local to each instance.

## Verify a change

```sh
npm test
npm run build
npx playwright install chromium
npm run test:ui
npm run test:e2e
```

The first browser suite covers the current editor, creation, sharing and recovery. The full suite also exercises compatibility with older projects. Use `PW_PORT` to choose a free test port or `PW_CHROMIUM_PATH` for an installed browser. The tests use mock model responses. For a production build locally run `npm run preview` after building.

## Deploying to Vercel

The live site uses the GitHub default branch, currently `claude/text-game-builder-ai-jxuruz`. Check the latest production deployment and its commit before starting work. The static [GitHub Pages copy](https://aboufama.github.io/amble/) builds the same editor and keeps existing browser libraries accessible. Its origin has no server functions or public gallery.

Vercel runs `npm ci` and `npm run build` and serves `dist/` plus `api/` via [vercel.json](vercel.json). Configure `OPENAI_API_KEY` or `OPENCODE_API_KEY` in the host, and connect a Blob store with `BLOB_READ_WRITE_TOKEN` for sharing. Set provider spending limits. The proxy's per-instance limits default to 4,000 requests per address per ten minutes and 20,000 per hour across the instance. Use `AMBLE_RATE_LIMIT` and `AMBLE_SITE_LIMIT` to adjust them. Set `AMBLE_HOSTED=1` to exercise hosted behavior locally.

Autosave and accounts need a stable, random `AMBLE_ACCOUNT_SECRET` of at least 32 bytes in the production environment. Set it as a Vercel secret. Account records are encrypted and scoped to their origin. Changing the secret without migrating the records makes existing accounts unreadable.

Keep keys, private games and build traces out of Git. Generated code runs in a sandboxed frame. Preserve the frame isolation and content security policy when changing the player.
