import { Router } from 'express';
import { z } from 'zod';
import {
  addItemToCart,
  advanceOrderStatus,
  cancelOrder,
  clearCart,
  CommerceError,
  getCartForUser,
  getMenuForRestaurant,
  getOrderById,
  getRestaurantById,
  listOrdersForUser,
  listRestaurants,
  placeOrderForUser,
  removeCartItem,
  searchFoodItems,
  updateCartItemQuantity,
} from '../db.ts';
import { requireSessionAuth, type AuthenticatedRequest } from '../auth.ts';

const addCartSchema = z.object({
  menu_item_id: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(20).default(1),
  special_instructions: z.string().max(240).optional().default(''),
  replace_cart: z.boolean().optional().default(false),
});

const updateCartSchema = z.object({
  quantity: z.number().int().min(0).max(20),
});

const placeOrderSchema = z.object({
  delivery_address: z.string().trim().min(6, 'Delivery address must be at least 6 characters.').max(300),
  contact_phone: z.string().trim().max(20).optional().default(''),
  payment_method: z.string().trim().max(60).optional().default('Cash on Delivery (Simulated)'),
  notes: z.string().trim().max(280).optional().default(''),
});

export function createCommerceRouter(): Router {
  const router = Router();

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'twiggy-commerce-api', simulatedData: true });
  });

  // Public catalog endpoints
  router.get('/restaurants', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : typeof req.query.query === 'string' ? req.query.query : undefined;
    const cuisine = typeof req.query.cuisine === 'string' ? req.query.cuisine : undefined;
    const location = typeof req.query.location === 'string' ? req.query.location : undefined;
    const vegOnly = req.query.veg_only === 'true' || req.query.veg_only === '1';

    const restaurants = listRestaurants({ query, cuisine, location, vegOnly });
    res.json({ restaurants, count: restaurants.length, isSimulated: true });
  });

  router.get('/restaurants/:restaurantId', (req, res) => {
    const restaurant = getRestaurantById(req.params.restaurantId);
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant "${req.params.restaurantId}" not found.` });
      return;
    }
    const menu = getMenuForRestaurant(restaurant.id);
    res.json({ restaurant, menu, isSimulated: true });
  });

  router.get('/restaurants/:restaurantId/menu', (req, res) => {
    const restaurant = getRestaurantById(req.params.restaurantId);
    if (!restaurant) {
      res.status(404).json({ error: `Restaurant "${req.params.restaurantId}" not found.` });
      return;
    }
    const vegOnly = req.query.veg_only === 'true' || req.query.veg_only === '1';
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const items = getMenuForRestaurant(restaurant.id, { vegOnly, category });
    res.json({ restaurant, items, count: items.length, isSimulated: true });
  });

  router.get('/food/search', (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q : typeof req.query.query === 'string' ? req.query.query : undefined;
    const vegOnly = req.query.veg_only === 'true' || req.query.veg_only === '1';
    const availableOnly = req.query.available_only === 'true' || req.query.available_only === '1';
    const restaurantId = typeof req.query.restaurant_id === 'string' ? req.query.restaurant_id : undefined;
    const maxPriceRaw = req.query.max_price ? Number(req.query.max_price) : undefined;
    const maxPrice = maxPriceRaw !== undefined && Number.isFinite(maxPriceRaw) ? maxPriceRaw : undefined;

    const items = searchFoodItems({ query, vegOnly, maxPrice, restaurantId, availableOnly });
    res.json({ items, count: items.length, isSimulated: true });
  });

  // Protected Cart operations
  router.get('/cart', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const cart = getCartForUser(req.user!.id);
    res.json(cart);
  });

  router.post('/cart/items', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const parsed = addCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload.', details: parsed.error.flatten() });
      return;
    }
    try {
      const cart = addItemToCart(
        req.user!.id,
        parsed.data.menu_item_id,
        parsed.data.quantity,
        parsed.data.special_instructions,
        parsed.data.replace_cart,
      );
      res.status(201).json(cart);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  router.patch('/cart/items/:menuItemId', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const parsed = updateCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid quantity payload.', details: parsed.error.flatten() });
      return;
    }
    try {
      const cart = updateCartItemQuantity(req.user!.id, req.params.menuItemId, parsed.data.quantity);
      res.json(cart);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  router.delete('/cart/items/:menuItemId', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    try {
      const cart = removeCartItem(req.user!.id, req.params.menuItemId);
      res.json(cart);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  router.delete('/cart', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const cart = clearCart(req.user!.id);
    res.json(cart);
  });

  // Protected Order operations
  router.get('/orders', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const orders = listOrdersForUser(req.user!.id);
    res.json({ orders, count: orders.length, isSimulated: true });
  });

  router.post('/orders', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const parsed = placeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message || 'Invalid order details.';
      res.status(400).json({ error: firstIssue, details: parsed.error.flatten() });
      return;
    }
    try {
      const order = placeOrderForUser(req.user!.id, {
        deliveryAddress: parsed.data.delivery_address,
        contactPhone: parsed.data.contact_phone,
        paymentMethod: parsed.data.payment_method,
        notes: parsed.data.notes,
      });
      res.status(201).json(order);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  router.get('/orders/:orderId', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    const order = getOrderById(req.user!.id, req.params.orderId);
    if (!order) {
      res.status(404).json({ error: `Order "${req.params.orderId}" not found.` });
      return;
    }
    res.json(order);
  });

  router.post('/orders/:orderId/advance', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    try {
      const order = advanceOrderStatus(req.user!.id, req.params.orderId);
      res.json(order);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  router.post('/orders/:orderId/cancel', requireSessionAuth, (req: AuthenticatedRequest, res) => {
    try {
      const order = cancelOrder(req.user!.id, req.params.orderId);
      res.json(order);
    } catch (err) {
      handleCommerceError(err, res);
    }
  });

  return router;
}

function handleCommerceError(err: unknown, res: import('express').Response): void {
  if (err instanceof CommerceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error('[Commerce API Error]', err);
  res.status(500).json({ error: 'Internal commerce service error.' });
}
