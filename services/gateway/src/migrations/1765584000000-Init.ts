import { MigrationInterface, QueryRunner } from 'typeorm';

/** Initial PostgreSQL schema for the gateway (users and refresh tokens). */
export class Init1765584000000 implements MigrationInterface {
  name = 'Init1765584000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "users" (
        "id" varchar(36) PRIMARY KEY,
        "email" varchar(254) NOT NULL,
        "fullName" varchar(120) NOT NULL,
        "passwordHash" varchar(255) NOT NULL,
        "roles" text NOT NULL,
        "orgId" varchar(64) NULL,
        "active" boolean NOT NULL DEFAULT true,
        "failedLogins" integer NOT NULL DEFAULT 0,
        "lockedUntil" timestamptz NULL,
        "createdAt" timestamp NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX "IDX_users_email" ON "users" ("email")`);
    await q.query(`
      CREATE TABLE "refresh_tokens" (
        "id" varchar(36) PRIMARY KEY,
        "tokenHash" varchar(64) NOT NULL,
        "family" varchar(36) NOT NULL,
        "userId" varchar(36) NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
        "expiresAt" timestamptz NOT NULL,
        "usedAt" timestamptz NULL,
        "revokedAt" timestamptz NULL,
        "userAgent" varchar(255) NULL,
        "createdAt" timestamp NOT NULL DEFAULT now()
      )`);
    await q.query(`CREATE UNIQUE INDEX "IDX_refresh_tokens_hash" ON "refresh_tokens" ("tokenHash")`);
    await q.query(`CREATE INDEX "IDX_refresh_tokens_family" ON "refresh_tokens" ("family")`);
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "refresh_tokens"`);
    await q.query(`DROP TABLE "users"`);
  }
}
