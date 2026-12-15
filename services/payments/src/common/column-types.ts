/** Timestamps with time zone on PostgreSQL, plain datetime on SQLite (tests). */
export const TIMESTAMP_TYPE = process.env.DATABASE_URL ? 'timestamptz' : 'datetime';
