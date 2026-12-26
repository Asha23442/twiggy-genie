import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { z } from 'zod';
import {
  extractBearerToken,
  hashPassword,
  requireSessionAuth,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { createCommerceRouter } from './server/commerce/router.ts';
import {
  closeDb,
  createChatSession,
  createGuestUser,
  createRegisteredUser,
  createSessionToken,
  deleteChatSession,
  getActiveDbPath,
  getChatMessages,
  getChatSession,
  getDb,
  getUserByEmailWithHash,
  listChatSessions,
} from './server/db.ts';
import { runGenieChatStream } from './server/genie/agent.ts';
import { callMcpTool, listMcpTools } from './server/mcp/client.ts';
import { handleMcpHttpRequest } from './server/mcp/server.ts';

const registerSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(60),
  password: z.string().min(6, 'Password must be at least 6 characters.').max(128),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address.'),
  password: z.string().min(1, 'Password is required.').max(128),
});

const chatMessageSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty.').max(2000),
});

const mcpInvokeSchema = z.object({
  name: z.string().min(1).max(80),
  arguments: z.record(z.string(), z.unknown()).optional().default({}),
});

export function createApp() {
  // Initialize SQLite database and seed simulated catalog on startup
  getDb();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  // Lightweight health probe for Cloud Run & load balancers
  app.get('/healthz', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-genie' });
  });

  // ── A. Twiggy Commerce API ─────────────────────────────────────
  app.use('/api/commerce', createCommerceRouter());

  // ── B. Twiggy MCP Server (Streamable HTTP, Bearer Authenticated)
  app.all('/mcp', (req, res) => {
    void handleMcpHttpRequest(req, res);
  });

  // ── Authentication & Session Endpoints ─────────────────────────
  app.post('/api/auth/guest', (_req, res) => {
    const user = createGuestUser('Guest Diner');
    const token = createSessionToken(user.id);
    res.status(201).json({ user, token });
  });

  app.post('/api/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
      return;
    }
    try {
      const passwordHash = hashPassword(parsed.data.password);
      const user = createRegisteredUser(parsed.data.email, parsed.data.name, passwordHash);
      const token = createSessionToken(user.id);
      res.status(201).json({ user, token });
    } catch (err) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('[Register Error]', err);
      res.status(500).json({ error: 'Failed to create account.' });
    }
  });

  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid login credentials.' });
      return;
    }
    const found = getUserByEmailWithHash(parsed.data.email);
    if (!found || !verifyPassword(parsed.data.password, found.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }
    const token = createSessionToken(found.user.id);
    res.json({ user: found.user, token });
  });

  app.get('/api/auth/me', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.user });
  });

  // ── Chat Sessions & Gemini SSE Streaming ───────────────────────
  app.get('/api/chat/sessions', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const sessions = listChatSessions(req.user!.id);
    res.json({ sessions });
  });

  app.post('/api/chat/sessions', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : 'New Order Chat';
    const session = createChatSession(req.user!.id, title || 'New Order Chat');
    res.status(201).json({ session });
  });

  app.get('/api/chat/sessions/:sessionId/messages', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const session = getChatSession(req.user!.id, req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Chat session not found.' });
      return;
    }
    const messages = getChatMessages(req.user!.id, session.id);
    res.json({ session, messages });
  });

  app.delete('/api/chat/sessions/:sessionId', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const deleted = deleteChatSession(req.user!.id, req.params.sessionId);
    if (!deleted) {
      res.status(404).json({ error: 'Chat session not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  app.post('/api/chat/sessions/:sessionId/stream', requireSessionAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = chatMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Message is required.' });
      return;
    }
    let session = getChatSession(req.user!.id, req.params.sessionId);
    if (!session) {
      res.status(404).json({ error: 'Chat session not found.' });
      return;
    }
    const existingCount = getChatMessages(req.user!.id, session.id).length;
    await runGenieChatStream({
      userId: req.user!.id,
      sessionId: session.id,
      userMessage: parsed.data.message,
      isFirstMessage: existingCount === 0,
      res,
    });
  });

  // ── MCP Explorer Proxy (uses caller's own session token, never leaks MCP_AUTH_TOKEN) ──
  app.get('/api/mcp-explorer/tools', requireSessionAuth, async (req: AuthenticatedRequest, res) => {
    const token = extractBearerToken(req);
    try {
      const tools = await listMcpTools(req.user!.id, token || undefined);
      res.json({
        endpoint: '/mcp',
        transport: 'Streamable HTTP',
        authScheme: 'Bearer Token',
        tools,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to list MCP tools.',
      });
    }
  });

  app.post('/api/mcp-explorer/call', requireSessionAuth, async (req: AuthenticatedRequest, res) => {
    const parsed = mcpInvokeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid MCP tool call payload.' });
      return;
    }
    const token = extractBearerToken(req);
    try {
      const result = await callMcpTool(
        parsed.data.name,
        parsed.data.arguments,
        req.user!.id,
        token || undefined,
      );
      res.json(result);
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Failed to execute MCP tool.',
      });
    }
  });

  return app;
}

async function startServer() {
  const PORT = Number(process.env.PORT) || 3000;
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api|\/mcp|\/healthz).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Twiggy Genie running on http://localhost:${PORT} (${isProd ? 'production' : 'development'})`);
    console.log(`  Commerce API: /api/commerce/*`);
    console.log(`  MCP Server:   /mcp (Streamable HTTP, Bearer Auth)`);
    console.log(`  SQLite DB:    ${getActiveDbPath()}`);
    if (isProd && (!process.env.MCP_AUTH_TOKEN || process.env.MCP_AUTH_TOKEN.trim().length < 12)) {
      console.warn(
        '[Twiggy Genie] MCP_AUTH_TOKEN is unset or shorter than 12 chars. Using an ephemeral in-memory token; set MCP_AUTH_TOKEN for persistent external MCP access.',
      );
    }
  });

  const shutdown = (signal: string) => {
    console.log(`[Twiggy Genie] Received ${signal}, shutting down cleanly...`);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
    setTimeout(() => {
      closeDb();
      process.exit(1);
    }, 8000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

// Only auto-start when executed directly (allows tests to import createApp)
if (process.argv[1] && /server\.(ts|js|mjs)$/.test(process.argv[1])) {
  void startServer();
}
