# Security Policy

## Supported Versions

Security fixes are released on the latest `1.x` version of Juno.

| Version | Supported |
| ------- | --------- |
| `1.x`   | Yes       |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub Security Advisories:

- https://github.com/bernardokcosta/Juno/security/advisories/new

Please include:
- A clear description of the vulnerability and its impact
- Steps to reproduce or a minimal proof of concept
- Affected version(s) and deployment mode (Veyvox plugin vs. GitHub Pages standalone)

We will acknowledge your report as soon as possible and coordinate a fix and disclosure timeline.

## Security Model Notes

- **Veyvox Plugin Mode:** Game rules and hidden-hand projections are enforced authoritatively by `server.mjs` on the Veyvox server. The web client runs inside an opaque-origin `<iframe sandbox="allow-scripts">` with no access to Veyvox cookies, JWT tokens, or host `localStorage`. Release bundles are verified against their SHA-256 digest in `manifest.json` before extraction.
- **Standalone P2P Mode:** Designed for casual play with friends; the room creator's browser acts as the authoritative host, so host-side inspection cannot be prevented in standalone mode.
