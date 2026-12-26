import { getServerMcpAuthToken } from '../auth.ts';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface McpCallResult {
  toolName: string;
  arguments: Record<string, unknown>;
  parsedResult: unknown;
  rawText: string;
  isError: boolean;
  durationMs: number;
  rpcEnvelope: unknown;
}

let warnedInvalidMcpUrl = false;

function getMcpEndpointUrl(): string {
  const port = Number(process.env.PORT) || 3000;
  const raw = process.env.MCP_SERVER_URL?.trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return raw.replace(/\/$/, '');
      }
    } catch {
      // Invalid URL handled below
    }
    if (!warnedInvalidMcpUrl) {
      warnedInvalidMcpUrl = true;
      console.warn(
        `[MCP Client] Ignoring invalid MCP_SERVER_URL ("${raw}"). Expected an http:// or https:// URL; falling back to local /mcp.`,
      );
    }
  }
  return `http://127.0.0.1:${port}/mcp`;
}

async function sendMcpRpc(
  method: string,
  params: Record<string, unknown>,
  userId: string,
  authToken?: string,
): Promise<{ ok: boolean; status: number; payload: Record<string, unknown> }> {
  const url = getMcpEndpointUrl();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    Authorization: `Bearer ${authToken || getServerMcpAuthToken()}`,
    'X-Twiggy-User-Id': userId,
  };

  const body = {
    jsonrpc: '2.0',
    id: `twg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    method,
    params,
  };

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let payload: Record<string, unknown> = {};
  try {
    payload = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    payload = { raw: text };
  }

  return { ok: res.ok && !payload.error, status: res.status, payload };
}

export async function listMcpTools(userId: string, authToken?: string): Promise<McpToolDefinition[]> {
  const { ok, status, payload } = await sendMcpRpc('tools/list', {}, userId, authToken);
  if (!ok) {
    const errObj = payload.error as { message?: string } | undefined;
    throw new Error(errObj?.message || `MCP tools/list failed with HTTP ${status}`);
  }
  const result = payload.result as { tools?: McpToolDefinition[] } | undefined;
  return Array.isArray(result?.tools) ? result.tools : [];
}

export async function callMcpTool(
  toolName: string,
  args: Record<string, unknown>,
  userId: string,
  authToken?: string,
): Promise<McpCallResult> {
  const startedAt = Date.now();
  const { ok, payload } = await sendMcpRpc(
    'tools/call',
    {
      name: toolName,
      arguments: args,
    },
    userId,
    authToken,
  );
  const durationMs = Date.now() - startedAt;

  if (!ok) {
    const errObj = payload.error as { message?: string } | undefined;
    const message = errObj?.message || 'MCP tool call failed.';
    return {
      toolName,
      arguments: args,
      parsedResult: { error: message },
      rawText: JSON.stringify({ error: message }, null, 2),
      isError: true,
      durationMs,
      rpcEnvelope: payload,
    };
  }

  const result = payload.result as {
    isError?: boolean;
    content?: Array<{ type: string; text?: string }>;
  } | undefined;

  const textBlock = result?.content?.find((c) => c.type === 'text')?.text ?? '';
  let parsedResult: unknown = textBlock;
  try {
    parsedResult = textBlock ? JSON.parse(textBlock) : {};
  } catch {
    parsedResult = { text: textBlock };
  }

  return {
    toolName,
    arguments: args,
    parsedResult,
    rawText: textBlock,
    isError: Boolean(result?.isError),
    durationMs,
    rpcEnvelope: payload,
  };
}
