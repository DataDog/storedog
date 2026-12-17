// Browser wrapper class - wraps a Puppeteer browser (one Chrome process) and tracks its contexts

let browserIdCounter = 1;

class Browser {
  constructor(puppeteerBrowser) {
    this.browser = puppeteerBrowser;
    this.id = browserIdCounter++;
    this.activeContexts = 0;
    this.contextsCreated = 0;
  }

  async createBrowserContext() {
    return await this.browser.createBrowserContext();
  }

  async close() {
    return await this.browser.close();
  }

  isConnected() {
    return this.browser.connected;
  }
}

module.exports = Browser;
