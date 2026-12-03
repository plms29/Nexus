// Run after npm run build. Playwright serves the built page directly, with no live requests.
// Set PLAYWRIGHT_MODULE to an absolute entry point if Playwright is installed outside this repo.
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  : 'playwright');
const origin = 'http://localhost:3197';
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/rest/v1/')) {
      return route.fulfill({ json: [], headers: { 'Access-Control-Allow-Origin': '*' } });
    }
    if (url.origin === origin && route.request().method() === 'GET') {
      if (url.pathname === '/teacher') return route.fulfill({ path: '.next/server/app/teacher.html' });
      if (url.pathname.startsWith('/_next/static/')) return route.fulfill({ path: `.next${url.pathname.slice(6)}` });
    }
    return route.abort();
  });
  await page.addInitScript(() => sessionStorage.setItem('nexus_assignment_form_draft_v1', JSON.stringify({
    title: 'Breakdown regression', type: 'essay', step: 3, startDate: '2026-09-07', deadline: '2026-09-12',
  })));
  await page.goto(`${origin}/teacher`);
  await page.getByRole('button', { name: 'Phân tích & Xếp lịch', exact: true }).click();
  const preview = page.getByRole('dialog', { name: 'Breakdown regression' });
  await preview.getByRole('button', { name: 'Đóng', exact: true }).click();
  const stepDates = page.locator('input[type="date"]');
  assert.ok(await stepDates.count() > 1);
  await stepDates.first().fill('2026-09-12');
  const replan = page.getByRole('button', { name: 'Xếp Lại Theo Gợi Ý AI' });
  await replan.waitFor();

  await page.getByRole('button', { name: 'Bước 2: Thời hạn' }).click();
  const type = page.locator('select').filter({ has: page.locator('option[value="test15"]') });
  await type.selectOption('test15');
  const testDate = page.getByText('Ngày Kiểm Tra', { exact: true }).locator('..');
  await testDate.getByRole('button').first().click();
  await testDate.getByRole('button', { name: '13', exact: true }).click();
  await page.locator('strong').getByText('2026-09-12', { exact: true }).waitFor();

  await type.selectOption('essay');
  assert.equal(await stepDates.count(), 0, 'Switching types clears the old breakdown');
  assert.equal(await replan.count(), 0, 'Switching types clears manual dates');
  assert.deepEqual(errors, []);
  console.log('Assignment breakdown reset passed.');
} finally {
  await browser.close();
}
