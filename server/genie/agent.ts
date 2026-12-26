import { GoogleGenAI } from '@google/genai';
import type { Response } from 'express';
import {
  getCartForUser,
  getChatMessages,
  saveChatMessage,
  updateChatSessionTitle,
} from '../db.ts';
import { callMcpTool, listMcpTools } from '../mcp/client.ts';
import type { ChatAttachment, ToolTrace } from '../types.ts';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.',
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function sendSseEvent(res: Response, event: string, data: unknown): void {
  res.write(`event: ${event}\n`);
  res.write(`data: ${JSON.stringify(data)}\n\n`);
}

function sanitizeJsonSchema(schema: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(schema)) {
    if (key === '$schema' || key === 'additionalProperties') continue;
    if (key === 'properties' && val && typeof val === 'object' && !Array.isArray(val)) {
      const cleanedProps: Record<string, unknown> = {};
      for (const [pk, pv] of Object.entries(val as Record<string, unknown>)) {
        cleanedProps[pk] =
          pv && typeof pv === 'object' && !Array.isArray(pv)
            ? sanitizeJsonSchema(pv as Record<string, unknown>)
            : pv;
      }
      copy.properties = cleanedProps;
    } else {
      copy[key] = val;
    }
  }
  if (!copy.type) copy.type = 'object';
  return copy;
}

const SYSTEM_INSTRUCTION = `You are Twiggy Genie, a friendly, concise, action-oriented AI food ordering assistant connected to the live Twiggy Commerce API via the authenticated Twiggy MCP Server.

Strict rules:
1. ALWAYS use the available MCP tools to search restaurants, fetch menus, search dishes, inspect or update the cart, place orders, and track order status. Never invent restaurants, prices, availability, cart totals, or order IDs.
2. When the user asks to place an order:
   - First ensure you know what is in the cart (or call get_cart).
   - If the user has not provided a delivery address yet, warmly ask for their delivery address before calling place_order.
   - Only report an order as placed after place_order succeeds and returns a real order ID (e.g. TWG-...). If any tool returns an error (empty cart, sold-out item, restaurant conflict, missing address), explain the exact error clearly and help resolve it.
3. If the user asks about vegetarian food, pass query="vegetarian" or veg_only=true thoughtfully (note: use veg_only=true for pure-veg restaurants, or query="vegetarian" to include veg-friendly kitchens too).
4. Note transparently when appropriate that Twiggy's restaurant catalog and delivery progress are simulated demo data.
5. Keep your replies crisp, helpful, and natural — the UI automatically renders interactive restaurant cards, menu cards, cart updates, and order receipts directly from your tool results, so avoid repeating huge raw JSON dumps or markdown walls.`;

function extractAttachmentFromTool(toolName: string, result: unknown, isError: boolean): ChatAttachment | null {
  if (isError || !result || typeof result !== 'object') return null;
  const obj = result as Record<string, unknown>;

  if (toolName === 'search_restaurants' && Array.isArray(obj.restaurants) && obj.restaurants.length > 0) {
    return { type: 'restaurants', data: obj.restaurants };
  }
  if (toolName === 'get_menu' && Array.isArray(obj.items)) {
    return { type: 'menu', data: { restaurant: obj.restaurant ?? null, items: obj.items } };
  }
  if (toolName === 'get_restaurant_details' && obj.restaurant && Array.isArray(obj.menu)) {
    return { type: 'menu', data: { restaurant: obj.restaurant, items: obj.menu } };
  }
  if (toolName === 'search_food' && Array.isArray(obj.items) && obj.items.length > 0) {
    return { type: 'menu', data: { restaurant: null, items: obj.items } };
  }
  if ((toolName === 'place_order' || toolName === 'track_order') && obj.id && obj.status) {
    return { type: 'order', data: obj };
  }
  if (['add_to_cart', 'update_cart', 'remove_from_cart', 'get_cart'].includes(toolName) && Array.isArray(obj.items)) {
    return { type: 'cart', data: obj };
  }
  return null;
}

const CART_MUTATING_TOOLS = new Set(['add_to_cart', 'update_cart', 'remove_from_cart', 'place_order']);

export async function runGenieChatStream(params: {
  userId: string;
  sessionId: string;
  userMessage: string;
  isFirstMessage: boolean;
  res: Response;
}): Promise<void> {
  const { userId, sessionId, userMessage, isFirstMessage, res } = params;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Persist user message immediately
  const savedUserMsg = saveChatMessage(sessionId, 'user', userMessage);
  if (isFirstMessage) {
    const cleanTitle = userMessage.replace(/\s+/g, ' ').trim().slice(0, 56);
    updateChatSessionTitle(userId, sessionId, cleanTitle || 'Food Order Chat');
  }
  sendSseEvent(res, 'user_message', savedUserMsg);

  const toolTraces: ToolTrace[] = [];
  const attachments: ChatAttachment[] = [];

  try {
    const ai = getGeminiClient();

    // 1. Discover real tools from the authenticated Twiggy MCP server
    const mcpTools = await listMcpTools(userId);
    const geminiTools = mcpTools.map((tool) => ({
      type: 'function' as const,
      name: tool.name,
      description: tool.description,
      parameters: sanitizeJsonSchema(tool.inputSchema),
    }));

    // 2. Build stateless conversation history from persisted SQLite messages
    const history = getChatMessages(userId, sessionId).slice(-12);
    // Include compact summary of previous tool results so follow-up references like
    // "menu of the first restaurant" work reliably across turns!
    const conversationInput: Array<Record<string, unknown>> = history.map((msg) => {
      if (msg.role === 'user') {
        return {
          type: 'user_input',
          content: [{ type: 'text', text: msg.content }],
        };
      }
      const traceSummary =
        msg.toolTraces.length > 0
          ? `\n[Context from MCP tools called in this turn: ${msg.toolTraces
              .map((t) => `${t.toolName}(${JSON.stringify(t.arguments)}) -> ${summarizeForContext(t.result)}`)
              .join(' | ')}]`
          : '';
      return {
        type: 'model_output',
        content: [{ type: 'text', text: `${msg.content}${traceSummary}` }],
      };
    });

    const MAX_TOOL_ROUNDS = 6;
    let finalAssistantText = '';

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: conversationInput as never,
        system_instruction: SYSTEM_INSTRUCTION,
        tools: geminiTools as never,
        store: false,
      });

      const steps = (interaction.steps ?? []) as Array<Record<string, unknown>>;
      const functionCalls = steps.filter((s) => s.type === 'function_call');

      if (functionCalls.length === 0) {
        finalAssistantText = (interaction.output_text || '').trim();
        break;
      }

      // Append model turn steps (preserving thoughts & signatures) to stateless history
      conversationInput.push(...steps);

      // Execute every requested tool call against the REAL /mcp Streamable HTTP server
      for (const call of functionCalls) {
        const callId = String(call.id || `call_${Date.now()}`);
        const toolName = String(call.name || '');
        const rawArgs = call.arguments;
        const args: Record<string, unknown> =
          rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs)
            ? (rawArgs as Record<string, unknown>)
            : {};

        sendSseEvent(res, 'tool_call', { id: callId, toolName, arguments: args });

        const mcpResult = await callMcpTool(toolName, args, userId);

        const trace: ToolTrace = {
          id: callId,
          toolName,
          arguments: args,
          result: mcpResult.parsedResult,
          isError: mcpResult.isError,
          durationMs: mcpResult.durationMs,
          source: 'mcp',
        };
        toolTraces.push(trace);
        sendSseEvent(res, 'tool_result', trace);

        const attachment = extractAttachmentFromTool(
          toolName,
          mcpResult.parsedResult,
          mcpResult.isError,
        );
        if (attachment) {
          // Deduplicate cart attachments so we only keep the newest cart snapshot per turn
          if (attachment.type === 'cart') {
            const idx = attachments.findIndex((a) => a.type === 'cart');
            if (idx >= 0) attachments.splice(idx, 1);
          }
          attachments.push(attachment);
          sendSseEvent(res, 'attachment', attachment);
        }

        if (CART_MUTATING_TOOLS.has(toolName) && !mcpResult.isError) {
          const freshCart = getCartForUser(userId);
          sendSseEvent(res, 'cart_updated', freshCart);
        }

        conversationInput.push({
          type: 'function_result',
          call_id: callId,
          name: toolName,
          result: JSON.stringify(mcpResult.parsedResult),
        });
      }
    }

    if (!finalAssistantText) {
      finalAssistantText =
        'I completed those checks using Twiggy MCP tools. Let me know what you would like to order or adjust next.';
    }

    // Stream final response text incrementally to the frontend over SSE for smooth UX
    const chunks = chunkTextForStreaming(finalAssistantText);
    for (const chunk of chunks) {
      sendSseEvent(res, 'token', { text: chunk });
      await new Promise((r) => setTimeout(r, 12));
    }

    const savedAssistantMsg = saveChatMessage(
      sessionId,
      'assistant',
      finalAssistantText,
      toolTraces,
      attachments,
    );

    sendSseEvent(res, 'done', {
      message: savedAssistantMsg,
      cart: getCartForUser(userId),
    });
  } catch (err) {
    console.error('[Genie Agent Error]', err);
    const message = formatGeminiError(err);
    sendSseEvent(res, 'error', { error: message });
  } finally {
    res.end();
  }
}

function summarizeForContext(result: unknown): string {
  if (!result || typeof result !== 'object') return String(result ?? '').slice(0, 140);
  const obj = result as Record<string, unknown>;
  if (Array.isArray(obj.restaurants)) {
    const names = obj.restaurants
      .slice(0, 6)
      .map((r) => {
        const rr = r as Record<string, unknown>;
        return `${rr.name} (id:${rr.id})`;
      })
      .join(', ');
    return `restaurants=[${names}]`;
  }
  if (Array.isArray(obj.items)) {
    const names = obj.items
      .slice(0, 8)
      .map((i) => {
        const ii = i as Record<string, unknown>;
        return `${ii.name} (id:${ii.menuItemId ?? ii.id}, ₹${ii.price})`;
      })
      .join(', ');
    return `items=[${names}]`;
  }
  if (obj.id && obj.status) {
    return `order ${obj.id} status=${obj.status} total=₹${obj.total}`;
  }
  return JSON.stringify(obj).slice(0, 180);
}

function chunkTextForStreaming(text: string): string[] {
  const words = text.split(/(\s+)/);
  const chunks: string[] = [];
  let buffer = '';
  for (const token of words) {
    buffer += token;
    if (buffer.length >= 16) {
      chunks.push(buffer);
      buffer = '';
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks;
}

function formatGeminiError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(raw)) {
    return 'Unable to reach Gemini API. Please check your GEMINI_API_KEY in Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429/i.test(raw)) {
    return 'Gemini API quota exceeded. Please try again shortly or check your API plan in Settings > Secrets.';
  }
  if (/NOT_FOUND|404/i.test(raw)) {
    return `Gemini model unavailable: ${raw}`;
  }
  return raw || 'An unexpected error occurred while processing your request.';
}
