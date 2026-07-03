const path = require('path');

class ScannerPage {
  constructor(page, baseUrl) {
    this.page = page;
    this.baseUrl = baseUrl.endsWith('/') ? baseUrl.slice(0, -1) : baseUrl;
  }

  async navigate() {
    // Disable Guided Tour before navigating
    await this.page.evaluate(() => {
      localStorage.setItem('snow_tour_completed', 'true');
    });
    // Due to SSE holding network idle indefinitely, we must use domcontentloaded
    await this.page.goto(`${this.baseUrl}/app/sentinel`, { waitUntil: 'domcontentloaded' });
    
    // Wait for the main scan container to be ready
    await this.page.waitForSelector('text/Diagnostic Intelligence Engine', { timeout: 15000 });
  }

  async uploadUpdateSet(filePath) {
    // Wait for the dropzone to appear
    await this.page.waitForSelector('input[type="file"]', { timeout: 30000 });
    
    // Upload the file
    const inputUploadHandle = await this.page.$('input[type="file"]');
    await inputUploadHandle.uploadFile(filePath);
    
    // Wait for the analysis to complete (look for the Run Scan / Analyze button to be clicked or auto-trigger)
    // In many dropzone implementations, selecting a file might automatically trigger it or enable a button
    // Let's assume there's a button or it auto runs. 
    // Wait for "Analysis Results" or similar success indicator
  }

  async waitForAnalysisComplete(timeoutMs = 60000) {
    // Wait for results to be populated. The UI probably shows a conflict count or success message
    await this.page.waitForFunction(() => {
      // Look for indicators of scan completion in the DOM
      const html = document.body.innerHTML;
      return html.includes('Conflicts Found') || html.includes('Analysis Complete') || document.querySelector('.conflict-item');
    }, { timeout: timeoutMs });
  }

  async getConflictCount() {
    return await this.page.evaluate(() => {
      const text = document.body.innerText;
      const match = text.match(/(\d+)\s+Conflicts Found/i);
      return match ? parseInt(match[1], 10) : 0;
    });
  }

  async switchToTableProbeTab() {
    const tabBtn = await this.page.$('text/Table AI Probe');
    if (tabBtn) {
      await tabBtn.click();
    }
    // Wait for the UI to update to the table probe view
    await this.page.waitForSelector('select.clay-input', { timeout: 10000 });
  }

  async selectProbeTable(tableName) {
    await this.page.evaluate((targetTable) => {
      const selects = Array.from(document.querySelectorAll('select'));
      const tableSelect = selects.find(s => s.innerHTML.includes('-- Select a Table to Analyze --'));
      if (tableSelect) {
        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
        nativeInputValueSetter.call(tableSelect, targetTable);
        tableSelect.dispatchEvent(new Event('change', { bubbles: true }));
      } else {
        console.error('Table dropdown not found');
      }
    }, tableName);
    
    // Give react a moment to update state
    await new Promise(r => setTimeout(r, 500));
  }

  async triggerFixTable() {
    await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const fixBtn = btns.find(b => b.innerText.includes('Fix Table') || b.textContent.includes('Fix Table'));
      if (fixBtn) {
        fixBtn.click();
      } else {
        console.error('Fix Table button not found in DOM');
      }
    });
  }

  async waitForRemediationComplete(timeoutMs = 90000) {
    await this.page.waitForFunction(() => {
      return document.body.innerText.includes('AI Table Remediation');
    }, { timeout: timeoutMs });
  }

  async getRefactoredItemCount() {
    return await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      return btns.filter(b => b.innerText.includes('Generate ATF Test') || b.textContent.includes('Generate ATF Test')).length;
    });
  }

  async triggerBulkRemediation() {
    await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const bulkBtn = btns.find(b => b.innerText.includes('BULK AUTO-REMEDIATE') || b.textContent.includes('BULK AUTO-REMEDIATE'));
      if (bulkBtn) {
        bulkBtn.click();
      } else {
        console.error('Bulk Auto-Remediate button not found in DOM');
      }
    });
  }

  async waitForBulkRemediationComplete(timeoutMs = 90000) {
    await this.page.waitForFunction(() => {
      return document.body.innerText.includes('Bulk Optimization Blueprint');
    }, { timeout: timeoutMs });
  }

  async generateATFForFirstItem() {
    await this.page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('button'));
      const atfBtns = btns.filter(b => b.innerText.includes('Generate ATF Test') || b.textContent.includes('Generate ATF Test'));
      if (atfBtns.length > 0) {
        atfBtns[0].click();
      } else {
        console.error('Generate ATF Test button not found in DOM');
      }
    });
  }

  async waitForATFGeneration(timeoutMs = 60000) {
    await this.page.waitForFunction(() => {
      return document.body.innerText.includes('AI-Generated ATF Suite');
    }, { timeout: timeoutMs });
  }
}

module.exports = ScannerPage;
