# AGENTS.md — Juno

Original, self-hosted 2–6 player shedding-card game (`AGPL-3.0-only`). Built as an official runtime plugin for [Veyvox](https://github.com/bernardokcosta/veyvox) voice channels and playable standalone in the browser via GitHub Pages (WebRTC P2P). TypeScript strict monorepo: pnpm 10 workspaces, Node `^22.22.2 || ^24.15.0 || >=26.0.0`.

## Commands

```bash
pnpm install
pnpm typecheck                       # tsc --noEmit across engine, server-plugin, web
pnpm test                            # Vitest across all packages (196+ tests)
pnpm build                           # engine → server-plugin (esbuild) → web (vite); order matters
pnpm --filter @juno/web build:pages  # standalone GitHub Pages build (--base=/Juno/)
pnpm --filter @juno/web dev          # /cards-preview.html: try Entorpecido and Alzheimer from both sides (dev only)
pnpm pack:plugin                     # packs dist/juno-plugin-<version>.tar.gz + updates manifest.json
```

CI (`ci.yml`) runs `typecheck`, `test`, `build`, `build:pages`, and `pack:plugin` on Node 24. Tagging `v*` triggers `release.yml`, which uploads `juno-plugin-<version>.tar.gz` to GitHub Releases. Pushing to `main` triggers `pages.yml` to deploy `https://bernardokcosta.github.io/Juno/`.

## Layout

```text
packages/engine/        — Pure authoritative rules, deck, special cards, bots, standings (@juno/engine)
packages/server-plugin/ — VeyvoxGameServerPlugin adapter bundled to single-file dist/server.mjs (@juno/server-plugin)
packages/web/           — React 19 + Vite + Tailwind 3 + Zustand 5 UI + assets (@juno/web)
                          src/transport/veyvoxBridge.ts  (opaque iframe postMessage bridge)
                          src/transport/standaloneP2P.ts (WebRTC PeerJS host/client transport)
scripts/pack-plugin.mjs — Deterministic USTAR/PAX .tar.gz packager + manifest.json updater
manifest.json           — Veyvox GameManifest v1 pointer (URL + SHA-256 + sizeBytes)
```

## Gotchas (read before touching code)

- **`packages/engine` must stay isomorphic (Node + browser).** Never import `node:crypto` or other Node built-ins in `packages/engine/src/`; use `packages/engine/src/crypto.ts` (`globalThis.crypto`) so the same authoritative engine runs both in Veyvox's `server.mjs` and in the host browser for GitHub Pages P2P mode.
- **`packages/server-plugin/dist/server.mjs` must have zero external runtime dependencies.** Veyvox loads `server.mjs` directly from `data/games/juno/<version>/server.mjs` inside Docker without running `pnpm install`. Keep `esbuild --bundle` self-contained.
- **Veyvox 1.18+ runs `server.mjs` in its own locked-down Node process.** No `fs`, network or `fetch`, and `console` output is discarded (use `host.log`): an error thrown outside a call, or a call over 5 s, kills every open room. The process stops 60 s after `hasActiveRooms()` turns false, so keep no state outside rooms and never leave a room pending forever. Only an error's `name` and `message` reach the other side.
- **Declare host calls in `permissions`.** `scripts/pack-plugin.mjs` writes them to `manifest.json`; an undeclared call throws, and asking for more in an update waits for an admin's approval. `packages/server-plugin/src/hostTypes.ts` is a verbatim copy of Veyvox's `gamePluginApi.ts`.
- **Asset URLs in `packages/web` must stay relative (`./games/juno/...`, `./sounds/...`).** The same bundle is served under `/api/games/juno/v/<version>/assets/` inside Veyvox and under `/Juno/` on GitHub Pages.
- **Opaque iframe sandbox in Veyvox.** Inside Veyvox, `@juno/web` runs in `<iframe sandbox="allow-scripts">` (no `allow-same-origin`). Never access `localStorage` directly without falling back or going through `transport.storage`; route all API calls through `transport` (`postMessage`) and all SFX/music through `transport.audio` so Veyvox's `AudioManager` controls output device, deafen, and focus pause.
- **Veyvox 1.18.4+ extras are optional.** `host:init.features` says what the host offers (`keyEvents`, `presentation`, `visibility`); older hosts send none, so check before use. The frame can neither lock the screen on nor go fullscreen: ask with `transport.setPresentation`. In `.juno-immersive`, Veyvox draws its own 128px of buttons over the top centre, so keep that spot free.
- **Do not ask for `realtime.data`.** Juno does not need it, Veyvox before 1.18.4 refuses a manifest that names it, and it would send game data around the authoritative server.
- **Keep `manifest.json` SHA-256 synced with the GitHub Release asset.** After `release.yml` uploads `juno-plugin-<version>.tar.gz` on Linux, verify the release asset's `sha256` and `size` match `manifest.json` on `main` (gzip output on Linux vs. Windows can differ by OS header byte).

## Rules

- **TypeScript strict, no `any`. Complete implementations only** — no placeholders or TODO stubs.
- **License compatibility:** `AGPL-3.0-only`. Any new dependency must be permissive (`MIT`/`ISC`/`Apache-2.0`/`BSD`) or weak-copyleft at arm's length.
- **Preserve hidden-hand privacy:** Neither `server-plugin` nor `standaloneP2P` may ever serialize opponent hands, hidden card faces (Memory Curse / heavy Galinhauves egg), or draw pile order to non-owners.
- **Release checklist:** `pnpm typecheck` + `pnpm test` + `pnpm build` + `pnpm --filter @juno/web build:pages` + `pnpm pack:plugin` all exit 0 before tagging a new `vX.Y.Z` release.
