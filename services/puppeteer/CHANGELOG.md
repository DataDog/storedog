# Puppeteer service changelog

All notable changes to the Puppeteer service are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com).

## [Unreleased]

### Added

- Modular session architecture under `scripts/`: `index.js` entrypoint, `core/sessionManager.js`, `browser/browser.js`, and `browser/browserPool.js` for managing pooled browser instances.
- Distinct session types in `scripts/sessions/` (`baseSession`, `botSession`, `browsingSession`, `cartAbandonmentSession`, `earlyErrorSession`, `frustrationSession`, `homePageSession`, `lateErrorSession`, `shortSession`, `taxonomySession`, `vipSession`) with shared `sessionActions.js`.
- Shared `config.js` and `constants.js`, `package.json`/`package-lock.json`, and a `.dockerignore`.

### Changed

- Updated Puppeteer to 26.3.0 (base image `ghcr.io/puppeteer/puppeteer:26.3.0`, Node 24).
- Each session now runs in its own browser context, and several sessions share one Chrome process (`PUPPETEER_SESSIONS_PER_BROWSER`, `PUPPETEER_MAX_CONTEXTS_PER_BROWSER`).
- The memory guard now measures container memory (cgroup) instead of the Node heap, and respects the container limit.
- Sessions wait for Storedog to respond before starting, as the old shell entrypoint did. With `PUPPETEER_DEBUG=true`, each failed poll logs the elapsed time and the reason.
- Chrome closes on SIGTERM, SIGINT and at the end of a single loop.
- Updated the `Dockerfile` to run the new Node-based modular entrypoint.

### Fixed

- Browser state is no longer reused between sessions. The previous pool cleared cookies but not the Storedog `localStorage`, so `rum_user` leaked into later sessions.
- The browser pool reserves a browser before Chrome finishes launching. Sessions that start together share one Chrome process instead of each launching their own (4 concurrent sessions now launch 1 browser, not 4).
- Home page visits use random UTM parameters again for about half of the sessions, as in the previous script.
- A failed rage-click action no longer prints the whole page HTML to the container logs.

### Removed

- `PUPPETEER_BROWSER_POOL_SIZE` and the `--expose-gc` flag.
- Unused `RUM_APP_ID` and `RUM_CLIENT_TOKEN` build args and the `X-RUM-*` request headers. Nothing in Storedog reads them.
- `verifyRumCookies`, which checked for cookies that Storedog never sets.
- Retired the monolithic `scripts/puppeteer.js` and `scripts/puppeteer.sh` in favor of the modular architecture.
