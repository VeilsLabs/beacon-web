# beacon-web

The Beacon dashboard: create watches and rules, see alerts arrive live, retry failed deliveries, and check your monitoring config against its on-chain commitment.
Part of the Beacon stack: `beacon-core` · [`beacon-web`](.) · `beacon-contracts`.

**No build step, no dependencies.** Plain ES modules + one CSS file.

## Run

Easiest — let `beacon-core` serve it:

```bash
cd ../beacon-core && BEACON_API_KEY=<16+ chars> BEACON_WEB_DIR=../beacon-web npm start
# open http://127.0.0.1:8787 → Connection → paste the key
```

Or standalone: `npm run serve` (port 5173) and point **Connection** at your core URL.

## Why it's better than a localStorage dashboard

- Reads and writes **beacon-core's API** — alerts, deliveries and rules survive reloads, devices and teammates.
- **Live feed** over SSE with toast notifications; critical alerts are highlighted.
- Rule builder for every rule type (`large_transfer`, `admin_action`, `new_counterparty`, `burst`, …) with severity and cooldown.
- **Deliveries** page with one-click retry for dead-lettered alerts.
- **On-chain commitment** panel: shows the config hash and verifies it against the value stored in `beacon-contracts`.
- Security: all chain/user data is rendered as text (never HTML), strict Content-Security-Policy, API key kept in `sessionStorage` (this tab only).
- Accessible: skip link, labelled controls, focus rings, `prefers-color-scheme`, `prefers-reduced-motion`, chart has a text alternative.

## Develop

`npm test` runs unit tests for the pure helpers (`lib.js`). The UI itself was smoke-tested in headless Chrome against a running core (dashboard, watch list/detail, new-watch form, deliveries; zero console errors, HTML in names stays inert).

Apache-2.0
