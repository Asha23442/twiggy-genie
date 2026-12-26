import type {
  AuthUser,
  CartSummary,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  McpCallResponse,
  McpToolDefinition,
  MenuItem,
  Order,
  Restaurant,
  ToolTrace,
} from './types';

// Keep Bearer session token strictly in JS memory (never localStorage/sessionStorage)
let sessionToken: string | null = null;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  const res = await fetch(path, { ...init, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || `Request failed (${res.status})` };
  }

  if (!res.ok) {
    throw new ApiError(
      String(data.error || `Request failed with status ${res.status}`),
      res.status,
      typeof data.code === 'string' ? data.code : undefined,
    );
  }
  return data as T;
}

// ─── Auth ──────────────────────────────────────────────────────

export async function createGuestSession(): Promise<{ user: AuthUser; token: string }> {
  const result = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/guest', {
    method: 'POST',
  });
  setSessionToken(result.token);
  return result;
}

export async function registerAccount(payload: {
  email: string;
  name: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const result = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setSessionToken(result.token);
  return result;
}

export async function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<{ user: AuthUser; token: string }> {
  const result = await apiFetch<{ user: AuthUser; token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setSessionToken(result.token);
  return result;
}

// ─── Restaurants & Menus ───────────────────────────────────────

export async function fetchRestaurants(params?: {
  query?: string;
  cuisine?: string;
  vegOnly?: boolean;
}): Promise<Restaurant[]> {
  const qs = new URLSearchParams();
  if (params?.query) qs.set('q', params.query);
  if (params?.cuisine && params.cuisine !== 'All') qs.set('cuisine', params.cuisine);
  if (params?.vegOnly) qs.set('veg_only', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await apiFetch<{ restaurants: Restaurant[] }>(`/api/commerce/restaurants${suffix}`);
  return data.restaurants;
}

export async function fetchRestaurantMenu(restaurantId: string): Promise<{
  restaurant: Restaurant;
  items: MenuItem[];
}> {
  return apiFetch<{ restaurant: Restaurant; items: MenuItem[] }>(
    `/api/commerce/restaurants/${encodeURIComponent(restaurantId)}/menu`,
  );
}

export async function searchFood(params?: {
  query?: string;
  vegOnly?: boolean;
}): Promise<MenuItem[]> {
  const qs = new URLSearchParams();
  if (params?.query) qs.set('q', params.query);
  if (params?.vegOnly) qs.set('veg_only', 'true');
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  const data = await apiFetch<{ items: MenuItem[] }>(`/api/commerce/food/search${suffix}`);
  return data.items;
}

// ─── Cart ──────────────────────────────────────────────────────

export async function fetchCart(): Promise<CartSummary> {
  return apiFetch<CartSummary>('/api/commerce/cart');
}

export async function addToCart(payload: {
  menuItemId: string;
  quantity?: number;
  specialInstructions?: string;
  replaceCart?: boolean;
}): Promise<CartSummary> {
  return apiFetch<CartSummary>('/api/commerce/cart/items', {
    method: 'POST',
    body: JSON.stringify({
      menu_item_id: payload.menuItemId,
      quantity: payload.quantity ?? 1,
      special_instructions: payload.specialInstructions ?? '',
      replace_cart: payload.replaceCart ?? false,
    }),
  });
}

export async function updateCartQty(menuItemId: string, quantity: number): Promise<CartSummary> {
  return apiFetch<CartSummary>(`/api/commerce/cart/items/${encodeURIComponent(menuItemId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ quantity }),
  });
}

export async function removeFromCart(menuItemId: string): Promise<CartSummary> {
  return apiFetch<CartSummary>(`/api/commerce/cart/items/${encodeURIComponent(menuItemId)}`, {
    method: 'DELETE',
  });
}

export async function clearCartApi(): Promise<CartSummary> {
  return apiFetch<CartSummary>('/api/commerce/cart', {
    method: 'DELETE',
  });
}

// ─── Orders ────────────────────────────────────────────────────

export async function fetchOrders(): Promise<Order[]> {
  const data = await apiFetch<{ orders: Order[] }>('/api/commerce/orders');
  return data.orders;
}

export async function placeOrder(payload: {
  deliveryAddress: string;
  contactPhone?: string;
  paymentMethod?: string;
  notes?: string;
}): Promise<Order> {
  return apiFetch<Order>('/api/commerce/orders', {
    method: 'POST',
    body: JSON.stringify({
      delivery_address: payload.deliveryAddress,
      contact_phone: payload.contactPhone ?? '',
      payment_method: payload.paymentMethod ?? 'UPI (Simulated)',
      notes: payload.notes ?? '',
    }),
  });
}

export async function advanceOrder(orderId: string): Promise<Order> {
  return apiFetch<Order>(`/api/commerce/orders/${encodeURIComponent(orderId)}/advance`, {
    method: 'POST',
  });
}

export async function cancelOrderApi(orderId: string): Promise<Order> {
  return apiFetch<Order>(`/api/commerce/orders/${encodeURIComponent(orderId)}/cancel`, {
    method: 'POST',
  });
}

// ─── Chat Sessions & SSE Stream ────────────────────────────────

export async function fetchChatSessions(): Promise<ChatSession[]> {
  const data = await apiFetch<{ sessions: ChatSession[] }>('/api/chat/sessions');
  return data.sessions;
}

export async function createChatSession(title = 'New Order Chat'): Promise<ChatSession> {
  const data = await apiFetch<{ session: ChatSession }>('/api/chat/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export async function fetchChatMessages(sessionId: string): Promise<ChatMessage[]> {
  const data = await apiFetch<{ messages: ChatMessage[] }>(
    `/api/chat/sessions/${encodeURIComponent(sessionId)}/messages`,
  );
  return data.messages;
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  await apiFetch(`/api/chat/sessions/${encodeURIComponent(sessionId)}`, {
    method: 'DELETE',
  });
}

export interface GenieStreamHandlers {
  onUserMessage?: (msg: ChatMessage) => void;
  onToolCall?: (payload: { id: string; toolName: string; arguments: Record<string, unknown> }) => void;
  onToolResult?: (trace: ToolTrace) => void;
  onAttachment?: (attachment: ChatAttachment) => void;
  onCartUpdated?: (cart: CartSummary) => void;
  onToken?: (text: string) => void;
  onDone?: (payload: { message: ChatMessage; cart: CartSummary }) => void;
  onError?: (errorMessage: string) => void;
}

export async function streamGenieChat(
  sessionId: string,
  message: string,
  handlers: GenieStreamHandlers,
): Promise<void> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }

  const res = await fetch(`/api/chat/sessions/${encodeURIComponent(sessionId)}/stream`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ message }),
  });

  if (!res.ok) {
    const errText = await res.text();
    let msg = `Request failed (${res.status})`;
    try {
      const parsed = JSON.parse(errText) as { error?: string };
      if (parsed.error) msg = parsed.error;
    } catch {
      if (errText) msg = errText;
    }
    handlers.onError?.(msg);
    return;
  }

  if (!res.body) {
    handlers.onError?.('Streaming response unavailable.');
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim();
        } else if (line.startsWith('data:')) {
          dataStr += line.slice(5).trim();
        }
      }
      if (!dataStr) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(dataStr);
      } catch {
        continue;
      }

      switch (eventName) {
        case 'user_message':
          handlers.onUserMessage?.(parsed as ChatMessage);
          break;
        case 'tool_call':
          handlers.onToolCall?.(
            parsed as { id: string; toolName: string; arguments: Record<string, unknown> },
          );
          break;
        case 'tool_result':
          handlers.onToolResult?.(parsed as ToolTrace);
          break;
        case 'attachment':
          handlers.onAttachment?.(parsed as ChatAttachment);
          break;
        case 'cart_updated':
          handlers.onCartUpdated?.(parsed as CartSummary);
          break;
        case 'token':
          handlers.onToken?.((parsed as { text: string }).text || '');
          break;
        case 'done':
          handlers.onDone?.(parsed as { message: ChatMessage; cart: CartSummary });
          break;
        case 'error':
          handlers.onError?.((parsed as { error: string }).error || 'AI error occurred.');
          break;
      }
    }
  }
}

// ─── MCP Explorer ──────────────────────────────────────────────

export async function fetchMcpTools(): Promise<{
  endpoint: string;
  transport: string;
  authScheme: string;
  tools: McpToolDefinition[];
}> {
  return apiFetch('/api/mcp-explorer/tools');
}

export async function invokeMcpTool(
  name: string,
  args: Record<string, unknown>,
): Promise<McpCallResponse> {
  return apiFetch<McpCallResponse>('/api/mcp-explorer/call', {
    method: 'POST',
    body: JSON.stringify({ name, arguments: args }),
  });
}
