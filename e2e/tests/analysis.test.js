const puppeteer = require('puppeteer');
const path = require('path');
const ScannerPage = require('../pages/ScannerPage');
require('dotenv').config();

describe('Conflict Manager Analysis E2E', () => {
  jest.setTimeout(120000); // 2 minutes for slow AI endpoints

  let browser;
  let page;
  let scannerPage;

  // We are testing the React Application running locally
  const APP_URL = process.env.APP_URL || 'http://localhost:3000';

  beforeAll(async () => {
    browser = await puppeteer.launch({
      headless: process.env.HEADLESS !== 'false',
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--window-size=1280,800'],
      defaultViewport: { width: 1280, height: 800 }
    });
    
    page = await browser.newPage();
    scannerPage = new ScannerPage(page, APP_URL);

    // Suppress common React/Firebase console errors during test run to keep logs clean
    page.on('console', msg => {
      const text = msg.text();
      if (text.includes('Firebase') || text.includes('React Router') || msg.type() === 'error') {
        // Ignore benign console noise
        return;
      }
    });
  });

  afterAll(async () => {
    if (browser) {
      await browser.close();
    }
  });

  it('should authenticate a test user', async () => {
    // Navigate to auth
    await page.goto(`${APP_URL}/auth`, { waitUntil: 'domcontentloaded' });

    // Switch to Create Account mode if needed, or just login
    // Let's create a unique user for the test
    const testEmail = `test-e2e-${Date.now()}@example.com`;
    const testPassword = 'password123';

    // Click "Create an account" toggle (the span inside the button)
    const toggleBtn = await page.$('text/Create an account');
    if (toggleBtn) {
      await toggleBtn.click();
    }

    // Wait for the name field to appear (indicating we are in Sign Up mode)
    await page.waitForSelector('input[placeholder="Marcus Vance"]', { timeout: 5000 }).catch(() => {});

    // Fill the form
    const inputs = await page.$$('input.clay-input');
    if (inputs.length >= 3) {
      // Sign Up: Name, Email, Password
      await inputs[0].type('Test User');
      await inputs[1].type(testEmail);
      await inputs[2].type(testPassword);
    } else {
      // Login: Email, Password (fallback if toggle didn't work)
      await inputs[0].type(testEmail);
      await inputs[1].type(testPassword);
    }

    // Submit
    const submitBtn = await page.$('button[type="submit"]');
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 15000 }).catch(() => {}), // Handle redirect
      submitBtn.click()
    ]);
  });

  it('should upload the demo XML and analyze conflicts', async () => {
    // Navigate to Sentinel Code Scanner
    await scannerPage.navigate();

    // Select "Local Update Set" target type (it's selected by default, but let's click it to be sure)
    const localXmlCard = await page.$('text/Local Update Set');
    if (localXmlCard) {
      await localXmlCard.click();
    }

    // Prepare file path
    const demoXmlPath = path.resolve(__dirname, '../../demo_update_set_with_errors.xml');

    // Upload XML
    await scannerPage.uploadUpdateSet(demoXmlPath);

    // Click "Initiate Diagnostics"
    const initiateBtn = await page.$('button.clay-btn-primary');
    if (initiateBtn) {
      await initiateBtn.click();
    }

    // Wait for the analysis to complete
    await scannerPage.waitForAnalysisComplete(45000);

    // Verify conflicts are rendered
    const count = await scannerPage.getConflictCount();
    expect(count).toBeGreaterThan(0);
    console.log(`Successfully identified ${count} conflicts in the demo update set.`);
  });

  it('should generate AI automated remediation for the incident table', async () => {
    // Switch to Table AI Probe Tab
    await scannerPage.switchToTableProbeTab();

    // Select the 'incident' table
    await scannerPage.selectProbeTable('incident');

    // Trigger the Fix Table process
    await scannerPage.triggerFixTable();

    // Wait for the Gemini API / remediation to complete (this might take up to 60s)
    console.log('Waiting for AI remediation engine to generate blueprint...');
    await scannerPage.waitForRemediationComplete(90000);

    // Verify refactored items are returned
    const count = await scannerPage.getRefactoredItemCount();
    expect(count).toBeGreaterThan(0);
    console.log(`Successfully generated AI remediation for ${count} scripts on the incident table.`);
  });

  it('should generate an ATF Test suite for a refactored component', async () => {
    console.log('Clicking "Generate ATF Test" for the first refactored item...');
    await scannerPage.generateATFForFirstItem();

    console.log('Waiting for AI ATF engine to generate test steps...');
    await scannerPage.waitForATFGeneration(60000);

    console.log('Successfully generated ATF Test suite.');
  });
});
