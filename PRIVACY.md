# Privacy Policy

Juno is a free, open-source game with no advertising, analytics, telemetry, or third-party trackers.

## 1. Self-Hosted Veyvox Plugin Mode

When played inside a [Veyvox](https://github.com/bernardokcosta/veyvox) instance:

- **No data is sent to the Juno authors.** All gameplay traffic stays between your browser and the Veyvox server you are connected to.
- **Ephemeral matches:** Active tables, hands, and turn state exist only in the Veyvox server's memory and are discarded when a room ends.
- **Space XP & Ranking:** Completed ranked rounds store non-sensitive placement summaries (`roundId`, `spaceId`, placement, XP, wins, and completed rounds) in the Veyvox instance's local SQLite database. Deleting your Veyvox account erases your personal game statistics and participant rows.
- **Local preferences:** UI language, dubbing choice, and SFX/music volume sliders are stored only in your browser's `localStorage` (scoped to the Veyvox host).

## 2. Standalone Web Mode (GitHub Pages)

When played standalone at `https://bernardokcosta.github.io/Juno/`:

- **No accounts, database, or server storage:** No match history, rankings, or personal profiles are collected or stored by Juno.
- **Peer-to-Peer WebRTC:** Multiplayer rooms connect players directly via WebRTC DataChannels using public PeerJS signaling to exchange connection offers by room code. As inherent to WebRTC peer-to-peer networking, connecting to a room may expose your IP address to other participants in the same room and to the signaling/STUN relay used to establish the connection.
- **Local browser storage:** Your chosen nickname and audio/language preferences are saved only in your own browser's `localStorage`.
- **Static hosting:** The standalone site is served via GitHub Pages, which is subject to [GitHub's Privacy Statement](https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement).
