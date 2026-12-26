import json
import os
import sqlite3
from pathlib import Path
from typing import Iterator

DEFAULT_DB = str(Path(__file__).resolve().parent.parent / "twiggy.db")


def get_db_path() -> str:
    return os.getenv("TWIGGY_DB_PATH") or DEFAULT_DB


def connect_db(db_path: str | None = None) -> sqlite3.Connection:
    conn = sqlite3.connect(db_path or get_db_path(), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL;")
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


def init_db(db_path: str | None = None) -> None:
    conn = connect_db(db_path)
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS users (
              id TEXT PRIMARY KEY,
              email TEXT UNIQUE,
              name TEXT NOT NULL,
              password_hash TEXT,
              is_guest INTEGER NOT NULL DEFAULT 1,
              created_at TEXT NOT NULL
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
            """
        )
        conn.commit()
    finally:
        conn.close()


def get_db() -> Iterator[sqlite3.Connection]:
    conn = connect_db()
    try:
        yield conn
    finally:
        conn.close()
