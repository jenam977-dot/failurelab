# Contributing

Thanks for looking. FailureLab is a static site with no build step.

- Run it: `python3 -m http.server 8000`
- Test it: `node tests/test.mjs` — must pass before any PR.
- Simulation models live in `assets/labs.js`. Every formula must stay
  documented in a comment and deterministic (same inputs, same output).
- Labs are simulations, never presented as measurements. No fake metrics,
  users, stars or testimonials anywhere on the page.
- Keep it offline: no external fonts, scripts, analytics or API calls.
- Accessibility is not optional: keyboard focus, labels, reduced motion,
  no horizontal overflow on mobile.

Bug reports with a share link (the URL hash reproduces your exact inputs)
are gold.
