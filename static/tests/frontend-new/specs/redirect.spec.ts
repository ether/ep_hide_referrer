import {expect, test} from '@playwright/test';

const goToRedirect = async (page: any, target: string) => {
  await page.goto(`http://localhost:9001/redirect#${encodeURIComponent(target)}`);
  await expect(page.locator('#content h3')).toBeVisible();
};

test.describe('ep_hide_referrer /redirect scheme allow-list', () => {
  for (const target of [
    'javascript:window.__flag=1//mailto:',
    'javascript:window.__flag=1',
    'JaVaScRiPt:window.__flag=1//https://example.com/',
    'data:text/html,<script>alert(1)</script>//geo:',
  ]) {
    test(`does not link unsafe target: ${target}`, async ({page}) => {
      await goToRedirect(page, target);
      await expect(page.locator('#content a')).toHaveCount(0);
      await expect(page.locator('#content h3')).toHaveText(target);
      await page.locator('#content h3').click();
      expect(await page.evaluate(() => (window as any).__flag)).toBeUndefined();
    });
  }

  for (const target of [
    'https://www.google.com/maps/place/G98H%2BG38%20Berlin',
    'http://example.com/',
    'mailto:user@example.com',
  ]) {
    test(`links safe target: ${target}`, async ({page}) => {
      await goToRedirect(page, target);
      const link = page.locator('#content a');
      await expect(link).toHaveCount(1);
      await expect(link).toHaveText(target);
      expect(await link.evaluate((a: HTMLAnchorElement) => a.href)).toBe(new URL(target).href);
    });
  }
});
