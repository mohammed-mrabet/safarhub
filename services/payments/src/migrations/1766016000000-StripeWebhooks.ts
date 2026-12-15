import { MigrationInterface, QueryRunner } from 'typeorm';

/** Stripe support: webhook events already handled, and lookup of a payment by its PaymentIntent. */
export class StripeWebhooks1766016000000 implements MigrationInterface {
  name = 'StripeWebhooks1766016000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "webhook_events" (
        "id" varchar(64) PRIMARY KEY,
        "type" varchar(64) NOT NULL,
        "receivedAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE INDEX "IDX_payments_provider_reference" ON "payments" ("providerReference")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "IDX_payments_provider_reference"`);
    await q.query(`DROP TABLE "webhook_events"`);
  }
}
