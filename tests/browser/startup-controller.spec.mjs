import { test, expect } from '@playwright/test';

test('controller can download before the entry executes without starting the app', async ({ page }) => {
  test.skip(!(await page.evaluate(() => document.createElement('link').relList.supports?.('modulepreload'))), 'No native modulepreload');
  await page.route(/^https:\/\//, route => route.abort()); // no external SDKs or backend
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(/\/react-assets\/index-[^/]+\.js$/, async route => { await gate; await route.abort(); });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const controllers = [];
  page.on('request', r => { if (/\/app-controller-[^/]+\.js$/.test(r.url())) controllers.push(r.url()); });
  try {
    await page.goto('/our-wishlist/', { waitUntil: 'commit' });
    await expect.poll(() => controllers.length).toBe(1);
    expect(errors).toEqual([]);
    // A preload must not execute the controller before React mounts its DOM.
    await expect(page.locator('.startup-state')).toBeVisible();
    await expect(page.locator('#connectionStatus')).toHaveCount(0);
  } finally { release(); }
});
