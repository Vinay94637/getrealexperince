import { index, integer, jsonb, pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

export const visitors = pgTable('visitors', {
  id: uuid().primaryKey(),
  firstName: varchar('first_name', { length: 40 }),
  firstSeen: timestamp('first_seen', { withTimezone: true }).defaultNow().notNull(),
  lastSeen: timestamp('last_seen', { withTimezone: true }).defaultNow().notNull(),
});

export const feedback = pgTable('feedback', {
  id: uuid().defaultRandom().primaryKey(),
  firstName: varchar('first_name', { length: 40 }),
  page: varchar({ length: 160 }).notNull(),
  message: text().notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }).defaultNow().notNull(),
});

export const learnerAccounts = pgTable('learner_accounts', {
  id: uuid().defaultRandom().primaryKey(),
  email: varchar({ length: 254 }).notNull().unique(),
  firstName: varchar('first_name', { length: 40 }).notNull(),
  passwordSalt: varchar('password_salt', { length: 32 }).notNull(),
  passwordHash: varchar('password_hash', { length: 64 }).notNull(),
  version: integer().default(0).notNull(),
  progress: jsonb().$type<Record<string, unknown>>(),
});

export const learnerSessions = pgTable('learner_sessions', {
  tokenHash: varchar('token_hash', { length: 64 }).primaryKey(),
  accountId: uuid('account_id').notNull().references(() => learnerAccounts.id, { onDelete: 'cascade' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (table) => [
  index('learner_sessions_expires_idx').on(table.expiresAt),
  index('learner_sessions_account_idx').on(table.accountId),
]);

export const learnerAuthLimits = pgTable('learner_auth_limits', {
  key: varchar({ length: 64 }).primaryKey(),
  attempts: integer().notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (table) => [index('learner_auth_limits_expires_idx').on(table.expiresAt)]);
