# Contributing to Unlimited AI API

Thanks for wanting to improve the project! Bug reports, protocol fixes, docs, and tests are all welcome.

## Quick workflow

1. Fork the repo and create a branch:
   ```bash
   git checkout -b feature/my-change
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Make your change and run the offline tests:
   ```bash
   npm test
   ```
4. Commit with a clear message and open a pull request.

## Guidelines

- **Keep `npm test` offline.** Do not add tests that hit `duck.ai`; the live smoke script is separate:
  ```bash
  node scripts/live-smoke.js          # models + one chat
  node scripts/live-smoke.js --tools  # one tool-call chat
  ```
  Live calls spend Duck.ai's free anonymous daily budget, so use them sparingly.
- **Add tests for behavior changes.** Endpoint tests live in `test/server.test.js` and use a fake Duck.ai client. Challenge solver tests live in `test/solver.test.js` and compare against captured Chromium probe outputs.
- **Respect upstream limits.** Pull requests that rotate accounts/IPs, evade rate limits, or bypass Duck.ai's terms of service will not be accepted.
- **Keep dependencies minimal.** The only runtime dependency is `parse5`. Prefer Node built-ins (`fetch`, `node:http`, `node:vm`, `node:crypto`, `node:test`).
- **Match existing style.** ESM modules, 2-space indentation, single quotes, semicolons, no build step.

## Where to help

- **Challenge solver:** Duck.ai periodically changes its front-end challenge. Captured variants are stored in `test/fixtures/challenge-variants.json`; browser-fidelity stubs are in `src/duck/stubs.js`.
- **Tool-call parsing:** `src/tools.js` handles the JSON contract, argument normalization, refusal detection, and built-in tool hijack handling.
- **API compatibility:** `src/openai.js` and `src/anthropic.js` translate messages, tool calls, images, streaming events, and errors.
- **Docs and setup guides:** OpenCode, Claude Code, SDK examples, and troubleshooting.

## Reporting bugs

Please include:

- Node version and OS
- The endpoint and a minimal request (redact secrets)
- Expected vs actual behavior or response
- Relevant `DUCKLOCAL_DEBUG=1` log lines if available

For protocol breakage (for example HTTP 502 `challenge_failed`), mention whether it started after a Duck.ai front-end change.
