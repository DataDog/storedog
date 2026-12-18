#!/usr/bin/env node

// Load environment variables from .env file for local development only
// Skip in Docker (where env vars are passed via docker-compose)
const fs = require('fs');
if (!fs.existsSync('/.dockerenv')) {
  require('dotenv').config();
}

// This is the main entry point for the Puppeteer traffic generator.
// It creates a SessionManager with enabled session types and starts the traffic generator.

const SessionManager = require('./core/sessionManager');
const config = require('./config');
const { setTimeout } = require('node:timers/promises');

const { storedogUrl, systemMemory, maxConcurrency, sessionsPerBrowser, safetyLimits, debug, debugSessions, sessionTypes, startupDelay, loop } = config;
let sessionManager;

const READINESS_POLL_INTERVAL_MS = 2000;

// The old shell entrypoint waited for Storedog before generating traffic. Sessions started
// while the frontend is still booting would only produce errors.
async function waitForStoredog() {
  console.log(`Waiting for Storedog at ${storedogUrl}`);
  const startedAt = Date.now();
  for (;;) {
    let reason;
    try {
      const response = await fetch(storedogUrl);
      const body = await response.text();
      if (response.ok && /storedog/i.test(body)) return;
      reason = response.ok ? 'response is not the Storedog page yet' : `HTTP ${response.status}`;
    } catch (error) {
      reason = error.cause?.code || error.message;
    }
    if (debug) {
      const elapsedSeconds = Math.round((Date.now() - startedAt) / 1000);
      console.log(`[debug] Storedog not ready after ${elapsedSeconds}s: ${reason}`);
    }
    await setTimeout(READINESS_POLL_INTERVAL_MS);
  }
}

// The main function that runs when the script starts.
async function main() {
  console.log('🚀 Starting Puppeteer Traffic Generator');

  const info = {
    "storedogUrl": storedogUrl,
    "systemMemory": systemMemory,
    "maxConcurrency": maxConcurrency,
    "sessionsPerBrowser": sessionsPerBrowser,
    "memoryThreshold": safetyLimits.memoryThreshold,
    "maxMemoryMB": safetyLimits.maxMemoryMB,
    "debug": debug,
    "debugSessions": debugSessions,
    "startupDelay": startupDelay,
    "sessionTypes": sessionTypes.join(', '),
    "loop": loop
  }

  console.table(info);
  
  try {
    sessionManager = new SessionManager();
    await waitForStoredog();
    console.log(`Waiting for ${startupDelay}ms before starting sessions...`);
    await setTimeout(startupDelay);
    await sessionManager.run();
    process.exit(0);    
  } catch (error) {
    console.error('❌ Puppeteer script failed:', error);
    process.exit(1);
  }
}

// Docker/Kubernetes send SIGTERM when stopping the container, and SIGINT is sent on Ctrl+C.
// Close Chrome first so it does not leave orphaned processes behind.
const shutdown = async () => {
  console.log('\n🛑 Shutting down gracefully...');
  await sessionManager?.shutdown().catch(() => {});
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Only run main() if this file is being executed directly (not imported by another file)
// require.main === module is true when running "node index.js"
// It's false when another file does "require('./index.js')"
if (require.main === module) {
  // Run main() and catch any errors that slip through
  main().catch(console.error);
}

module.exports = { main };
