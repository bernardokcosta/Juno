# Juno

[![CI](https://github.com/bernardokcosta/Juno/actions/workflows/ci.yml/badge.svg)](https://github.com/bernardokcosta/Juno/actions/workflows/ci.yml)
[![Pages](https://github.com/bernardokcosta/Juno/actions/workflows/pages.yml/badge.svg)](https://bernardokcosta.github.io/Juno/)
[![Release](https://img.shields.io/github/v/release/bernardokcosta/Juno?color=7c6cf6)](https://github.com/bernardokcosta/Juno/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0--only-blue.svg)](./LICENSE)

**Juno** is a fast-paced, social card game built as a plugin for [Veyvox](https://github.com/bernardokcosta/veyvox) and playable standalone in the browser via GitHub Pages.

Play classic 108-card rounds or turn on eight chaotic special cards, team up in 2v2 Duos, stack `+2`/`+4` penalties, practice with bots, and climb your Space XP leaderboard.

- **Play standalone (GitHub Pages):** https://bernardokcosta.github.io/Juno/
- **Veyvox Plugin Manifest:** `https://raw.githubusercontent.com/bernardokcosta/Juno/main/manifest.json`

---

## Features

- **2–6 Players:** Supports 2 to 6 seats per table, with multiple independent rooms allowed in the same Veyvox voice channel.
- **Classic 108-Card Deck:** Four colors (`coral`, `amber`, `mint`, `sky`), numbers `0–9`, `Skip`, `Reverse`, `Draw 2`, `Wild`, and `Wild Draw 4`.
- **8 Special Cards** (toggleable in lobby options, with presets for 1 (Normal, the default), 4 (Crazy) or 8 (Psycho) copies of each, or a custom 0–8 count per card). Artwork and voice lines ship in two editions, Brazilian Portuguese and US English, picked from the game language or in the settings:
  - **Brain Fog (*Alzheimer*):** Curses the next player for one turn — their hand and the table are concealed until they attempt a blind play (wrong play draws 2) or draw instead (free if no card could be played, otherwise draws 2).
  - **High AF (*Entorpecido*):** Intoxicates the next player for one turn — 50% chance an ordinary play misfires (draws 2) or a wild card picks a different color.
  - **Pizza Mayhem (*Pizza Maluca*):** Every player with 2+ cards flings 1–5 random cards to other hands, dusting transferred cards with flour while pausing the table for 5 seconds.
  - **The King (*Monarca*):** Choose any opponent and swap your entire hand with theirs.
  - **Bad Juju (*Zika*):** Replaces every non-numeric card in the next player's hand with random `0–9` cards from the deck.
  - **Cluck Norris (*Galinhauves*):** Eggs 1–4 random cards in the next player's hand, hiding their faces until played (`egg_miss` draws 2 if illegal, reveals as lightly egged).
  - **Bark Bandit (*Doidocão*):** A little dog grabs every player's hand and runs it to the next player in the current direction of play, pausing the table for 4 seconds.
  - **Jackpaw (*Tigrinho*):** Pure luck — 50% chance it turns into another special card in the game (all equally likely) and runs its power, 50% chance whoever played it takes 10 cards from the deck.
- **Duos (2v2):** Team mode for 4 players — partners see each other's hands and share 1st place & XP on victory.
- **Draw Stacking:** Chain `+2` and `+4` cards onto pending draw penalties (toggleable in lobby options).
- **Bot Opponents:** Add up to 5 fair bots (seeing only their own hand) for practice rounds.
- **Missed-JUNO Reports:** Call `JUNO` at 2 cards or risk a 10-second report window from opponents (+2 penalty).
- **Space XP & Ranking:** Ranked human-only rounds award dynamic placement XP (with card-pressure, field-size, and stability bonuses) tracked per Veyvox Space.

---

## Installing in Veyvox

1. Open your Veyvox instance **Admin Settings → Games**.
2. Click **Install Game** and paste the manifest URL:

   ```text
   https://raw.githubusercontent.com/bernardokcosta/Juno/main/manifest.json
   ```

3. Veyvox shows the permissions Juno asks for (voice presence, member profiles, and recording ranked rounds), downloads the release bundle, verifies its SHA-256 digest, and loads both the server plugin (`server.mjs`) and sandboxed web client (`web/`).
4. Enable Juno in any Space's settings (enabled by default) and start a table from any voice channel.

---

## Workspace Layout

```text
packages/
  engine/         # Authoritative Juno rules, deck, bots, special cards, standings (@juno/engine)
  server-plugin/  # VeyvoxGameServerPlugin implementation bundled into dist/server.mjs (@juno/server-plugin)
  web/            # React client supporting Veyvox iframe bridge & standalone GitHub Pages (@juno/web)
```

---

## Local Development

Requires **Node.js 24+** (`^22.22.2 || ^24.15.0 || >=26.0.0`) and **pnpm 10**.

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm pack:plugin
```

---

## Disclaimer

Juno is an independent card game project. It is not affiliated with, endorsed by, sponsored by, or associated with Mattel, Inc. or its UNO® brand.

UNO® is a trademark of its respective owner. Any reference to third-party trademarks is for identification purposes only.

---

## Privacy & Security

- See [PRIVACY.md](./PRIVACY.md) for how data is handled in both self-hosted Veyvox mode and standalone GitHub Pages mode.
- See [SECURITY.md](./SECURITY.md) for supported versions and how to report security vulnerabilities.

---

## License

Juno is free software licensed under the **GNU Affero General Public License v3.0 only (`AGPL-3.0-only`)**. See [LICENSE](./LICENSE) for the full text.
