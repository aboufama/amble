# Working on Amble

## Fix the harness

Treat every game defect as evidence about the harness. Reproduce it, trace the decision that produced it and identify why validation let it through. State the general rule a good game should satisfy. Fix the shared layer that owns that rule, whether generation, context selection, validation, repair or runtime.

Keep individual examples in regression tests. Verify the original case, a different game that exercises the same rule and a valid case that must stay unchanged. Preserve the simple first play. A compatibility fix can protect existing games immediately. The work is complete when future games benefit too.

## Find the current app

- Start at [the live site](https://amble-virid.vercel.app/) and check the production deployment SHA against `git rev-parse HEAD`. Use `git ls-remote --symref origin HEAD` to confirm the default branch. Historically `main` lagged production.
- Run Vite from this directory. Use a clean browser profile and `/#home`. The public desktop flow is Home → idea → world and look → character map, stage and change bar.
- The blocks workspace is a development compatibility fixture. Keep project migration, serialization and compiler support for existing games. Never enable fixture flags when evaluating the public UI.

## Trace a change

| Area | Start here |
| --- | --- |
| Home, game cards and animation | `src/components/HomePage.tsx`, `HomeDoodles.tsx`, `homeArt.css`, `src/surfaces.css` |
| Editor and live previews | `src/App.tsx`, `src/components/GameMap.tsx`, `useGameMap.ts`, `StagePanel.tsx` |
| Creation, cancellation and persistence | `src/actions.ts`, `src/games.ts`, `src/store.ts`, `src/project/` |
| Model choice, costs and transport | `src/compiler/models.ts`, `spend.ts`, `openai.ts`, `api/amble.ts` |
| Build pipeline | `src/compiler/plan.ts`, `compile.ts`, `phaserPrompt.ts` (2D), `page.ts` and `pageBuild.ts` (3D) |
| In-game menus and HUD | `src/compiler/gameUI.ts` for UI copy, `menuTrial.ts` for title and in-play checks, `src/engine/ui.ts` for built-in results and replay. Test both engine and Canvas with `e2e/canvas.spec.ts`. |
| Generated character dialogue | `src/compiler/dialogue.ts` for request-specific guidance in the writers. Keep literal clues and creator text intact. |
| Phaser animation, controls, bursts and shared art styles | `src/engine/sprite.ts`, `ui.ts`, `effects.ts`, `particleArt.ts`, `src/project/styles.ts` |
| Opt-in 2D Canvas player | `/?engine=canvas#home` for new 2D ideas, `src/compiler/canvasBuild.ts`, `src/canvas/`, `e2e/canvas.spec.ts`. Existing projects follow `compiled.runtime`. |
| Optional 3D runtime modules | `src/runtime/v1/`, `src/runtime/modules.ts`, `server/runtime.ts`, `src/runtime/README.md` |
| Repeated edits and earned outcomes | `src/compiler/quality.ts`, `pageContext.ts`, `pageSystems.ts`, `pageRanges.ts`, `gameCheck.ts` and `tests/pageGrowth.test.ts` |
| Optional 3D stage and menu suggestions | `src/compiler/expansion.ts`, `src/project/expansions.ts`, `src/actions.ts`, `WishBox` in `StagePanel.tsx`. Test both decisions in `e2e/page.spec.ts`. |
| World mode, sandbox and trials | `src/project/world.ts`, `src/player/package.ts`, `host.ts`, `pageFrame.ts`, `src/compiler/trial.ts` |
| Autosave and versions | `src/project/cloud.ts`, `myGames.ts`, `versions.ts`, `server/library.ts`, `e2e/durability.spec.ts`. Keep project data off browser storage. `legacy.ts` is a read-only bridge. |
| Login and private backups | `src/components/Account.tsx`, `api/account.ts`, `e2e/account.spec.ts` |
| Session diagnostics and version history | `src/telemetry.ts`, `api/events.ts`, `src/project/traces.ts`, `src/project/versions.ts` |
| First publication and privacy | `src/hub/visibility.ts`, `src/components/Visibility.tsx`, `src/components/IdeaBox.tsx` |
| Shared gallery | `src/components/ShareDialog.tsx`, `src/hub/hub.ts`, `api/hub.ts`, `server/hub.test.ts` |

## Test

Run `npm test` and `npm run build`. Use `npm run test:ui` for the current desktop flow. Use `npm run test:e2e` for compatibility changes too. Playwright's general configuration seeds legacy storage for older tests. Start new public flow tests with empty storage as in `e2e/recovery.spec.ts`. Test publishing on a mock or local hub. Keep paid benchmarks separate from routine checks.
