import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getUserBySessionToken } from './db.ts';
import type { AuthUser } from './types.ts';

// Ephemeral in-memory fallback token if MCP_AUTH_TOKEN env var is unset
const EPHEMERAL_MCP_TOKEN = crypto.randomBytes(32).toString('hex');

export function getServerMcpAuthToken(): string {
  const configured = process.env.MCP_AUTH_TOKEN?.trim();
  return configured && configured.length >= 12 ? configured : EPHEMERAL_MCP_TOKEN;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

export function safeCompare(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  authSource?: 'session' | 'mcp_service';
}

export function requireSessionAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please include a Bearer session token.' });
    return;
  }

  // Allow server-internal MCP -> Commerce calls authenticated with MCP_AUTH_TOKEN
  const mcpToken = getServerMcpAuthToken();
  if (safeCompare(token, mcpToken)) {
    const rawDelegated = String(req.headers['x-twiggy-user-id'] || 'user-mcp-default').trim();
    const delegatedUserId =
      rawDelegated.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'user-mcp-default';
    req.user = {
      id: delegatedUserId,
      email: null,
      name: 'MCP Client',
      isGuest: true,
      createdAt: new Date().toISOString(),
    };
    req.authSource = 'mcp_service';
    next();
    return;
  }

  const user = getUserBySessionToken(token);
  if (!user) {
    res.status(401).json({ error: 'Invalid or expired session token.' });
    return;
  }

  req.user = user;
  req.authSource = 'session';
  next();
}

export function resolveMcpRequestUser(req: Request): { userId: string; isServiceToken: boolean } | null {
  const token = extractBearerToken(req);
  if (!token) return null;

  const mcpToken = getServerMcpAuthToken();
  if (safeCompare(token, mcpToken)) {
    const delegatedUserId = String(req.headers['x-twiggy-user-id'] || 'user-mcp-default').trim();
    const safeUserId = delegatedUserId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'user-mcp-default';
    return { userId: safeUserId, isServiceToken: true };
  }

  const user = getUserBySessionToken(token);
  if (user) {
    return { userId: user.id, isServiceToken: false };
  }

  return null;
}
