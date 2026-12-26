from contextlib import asynccontextmanager
import hmac
import json
import os
import re
import secrets
import sqlite3
from datetime import datetime, timezone
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware

from .database import get_db
from .schemas import AddCartItemRequest, PlaceOrderRequest, UpdateCartItemRequest
from .seed import seed_if_empty

GST_RATE = 0.05
PLATFORM_FEE = 7.0
FREE_DELIVERY_THRESHOLD = 499.0
STATUS_FLOW = ["placed", "confirmed", "preparing", "out_for_delivery", "delivered"]
STATUS_ETA = {
    "placed": 32,
    "confirmed": 27,
    "preparing": 18,
    "out_for_delivery": 8,
    "delivered": 0,
    "cancelled": 0,
}

@asynccontextmanager
async def lifespan(_app: FastAPI):
    seed_if_empty()
    yield


app = FastAPI(
    title="Twiggy Commerce API",
    version="1.0.0",
    description="REST Commerce API backed by SQLite for Twiggy Genie (simulated catalog).",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)


def _require_user(
    authorization: Optional[str] = Header(default=None),
    x_twiggy_user_id: Optional[str] = Header(default=None),
) -> str:
    expected = os.getenv("MCP_AUTH_TOKEN", "").strip()
    if not expected:
        raise HTTPException(
            status_code=503,
            detail="MCP_AUTH_TOKEN is not configured on the Commerce API server.",
        )
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Bearer authentication token required.")
    token = authorization[len("Bearer ") :].strip()
    if not hmac.compare_digest(token, expected):
        raise HTTPException(status_code=401, detail="Invalid Bearer token.")
    raw_uid = (x_twiggy_user_id or "user-mcp-default").strip()
    return re.sub(r"[^a-zA-Z0-9_-]", "", raw_uid)[:64] or "user-mcp-default"


def _row_to_restaurant(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "slug": row["slug"],
        "cuisine": row["cuisine"],
        "location": row["location"],
        "area": row["area"],
        "city": row["city"],
        "rating": row["rating"],
        "reviewCount": row["review_count"],
        "deliveryTimeMin": row["delivery_time_min"],
        "deliveryFee": row["delivery_fee"],
        "minOrder": row["min_order"],
        "isVegOnly": bool(row["is_veg_only"]),
        "isOpen": bool(row["is_open"]),
        "priceTier": row["price_tier"],
        "description": row["description"],
        "imageUrl": row["image_url"],
        "tags": json.loads(row["tags_json"] or "[]"),
        "isSimulated": bool(row["is_simulated"]),
    }


def _row_to_menu_item(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "restaurantId": row["restaurant_id"],
        "restaurantName": row["restaurant_name"] if "restaurant_name" in row.keys() else None,
        "name": row["name"],
        "description": row["description"],
        "category": row["category"],
        "price": row["price"],
        "isVeg": bool(row["is_veg"]),
        "isBestseller": bool(row["is_bestseller"]),
        "isAvailable": bool(row["is_available"]),
        "spiceLevel": row["spice_level"],
        "prepTimeMin": row["prep_time_min"],
        "imageUrl": row["image_url"],
        "calories": row["calories"],
    }


def _get_cart_summary(conn: sqlite3.Connection, user_id: str) -> dict:
    rows = conn.execute(
        """
        SELECT c.id, c.user_id, c.restaurant_id, c.menu_item_id, c.quantity, c.special_instructions,
               m.name, m.price, m.is_veg, m.image_url,
               r.name AS restaurant_name, r.delivery_fee AS restaurant_delivery_fee
        FROM cart_items c
        JOIN menu_items m ON m.id = c.menu_item_id
        JOIN restaurants r ON r.id = c.restaurant_id
        WHERE c.user_id = ?
        ORDER BY c.id ASC
        """,
        (user_id,),
    ).fetchall()

    items = [
        {
            "id": r["id"],
            "userId": r["user_id"],
            "restaurantId": r["restaurant_id"],
            "restaurantName": r["restaurant_name"],
            "menuItemId": r["menu_item_id"],
            "name": r["name"],
            "price": r["price"],
            "quantity": r["quantity"],
            "isVeg": bool(r["is_veg"]),
            "imageUrl": r["image_url"],
            "specialInstructions": r["special_instructions"],
            "lineTotal": round(r["price"] * r["quantity"], 2),
        }
        for r in rows
    ]

    if not items:
        return {
            "items": [],
            "restaurantId": None,
            "restaurantName": None,
            "itemCount": 0,
            "subtotal": 0.0,
            "gstAmount": 0.0,
            "deliveryFee": 0.0,
            "platformFee": 0.0,
            "total": 0.0,
            "freeDeliveryThreshold": FREE_DELIVERY_THRESHOLD,
            "amountForFreeDelivery": FREE_DELIVERY_THRESHOLD,
        }

    subtotal = round(sum(i["lineTotal"] for i in items), 2)
    gst_amount = round(subtotal * GST_RATE, 2)
    base_fee = float(rows[0]["restaurant_delivery_fee"])
    delivery_fee = 0.0 if subtotal >= FREE_DELIVERY_THRESHOLD else round(base_fee, 2)
    total = round(subtotal + gst_amount + delivery_fee + PLATFORM_FEE, 2)

    return {
        "items": items,
        "restaurantId": items[0]["restaurantId"],
        "restaurantName": items[0]["restaurantName"],
        "itemCount": sum(i["quantity"] for i in items),
        "subtotal": subtotal,
        "gstAmount": gst_amount,
        "deliveryFee": delivery_fee,
        "platformFee": PLATFORM_FEE,
        "total": total,
        "freeDeliveryThreshold": FREE_DELIVERY_THRESHOLD,
        "amountForFreeDelivery": round(max(0.0, FREE_DELIVERY_THRESHOLD - subtotal), 2),
    }


def _find_menu_item(conn: sqlite3.Connection, identifier: str) -> Optional[sqlite3.Row]:
    clean = identifier.strip()
    row = conn.execute(
        "SELECT m.*, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id WHERE m.id = ? OR LOWER(m.name) = ?",
        (clean, clean.lower()),
    ).fetchone()
    if row:
        return row
    return conn.execute(
        "SELECT m.*, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id WHERE LOWER(m.name) LIKE ? ORDER BY m.is_available DESC LIMIT 1",
        (f"%{clean.lower()}%",),
    ).fetchone()


@app.get("/health")
def health():
    return {"status": "ok", "service": "twiggy-commerce-api", "simulatedData": True}


@app.get("/restaurants")
def list_restaurants(
    q: Optional[str] = Query(default=None),
    cuisine: Optional[str] = Query(default=None),
    location: Optional[str] = Query(default=None),
    veg_only: bool = Query(default=False),
    conn: sqlite3.Connection = Depends(get_db),
):
    clauses = []
    params: list = []
    if cuisine and cuisine.lower() != "all":
        clauses.append("LOWER(cuisine) LIKE ?")
        params.append(f"%{cuisine.lower()}%")
    if location:
        clauses.append("(LOWER(location) LIKE ? OR LOWER(area) LIKE ? OR LOWER(city) LIKE ?)")
        like = f"%{location.lower()}%"
        params.extend([like, like, like])
    if veg_only:
        clauses.append("is_veg_only = 1")
    if q:
        is_veg_search = bool(re.search(r"\bveg(?:etarian)?\b", q, re.IGNORECASE)) and not bool(
            re.search(r"\bnon[\s-]?veg\b", q, re.IGNORECASE)
        )
        if is_veg_search:
            clauses.append(
                "(is_veg_only = 1 OR LOWER(tags_json) LIKE ? OR EXISTS (SELECT 1 FROM menu_items m WHERE m.restaurant_id = restaurants.id AND m.is_veg = 1))"
            )
            params.append("%veg%")
        else:
            like = f"%{q.lower()}%"
            clauses.append(
                "(LOWER(name) LIKE ? OR LOWER(cuisine) LIKE ? OR LOWER(location) LIKE ? OR LOWER(description) LIKE ? OR LOWER(tags_json) LIKE ?)"
            )
            params.extend([like, like, like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(f"SELECT * FROM restaurants {where} ORDER BY rating DESC", params).fetchall()
    return {"restaurants": [_row_to_restaurant(r) for r in rows], "count": len(rows), "isSimulated": True}


@app.get("/restaurants/{restaurant_id}")
def get_restaurant_details(restaurant_id: str, conn: sqlite3.Connection = Depends(get_db)):
    row = conn.execute(
        "SELECT * FROM restaurants WHERE id = ? OR slug = ?",
        (restaurant_id, restaurant_id),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Restaurant '{restaurant_id}' not found.")
    menu_rows = conn.execute(
        "SELECT m.*, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id WHERE m.restaurant_id = ?",
        (row["id"],),
    ).fetchall()
    return {
        "restaurant": _row_to_restaurant(row),
        "menu": [_row_to_menu_item(m) for m in menu_rows],
        "isSimulated": True,
    }


@app.get("/restaurants/{restaurant_id}/menu")
def get_menu(
    restaurant_id: str,
    veg_only: bool = Query(default=False),
    category: Optional[str] = Query(default=None),
    conn: sqlite3.Connection = Depends(get_db),
):
    rest = conn.execute("SELECT * FROM restaurants WHERE id = ? OR slug = ?", (restaurant_id, restaurant_id)).fetchone()
    if not rest:
        raise HTTPException(status_code=404, detail=f"Restaurant '{restaurant_id}' not found.")
    clauses = ["m.restaurant_id = ?"]
    params: list = [rest["id"]]
    if veg_only:
        clauses.append("m.is_veg = 1")
    if category and category.lower() != "all":
        clauses.append("LOWER(m.category) = ?")
        params.append(category.lower())
    rows = conn.execute(
        f"SELECT m.*, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id WHERE {' AND '.join(clauses)}",
        params,
    ).fetchall()
    return {"restaurant": _row_to_restaurant(rest), "items": [_row_to_menu_item(r) for r in rows], "count": len(rows)}


@app.get("/food/search")
def search_food(
    q: Optional[str] = Query(default=None),
    veg_only: bool = Query(default=False),
    max_price: Optional[float] = Query(default=None, gt=0),
    available_only: bool = Query(default=False),
    conn: sqlite3.Connection = Depends(get_db),
):
    clauses = []
    params: list = []
    if q:
        like = f"%{q.lower()}%"
        clauses.append("(LOWER(m.name) LIKE ? OR LOWER(m.description) LIKE ? OR LOWER(m.category) LIKE ?)")
        params.extend([like, like, like])
    if veg_only:
        clauses.append("m.is_veg = 1")
    if max_price is not None:
        clauses.append("m.price <= ?")
        params.append(max_price)
    if available_only:
        clauses.append("m.is_available = 1")
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    rows = conn.execute(
        f"SELECT m.*, r.name AS restaurant_name FROM menu_items m JOIN restaurants r ON r.id = m.restaurant_id {where} ORDER BY m.price ASC",
        params,
    ).fetchall()
    return {"items": [_row_to_menu_item(r) for r in rows], "count": len(rows), "isSimulated": True}


@app.get("/cart")
def get_cart(user_id: str = Depends(_require_user), conn: sqlite3.Connection = Depends(get_db)):
    return _get_cart_summary(conn, user_id)


@app.post("/cart/items", status_code=201)
def add_to_cart(
    payload: AddCartItemRequest,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    item = _find_menu_item(conn, payload.menu_item_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"Menu item '{payload.menu_item_id}' not found.")
    if not item["is_available"]:
        raise HTTPException(status_code=409, detail=f"'{item['name']}' is currently sold out.")

    now = datetime.now(timezone.utc).isoformat()
    conn.execute(
        "INSERT OR IGNORE INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, NULL, 'Guest', NULL, 1, ?)",
        (user_id, now),
    )

    current = _get_cart_summary(conn, user_id)
    if current["restaurantId"] and current["restaurantId"] != item["restaurant_id"]:
        if not payload.replace_cart:
            raise HTTPException(
                status_code=409,
                detail=f"Cart contains items from {current['restaurantName']}. Set replace_cart=true to switch restaurants.",
            )
        conn.execute("DELETE FROM cart_items WHERE user_id = ?", (user_id,))

    existing = conn.execute(
        "SELECT id, quantity FROM cart_items WHERE user_id = ? AND menu_item_id = ?",
        (user_id, item["id"]),
    ).fetchone()
    if existing:
        conn.execute(
            "UPDATE cart_items SET quantity = ?, special_instructions = ?, updated_at = ? WHERE id = ?",
            (min(20, existing["quantity"] + payload.quantity), payload.special_instructions, now, existing["id"]),
        )
    else:
        conn.execute(
            "INSERT INTO cart_items (user_id, restaurant_id, menu_item_id, quantity, special_instructions, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (user_id, item["restaurant_id"], item["id"], payload.quantity, payload.special_instructions, now, now),
        )
    conn.commit()
    return _get_cart_summary(conn, user_id)


@app.patch("/cart/items/{menu_item_id}")
def update_cart(
    menu_item_id: str,
    payload: UpdateCartItemRequest,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    item = _find_menu_item(conn, menu_item_id)
    target = item["id"] if item else menu_item_id
    existing = conn.execute(
        "SELECT id FROM cart_items WHERE user_id = ? AND menu_item_id = ?",
        (user_id, target),
    ).fetchone()
    if not existing:
        raise HTTPException(status_code=404, detail=f"Item '{menu_item_id}' is not in your cart.")
    if payload.quantity == 0:
        conn.execute("DELETE FROM cart_items WHERE id = ?", (existing["id"],))
    else:
        conn.execute(
            "UPDATE cart_items SET quantity = ?, updated_at = ? WHERE id = ?",
            (payload.quantity, datetime.now(timezone.utc).isoformat(), existing["id"]),
        )
    conn.commit()
    return _get_cart_summary(conn, user_id)


@app.delete("/cart/items/{menu_item_id}")
def remove_cart_item(
    menu_item_id: str,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    item = _find_menu_item(conn, menu_item_id)
    target = item["id"] if item else menu_item_id
    cur = conn.execute("DELETE FROM cart_items WHERE user_id = ? AND menu_item_id = ?", (user_id, target))
    if cur.rowcount == 0:
        raise HTTPException(status_code=404, detail=f"Item '{menu_item_id}' is not in your cart.")
    conn.commit()
    return _get_cart_summary(conn, user_id)


@app.delete("/cart")
def clear_cart(user_id: str = Depends(_require_user), conn: sqlite3.Connection = Depends(get_db)):
    conn.execute("DELETE FROM cart_items WHERE user_id = ?", (user_id,))
    conn.commit()
    return _get_cart_summary(conn, user_id)


@app.post("/orders", status_code=201)
def place_order(
    payload: PlaceOrderRequest,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    cart = _get_cart_summary(conn, user_id)
    if not cart["items"]:
        raise HTTPException(status_code=400, detail="Your cart is empty.")
    now_dt = datetime.now(timezone.utc)
    now = now_dt.isoformat()
    order_id = f"TWG-{now_dt.strftime('%Y%m%d')}-{secrets.token_hex(3).upper()}"
    try:
        conn.execute(
            """
            INSERT INTO orders (
              id, user_id, restaurant_id, restaurant_name, status, items_json,
              subtotal, gst_amount, delivery_fee, platform_fee, total,
              delivery_address, contact_phone, payment_method, notes,
              eta_minutes, created_at, updated_at, is_simulated
            ) VALUES (?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 32, ?, ?, 1)
            """,
            (
                order_id, user_id, cart["restaurantId"], cart["restaurantName"],
                json.dumps(cart["items"]), cart["subtotal"], cart["gstAmount"],
                cart["deliveryFee"], cart["platformFee"], cart["total"],
                payload.delivery_address.strip(), payload.contact_phone.strip(),
                payload.payment_method.strip(), payload.notes.strip(), now, now,
            ),
        )
        conn.execute("DELETE FROM cart_items WHERE user_id = ?", (user_id,))
        conn.commit()
    except sqlite3.Error as exc:
        conn.rollback()
        raise HTTPException(status_code=500, detail="Order failed to persist.") from exc
    row = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    return _row_to_order(row)


def _row_to_order(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "userId": row["user_id"],
        "restaurantId": row["restaurant_id"],
        "restaurantName": row["restaurant_name"],
        "status": row["status"],
        "items": json.loads(row["items_json"] or "[]"),
        "subtotal": row["subtotal"],
        "gstAmount": row["gst_amount"],
        "deliveryFee": row["delivery_fee"],
        "platformFee": row["platform_fee"],
        "total": row["total"],
        "deliveryAddress": row["delivery_address"],
        "contactPhone": row["contact_phone"],
        "paymentMethod": row["payment_method"],
        "notes": row["notes"],
        "etaMinutes": row["eta_minutes"],
        "createdAt": row["created_at"],
        "updatedAt": row["updated_at"],
        "isSimulated": bool(row["is_simulated"]),
    }


@app.get("/orders")
def list_orders(user_id: str = Depends(_require_user), conn: sqlite3.Connection = Depends(get_db)):
    rows = conn.execute("SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC", (user_id,)).fetchall()
    return {"orders": [_row_to_order(r) for r in rows], "count": len(rows)}


@app.get("/orders/{order_id}")
def track_order(
    order_id: str,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute("SELECT * FROM orders WHERE id = ? AND user_id = ?", (order_id, user_id)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Order '{order_id}' not found.")
    return _row_to_order(row)


@app.post("/orders/{order_id}/advance")
def advance_order(
    order_id: str,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute("SELECT * FROM orders WHERE id = ? AND user_id = ?", (order_id, user_id)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Order '{order_id}' not found.")
    status = row["status"]
    if status in STATUS_FLOW and STATUS_FLOW.index(status) < len(STATUS_FLOW) - 1:
        next_status = STATUS_FLOW[STATUS_FLOW.index(status) + 1]
        conn.execute(
            "UPDATE orders SET status = ?, eta_minutes = ?, updated_at = ? WHERE id = ?",
            (next_status, STATUS_ETA[next_status], datetime.now(timezone.utc).isoformat(), order_id),
        )
        conn.commit()
    updated = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    return _row_to_order(updated)


@app.post("/orders/{order_id}/cancel")
def cancel_order(
    order_id: str,
    user_id: str = Depends(_require_user),
    conn: sqlite3.Connection = Depends(get_db),
):
    row = conn.execute("SELECT * FROM orders WHERE id = ? AND user_id = ?", (order_id, user_id)).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail=f"Order '{order_id}' not found.")
    if row["status"] == "delivered":
        raise HTTPException(status_code=409, detail="Delivered orders cannot be cancelled.")
    if row["status"] == "out_for_delivery":
        raise HTTPException(status_code=409, detail="Orders already out for delivery cannot be cancelled.")
    conn.execute(
        "UPDATE orders SET status = 'cancelled', eta_minutes = 0, updated_at = ? WHERE id = ? AND user_id = ?",
        (datetime.now(timezone.utc).isoformat(), order_id, user_id),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone()
    return _row_to_order(updated)
