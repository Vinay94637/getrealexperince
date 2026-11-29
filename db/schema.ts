import { pgTable, text, timestamp, uuid, varchar } from 'drizzle-orm/pg-core';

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
