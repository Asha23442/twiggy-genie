import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { getServerMcpAuthToken, resolveMcpRequestUser } from '../auth.ts';

let warnedInvalidCommerceUrl = false;

function getValidHttpBaseUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed.replace(/\/$/, '');
    }
  } catch {
    // Invalid URL handled below
  }
  return null;
}

function resolveCommerceTarget(): { baseUrl: string; isLocalExpress: boolean } {
  const port = Number(process.env.PORT) || 3000;
  const raw = process.env.COMMERCE_API_URL?.trim();
  if (raw) {
    const valid = getValidHttpBaseUrl(raw);
    if (valid) {
      return { baseUrl: valid, isLocalExpress: false };
    }
    if (!warnedInvalidCommerceUrl) {
      warnedInvalidCommerceUrl = true;
      console.warn(
        `[MCP Server] Ignoring invalid COMMERCE_API_URL ("${raw}"). Expected an http:// or https:// URL; falling back to local /api/commerce.`,
      );
    }
  }
  return { baseUrl: `http://127.0.0.1:${port}`, isLocalExpress: true };
}

async function callCommerceApi(
  path: string,
  userId: string,
  options: { method?: string; body?: unknown } = {},
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const { baseUrl, isLocalExpress } = resolveCommerceTarget();
  const url = `${baseUrl}${isLocalExpress ? '/api/commerce' : ''}${path}`;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${getServerMcpAuthToken()}`,
    'X-Twiggy-User-Id': userId,
  };

  try {
    const response = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      data = { raw: text };
    }
    return { ok: response.ok, status: response.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      data: {
        error: `Failed to reach Twiggy Commerce API: ${err instanceof Error ? err.message : 'network error'}`,
      },
    };
  }
}

function formatToolResponse(result: { ok: boolean; status: number; data: unknown }) {
  return {
    isError: !result.ok,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify(result.data, null, 2),
      },
    ],
  };
}

export function createTwiggyMcpServer(userId: string): McpServer {
  const server = new McpServer({
    name: 'twiggy-mcp-server',
    version: '1.0.0',
  });

  server.tool(
    'search_restaurants',
    'Search and list Twiggy restaurants by keyword, cuisine, location/area, or vegetarian-only preference. Returns simulated restaurant catalog data.',
    {
      query: z.string().max(120).optional().describe('Search term matching restaurant name, cuisine, dish, or dietary preference like "vegetarian".'),
      cuisine: z.string().max(60).optional().describe('Filter by cuisine type, e.g. "South Indian", "Hyderabadi", "Italian", "North Indian", "Asian", "Healthy".'),
      location: z.string().max(80).optional().describe('Filter by area or city, e.g. "Indiranagar", "Bengaluru", "Mumbai", "Hyderabad".'),
      veg_only: z.boolean().optional().describe('If true, returns only pure vegetarian restaurants.'),
    },
    async ({ query, cuisine, location, veg_only }) => {
      const qs = new URLSearchParams();
      if (query) qs.set('q', query);
      if (cuisine) qs.set('cuisine', cuisine);
      if (location) qs.set('location', location);
      if (veg_only) qs.set('veg_only', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const result = await callCommerceApi(`/restaurants${suffix}`, userId);
      return formatToolResponse(result);
    },
  );

  server.tool(
    'get_restaurant_details',
    'Get detailed information about a specific restaurant along with its full menu using its restaurant ID or slug.',
    {
      restaurant_id: z.string().min(1).max(120).describe('The unique restaurant ID (e.g. "rest-dakshin") or slug.'),
    },
    async ({ restaurant_id }) => {
      const result = await callCommerceApi(`/restaurants/${encodeURIComponent(restaurant_id)}`, userId);
      return formatToolResponse(result);
    },
  );

  server.tool(
    'get_menu',
    'Retrieve the food menu for a specific restaurant, optionally filtered by vegetarian items or category.',
    {
      restaurant_id: z.string().min(1).max(120).describe('The restaurant ID (e.g. "rest-dakshin") or slug.'),
      veg_only: z.boolean().optional().describe('If true, return only vegetarian dishes.'),
      category: z.string().max(60).optional().describe('Optional menu category filter, e.g. "Dosas", "Biryanis", "Pizzas".'),
    },
    async ({ restaurant_id, veg_only, category }) => {
      const qs = new URLSearchParams();
      if (veg_only) qs.set('veg_only', 'true');
      if (category) qs.set('category', category);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const result = await callCommerceApi(
        `/restaurants/${encodeURIComponent(restaurant_id)}/menu${suffix}`,
        userId,
      );
      return formatToolResponse(result);
    },
  );

  server.tool(
    'search_food',
    'Search across all restaurant menus for specific food items, dishes, dietary preferences, or price limits.',
    {
      query: z.string().max(120).optional().describe('Dish keyword such as "masala dosa", "biryani", "ramen", "paneer", or "pizza".'),
      veg_only: z.boolean().optional().describe('If true, return only vegetarian food items.'),
      max_price: z.number().positive().max(10000).optional().describe('Maximum price in INR.'),
      restaurant_id: z.string().max(120).optional().describe('Optional restaurant ID to restrict the search.'),
      available_only: z.boolean().optional().describe('If true, exclude currently unavailable dishes.'),
    },
    async ({ query, veg_only, max_price, restaurant_id, available_only }) => {
      const qs = new URLSearchParams();
      if (query) qs.set('q', query);
      if (veg_only) qs.set('veg_only', 'true');
      if (max_price !== undefined) qs.set('max_price', String(max_price));
      if (restaurant_id) qs.set('restaurant_id', restaurant_id);
      if (available_only) qs.set('available_only', 'true');
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const result = await callCommerceApi(`/food/search${suffix}`, userId);
      return formatToolResponse(result);
    },
  );

  server.tool(
    'add_to_cart',
    'Add a food item to the authenticated user cart by menu item ID or dish name. Rejects sold-out items or restaurant conflicts.',
    {
      menu_item_id: z.string().min(1).max(120).describe('Menu item ID (e.g. "item-dakshin-1") or exact/partial dish name (e.g. "Masala Dosa").'),
      quantity: z.number().int().min(1).max(20).default(1).describe('Number of portions to add (1-20).'),
      special_instructions: z.string().max(240).optional().describe('Optional kitchen instructions, e.g. "less spicy".'),
      replace_cart: z.boolean().optional().describe('Set true only if user explicitly agreed to clear items from another restaurant.'),
    },
    async ({ menu_item_id, quantity, special_instructions, replace_cart }) => {
      const result = await callCommerceApi('/cart/items', userId, {
        method: 'POST',
        body: {
          menu_item_id,
          quantity,
          special_instructions: special_instructions ?? '',
          replace_cart: replace_cart ?? false,
        },
      });
      return formatToolResponse(result);
    },
  );

  server.tool(
    'update_cart',
    'Update the quantity of an existing dish in the user cart. Setting quantity to 0 removes the item.',
    {
      menu_item_id: z.string().min(1).max(120).describe('Menu item ID or dish name currently in the cart.'),
      quantity: z.number().int().min(0).max(20).describe('New quantity (0 removes the item, 1-20 updates it).'),
    },
    async ({ menu_item_id, quantity }) => {
      const result = await callCommerceApi(`/cart/items/${encodeURIComponent(menu_item_id)}`, userId, {
        method: 'PATCH',
        body: { quantity },
      });
      return formatToolResponse(result);
    },
  );

  server.tool(
    'remove_from_cart',
    'Remove a specific dish from the authenticated user cart.',
    {
      menu_item_id: z.string().min(1).max(120).describe('Menu item ID or dish name to remove.'),
    },
    async ({ menu_item_id }) => {
      const result = await callCommerceApi(`/cart/items/${encodeURIComponent(menu_item_id)}`, userId, {
        method: 'DELETE',
      });
      return formatToolResponse(result);
    },
  );

  server.tool(
    'get_cart',
    'View all items currently in the authenticated user cart along with subtotal, GST, delivery fee, platform fee, and final total.',
    {},
    async () => {
      const result = await callCommerceApi('/cart', userId);
      return formatToolResponse(result);
    },
  );

  server.tool(
    'place_order',
    'Place a food order using the authenticated user current cart. Requires a valid delivery address and non-empty cart. Returns the confirmed order ID and receipt.',
    {
      delivery_address: z.string().min(6).max(300).describe('Full delivery address (at least 6 characters).'),
      contact_phone: z.string().max(20).optional().describe('Optional contact phone number.'),
      payment_method: z.string().max(60).optional().describe('Simulated payment method, e.g. "UPI (Simulated)" or "Cash on Delivery (Simulated)".'),
      notes: z.string().max(280).optional().describe('Optional delivery instructions.'),
    },
    async ({ delivery_address, contact_phone, payment_method, notes }) => {
      const result = await callCommerceApi('/orders', userId, {
        method: 'POST',
        body: {
          delivery_address,
          contact_phone: contact_phone ?? '',
          payment_method: payment_method ?? 'Cash on Delivery (Simulated)',
          notes: notes ?? '',
        },
      });
      return formatToolResponse(result);
    },
  );

  server.tool(
    'track_order',
    'Track the live status, ETA, and timeline of a placed order. Omit order_id to list all orders for the current user. Set advance_simulation=true to step a simulated order forward.',
    {
      order_id: z.string().max(60).optional().describe('Unique order ID such as "TWG-20261226-ABC123". Omit to list recent orders.'),
      advance_simulation: z.boolean().optional().describe('If true and order_id is provided, advance the simulated order status by one step.'),
    },
    async ({ order_id, advance_simulation }) => {
      if (!order_id || !order_id.trim()) {
        const result = await callCommerceApi('/orders', userId);
        return formatToolResponse(result);
      }
      if (advance_simulation) {
        const result = await callCommerceApi(
          `/orders/${encodeURIComponent(order_id.trim())}/advance`,
          userId,
          { method: 'POST' },
        );
        return formatToolResponse(result);
      }
      const result = await callCommerceApi(`/orders/${encodeURIComponent(order_id.trim())}`, userId);
      return formatToolResponse(result);
    },
  );

  return server;
}

export async function handleMcpHttpRequest(req: Request, res: Response): Promise<void> {
  // Enforce authentication for all MCP Streamable HTTP access
  const resolved = resolveMcpRequestUser(req);
  if (!resolved) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: Valid Bearer session token or MCP_AUTH_TOKEN required.',
      },
      id: null,
    });
    return;
  }

  if (req.method === 'GET' || req.method === 'DELETE') {
    // Stateless Streamable HTTP endpoint does not hold persistent server-initiated SSE streams
    res.status(405).json({
      jsonrpc: '2.0',
      error: { code: -32000, message: 'Method not allowed in stateless Streamable HTTP mode. Use POST.' },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(resolved.userId);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  res.on('close', () => {
    void transport.close();
    void server.close();
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[MCP Server Error]', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : 'Internal MCP server error',
        },
        id: null,
      });
    }
  }
}
