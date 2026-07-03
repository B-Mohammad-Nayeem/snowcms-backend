/**
 * E2E Helper Utilities for ServiceNow E2E testing
 * Pierces Shadow DOMs and handles standard UI structures like nested frames.
 */

/**
 * Resolves an element across multiple shadow boundaries.
 * @param {import('puppeteer').Page} page Puppeteer page object
 * @param {string} selectorPath Path of selectors separated by '>>>'
 * @returns {Promise<import('puppeteer').ElementHandle|null>} Element handle if found, null otherwise
 */
async function queryShadowSelector(page, selectorPath) {
  const parts = selectorPath.split('>>>').map(s => s.trim());
  const jsHandle = await page.evaluateHandle((selectors) => {
    let current = document;
    for (const selector of selectors) {
      if (!current) return null;
      if (current.shadowRoot) {
        current = current.shadowRoot.querySelector(selector);
      } else {
        current = current.querySelector(selector);
      }
    }
    return current;
  }, parts);
  return jsHandle.asElement();
}

/**
 * Dynamic wait for a shadow DOM element to appear in the page.
 * @param {import('puppeteer').Page} page Puppeteer page object
 * @param {string} selectorPath Path of selectors separated by '>>>'
 * @param {number} timeoutMs Timeout in milliseconds
 * @returns {Promise<import('puppeteer').ElementHandle>} Element handle once found
 */
async function waitForShadowSelector(page, selectorPath, timeoutMs = 30000) {
  const parts = selectorPath.split('>>>').map(s => s.trim());
  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    const found = await page.evaluate((selectors) => {
      let current = document;
      for (const selector of selectors) {
        if (!current) return false;
        if (current.shadowRoot) {
          current = current.shadowRoot.querySelector(selector);
        } else {
          current = current.querySelector(selector);
        }
      }
      return !!current;
    }, parts);

    if (found) {
      const element = await queryShadowSelector(page, selectorPath);
      if (element) return element;
    }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error(`Timeout waiting for shadow selector: ${selectorPath} after ${timeoutMs}ms`);
}

/**
 * Pierces the Shadow DOM and clicks the matching element.
 * @param {import('puppeteer').Page} page Puppeteer page object
 * @param {string} selectorPath Path of selectors separated by '>>>'
 */
async function clickShadowElement(page, selectorPath) {
  const element = await waitForShadowSelector(page, selectorPath);
  await element.click();
}

/**
 * Pierces the Shadow DOM and inputs text into the matching element.
 * @param {import('puppeteer').Page} page Puppeteer page object
 * @param {string} selectorPath Path of selectors separated by '>>>'
 * @param {string} text Text value to enter
 */
async function typeShadowElement(page, selectorPath, text) {
  const element = await waitForShadowSelector(page, selectorPath);
  // Focus the element first
  await page.evaluate((el) => el.focus(), element);
  // Clear any existing value
  await page.evaluate((el) => {
    if (el.value !== undefined) el.value = '';
  }, element);
  await element.type(text);
}

/**
 * Safe utility to query an iframe contentFrame by CSS selector.
 * @param {import('puppeteer').Page} page Puppeteer page object
 * @param {string} iframeSelector CSS selector for the iframe element
 * @returns {Promise<import('puppeteer').Frame>} Resolved contentFrame
 */
async function getIframeFrame(page, iframeSelector) {
  await page.waitForSelector(iframeSelector, { visible: true });
  const iframeHandle = await page.$(iframeSelector);
  const frame = await iframeHandle.contentFrame();
  if (!frame) {
    throw new Error(`Could not resolve content frame for iframe: ${iframeSelector}`);
  }
  return frame;
}

module.exports = {
  queryShadowSelector,
  waitForShadowSelector,
  clickShadowElement,
  typeShadowElement,
  getIframeFrame
};
