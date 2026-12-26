import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOrderTimeline,
  calculateCartPricing,
  generateOrderId,
  getNextOrderStatus,
  PLATFORM_FEE,
} from '../server/pricing';

test('calculateCartPricing returns zeros for empty cart', () => {
  const result = calculateCartPricing([], 29);
  assert.equal(result.itemCount, 0);
  assert.equal(result.subtotal, 0);
  assert.equal(result.gstAmount, 0);
  assert.equal(result.deliveryFee, 0);
  assert.equal(result.platformFee, 0);
  assert.equal(result.total, 0);
});

test('calculateCartPricing charges delivery fee below threshold', () => {
  // 2 x Masala Dosa (140) = 280
  const result = calculateCartPricing([{ price: 140, quantity: 2 }], 29);
  assert.equal(result.itemCount, 2);
  assert.equal(result.subtotal, 280);
  assert.equal(result.gstAmount, 14);
  assert.equal(result.deliveryFee, 29);
  assert.equal(result.platformFee, PLATFORM_FEE);
  assert.equal(result.total, 280 + 14 + 29 + PLATFORM_FEE);
  assert.equal(result.amountForFreeDelivery, 219);
});

test('calculateCartPricing waives delivery fee at or above ₹499', () => {
  const result = calculateCartPricing([{ price: 250, quantity: 2 }], 39);
  assert.equal(result.subtotal, 500);
  assert.equal(result.deliveryFee, 0);
  assert.equal(result.amountForFreeDelivery, 0);
  assert.equal(result.total, 500 + 25 + 0 + PLATFORM_FEE);
});

test('order status progression advances cleanly and terminates', () => {
  assert.equal(getNextOrderStatus('placed'), 'confirmed');
  assert.equal(getNextOrderStatus('confirmed'), 'preparing');
  assert.equal(getNextOrderStatus('preparing'), 'out_for_delivery');
  assert.equal(getNextOrderStatus('out_for_delivery'), 'delivered');
  assert.equal(getNextOrderStatus('delivered'), null);
  assert.equal(getNextOrderStatus('cancelled'), null);
});

test('buildOrderTimeline marks completed steps accurately', () => {
  const timeline = buildOrderTimeline(
    'preparing',
    '2026-12-26T10:00:00.000Z',
    '2026-12-26T10:10:00.000Z',
  );
  assert.equal(timeline.length, 5);
  assert.equal(timeline[0].completed, true);
  assert.equal(timeline[1].completed, true);
  assert.equal(timeline[2].completed, true);
  assert.equal(timeline[3].completed, false);
  assert.equal(timeline[4].completed, false);
});

test('generateOrderId produces unique prefixed format', () => {
  const id = generateOrderId(new Date('2026-12-26T00:00:00Z'), 'AB12CD');
  assert.equal(id, 'TWG-20261226-AB12CD');
});
