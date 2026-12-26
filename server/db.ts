import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SEED_MENU_ITEMS, SEED_RESTAURANTS } from './seed.ts';
import type {
  AuthUser,
  CartItem,
  CartSummary,
  ChatAttachment,
  ChatMessageRecord,
  ChatSessionRecord,
  MenuItem,
  Order,
  OrderItem,
  OrderStatus,
  Restaurant,
  ToolTrace,
} from './types.ts';
import {
  buildOrderTimeline,
  calculateCartPricing,
  generateOrderId,
  getNextOrderStatus,
  ORDER_STATUS_META,
} from './pricing.ts';

let dbInstance: DatabaseSync | null = null;
let currentDbPath: string | null = null;

let warnedInvalidDbPath = false;

function resolveDbPath(customPath?: string): string {
  if (customPath) return customPath;
  const raw = process.env.TWIGGY_DB_PATH?.trim();
  if (raw) {
    const looksValid =
      raw === ':memory:' ||
      raw.includes('/') ||
      raw.includes('\\') ||
      /\.(db|sqlite|sqlite3)$/i.test(raw);
    if (looksValid) {
      return raw;
    }
    if (!warnedInvalidDbPath) {
      warnedInvalidDbPath = true;
      console.warn(
        `[Twiggy DB] Ignoring invalid TWIGGY_DB_PATH ("${raw}"). Expected ":memory:" or a .db/.sqlite file path; falling back to ./twiggy.db.`,
      );
    }
  }
  return path.resolve(process.cwd(), 'twiggy.db');
}

export function getActiveDbPath(): string {
  return currentDbPath || resolveDbPath();
}

export function getDb(customPath?: string): DatabaseSync {
  const targetPath = resolveDbPath(customPath);

  if (dbInstance && currentDbPath === targetPath) {
    return dbInstance;
  }

  if (targetPath !== ':memory:') {
    const dir = path.dirname(path.resolve(targetPath));
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }

  const db = new DatabaseSync(targetPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  initSchema(db);
  seedDatabase(db);

  dbInstance = db;
  currentDbPath = targetPath;
  return db;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
    currentDbPath = null;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE,
      name TEXT NOT NULL,
      password_hash TEXT,
      is_guest INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      cuisine TEXT NOT NULL,
      location TEXT NOT NULL,
      area TEXT NOT NULL,
      city TEXT NOT NULL,
      rating REAL NOT NULL,
      review_count INTEGER NOT NULL,
      delivery_time_min INTEGER NOT NULL,
      delivery_fee REAL NOT NULL,
      min_order REAL NOT NULL,
      is_veg_only INTEGER NOT NULL DEFAULT 0,
      is_open INTEGER NOT NULL DEFAULT 1,
      price_tier TEXT NOT NULL,
      description TEXT NOT NULL,
      image_url TEXT,
      tags_json TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS menu_items (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      price REAL NOT NULL,
      is_veg INTEGER NOT NULL DEFAULT 1,
      is_bestseller INTEGER NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      spice_level TEXT NOT NULL DEFAULT 'none',
      prep_time_min INTEGER NOT NULL DEFAULT 15,
      image_url TEXT,
      calories INTEGER,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      menu_item_id TEXT NOT NULL,
      quantity INTEGER NOT NULL CHECK(quantity > 0),
      special_instructions TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, menu_item_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE,
      FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal REAL NOT NULL,
      gst_amount REAL NOT NULL,
      delivery_fee REAL NOT NULL,
      platform_fee REAL NOT NULL,
      total REAL NOT NULL,
      delivery_address TEXT NOT NULL,
      contact_phone TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL DEFAULT 'Cash on Delivery (Simulated)',
      notes TEXT NOT NULL DEFAULT '',
      eta_minutes INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      is_simulated INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      tool_traces_json TEXT NOT NULL DEFAULT '[]',
      attachments_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      FOREIGN KEY (session_id) REFERENCES chat_sessions(id) ON DELETE CASCADE
    );
  `);
}

function seedDatabase(db: DatabaseSync): void {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM restaurants').get() as {
    count: number;
  };
  if (countRow.count === 0) {
    const insertRestaurant = db.prepare(`
      INSERT OR REPLACE INTO restaurants (
        id, name, slug, cuisine, location, area, city, rating, review_count,
        delivery_time_min, delivery_fee, min_order, is_veg_only, is_open,
        price_tier, description, image_url, tags_json, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const r of SEED_RESTAURANTS) {
      insertRestaurant.run(
        r.id,
        r.name,
        r.slug,
        r.cuisine,
        r.location,
        r.area,
        r.city,
        r.rating,
        r.reviewCount,
        r.deliveryTimeMin,
        r.deliveryFee,
        r.minOrder,
        r.isVegOnly ? 1 : 0,
        r.isOpen ? 1 : 0,
        r.priceTier,
        r.description,
        r.imageUrl,
        JSON.stringify(r.tags),
        r.isSimulated ? 1 : 0,
      );
    }
  }

  const itemCountRow = db.prepare('SELECT COUNT(*) AS count FROM menu_items').get() as {
    count: number;
  };
  if (itemCountRow.count === 0) {
    const insertItem = db.prepare(`
      INSERT OR REPLACE INTO menu_items (
        id, restaurant_id, name, description, category, price, is_veg,
        is_bestseller, is_available, spice_level, prep_time_min, image_url, calories
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const item of SEED_MENU_ITEMS) {
      insertItem.run(
        item.id,
        item.restaurantId,
        item.name,
        item.description,
        item.category,
        item.price,
        item.isVeg ? 1 : 0,
        item.isBestseller ? 1 : 0,
        item.isAvailable ? 1 : 0,
        item.spiceLevel,
        item.prepTimeMin,
        item.imageUrl,
        item.calories,
      );
    }
  }

  // Ensure default service user exists for external MCP_AUTH_TOKEN clients
  const serviceUser = db
    .prepare('SELECT id FROM users WHERE id = ?')
    .get('user-mcp-default') as { id: string } | undefined;
  if (!serviceUser) {
    db.prepare(
      'INSERT INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, NULL, ?, NULL, 1, ?)',
    ).run('user-mcp-default', 'MCP Service User', new Date().toISOString());
  }
}

function mapRestaurant(row: Record<string, unknown>): Restaurant {
  let tags: string[] = [];
  try {
    tags = JSON.parse(String(row.tags_json || '[]'));
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    name: String(row.name),
    slug: String(row.slug),
    cuisine: String(row.cuisine),
    location: String(row.location),
    area: String(row.area),
    city: String(row.city),
    rating: Number(row.rating),
    reviewCount: Number(row.review_count),
    deliveryTimeMin: Number(row.delivery_time_min),
    deliveryFee: Number(row.delivery_fee),
    minOrder: Number(row.min_order),
    isVegOnly: Boolean(row.is_veg_only),
    isOpen: Boolean(row.is_open),
    priceTier: String(row.price_tier),
    description: String(row.description),
    imageUrl: row.image_url ? String(row.image_url) : null,
    tags,
    isSimulated: Boolean(row.is_simulated),
  };
}

function mapMenuItem(row: Record<string, unknown>): MenuItem {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    restaurantName: row.restaurant_name ? String(row.restaurant_name) : undefined,
    name: String(row.name),
    description: String(row.description),
    category: String(row.category),
    price: Number(row.price),
    isVeg: Boolean(row.is_veg),
    isBestseller: Boolean(row.is_bestseller),
    isAvailable: Boolean(row.is_available),
    spiceLevel: String(row.spice_level) as MenuItem['spiceLevel'],
    prepTimeMin: Number(row.prep_time_min),
    imageUrl: row.image_url ? String(row.image_url) : null,
    calories: row.calories !== null && row.calories !== undefined ? Number(row.calories) : null,
  };
}

function mapOrder(row: Record<string, unknown>): Order {
  const status = String(row.status) as OrderStatus;
  let items: OrderItem[] = [];
  try {
    items = JSON.parse(String(row.items_json || '[]'));
  } catch {
    items = [];
  }
  const createdAt = String(row.created_at);
  const updatedAt = String(row.updated_at);
  const meta = ORDER_STATUS_META[status] ?? ORDER_STATUS_META.placed;

  return {
    id: String(row.id),
    userId: String(row.user_id),
    restaurantId: String(row.restaurant_id),
    restaurantName: String(row.restaurant_name),
    status,
    statusLabel: meta.label,
    items,
    subtotal: Number(row.subtotal),
    gstAmount: Number(row.gst_amount),
    deliveryFee: Number(row.delivery_fee),
    platformFee: Number(row.platform_fee),
    total: Number(row.total),
    deliveryAddress: String(row.delivery_address),
    contactPhone: String(row.contact_phone || ''),
    paymentMethod: String(row.payment_method || 'Cash on Delivery (Simulated)'),
    notes: String(row.notes || ''),
    etaMinutes: Number(row.eta_minutes),
    createdAt,
    updatedAt,
    timeline: buildOrderTimeline(status, createdAt, updatedAt),
    isSimulated: Boolean(row.is_simulated),
  };
}

// ─── Users & Sessions ──────────────────────────────────────────

export function createGuestUser(name = 'Guest Diner'): AuthUser {
  const db = getDb();
  const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, NULL, ?, NULL, 1, ?)',
  ).run(id, name, createdAt);
  return { id, email: null, name, isGuest: true, createdAt };
}

export function createRegisteredUser(email: string, name: string, passwordHash: string): AuthUser {
  const db = getDb();
  const normalizedEmail = email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (existing) {
    throw new Error('EMAIL_EXISTS');
  }
  const id = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, ?, ?, ?, 0, ?)',
  ).run(id, normalizedEmail, name.trim(), passwordHash, createdAt);
  return { id, email: normalizedEmail, name: name.trim(), isGuest: false, createdAt };
}

export function getUserByEmailWithHash(
  email: string,
): { user: AuthUser; passwordHash: string } | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as Record<string, unknown> | undefined;
  if (!row || !row.password_hash) {
    return null;
  }
  return {
    user: {
      id: String(row.id),
      email: row.email ? String(row.email) : null,
      name: String(row.name),
      isGuest: Boolean(row.is_guest),
      createdAt: String(row.created_at),
    },
    passwordHash: String(row.password_hash),
  };
}

export function ensureUserExists(userId: string): AuthUser {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (row) {
    return {
      id: String(row.id),
      email: row.email ? String(row.email) : null,
      name: String(row.name),
      isGuest: Boolean(row.is_guest),
      createdAt: String(row.created_at),
    };
  }
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, NULL, ?, NULL, 1, ?)',
  ).run(userId, 'Guest Diner', createdAt);
  return { id: userId, email: null, name: 'Guest Diner', isGuest: true, createdAt };
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function createSessionToken(userId: string): string {
  const db = getDb();
  const rawToken = `twg_sess_${crypto.randomBytes(24).toString('hex')}`;
  const tokenHash = hashToken(rawToken);
  const createdAt = new Date();
  const expiresAt = new Date(createdAt.getTime() + 7 * 24 * 60 * 60 * 1000);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).run(tokenHash, userId, createdAt.toISOString(), expiresAt.toISOString());
  return rawToken;
}

export function getUserBySessionToken(rawToken: string): AuthUser | null {
  if (!rawToken) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as Record<string, unknown> | undefined;

  if (!row) return null;
  if (Date.parse(String(row.expires_at)) < Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    id: String(row.id),
    email: row.email ? String(row.email) : null,
    name: String(row.name),
    isGuest: Boolean(row.is_guest),
    createdAt: String(row.created_at),
  };
}

// ─── Restaurants & Menus ───────────────────────────────────────

export interface SearchRestaurantsParams {
  query?: string;
  cuisine?: string;
  location?: string;
  vegOnly?: boolean;
}

export function listRestaurants(params: SearchRestaurantsParams = {}): Restaurant[] {
  const db = getDb();
  const clauses: string[] = [];
  const args: (string | number)[] = [];

  if (params.cuisine && params.cuisine.trim() && params.cuisine.toLowerCase() !== 'all') {
    clauses.push('LOWER(cuisine) LIKE ?');
    args.push(`%${params.cuisine.trim().toLowerCase()}%`);
  }
  if (params.location && params.location.trim()) {
    const loc = `%${params.location.trim().toLowerCase()}%`;
    clauses.push('(LOWER(location) LIKE ? OR LOWER(area) LIKE ? OR LOWER(city) LIKE ?)');
    args.push(loc, loc, loc);
  }
  if (params.vegOnly) {
    clauses.push('is_veg_only = 1');
  }
  if (params.query && params.query.trim()) {
    const q = `%${params.query.trim().toLowerCase()}%`;
    const isVegSearch =
      /\bveg(?:etarian)?\b/i.test(params.query) && !/\bnon[\s-]?veg/i.test(params.query);
    if (isVegSearch) {
      clauses.push(
        '(is_veg_only = 1 OR LOWER(tags_json) LIKE ? OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = restaurants.id AND m.is_veg = 1))',
      );
      args.push('%veg%');
    } else {
      clauses.push(
        `(LOWER(name) LIKE ? OR LOWER(cuisine) LIKE ? OR LOWER(location) LIKE ? OR LOWER(description) LIKE ? OR LOWER(tags_json) LIKE ? OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = restaurants.id AND LOWER(m.name) LIKE ?))`,
      );
      args.push(q, q, q, q, q, q);
    }
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT * FROM restaurants ${where} ORDER BY (image_url IS NOT NULL) DESC, rating DESC, review_count DESC`,
    )
    .all(...args) as Record<string, unknown>[];

  return rows.map(mapRestaurant);
}

export function getRestaurantById(restaurantId: string): Restaurant | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM restaurants WHERE id = ? OR slug = ?')
    .get(restaurantId, restaurantId) as Record<string, unknown> | undefined;
  return row ? mapRestaurant(row) : null;
}

export function getMenuForRestaurant(
  restaurantId: string,
  options: { vegOnly?: boolean; category?: string } = {},
): MenuItem[] {
  const db = getDb();
  const clauses: string[] = ['m.restaurant_id = ?'];
  const args: (string | number)[] = [restaurantId];

  if (options.vegOnly) {
    clauses.push('m.is_veg = 1');
  }
  if (options.category && options.category.trim() && options.category.toLowerCase() !== 'all') {
    clauses.push('LOWER(m.category) = ?');
    args.push(options.category.trim().toLowerCase());
  }

  const rows = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY m.is_bestseller DESC, m.category ASC, m.name ASC`,
    )
    .all(...args) as Record<string, unknown>[];

  return rows.map(mapMenuItem);
}

export interface SearchFoodParams {
  query?: string;
  vegOnly?: boolean;
  maxPrice?: number;
  restaurantId?: string;
  availableOnly?: boolean;
}

export function searchFoodItems(params: SearchFoodParams = {}): MenuItem[] {
  const db = getDb();
  const clauses: string[] = [];
  const args: (string | number)[] = [];

  if (params.query && params.query.trim()) {
    const q = `%${params.query.trim().toLowerCase()}%`;
    clauses.push(
      '(LOWER(m.name) LIKE ? OR LOWER(m.description) LIKE ? OR LOWER(m.category) LIKE ? OR LOWER(r.name) LIKE ? OR LOWER(r.cuisine) LIKE ?)',
    );
    args.push(q, q, q, q, q);
  }
  if (params.vegOnly) {
    clauses.push('m.is_veg = 1');
  }
  if (typeof params.maxPrice === 'number' && Number.isFinite(params.maxPrice)) {
    clauses.push('m.price <= ?');
    args.push(params.maxPrice);
  }
  if (params.restaurantId && params.restaurantId.trim()) {
    clauses.push('m.restaurant_id = ?');
    args.push(params.restaurantId.trim());
  }
  if (params.availableOnly) {
    clauses.push('m.is_available = 1');
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       ${where}
       ORDER BY m.is_available DESC, m.is_bestseller DESC, m.price ASC`,
    )
    .all(...args) as Record<string, unknown>[];

  return rows.map(mapMenuItem);
}

export function getMenuItemByIdOrName(identifier: string): MenuItem | null {
  const db = getDb();
  const trimmed = identifier.trim();
  const exact = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE m.id = ? OR LOWER(m.name) = ?`,
    )
    .get(trimmed, trimmed.toLowerCase()) as Record<string, unknown> | undefined;

  if (exact) return mapMenuItem(exact);

  const fuzzy = db
    .prepare(
      `SELECT m.*, r.name AS restaurant_name
       FROM menu_items m
       JOIN restaurants r ON r.id = m.restaurant_id
       WHERE LOWER(m.name) LIKE ?
       ORDER BY m.is_available DESC, m.is_bestseller DESC
       LIMIT 1`,
    )
    .get(`%${trimmed.toLowerCase()}%`) as Record<string, unknown> | undefined;

  return fuzzy ? mapMenuItem(fuzzy) : null;
}

// ─── Cart Operations ───────────────────────────────────────────

export function getCartForUser(userId: string): CartSummary {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT c.id, c.user_id, c.restaurant_id, c.menu_item_id, c.quantity, c.special_instructions,
              m.name, m.price, m.is_veg, m.image_url,
              r.name AS restaurant_name, r.delivery_fee AS restaurant_delivery_fee
       FROM cart_items c
       JOIN menu_items m ON m.id = c.menu_item_id
       JOIN restaurants r ON r.id = c.restaurant_id
       WHERE c.user_id = ?
       ORDER BY c.id ASC`,
    )
    .all(userId) as Record<string, unknown>[];

  const items: CartItem[] = rows.map((row) => {
    const price = Number(row.price);
    const quantity = Number(row.quantity);
    return {
      id: Number(row.id),
      userId: String(row.user_id),
      restaurantId: String(row.restaurant_id),
      restaurantName: String(row.restaurant_name),
      menuItemId: String(row.menu_item_id),
      name: String(row.name),
      price,
      quantity,
      isVeg: Boolean(row.is_veg),
      imageUrl: row.image_url ? String(row.image_url) : null,
      specialInstructions: String(row.special_instructions || ''),
      lineTotal: Math.round(price * quantity * 100) / 100,
    };
  });

  const baseDeliveryFee =
    rows.length > 0 ? Number(rows[0].restaurant_delivery_fee) : 39;
  const pricing = calculateCartPricing(items, baseDeliveryFee);

  return {
    items,
    restaurantId: items.length > 0 ? items[0].restaurantId : null,
    restaurantName: items.length > 0 ? items[0].restaurantName : null,
    ...pricing,
  };
}

export class CommerceError extends Error {
  statusCode: number;
  code: string;
  constructor(message: string, statusCode = 400, code = 'COMMERCE_ERROR') {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function addItemToCart(
  userId: string,
  menuItemIdOrName: string,
  quantity: number,
  specialInstructions = '',
  replaceDifferentRestaurant = false,
): CartSummary {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
    throw new CommerceError('Quantity must be an integer between 1 and 20.', 400, 'INVALID_QUANTITY');
  }

  ensureUserExists(userId);
  const item = getMenuItemByIdOrName(menuItemIdOrName);
  if (!item) {
    throw new CommerceError(
      `Menu item "${menuItemIdOrName}" was not found.`,
      404,
      'ITEM_NOT_FOUND',
    );
  }
  if (!item.isAvailable) {
    throw new CommerceError(
      `"${item.name}" is currently sold out and cannot be added to your cart.`,
      409,
      'ITEM_UNAVAILABLE',
    );
  }

  const db = getDb();
  const existingCart = getCartForUser(userId);
  if (
    existingCart.restaurantId &&
    existingCart.restaurantId !== item.restaurantId
  ) {
    if (!replaceDifferentRestaurant) {
      throw new CommerceError(
        `Your cart already contains items from ${existingCart.restaurantName}. Clear your cart or confirm replacing it before ordering from ${item.restaurantName}.`,
        409,
        'RESTAURANT_CONFLICT',
      );
    }
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
  }

  const now = new Date().toISOString();
  const existingRow = db
    .prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND menu_item_id = ?')
    .get(userId, item.id) as { id: number; quantity: number } | undefined;

  if (existingRow) {
    const newQty = Math.min(20, existingRow.quantity + quantity);
    db.prepare(
      'UPDATE cart_items SET quantity = ?, special_instructions = ?, updated_at = ? WHERE id = ?',
    ).run(
      newQty,
      specialInstructions.trim() || '',
      now,
      existingRow.id,
    );
  } else {
    db.prepare(
      'INSERT INTO cart_items (user_id, restaurant_id, menu_item_id, quantity, special_instructions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(userId, item.restaurantId, item.id, quantity, specialInstructions.trim(), now, now);
  }

  return getCartForUser(userId);
}

export function updateCartItemQuantity(
  userId: string,
  menuItemIdOrName: string,
  quantity: number,
): CartSummary {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 20) {
    throw new CommerceError('Quantity must be an integer between 0 and 20.', 400, 'INVALID_QUANTITY');
  }

  const item = getMenuItemByIdOrName(menuItemIdOrName);
  const db = getDb();
  const targetId = item ? item.id : menuItemIdOrName.trim();

  const existing = db
    .prepare('SELECT id FROM cart_items WHERE user_id = ? AND menu_item_id = ?')
    .get(userId, targetId) as { id: number } | undefined;

  if (!existing) {
    throw new CommerceError(`Item "${menuItemIdOrName}" is not in your cart.`, 404, 'CART_ITEM_NOT_FOUND');
  }

  if (quantity === 0) {
    db.prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?').run(existing.id, userId);
  } else {
    db.prepare('UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
      quantity,
      new Date().toISOString(),
      existing.id,
      userId,
    );
  }

  return getCartForUser(userId);
}

export function removeCartItem(userId: string, menuItemIdOrName: string): CartSummary {
  const item = getMenuItemByIdOrName(menuItemIdOrName);
  const db = getDb();
  const targetId = item ? item.id : menuItemIdOrName.trim();

  const info = db
    .prepare('DELETE FROM cart_items WHERE user_id = ? AND menu_item_id = ?')
    .run(userId, targetId);

  if (info.changes === 0) {
    throw new CommerceError(`Item "${menuItemIdOrName}" is not in your cart.`, 404, 'CART_ITEM_NOT_FOUND');
  }

  return getCartForUser(userId);
}

export function clearCart(userId: string): CartSummary {
  const db = getDb();
  db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
  return getCartForUser(userId);
}

// ─── Orders ────────────────────────────────────────────────────

export interface PlaceOrderInput {
  deliveryAddress: string;
  contactPhone?: string;
  paymentMethod?: string;
  notes?: string;
}

export function placeOrderForUser(userId: string, input: PlaceOrderInput): Order {
  const address = (input.deliveryAddress || '').trim();
  if (address.length < 6) {
    throw new CommerceError(
      'Please enter a complete delivery address (at least 6 characters).',
      400,
      'INVALID_ADDRESS',
    );
  }

  const cart = getCartForUser(userId);
  if (cart.items.length === 0 || !cart.restaurantId || !cart.restaurantName) {
    throw new CommerceError(
      'Your cart is empty. Add at least one dish before placing an order.',
      400,
      'EMPTY_CART',
    );
  }

  const restaurant = getRestaurantById(cart.restaurantId);
  const orderId = generateOrderId();
  const now = new Date().toISOString();
  const orderItems: OrderItem[] = cart.items.map((item) => ({
    menuItemId: item.menuItemId,
    name: item.name,
    price: item.price,
    quantity: item.quantity,
    isVeg: item.isVeg,
    lineTotal: item.lineTotal,
    specialInstructions: item.specialInstructions,
  }));

  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    db.prepare(
      `INSERT INTO orders (
        id, user_id, restaurant_id, restaurant_name, status, items_json,
        subtotal, gst_amount, delivery_fee, platform_fee, total,
        delivery_address, contact_phone, payment_method, notes,
        eta_minutes, created_at, updated_at, is_simulated
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    ).run(
      orderId,
      userId,
      cart.restaurantId,
      cart.restaurantName,
      'placed',
      JSON.stringify(orderItems),
      cart.subtotal,
      cart.gstAmount,
      cart.deliveryFee,
      cart.platformFee,
      cart.total,
      address,
      (input.contactPhone || '').trim().slice(0, 20),
      (input.paymentMethod || 'Cash on Delivery (Simulated)').trim().slice(0, 60),
      (input.notes || '').trim().slice(0, 280),
      restaurant?.deliveryTimeMin ?? 32,
      now,
      now,
    );

    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(userId);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }

  const created = getOrderById(userId, orderId);
  if (!created) {
    throw new CommerceError('Order failed to persist.', 500, 'ORDER_PERSIST_FAILED');
  }
  return created;
}

export function listOrdersForUser(userId: string): Order[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC')
    .all(userId) as Record<string, unknown>[];
  return rows.map(mapOrder);
}

export function getOrderById(userId: string, orderId: string): Order | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .get(orderId.trim(), userId) as Record<string, unknown> | undefined;
  return row ? mapOrder(row) : null;
}

export function advanceOrderStatus(userId: string, orderId: string): Order {
  const order = getOrderById(userId, orderId);
  if (!order) {
    throw new CommerceError(`Order "${orderId}" was not found for your account.`, 404, 'ORDER_NOT_FOUND');
  }

  const nextStatus = getNextOrderStatus(order.status);
  if (!nextStatus) {
    return order;
  }

  const db = getDb();
  const now = new Date().toISOString();
  const eta = ORDER_STATUS_META[nextStatus].defaultEtaMinutes;
  db.prepare(
    'UPDATE orders SET status = ?, eta_minutes = ?, updated_at = ? WHERE id = ? AND user_id = ?',
  ).run(nextStatus, eta, now, order.id, userId);

  return getOrderById(userId, order.id)!;
}

export function cancelOrder(userId: string, orderId: string): Order {
  const order = getOrderById(userId, orderId);
  if (!order) {
    throw new CommerceError(`Order "${orderId}" was not found for your account.`, 404, 'ORDER_NOT_FOUND');
  }
  if (order.status === 'delivered') {
    throw new CommerceError('Delivered orders cannot be cancelled.', 409, 'ORDER_ALREADY_DELIVERED');
  }
  if (order.status === 'out_for_delivery') {
    throw new CommerceError(
      'Orders already out for delivery cannot be cancelled.',
      409,
      'ORDER_IN_TRANSIT',
    );
  }
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE orders SET status = ?, eta_minutes = 0, updated_at = ? WHERE id = ? AND user_id = ?',
  ).run('cancelled', now, order.id, userId);
  return getOrderById(userId, order.id)!;
}

// ─── Chat Sessions & History ───────────────────────────────────

export function listChatSessions(userId: string): ChatSessionRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM chat_sessions WHERE user_id = ? ORDER BY updated_at DESC')
    .all(userId) as Record<string, unknown>[];
  return rows.map((row) => ({
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }));
}

export function createChatSession(userId: string, title = 'New Order Chat'): ChatSessionRecord {
  ensureUserExists(userId);
  const db = getDb();
  const id = `chat_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO chat_sessions (id, user_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(id, userId, title.slice(0, 80), now, now);
  return { id, userId, title: title.slice(0, 80), createdAt: now, updatedAt: now };
}

export function getChatSession(userId: string, sessionId: string): ChatSessionRecord | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM chat_sessions WHERE id = ? AND user_id = ?')
    .get(sessionId, userId) as Record<string, unknown> | undefined;
  if (!row) return null;
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function updateChatSessionTitle(userId: string, sessionId: string, title: string): void {
  const db = getDb();
  db.prepare('UPDATE chat_sessions SET title = ?, updated_at = ? WHERE id = ? AND user_id = ?').run(
    title.slice(0, 80),
    new Date().toISOString(),
    sessionId,
    userId,
  );
}

export function deleteChatSession(userId: string, sessionId: string): boolean {
  const db = getDb();
  const info = db
    .prepare('DELETE FROM chat_sessions WHERE id = ? AND user_id = ?')
    .run(sessionId, userId);
  return info.changes > 0;
}

export function getChatMessages(userId: string, sessionId: string): ChatMessageRecord[] {
  const session = getChatSession(userId, sessionId);
  if (!session) return [];
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM chat_messages WHERE session_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(sessionId) as Record<string, unknown>[];

  return rows.map((row) => {
    let toolTraces: ToolTrace[] = [];
    let attachments: ChatAttachment[] = [];
    try {
      toolTraces = JSON.parse(String(row.tool_traces_json || '[]'));
    } catch {
      toolTraces = [];
    }
    try {
      attachments = JSON.parse(String(row.attachments_json || '[]'));
    } catch {
      attachments = [];
    }
    return {
      id: String(row.id),
      sessionId: String(row.session_id),
      role: String(row.role) as 'user' | 'assistant',
      content: String(row.content),
      toolTraces,
      attachments,
      createdAt: String(row.created_at),
    };
  });
}

export function saveChatMessage(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string,
  toolTraces: ToolTrace[] = [],
  attachments: ChatAttachment[] = [],
): ChatMessageRecord {
  const db = getDb();
  const id = `msg_${crypto.randomBytes(8).toString('hex')}`;
  const createdAt = new Date().toISOString();
  db.prepare(
    'INSERT INTO chat_messages (id, session_id, role, content, tool_traces_json, attachments_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(
    id,
    sessionId,
    role,
    content,
    JSON.stringify(toolTraces),
    JSON.stringify(attachments),
    createdAt,
  );
  db.prepare('UPDATE chat_sessions SET updated_at = ? WHERE id = ?').run(createdAt, sessionId);
  return { id, sessionId, role, content, toolTraces, attachments, createdAt };
}
