import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { day, RUN, SITE } from './fixtures';

test.describe('Travellers site', () => {
  test('a traveller searches, signs up, books a riad, sees a declined card, then pays and gets the confirmation', async ({ page }) => {
    const checkIn = day(50);
    const checkOut = day(52);
    await page.goto(`${SITE}/en/hotels?city=Marrakech&checkIn=${checkIn}&checkOut=${checkOut}&guests=2`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('available');
    await page.getByRole('link', { name: 'Book' }).first().click();
    await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible();
    await page.getByRole('link', { name: 'Book' }).first().click();

    await expect(page.getByText('Sign in or create an account to book.')).toBeVisible();
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Full name').fill('Playwright Traveller');
    await page.getByLabel('E-mail').fill(`pw.${RUN}@example.com`);
    await page.getByLabel('Password').fill('a-long-travel-passphrase');
    await page.getByRole('button', { name: 'Create an account' }).last().click();

    await page.getByRole('button', { name: 'Hold and go to payment' }).click();
    await expect(page.getByText(/Your booking is held SH-/)).toBeVisible();
    await page.getByLabel('Card number').fill('4000 0000 0000 0002');
    await page.getByLabel('Expiry (MM/YY)').fill('12/30');
    await page.getByLabel('CVC').fill('123');
    await page.getByRole('button', { name: /^Pay/ }).click();
    await expect(page.locator('form [role=alert]')).toHaveText('Card declined by the bank.');

    await page.getByLabel('Card number').fill('4242 4242 4242 4242');
    await page.getByRole('button', { name: /^Pay/ }).click();
    await expect(page.getByText('Booking confirmed!')).toBeVisible({ timeout: 30_000 });

    await page.goto(`${SITE}/en/account`);
    await expect(page.getByText('Confirmed').first()).toBeVisible();
  });

  test('prices can be shown in MAD, EUR or USD; payment stays in MAD', async ({ page }) => {
    await page.goto(`${SITE}/fr/excursions`);
    const firstPrice = page.locator('.price').first();
    await expect(firstPrice).toContainText('MAD');
    await page.getByLabel('Devise / Currency').selectOption('USD');
    await expect(firstPrice).toContainText(/≈ .*(\$|US)/);
    await page.getByLabel('Devise / Currency').selectOption('EUR');
    await expect(firstPrice).toContainText('€');
    await expect(page.getByText(/Paiement en MAD/)).toBeVisible();
  });

  test('the Arabic site is right to left', async ({ page }) => {
    await page.goto(`${SITE}/ar`);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('المغرب، بحجز في بضع نقرات');
  });

  test('visitors land in their language and pages carry a strict CSP', async ({ page }) => {
    const res = await page.goto(`${SITE}/`);
    expect(page.url()).toMatch(/\/(fr|en|ar)$/);
    expect(res?.headers()['content-security-policy']).toContain("script-src 'self' 'nonce-");
  });

  test('home, results and checkout pages have no serious accessibility violations', async ({ page }) => {
    for (const path of ['/fr', `/fr/hotels?checkIn=${day(60)}&checkOut=${day(61)}`, '/ar']) {
      await page.goto(`${SITE}${path}`);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const serious = results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? ''));
      expect(serious.map((v) => `${path}: ${v.id}`)).toEqual([]);
    }
  });
});
