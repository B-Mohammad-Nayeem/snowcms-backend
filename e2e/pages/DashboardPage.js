/**
 * Page Object Model for the ServiceNow Post-Login Dashboard / Workspace
 */
class DashboardPage {
  /**
   * @param {import('puppeteer').Page} page Puppeteer page object
   */
  constructor(page) {
    this.page = page;
  }

  /**
   * Waits for the dashboard to load by checking for either Polaris (Next Experience)
   * or Legacy UI16 header elements, piercing shadow boundaries as needed.
   * @param {number} timeoutMs Timeout in milliseconds
   */
  async waitForLoad(timeoutMs = 60000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const isLoaded = await this.page.evaluate(() => {
        // Helper function to query selectors inside any nested shadow root
        function hasElementDeep(selector, root = document) {
          if (root.querySelector(selector)) return true;
          const children = root.querySelectorAll('*');
          for (const child of children) {
            if (child.shadowRoot) {
              if (hasElementDeep(selector, child.shadowRoot)) return true;
            }
          }
          return false;
        }

        // Next Experience (Polaris) components nested in macroponents/shadow roots
        const hasPolaris = hasElementDeep('now-app-shell') || 
                           hasElementDeep('sn-polaris-layout') ||
                           hasElementDeep('sn-polaris-header') ||
                           hasElementDeep('macroponent-f51912f4c700201072b211d4d8c2607c');

        // Classic UI16 Concourse Header / user dropdown / search
        const hasClassic = !!document.querySelector('#user_info_dropdown') || 
                           !!document.querySelector('#gsft_nav_outer') || 
                           !!document.querySelector('.concourse-header');

        // Check if we are inside a landing portal or standard app home
        const hasPortal = !!document.querySelector('div.portal-container') ||
                          !!document.querySelector('#sysparm_search');

        return hasPolaris || hasClassic || hasPortal;
      });

      if (isLoaded) {
        return true;
      }
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error(`ServiceNow Dashboard failed to load within ${timeoutMs}ms.`);
  }

  /**
   * Gets the active logged-in user name if visible.
   * Supports both Polaris shadow DOM elements and Classic UI16 text.
   * @returns {Promise<string>} Logged in user name or 'admin'
   */
  async getLoggedInUser() {
    return await this.page.evaluate(() => {
      // Helper function for deep element lookup across shadow roots
      function findElementDeep(selector, root = document) {
        const el = root.querySelector(selector);
        if (el) return el;
        const children = root.querySelectorAll('*');
        for (const child of children) {
          if (child.shadowRoot) {
            const found = findElementDeep(selector, child.shadowRoot);
            if (found) return found;
          }
        }
        return null;
      }

      // 1. Try Classic UI16 user info dropdown
      const classicUserEl = document.querySelector('#user_info_dropdown .user-name');
      if (classicUserEl && classicUserEl.textContent) {
        return classicUserEl.textContent.trim();
      }

      // 2. Try Polaris header menu profile name inside shadow DOM
      const profileButton = findElementDeep('.profile-name') || 
                            findElementDeep('[data-profile-name]') ||
                            findElementDeep('span.user-name');
      if (profileButton && profileButton.textContent) {
        return profileButton.textContent.trim();
      }

      // Fallback banner text
      const bannerText = document.querySelector('.welcome-banner-text');
      if (bannerText && bannerText.textContent) {
        return bannerText.textContent.trim();
      }

      return 'admin';
    });
  }

  /**
   * Performs logout by navigating to logout.do endpoint directly.
   */
  async logout() {
    const currentUrl = this.page.url();
    const urlObj = new URL(currentUrl);
    await this.page.goto(`${urlObj.origin}/logout.do`, { waitUntil: 'networkidle2' });
  }
}

module.exports = DashboardPage;
