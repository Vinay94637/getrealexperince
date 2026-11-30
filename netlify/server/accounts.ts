import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { and, eq, exists, gt, lte, sql } from 'drizzle-orm';
import type { db } from '../../db/index.ts';
import { learnerAccounts, learnerAuthLimits, learnerSessions } from '../../db/schema.ts';
import { cleanText, isJSON, readPayload, reply } from './http.ts';

type Database = Pick<typeof db, 'select' | 'insert' | 'update' | 'delete'>;
type Payload = Record<string, unknown>;
type Workspace = Pick<typeof learnerAccounts.$inferSelect, 'firstName' | 'progress' | 'version'> & {
  workspaceId: string;
};

const sessionCookie = '__Host-kestrel_session';
const sessionSeconds = 60 * 60 * 24 * 30;
const sessionAttributes = '; Path=/; Secure; HttpOnly; SameSite=Lax';
const scryptOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const invalidCredentials = 'Email or password is incorrect.';
const workspaceFields = {
  workspaceId: learnerAccounts.id,
  firstName: learnerAccounts.firstName,
  progress: learnerAccounts.progress,
  version: learnerAccounts.version,
};

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function hashPassword(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, Buffer.from(salt, 'hex'), 32, scryptOptions, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

function sessionHash(request: Request) {
  const cookie = request.headers.get('cookie')?.split(';')
    .map(value => value.trim()).find(value => value.startsWith(sessionCookie + '='));
  const token = cookie?.slice(sessionCookie.length + 1);
  return token && /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : null;
}

function json(data: unknown, status = 200, headers: HeadersInit = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Cache-Control', 'no-store');
  return Response.json(data, { status, headers: responseHeaders });
}

function fail(status: number, error: string, headers?: HeadersInit) {
  return json({ error }, status, headers);
}

function isObject(value: unknown): value is Payload {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validProgress(value: unknown): value is Payload {
  if (!isObject(value) ||
    !isObject(value.done) || !Array.isArray(value.journals) || !Array.isArray(value.allocations) ||
    !Array.isArray(value.mayBankMatches) || !isObject(value.rec) || !isObject(value.opened) ||
    typeof value.day !== 'number' || !Number.isInteger(value.day) || value.day < 0 || value.day > 10000 ||
    (value.updated !== undefined && (typeof value.updated !== 'string' || value.updated.length > 40)) ||
    (value.campaign !== undefined && !isObject(value.campaign))) return false;

  const allowed = new Set(['done', 'journals', 'allocations', 'mayBankMatches', 'rec', 'day', 'opened', 'updated', 'campaign']);
  if (!Object.keys(value).every(key => allowed.has(key))) return false;

  // PostgreSQL JSONB rejects embedded nulls and unpaired UTF-16 surrogates.
  const validText = (text: string) => !text.includes('\0') && text.isWellFormed();
  const check = (entry: unknown, depth: number): boolean => {
    if (depth > 30) return false;
    if (typeof entry === 'string') return validText(entry);
    if (typeof entry === 'number') return Number.isFinite(entry);
    if (Array.isArray(entry)) return entry.every(item => check(item, depth + 1));
    if (isObject(entry)) return Object.entries(entry).every(([key, item]) =>
      validText(key) && !['__proto__', 'constructor', 'prototype'].includes(key) && check(item, depth + 1));
    return true;
  };
  return check(value, 0);
}

export function createAccountHandler(database: Database) {
  let cleanupAfter = 0;

  function activeSession(hash: string) {
    return and(eq(learnerSessions.tokenHash, hash), gt(learnerSessions.expiresAt, sql`now()`));
  }

  async function workspaceFor(hash: string | null) {
    if (!hash) return null;
    const [workspace] = await database.select(workspaceFields).from(learnerSessions)
      .innerJoin(learnerAccounts, eq(learnerSessions.accountId, learnerAccounts.id))
      .where(activeSession(hash)).limit(1);
    return workspace || null;
  }

  async function issueSession(request: Request, workspace: Workspace, status: number) {
    const oldHash = sessionHash(request);
    if (oldHash) await database.delete(learnerSessions).where(eq(learnerSessions.tokenHash, oldHash));
    const token = randomBytes(32).toString('base64url');
    await database.insert(learnerSessions).values({
      tokenHash: digest(token), accountId: workspace.workspaceId,
      expiresAt: new Date(Date.now() + sessionSeconds * 1000),
    });
    return json(workspace, status, { 'Set-Cookie': sessionCookie + '=' + token + '; Max-Age=' + sessionSeconds + sessionAttributes });
  }

  async function attempts(key: string, limit: number, windowSeconds: number) {
    const now = sql`now()`;
    const expires = sql`now() + ${windowSeconds} * interval '1 second'`;
    const [row] = await database.insert(learnerAuthLimits).values({ key, attempts: 1, expiresAt: expires })
      .onConflictDoUpdate({
        target: learnerAuthLimits.key,
        set: {
          attempts: sql`case when ${learnerAuthLimits.expiresAt} <= ${now} then 1
            else least(${learnerAuthLimits.attempts} + 1, ${limit + 1}) end`,
          expiresAt: sql`case when ${learnerAuthLimits.expiresAt} <= ${now}
            then ${expires} else ${learnerAuthLimits.expiresAt} end`,
        },
      }).returning({ attempts: learnerAuthLimits.attempts, expiresAt: learnerAuthLimits.expiresAt });
    return row.attempts > limit ? Math.max(1, Math.ceil((row.expiresAt.getTime() - Date.now()) / 1000)) : 0;
  }

  async function cleanExpiredRecords() {
    const now = Date.now();
    if (now < cleanupAfter) return;
    cleanupAfter = now + 60 * 60 * 1000;
    await Promise.all([
      database.delete(learnerSessions).where(lte(learnerSessions.expiresAt, sql`now()`)),
      database.delete(learnerAuthLimits).where(lte(learnerAuthLimits.expiresAt, sql`now()`)),
    ]);
  }

  async function authenticate(request: Request, input: Payload, address: string, register: boolean) {
    const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
    const password = typeof input.password === 'string' ? input.password : '';
    const firstName = register ? cleanText(input.firstName, 40) : null;
    if (email.length > 254 || !/^[^\s@\u0000-\u001f\u007f]+@[^\s@\u0000-\u001f\u007f]+\.[^\s@\u0000-\u001f\u007f]+$/.test(email) ||
      !email.isWellFormed() || password.length < 12 || password.length > 128 || !password.isWellFormed() ||
      (register && !firstName)) {
      return register ? fail(400, 'Enter a first name, a valid email and a password of 12 to 128 characters.')
        : fail(401, invalidCredentials);
    }

    await cleanExpiredRecords();
    const ipKey = digest((register ? 'register:' : 'sign-in:') + address);
    const emailKey = digest('email:' + email);
    const ipWait = await attempts(ipKey, register ? 8 : 40, register ? 3600 : 900);
    const retry = ipWait || (register ? 0 : await attempts(emailKey, 10, 900));
    if (retry) return fail(429, 'Too many attempts. Please try again later.', { 'Retry-After': String(retry) });

    if (register) {
      const salt = randomBytes(16).toString('hex');
      const hash = await hashPassword(password, salt);
      const [workspace] = await database.insert(learnerAccounts)
        .values({ email, firstName: firstName!, passwordSalt: salt, passwordHash: hash.toString('hex') })
        .onConflictDoNothing({ target: learnerAccounts.email }).returning(workspaceFields);
      if (!workspace) return fail(409, 'An account could not be created with those details.');
      return issueSession(request, workspace, 201);
    }

    const [account] = await database.select({
      ...workspaceFields, salt: learnerAccounts.passwordSalt, hash: learnerAccounts.passwordHash,
    }).from(learnerAccounts).where(eq(learnerAccounts.email, email)).limit(1);
    const computed = await hashPassword(password, account?.salt || '0'.repeat(32));
    const matches = timingSafeEqual(computed, Buffer.from(account?.hash || '0'.repeat(64), 'hex'));
    if (!account || !matches) return fail(401, invalidCredentials);
    const { salt, hash, ...workspace } = account;
    await database.delete(learnerAuthLimits).where(eq(learnerAuthLimits.key, emailKey));
    return issueSession(request, workspace, 200);
  }

  return async function handleAccount(request: Request, path: string, address: string) {
    const isWorkspace = path === '/api/workspace';
    const isRegister = path === '/api/account/register';
    const isSignin = path === '/api/account/sign-in';
    const isSignout = path === '/api/account/sign-out';
    if (!isWorkspace && !isRegister && !isSignin && !isSignout) return reply(404);
    const { method } = request;
    if (isWorkspace ? method !== 'GET' && method !== 'PUT' : method !== 'POST') {
      return reply(405, { Allow: isWorkspace ? 'GET, PUT' : 'POST' });
    }
    const origin = request.headers.get('origin');
    if ((origin && origin !== new URL(request.url).origin) || request.headers.get('sec-fetch-site') === 'cross-site') {
      return reply(403);
    }

    const hash = sessionHash(request);
    try {
      const workspace = isWorkspace ? await workspaceFor(hash) : null;
      if (isWorkspace && !workspace) return fail(401, 'Sign in to open your workspace.');
      if (method === 'GET') return json(workspace);
      if (!isJSON(request)) return reply(415);

      let input: unknown;
      try {
        input = await readPayload(request, isWorkspace ? 512 * 1024 : 4096);
      } catch (error) {
        return fail(error instanceof RangeError ? 413 : 400, 'The request could not be read.');
      }
      if (!isObject(input)) return fail(400, 'The request could not be read.');

      if (isSignout) {
        if (typeof input.workspaceId !== 'string') return fail(400, 'A workspace ID is required.');
        const active = await workspaceFor(hash);
        if (active && active.workspaceId !== input.workspaceId) return fail(409, 'The active workspace changed.');
        if (hash) await database.delete(learnerSessions).where(eq(learnerSessions.tokenHash, hash));
        return reply(204, { 'Set-Cookie': sessionCookie + '=; Max-Age=0' + sessionAttributes });
      }
      if (!workspace) return await authenticate(request, input, address || 'unknown', isRegister);

      const { workspaceId, version, progress } = input;
      if (typeof workspaceId !== 'string' || typeof version !== 'number' || !Number.isInteger(version) || version < 0 || version >= 2147483647 ||
        !validProgress(progress)) return fail(400, 'The workspace data could not be saved.');
      if (workspaceId !== workspace.workspaceId) return fail(409, 'The active workspace changed. Reload it before saving again.');

      const session = database.select({ tokenHash: learnerSessions.tokenHash }).from(learnerSessions).where(activeSession(hash!));
      const [updated] = await database.update(learnerAccounts)
        .set({ progress, version: sql`${learnerAccounts.version} + 1` })
        .where(and(eq(learnerAccounts.id, workspace.workspaceId), eq(learnerAccounts.version, version), exists(session)))
        .returning({ version: learnerAccounts.version });
      if (!updated) return fail(409, 'The workspace changed. Reload it before saving again.');
      return json(updated);
    } catch {
      console.error('Could not process learner account or workspace request.');
      return fail(503, 'The account service is temporarily unavailable.');
    }
  };
}
