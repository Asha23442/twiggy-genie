import json
from datetime import datetime, timezone
from .database import connect_db, init_db

RESTAURANTS = [
    (
        "rest-dakshin", "Dakshin Tiffin House", "dakshin-tiffin-house", "South Indian",
        "100 Feet Road, Indiranagar, Bengaluru", "Indiranagar", "Bengaluru",
        4.8, 1840, 24, 29, 120, 1, 1, "₹₹",
        "Stone-ground batter dosas, ghee podi idlis, and filter coffee crafted fresh through the day.",
        None, json.dumps(["Pure Veg", "Tiffin", "South Indian", "Simulated"]), 1,
    ),
    (
        "rest-nizam", "Nizam's Royal Kitchen", "nizams-royal-kitchen", "Hyderabadi",
        "Road No. 36, Jubilee Hills, Hyderabad", "Jubilee Hills", "Hyderabad",
        4.7, 2410, 34, 39, 200, 0, 1, "₹₹",
        "Slow-cooked saffron dum biryanis, smoky kebabs, and classic Hyderabadi accompaniments.",
        None, json.dumps(["Biryani", "Hyderabadi", "Simulated"]), 1,
    ),
    (
        "rest-napoli", "Napoli Sourdough Co.", "napoli-sourdough-co", "Italian",
        "Pali Hill, Bandra West, Mumbai", "Bandra West", "Mumbai",
        4.7, 980, 28, 45, 250, 1, 1, "₹₹₹",
        "48-hour fermented sourdough Neapolitan pizzas fired with San Marzano tomatoes.",
        None, json.dumps(["Pure Veg", "Pizza", "Italian", "Simulated"]), 1,
    ),
]

MENU_ITEMS = [
    ("item-dakshin-1", "rest-dakshin", "Masala Dosa", "Crisp golden fermented rice crepe filled with spiced potato masala.", "Dosas", 140, 1, 1, 1, "mild", 12, None, 380),
    ("item-dakshin-2", "rest-dakshin", "Ghee Podi Masala Dosa", "Crisp dosa roasted with clarified butter and gunpowder lentil spice.", "Dosas", 175, 1, 1, 1, "medium", 14, None, 440),
    ("item-dakshin-3", "rest-dakshin", "Thatte Idli & Vada Combo", "Two soft plate idlis with medu vada, sambar, and coconut chutney.", "Idli & Vada", 130, 1, 0, 1, "mild", 10, None, 320),
    ("item-dakshin-6", "rest-dakshin", "Rava Onion Dosa", "Lacy semolina crepe studded with caramelized onions (sold out).", "Dosas", 155, 1, 0, 0, "medium", 15, None, 360),
    ("item-nizam-1", "rest-nizam", "Subz Hyderabadi Dum Biryani", "Long-grain saffron basmati rice layered with spiced seasonal vegetables.", "Biryanis", 295, 1, 1, 1, "medium", 20, None, 560),
    ("item-nizam-2", "rest-nizam", "Chicken Dum Biryani", "Classic kacchi dum biryani with tender marinated chicken and raita.", "Biryanis", 365, 0, 1, 1, "hot", 22, None, 680),
    ("item-napoli-1", "rest-napoli", "Classic Margherita Pizza", "San Marzano tomato sauce, fresh mozzarella, and sweet basil.", "Pizzas", 395, 1, 1, 1, "none", 16, None, 640),
]


def seed_if_empty(db_path: str | None = None) -> None:
    init_db(db_path)
    conn = connect_db(db_path)
    try:
        count = conn.execute("SELECT COUNT(*) FROM restaurants").fetchone()[0]
        if count == 0:
            conn.executemany(
                """
                INSERT OR REPLACE INTO restaurants (
                  id, name, slug, cuisine, location, area, city, rating, review_count,
                  delivery_time_min, delivery_fee, min_order, is_veg_only, is_open,
                  price_tier, description, image_url, tags_json, is_simulated
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                RESTAURANTS,
            )
            conn.executemany(
                """
                INSERT OR REPLACE INTO menu_items (
                  id, restaurant_id, name, description, category, price, is_veg,
                  is_bestseller, is_available, spice_level, prep_time_min, image_url, calories
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                MENU_ITEMS,
            )
        conn.execute(
            "INSERT OR IGNORE INTO users (id, email, name, password_hash, is_guest, created_at) VALUES (?, NULL, ?, NULL, 1, ?)",
            ("user-mcp-default", "MCP Service User", datetime.now(timezone.utc).isoformat()),
        )
        conn.commit()
    finally:
        conn.close()
