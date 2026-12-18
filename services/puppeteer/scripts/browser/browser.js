// Browser wrapper class - wraps a Puppeteer browser (one Chrome process) and tracks its contexts.
// It is created from the launch promise, so callers can reserve a browser that is still starting.

let browserIdCounter = 1;

class Browser {
  constructor(launchPromise) {
    this.browser = null;
    this.id = browserIdCounter++;
    this.activeContexts = 0;
    this.contextsCreated = 0;
    this.ready = launchPromise.then(puppeteerBrowser => {
      this.browser = puppeteerBrowser;
      return this;
    });
  }

  async createBrowserContext() {
    await this.ready;
    return await this.browser.createBrowserContext();
  }

  onDisconnected(handler) {
    this.ready.then(() => this.browser.on('disconnected', handler), () => {});
  }

  async close() {
    await this.ready.catch(() => {});
    if (this.browser) {
      await this.browser.close();
    }
  }

  // A browser that is still launching counts as connected so that other sessions reuse it.
  isConnected() {
    return this.browser ? this.browser.connected : true;
  }
}

module.exports = Browser;
