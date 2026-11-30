import { getContext, type Config } from '@netlify/server';
import { sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { feedback, visitors } from '../../db/schema.ts';
import { createAccountHandler } from './accounts.ts';
import { cleanText, isJSON, readPayload, reply } from './http.ts';

const visitorId = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const handleAccount = createAccountHandler(db);

export default async function handle(request: Request) {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path.startsWith('/api/account/') || path === '/api/workspace') {
    return handleAccount(request, path, getContext().ip);
  }
  if (path !== '/api/visit' && path !== '/api/feedback') return reply(404);
  if (request.method !== 'POST') return reply(405, { Allow: 'POST' });
  if (!isJSON(request)) return reply(415);

  let payload: unknown;
  try {
    payload = await readPayload(request);
  } catch (error) {
    return reply(error instanceof RangeError ? 413 : 400);
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reply(400);
  const input = payload as Record<string, unknown>;
  const firstName = input.firstName == null ? '' : cleanText(input.firstName, 40);
  if (firstName === null) return reply(400);

  try {
    if (path === '/api/visit') {
      if (typeof input.id !== 'string' || !visitorId.test(input.id)) return reply(400);
      await db.insert(visitors).values({ id: input.id, firstName: firstName || null }).onConflictDoUpdate({
        target: visitors.id,
        set: { lastSeen: sql`now()`, ...(firstName ? { firstName } : {}) },
      });
    } else {
      const message = cleanText(input.message, 4000);
      const page = cleanText(input.page, 160);
      if (!message || message.length < 3 || !page) return reply(400);
      await db.insert(feedback).values({ firstName: firstName || null, page, message });
    }
  } catch {
    console.error('Could not save trial activity.');
    return reply(503);
  }
  return reply(204);
}

export const config: Config = { path: '/api/*' };
