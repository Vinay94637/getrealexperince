import type { Config } from '@netlify/server';
import { sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { feedback, visitors } from '../../db/schema.ts';

const visitorId = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
const maxBodySize = 32768;

function reply(status: number, headers = {}) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

async function readPayload(request: Request): Promise<unknown> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) return JSON.parse(body + decoder.decode());
    bytes += value.byteLength;
    if (bytes > maxBodySize) {
      await reader.cancel();
      throw new RangeError();
    }
    body += decoder.decode(value, { stream: true });
  }
}

function cleanText(value: unknown, maxLength: number) {
  if (typeof value !== 'string') return null;
  const text = value.trim().toWellFormed();
  return text.length <= maxLength && !text.includes('\0') ? text : null;
}

export default async function handle(request: Request) {
  const path = new URL(request.url).pathname.replace(/\/$/, '');
  if (path !== '/api/visit' && path !== '/api/feedback') return reply(404);
  if (request.method !== 'POST') return reply(405, { Allow: 'POST' });
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return reply(415);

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
