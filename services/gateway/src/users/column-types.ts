/**
 * The same entities run on PostgreSQL (production) and SQLite (fast tests).
 * Only the timestamp column type differs between the two drivers.
 */
export const TIMESTAMP_TYPE = process.env.DATABASE_URL ? 'timestamptz' : 'datetime';
