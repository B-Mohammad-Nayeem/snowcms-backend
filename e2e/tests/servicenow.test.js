const fs = require('fs');
const path = require('path');
const puppeteer = require('puppeteer');
const dotenv = require('dotenv');
const LoginPage = require('../pages/LoginPage');
const DashboardPage = require('../pages/DashboardPage');

// Load configurations
dotenv.config();

// Resolve artifacts directory path
function getArtifactsPath() {
  const geminiBrainPath = 'C:\\Users\\FARAAZ\\.gemini\\antigravity-ide\\brain\\9b7c19ef-b24a-4ea2-8814-3861b13f012a';
  if (fs.existsSync(path.dirname(geminiBrainPath))) {
    // Ensure the specific session directory exists
    if (!fs.existsSync(geminiBrainPath)) {
      fs.mkdirSync(geminiBrainPath, { recursive: true });
    }
    return geminiBrainPath;
  }
  const localPath = path.join(__dirname, '../../artifacts');
  if (!fs.existsSync(localPath)) {
    fs.mkdirSync(localPath, { recursive: true });
  }
  return localPath;
}

/**
 * Capture screenshot and HTML source code dump on failure.
 * @param {import('puppeteer').Page} page Puppeteer page instance
 * @param {string} testName Name of the running test case
 */
async function captureFailureState(page, testName) {
  try {
    const timestamp = Date.now();
    const sanitizedName = testName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
    const artifactsDir = getArtifactsPath();

    // Take screenshot
    const screenshotName = `failure_${sanitizedName}_${timestamp}.png`;
    const screenshotPath = path.join(artifactsDir, screenshotName);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    console.error(`[E2E Failure] Screenshot captured: ${screenshotPath}`);

    // Dump page source
    const htmlName = `failure_${sanitizedName}_${timestamp}.html`;
    const htmlPath = path.join(artifactsDir, htmlName);
    const htmlContent = await page.content();
    fs.writeFileSync(htmlPath, htmlContent, 'utf8');
    console.error(`[E2E Failure] HTML source dumped: ${htmlPath}`);
  } catch (err) {
    console.error(`[E2E Failure Cleanup] Error saving failure state: ${err.message}`);
  }
}

describe('ServiceNow Enterprise E2E Test Suite', () => {
  let browser;
  let page;
  let loginPage;
  let dashboardPage;

  beforeAll(async () => {
    const isHeadless = process.env.HEADLESS !== 'false';
    console.log(`Initializing browser (Headless: ${isHeadless})`);
    
    browser = await puppeteer.launch({
      headless: isHeadless ? 'new' : false,
      defaultViewport: { width: 1440, height: 900 },
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-web-security',
        '--disable-features=IsolateOrigins,site-per-process'
      ]
    });
  });

  afterAll(async () => {
    if (browser) {
      console.log('Closing browser session');
      await browser.close();
    }
  });

  beforeEach(async () => {
    page = await browser.newPage();
    
    // Configure higher navigation timeout for heavy ServiceNow pages
    await page.setDefaultNavigationTimeout(45000);
    await page.setDefaultTimeout(45000);

    // Track console warnings and errors
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = msg.text();
        // Ignore known benign ServiceNow console errors to keep logs clean
        if (
          text.includes('net::ERR_FAILED') ||
          text.includes('401 (Unauthorized)') ||
          text.includes('<path> attribute d: Expected number')
        ) {
          return;
        }
        console.log(`[Browser Console Error] ${text}`);
      }
    });

    const baseUrl = process.env.SN_INSTANCE_URL;
    if (!baseUrl) {
      throw new Error('SN_INSTANCE_URL is not set in environment variables');
    }

    loginPage = new LoginPage(page, baseUrl);
    dashboardPage = new DashboardPage(page);
  });

  afterEach(async () => {
    if (page) {
      await page.close();
    }
  });

  it('should authenticate and load the post-login dashboard successfully', async () => {
    const testName = 'authenticate_and_load_dashboard';
    try {
      const username = process.env.SN_USERNAME;
      const password = process.env.SN_PASSWORD;

      if (!username || !password || password === 'your_pdi_password') {
        throw new Error('Credentials are not configured in the environment file.');
      }

      console.log('Step 1: Navigating to login page...');
      await loginPage.navigate();

      console.log('Step 2: Submitting credentials...');
      await loginPage.login(username, password);

      console.log('Step 3: Waiting for dashboard to load...');
      await dashboardPage.waitForLoad();

      console.log('Step 4: Asserting user profile...');
      const loggedInUser = await dashboardPage.getLoggedInUser();
      expect(loggedInUser).toBeDefined();
      console.log(`✓ Login verified. Session username: "${loggedInUser}"`);

      console.log('Step 5: Performing logout cleanup...');
      await dashboardPage.logout();
      console.log('✓ Logout complete');
    } catch (error) {
      console.error(`E2E Test Execution Failure: ${error.message}`);
      await captureFailureState(page, testName);
      throw error;
    }
  });
});
