module.exports = {
  testTimeout: 90000, // ServiceNow UI can be heavy and slow to load, so we use a high timeout
  testMatch: ["**/e2e/tests/**/*.test.js"],
  verbose: true
};
