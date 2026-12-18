// This file manages a pool of Chrome processes.
// Every session runs in its own incognito-style browser context, which has isolated cookies,
// localStorage, IndexedDB and cache. Datadog RUM therefore sees each session as a new user,
// while several sessions can share one Chrome process.

const puppeteer = require('puppeteer');
const config = require('../config');
const { CHROME_ARGS } = require('../constants');
const Browser = require('./browser');

class BrowserPool {
  constructor() {
    this.browsers = [];
    this.chromeArgs = [...CHROME_ARGS];

    if (!config.enableCache) {
      this.chromeArgs.push('--disable-web-security', '--disable-http-cache');
    }
  }

  log(message) {
    console.log(`[🌐 BrowserPool] ${message}`);
  }

  // Registers the browser before Chrome has finished launching, so concurrent callers
  // find it and share it instead of each launching their own.
  launchBrowser() {
    const browser = new Browser(puppeteer.launch({
      headless: true,
      args: this.chromeArgs,
      timeout: 15000
    }));
    browser.onDisconnected(() => this.removeBrowser(browser));
    this.browsers.push(browser);
    browser.ready.then(
      () => this.log(`New browser created: ${browser.id}`),
      () => this.removeBrowser(browser)
    );
    return browser;
  }

  removeBrowser(browser) {
    this.browsers = this.browsers.filter(b => b !== browser);
  }

  findBrowserWithCapacity() {
    const candidates = this.browsers.filter(browser =>
      browser.isConnected() &&
      browser.contextsCreated < config.maxContextsPerBrowser &&
      browser.activeContexts < config.sessionsPerBrowser
    );
    return candidates.sort((a, b) => a.activeContexts - b.activeContexts)[0];
  }

  // Returns a fresh browser context. The capacity is reserved synchronously, before the first
  // await, so concurrent callers cannot overfill a browser or launch extra ones.
  async acquireContext() {
    const browser = this.findBrowserWithCapacity() || this.launchBrowser();
    browser.activeContexts++;
    browser.contextsCreated++;
    try {
      const context = await browser.createBrowserContext();
      return { browser, context };
    } catch (error) {
      browser.activeContexts--;
      throw error;
    }
  }

  async releaseContext({ browser, context }) {
    try {
      await context.close();
    } catch (error) {
      this.log(`Error closing context: ${error.message}`);
    } finally {
      browser.activeContexts--;
    }

    const isRetired = browser.contextsCreated >= config.maxContextsPerBrowser;
    if (browser.activeContexts === 0 && (isRetired || !browser.isConnected())) {
      this.removeBrowser(browser);
      await browser.close().catch(() => {});
      this.log(`Browser ${browser.id} closed`);
    }
  }

  async closeAll() {
    const browsers = this.browsers;
    this.browsers = [];
    await Promise.all(browsers.map(browser =>
      browser.close().catch(error => this.log(`Error closing browser: ${error.message}`))
    ));
    this.log('All browsers closed');
  }
}

module.exports = BrowserPool;
