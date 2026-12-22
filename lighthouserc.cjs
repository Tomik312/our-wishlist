const { existsSync } = require('node:fs');
const { chromium } = require('@playwright/test');
const playwrightBrowser = chromium.executablePath();

module.exports = {
  ci: {
    collect: {
      chromePath: process.env.CHROME_PATH || (existsSync(playwrightBrowser) ? playwrightBrowser : undefined),
      staticDistDir: './react-preview/dist',
      numberOfRuns: 1,
      settings: {
        blockedUrlPatterns: ['*supabase.co*', '*telegram.org*'],
        onlyCategories: ['performance', 'accessibility', 'best-practices']
      }
    },
    upload: { target: 'filesystem', outputDir: '.lighthouseci/reports' }
  }
};
