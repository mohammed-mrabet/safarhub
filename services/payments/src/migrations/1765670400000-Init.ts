import { MigrationInterface, QueryRunner } from 'typeorm';

/** Initial PostgreSQL schema of the payments service. */
export class Init1765670400000 implements MigrationInterface {
  name = 'Init1765670400000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "payments" (
        "id" varchar(40) PRIMARY KEY,
        "bookingId" varchar(36) NOT NULL,
        "bookingReference" varchar(16) NOT NULL,
        "customerId" varchar(64) NOT NULL,
        "customerEmail" varchar(254) NOT NULL,
        "customerLocale" varchar(2) NOT NULL DEFAULT 'fr',
        "idempotencyKey" varchar(64) NOT NULL,
        "amount" integer NOT NULL,
        "currency" varchar(3) NOT NULL,
        "status" varchar(20) NOT NULL,
        "provider" varchar(20) NOT NULL,
        "providerReference" varchar(64) NULL,
        "cardBrand" varchar(16) NULL,
        "cardLast4" varchar(4) NULL,
        "failureCode" varchar(40) NULL,
        "refundedAmount" integer NOT NULL DEFAULT 0,
        "createdAt" timestamptz NOT NULL DEFAULT now(),
        "completedAt" timestamptz NULL
      )`);
    await q.query(`CREATE UNIQUE INDEX "IDX_payments_one_per_booking" ON "payments" ("bookingId") WHERE status IN ('pending', 'succeeded')`);
    await q.query(`CREATE UNIQUE INDEX "IDX_payments_idempotency" ON "payments" ("customerId", "idempotencyKey")`);
    await q.query(`
      CREATE TABLE "refunds" (
        "id" varchar(40) PRIMARY KEY,
        "eventId" varchar(64) NOT NULL,
        "paymentId" varchar(40) NOT NULL,
        "amount" integer NOT NULL,
        "reason" varchar(40) NOT NULL,
        "providerReference" varchar(64) NULL,
        "createdAt" timestamptz NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX "IDX_refunds_event" ON "refunds" ("eventId")`);
    await q.query(`
      CREATE TABLE "outbox_events" (
        "id" varchar(36) PRIMARY KEY,
        "type" varchar(64) NOT NULL,
        "payload" text NOT NULL,
        "occurredAt" timestamptz NOT NULL,
        "publishedAt" timestamptz NULL,
        "attempts" integer NOT NULL DEFAULT 0
      )`);
    await q.query(`CREATE INDEX "IDX_outbox_pending" ON "outbox_events" ("publishedAt", "occurredAt")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "outbox_events"`);
    await q.query(`DROP TABLE "refunds"`);
    await q.query(`DROP TABLE "payments"`);
  }
}
