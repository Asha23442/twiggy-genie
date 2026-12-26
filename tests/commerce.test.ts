import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';

test('Twiggy Commerce API end-to-end: auth, search, cart, errors, order, tracking', async () => {
  const tmpDb = path.join(os.tmpdir(), `twiggy_comm_test_${Date.now()}.db`);
  process.env.TWIGGY_DB_PATH = tmpDb;
  const { createApp } = await import('../server.ts');
  const { closeDb } = await import('../server/db.ts');

  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  try {
    // 1. Public restaurant search works
    const vegRes = await fetch(`${base}/api/commerce/restaurants?veg_only=true`);
    assert.equal(vegRes.status, 200);
    const vegData = (await vegRes.json()) as { restaurants: Array<{ isVegOnly: boolean }>; count: number };
    assert.ok(vegData.count >= 2);
    assert.ok(vegData.restaurants.every((r) => r.isVegOnly));

    // 2. Protected cart route rejects unauthenticated access
    const unauthCart = await fetch(`${base}/api/commerce/cart`);
    assert.equal(unauthCart.status, 401);

    // 3. Register user & sign in (scrypt password verification)
    const reg = await fetch(`${base}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Diner',
        email: 'diner@example.com',
        password: 'securePassword123',
      }),
    });
    assert.equal(reg.status, 201);
    const { token } = (await reg.json()) as { token: string };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };

    // 4. Sold-out item is rejected (409)
    const soldOut = await fetch(`${base}/api/commerce/cart/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ menu_item_id: 'item-dakshin-6', quantity: 1 }),
    });
    assert.equal(soldOut.status, 409);

    // 5. Empty cart order placement fails (400)
    const emptyOrder = await fetch(`${base}/api/commerce/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ delivery_address: '42 Indiranagar, Bengaluru' }),
    });
    assert.equal(emptyOrder.status, 400);

    // 6. Add two Masala Dosas to cart
    const addRes = await fetch(`${base}/api/commerce/cart/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ menu_item_id: 'item-dakshin-1', quantity: 2 }),
    });
    assert.equal(addRes.status, 201);
    const cart = (await addRes.json()) as { itemCount: number; subtotal: number; total: number };
    assert.equal(cart.itemCount, 2);
    assert.equal(cart.subtotal, 280);
    assert.ok(cart.total > 280);

    // 7. Restaurant conflict rejected unless replace_cart=true
    const conflict = await fetch(`${base}/api/commerce/cart/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ menu_item_id: 'item-nizam-1', quantity: 1 }),
    });
    assert.equal(conflict.status, 409);

    // 8. Place order -> returns real order ID and empties cart
    const orderRes = await fetch(`${base}/api/commerce/orders`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        delivery_address: '42 Indiranagar 100ft Rd, Bengaluru',
        payment_method: 'UPI (Simulated)',
      }),
    });
    assert.equal(orderRes.status, 201);
    const order = (await orderRes.json()) as { id: string; status: string };
    assert.match(order.id, /^TWG-\d{8}-[A-Z0-9]{6}$/);
    assert.equal(order.status, 'placed');

    // Cart should now be empty
    const freshCart = (await (await fetch(`${base}/api/commerce/cart`, { headers: authHeaders })).json()) as {
      itemCount: number;
    };
    assert.equal(freshCart.itemCount, 0);

    // 9. Advance simulated order tracking status
    const advRes = await fetch(`${base}/api/commerce/orders/${order.id}/advance`, {
      method: 'POST',
      headers: authHeaders,
    });
    assert.equal(advRes.status, 200);
    const updatedOrder = (await advRes.json()) as { status: string };
    assert.equal(updatedOrder.status, 'confirmed');
  } finally {
    server.close();
    closeDb();
    for (const ext of ['', '-wal', '-shm']) {
      if (fs.existsSync(tmpDb + ext)) fs.unlinkSync(tmpDb + ext);
    }
  }
});
