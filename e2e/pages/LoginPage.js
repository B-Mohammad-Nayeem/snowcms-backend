const { getIframeFrame } = require('../helpers/shadowDOM');

/**
 * Page Object Model for the ServiceNow Login Page
 */
class LoginPage {
  /**
   * @param {import('puppeteer').Page} page Puppeteer page object
   * @param {string} baseUrl Target ServiceNow instance URL
   */
  constructor(page, baseUrl) {
    this.page = page;
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  }

  /**
   * Navigates to the ServiceNow login portal.
   */
  async navigate() {
    await this.page.goto(`${this.baseUrl}/login.do`, { waitUntil: 'networkidle2' });
  }

  /**
   * Performs the ServiceNow login workflow.
   * Handles cases where the form might be inside the main page or nested in an iframe (e.g. gsft_main).
   * @param {string} username Username for the instance
   * @param {string} password Password for the instance
   */
  async login(username, password) {
    let context = this.page;

    // Check if login form is inside the gsft_main iframe (common in some instances/redirections)
    const iframeSelector = '#gsft_main';
    const iframeExists = await this.page.evaluate((sel) => {
      const frame = document.querySelector(sel);
      return !!frame;
    }, iframeSelector);

    if (iframeExists) {
      context = await getIframeFrame(this.page, iframeSelector);
    }

    // Wait for the login form elements to be fully loaded and visible
    await context.waitForSelector('#user_name', { visible: true, timeout: 20000 });
    await context.waitForSelector('#user_password', { visible: true, timeout: 20000 });
    await context.waitForSelector('#sysverb_login', { visible: true, timeout: 20000 });

    // Populate credentials
    await context.focus('#user_name');
    await context.type('#user_name', username, { delay: 50 });

    await context.focus('#user_password');
    await context.type('#user_password', password, { delay: 50 });

    // Submit form and handle navigation dynamically
    const loginButton = await context.$('#sysverb_login');
    
    // Intercept network requests / wait for page transition
    await Promise.all([
      // Use catch in case redirect is instant/SPA transition
      this.page.waitForNavigation({ waitUntil: 'networkidle0', timeout: 30000 }).catch(() => {}),
      loginButton.click()
    ]);
  }
}

module.exports = LoginPage;
