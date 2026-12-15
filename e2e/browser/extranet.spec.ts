import { expect, test, type Page } from '@playwright/test';
import { EXTRANET, DEMO_PASSWORD, partnerLogin, RUN } from './fixtures';

/**
 * One session per partner. Logging in before every test would hit the
 * gateway's login rate limit (5 per minute), a security feature.
 */
test.describe.configure({ mode: 'serial' });

test.describe('Partner extranet', () => {
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext()).newPage();
  });
  test.afterAll(async () => {
    await page.context().close();
  });

  test('a traveller account cannot enter the extranet', async () => {
    await page.goto(`${EXTRANET}/login`);
    await page.getByLabel('E-mail professionnel').fill('voyageur@safarhub.local');
    await page.getByLabel('Mot de passe').fill(DEMO_PASSWORD);
    await page.getByRole('button', { name: 'Se connecter' }).click();
    await expect(page.getByRole('alert')).toHaveText('Cet espace est réservé aux établissements partenaires.');
  });

  test('the hotel partner sees its dashboard and its bookings only', async () => {
    await partnerLogin(page, 'hotels@safarhub.local');
    await expect(page.getByText('Chiffre d\'affaires du mois')).toBeVisible();
    await page.getByRole('link', { name: 'Réservations' }).click();
    await expect(page.getByRole('columnheader', { name: 'Référence' })).toBeVisible();
    const titles = await page.locator('tbody tr td:nth-child(3)').allTextContents();
    expect(titles.length).toBeGreaterThan(0);
    // The demo hotels organisation runs Atlas Sky, Alizés Mogador and Kasbah Dunes d'Or: never a riad of another partner.
    expect(titles.some((t) => t.includes('Bab Saffron') || t.includes('Zellige'))).toBe(false);
  });

  test('a price change in the rate calendar is applied to the selected nights', async () => {
    await page.getByRole('link', { name: 'Tarifs & disponibilités' }).click();
    await expect(page.getByText(/dispo/).first()).toBeVisible();
    const nights = page.locator('button.night');
    await nights.nth(20).click();
    await nights.nth(21).click();
    await page.getByLabel('Prix par nuit (MAD)').fill('1234');
    await page.getByRole('button', { name: 'Appliquer' }).click();
    await expect(page.getByText(/2 nuit\(s\) mise\(s\) à jour/)).toBeVisible();
    await expect(nights.nth(20)).toContainText('1.234');
  });

  test('a booking opens with its details and the allowed actions', async () => {
    await page.getByRole('link', { name: 'Réservations' }).click();
    // A confirmed booking: earlier scenarios (smoke test) may have cancelled others.
    await page.locator('tbody tr', { hasText: 'Confirmée' }).first().click();
    const dialog = page.getByRole('dialog', { name: 'Réservation' });
    await expect(dialog.getByText('Client')).toBeVisible();
    await expect(dialog.getByRole('button', { name: /Annuler \(remboursement intégral\)/ })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Facture PDF' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Fermer' }).click();
  });

  test('reviews are analysed by theme and the partner can reply', async () => {
    await page.getByRole('link', { name: 'Avis clients' }).click();
    await expect(page.getByText('Note moyenne')).toBeVisible();
    await expect(page.getByRole('table', { name: 'Mentions par thème' })).toBeVisible();
    const review = page.locator('li.review').filter({ has: page.getByPlaceholder('Répondre publiquement…') }).first();
    await expect(review.locator('.badge').first()).toHaveText(/Positif|Négatif|Mitigé|Neutre/);
    await review.getByPlaceholder('Répondre publiquement…').fill('Merci pour votre retour, à bientôt !');
    await review.getByRole('button', { name: 'Publier' }).click();
    await expect(page.getByText(/Réponse publiée sous l’avis de/)).toBeVisible();
  });

  test('the partner creates a promo code', async () => {
    const code = `PW${RUN.toUpperCase()}`;
    await page.getByRole('link', { name: 'Codes promo' }).click();
    await page.getByRole('button', { name: 'Nouveau code' }).click();
    const dialog = page.getByRole('dialog', { name: 'Nouveau code promo' });
    await dialog.getByLabel('Code (4 à 32 lettres ou chiffres)').fill(code);
    await dialog.getByLabel('Réduction (%)').fill('20');
    await dialog.getByLabel('Au').fill(new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10));
    await dialog.getByRole('button', { name: 'Créer' }).click();
    await expect(page.getByText(`Code ${code} créé`)).toBeVisible();
    await expect(page.getByRole('row', { name: new RegExp(code) })).toContainText('-20 %');
  });
});
