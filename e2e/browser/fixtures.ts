import { expect, type Page } from '@playwright/test';

export const SITE = process.env.SITE_URL ?? 'http://localhost:3001';
export const EXTRANET = process.env.EXTRANET_URL ?? 'http://localhost:8080';
export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo-Safar-2027!';
export const RUN = Date.now().toString(36);

export const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);

export async function partnerLogin(page: Page, email: string) {
  await page.goto(`${EXTRANET}/login`);
  await page.getByLabel('E-mail professionnel').fill(email);
  await page.getByLabel('Mot de passe').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Se connecter' }).click();
  await expect(page.getByRole('heading', { name: /^Bonjour/ })).toBeVisible();
}
