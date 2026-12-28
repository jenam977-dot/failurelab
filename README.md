# FailureLab

**Break production before production breaks you.**

Eight interactive failure simulations you can try in 10 seconds — no install,
no sign-up, no backend. Drag the sliders, watch your design fail safely, copy
a share link or a Markdown report for your team.

Disclosure: I built FailureLab and every tool it links to.

## The labs

| Lab | The failure | Real CLI |
|---|---|---|
| Retry Storm | Retries DDoS your own dependency; metastable failure | `pip install retry-storm-lab` |
| Cron Chaos | DST skipped/doubled runs, month-end traps, overlap | `pip install cron-chaos-lab` |
| Cache Stampede | One hot key expires, the herd hits origin | `pip install cache-stampede-lab` |
| Double-Charge | Timeout-after-commit + retry = charged twice | `pip install double-charge-lab` |
| Restore Point | Green backup jobs, un-restorable backups | `pip install restore-point-lab` |
| Migration Gate | Table locks, old-code breakage, no rollback | `pip install migration-gate` |
| MCP Guardian | Agent tool supply-chain risk, lethal trifecta | `pip install mcp-guardian-cli` |
| API Contract | Breaking changes shipped as patch bumps | `pip install api-contract-guardian` |

Each lab: disaster/fixed presets, live chart, score + PASS/REVIEW/BLOCK
verdict, findings, a what-if fix table, and shareable state in the URL hash.

## Honest limits

These are **deterministic simulations with documented, simplified formulas**
(see `assets/labs.js` — every model is commented), not measurements of your
system. The linked CLIs go deeper: real config scanning, seeded Monte-Carlo,
HTML reports and CI exit codes. No analytics, no tracking, no fake numbers:
your inputs never leave the page.

## Run locally

```sh
python3 -m http.server 8000   # then open http://localhost:8000
node tests/test.mjs           # simulation + link + honesty tests
```

## Deploy

GitHub Pages via `.github/workflows/pages.yml` (Settings → Pages → Source:
GitHub Actions). Any static host works — there is no build step.

## License

MIT — see [LICENSE](LICENSE).
