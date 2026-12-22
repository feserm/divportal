// The tables of brapi.client. Every name starts with `brapi_client_` (the default table prefix of the id).
// Create a migration after a change: `pnpm db:generate --filter @divportal/brapi-client`.
import type { ServerCall } from '@divportal/kernel';
import {
  boolean,
  customType,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: 'date' });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });

/**
 * The shared request budget of one BrAPI server: a token bucket every DivPortal process draws from, because they all
 * use the same token (DivPortal ADR-0004, section 6). `paused_until` holds a server's `Retry-After`, so every
 * process waits, not only the one that was told.
 */
export const budget = pgTable('brapi_client_budget', {
  baseUrl: text('base_url').primaryKey(),
  tokens: doublePrecision().notNull(),
  /** Whether the last attempt took a token (the statement that decides returns it). */
  allowed: boolean().notNull(),
  updatedAt: timestamptz('updated_at').notNull(),
  pausedUntil: timestamptz('paused_until'),
});

/**
 * Answers of the server, reused until they expire (DivPortal ADR-0004, section 7). Only `200` answers with a sound
 * envelope are stored. The key is a SHA-256 of the base URL, the call and its parameters, never of the token.
 */
export const cache = pgTable(
  'brapi_client_cache',
  {
    key: text().primaryKey(),
    baseUrl: text('base_url').notNull(),
    /** The entity of the call (`studies`, `germplasm`), which chose the lifetime. */
    entity: text().notNull(),
    /** The JSON of the answer, gzip-compressed. */
    body: bytea().notNull(),
    /** Bytes of `body`. */
    bytes: integer().notNull(),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at').notNull(),
  },
  (table) => [
    index('brapi_client_cache_expires_idx').on(table.expiresAt),
    index('brapi_client_cache_created_idx').on(table.createdAt),
  ],
);

/**
 * The latest `/serverinfo` of a base URL (DivPortal ADR-0004, section 8): what the capability source answers. `calls`
 * and `taken_at` are the last good answer and are kept when a later read fails; `checked_at` and `last_error` describe
 * the last attempt. Only the row of the current base URL counts; the others are deleted when the base URL changes.
 */
export const serverinfo = pgTable('brapi_client_serverinfo', {
  baseUrl: text('base_url').primaryKey(),
  /** The `calls` of the last good answer, as the server wrote them (validated). */
  calls: jsonb().$type<ServerCall[]>(),
  /** For display only, never in logic (BrAPI rule 3). */
  serverName: text('server_name'),
  /** When the last good answer was read; `null` until there is one. */
  takenAt: timestamptz('taken_at'),
  /** When the server was last asked. */
  checkedAt: timestamptz('checked_at').notNull(),
  /** The kind of the last attempt's failure (`network`, `http`), `null` when it succeeded. Never a body. */
  lastError: text('last_error'),
  lastStatus: integer('last_status'),
});
