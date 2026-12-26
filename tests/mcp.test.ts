import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

test('Twiggy MCP Streamable HTTP Server enforces auth, lists all 10 tools, and executes end-to-end ordering', async () => {
  const tmpDb = path.join(os.tmpdir(), `twiggy_mcp_test_${Date.now()}.db`);
  process.env.TWIGGY_DB_PATH = tmpDb;
  process.env.MCP_AUTH_TOKEN = 'test_mcp_token_987654321';

  const { createApp } = await import('../server.ts');
  const { closeDb } = await import('../server/db.ts');
  const { callMcpTool, listMcpTools } = await import('../server/mcp/client.ts');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  process.env.PORT = String(port);
  process.env.MCP_SERVER_URL = `http://127.0.0.1:${port}/mcp`;

  try {
    // 1. Unauthenticated /mcp call must fail with 401
    const unauth = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
    });
    assert.equal(unauth.status, 401);

    // 2. Authenticated tools/list exposes all 10 required tools
    const tools = await listMcpTools('mcp-test-user');
    const names = new Set(tools.map((t) => t.name));
    for (const required of [
      'search_restaurants',
      'get_restaurant_details',
      'get_menu',
      'search_food',
      'add_to_cart',
      'update_cart',
      'remove_from_cart',
      'get_cart',
      'place_order',
      'track_order',
    ]) {
      assert.ok(names.has(required), `Missing MCP tool: ${required}`);
    }

    // 3. Search restaurants via MCP
    const searchRes = await callMcpTool('search_restaurants', { veg_only: true }, 'mcp-test-user');
    assert.equal(searchRes.isError, false);
    const searchObj = searchRes.parsedResult as { restaurants: Array<{ id: string }> };
    assert.ok(searchObj.restaurants.length >= 2);

    // 4. Invalid/sold-out dish returns isError=true
    const soldOut = await callMcpTool('add_to_cart', { menu_item_id: 'item-dakshin-6', quantity: 1 }, 'mcp-test-user');
    assert.equal(soldOut.isError, true);

    // 5. Add 2 Masala Dosas via MCP
    const addRes = await callMcpTool('add_to_cart', { menu_item_id: 'Masala Dosa', quantity: 2 }, 'mcp-test-user');
    assert.equal(addRes.isError, false);
    const cartObj = addRes.parsedResult as { itemCount: number; subtotal: number };
    assert.equal(cartObj.itemCount, 2);
    assert.equal(cartObj.subtotal, 280);

    // 6. Place order via MCP
    const orderRes = await callMcpTool(
      'place_order',
      { delivery_address: '100 Feet Road, Indiranagar, Bengaluru' },
      'mcp-test-user',
    );
    assert.equal(orderRes.isError, false);
    const orderObj = orderRes.parsedResult as { id: string; status: string };
    assert.match(orderObj.id, /^TWG-/);
    assert.equal(orderObj.status, 'placed');

    // 7. Track & advance order via MCP
    const trackRes = await callMcpTool(
      'track_order',
      { order_id: orderObj.id, advance_simulation: true },
      'mcp-test-user',
    );
    assert.equal(trackRes.isError, false);
    assert.equal((trackRes.parsedResult as { status: string }).status, 'confirmed');
  } finally {
    server.close();
    closeDb();
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(tmpDb + ext)) fs.unlinkSync(tmpDb + ext);
    }
  }
});
