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

## Projects and sharing

- **Your projects** lives in IndexedDB in this browser on this site. Opening a game on another domain or port opens a different library. Use **More → Save to your computer** and **Load from your computer** to move an editable game.
- **Everyone's games** lists copies people explicitly publish with **Share**. Choose a public nickname for credit. A new share with no nickname displays Anonymous. Updating with a blank nickname preserves the previous credit. Editing a local game leaves its public copy unchanged until you share the update.
- **More → Export playable web page** creates a standalone game. A public link looks like `#play/<id>`. The local development hub uses `.hub/`. Vercel uses Blob storage. Reports and removals can hide entries.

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

Keep keys, private games and build traces out of Git. Generated code runs in a sandboxed frame. Preserve the frame isolation and content security policy when changing the player.
