import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: 'customer' | 'admin';
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSession(userId: string, role: 'customer' | 'admin'): string {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const now = Date.now();
  const expiresAt = now + SESSION_TTL_MS;

  // Prune expired sessions opportunistically
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, role, expires_at, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(tokenHash, userId, role, expiresAt, new Date(now).toISOString());

  return rawToken;
}

export function revokeSession(rawToken: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(rawToken));
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length >= 32 && token.length <= 256 ? token : null;
}

export function attachUser(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  const db = getDb();
  const row = db
    .prepare(
      `SELECT s.user_id, s.role as session_role, s.expires_at, u.email, u.name, u.role as user_role
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(hashToken(token)) as
    | {
        user_id: string;
        session_role: 'customer' | 'admin';
        expires_at: number;
        email: string;
        name: string;
        user_role: 'customer' | 'admin';
      }
    | undefined;

  if (row && row.expires_at > Date.now()) {
    req.user = {
      id: row.user_id,
      email: row.email,
      name: row.name,
      role: row.session_role === 'admin' || row.user_role === 'admin' ? 'admin' : 'customer',
    };
  }
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user || req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator privileges required for this action.' });
    return;
  }
  next();
}

export function getAdminClaimStatus(): {
  envConfigured: boolean;
  claimed: boolean;
  claimedByEmail: string | null;
} {
  const envPass = (process.env.TESLA360_ADMIN_PASSCODE ?? '').trim();
  if (envPass.length >= 6) {
    return { envConfigured: true, claimed: true, claimedByEmail: 'Environment Secret' };
  }
  const db = getDb();
  const row = db
    .prepare('SELECT claimed_by_email FROM admin_claim WHERE id = 1')
    .get() as { claimed_by_email: string } | undefined;
  return {
    envConfigured: false,
    claimed: Boolean(row),
    claimedByEmail: row?.claimed_by_email ?? null,
  };
}

export function verifyAdminPasscode(passcode: string): boolean {
  const envPass = (process.env.TESLA360_ADMIN_PASSCODE ?? '').trim();
  if (envPass.length >= 6) {
    const a = Buffer.from(passcode);
    const b = Buffer.from(envPass);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }
  const db = getDb();
  const row = db
    .prepare('SELECT password_hash FROM admin_claim WHERE id = 1')
    .get() as { password_hash: string } | undefined;
  if (!row) return false;
  return verifyPassword(passcode, row.password_hash);
}
