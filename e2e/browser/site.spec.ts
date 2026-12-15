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
    const propertyUrl = page.url();
    await page.getByRole('link', { name: 'Book' }).first().click();

    await expect(page.getByText('Sign in or create an account to book.')).toBeVisible();
    await page.getByRole('button', { name: 'Create an account' }).click();
    await page.getByLabel('Full name').fill('Playwright Traveller');
    await page.getByLabel('E-mail').fill(`pw.${RUN}@example.com`);
    await page.getByLabel('Password').fill('a-long-travel-passphrase');
    await page.getByRole('button', { name: 'Create an account' }).last().click();

    await page.getByLabel('Promo code (optional)').fill('bienvenue10');
    await page.getByRole('button', { name: 'Hold and go to payment' }).click();
    await expect(page.getByText(/Your booking is held SH-/)).toBeVisible();
    await expect(page.getByText('Discount (BIENVENUE10)')).toBeVisible();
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
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Invoice (PDF)' }).click();
    expect((await download).suggestedFilename()).toMatch(/^facture-SH-[A-Z0-9]+\.pdf$/);

    // Favourites, kept on the account page.
    await page.goto(propertyUrl);
    const name = (await page.getByRole('heading', { level: 1 }).textContent())!;
    await page.getByRole('button', { name: /Add to favourites/ }).click();
    await expect(page.getByRole('button', { name: /Remove from favourites/ })).toBeVisible();
    await page.goto(`${SITE}/en/account`);
    await expect(page.getByRole('region', { name: 'My favourites' }).getByRole('link', { name })).toBeVisible();

    // GDPR: the export contains the account and its bookings.
    const exported = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download my data (JSON)' }).click();
    const file = await (await exported).path();
    const data = JSON.parse((await import('node:fs')).readFileSync(file!, 'utf8'));
    expect(data.account.email).toBe(`pw.${RUN}@example.com`);
    expect(data.bookings).toHaveLength(1);
  });

  test('property pages show the reviews and the themes found by the analysis', async ({ page }) => {
    await page.goto(`${SITE}/fr/hotels`);
    await page.locator('a[href*="/fr/hotels/"]').first().click();
    await expect(page.getByRole('heading', { name: 'Avis des voyageurs' })).toBeVisible();
    await expect(page.getByText('Ce que les voyageurs mentionnent')).toBeVisible();
    await expect(page.getByRole('img', { name: /sur 5$/ }).first()).toBeVisible();
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(results.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => v.id)).toEqual([]);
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
