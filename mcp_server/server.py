from contextlib import asynccontextmanager
import os
from typing import Optional
from urllib.parse import quote
from mcp.server.fastmcp import FastMCP
from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Mount, Route

from .auth import BearerAuthMiddleware
from .commerce_client import CommerceClient

mcp = FastMCP(
    "twiggy-mcp-server",
    stateless_http=True,
    json_response=True,
)
commerce = CommerceClient()


@mcp.tool()
async def search_restaurants(
    query: Optional[str] = None,
    cuisine: Optional[str] = None,
    location: Optional[str] = None,
    veg_only: bool = False,
) -> dict:
    """Search and list Twiggy restaurants by keyword, cuisine, location, or pure-veg preference."""
    return await commerce.request(
        "GET",
        "/restaurants",
        params={
            "q": query,
            "cuisine": cuisine,
            "location": location,
            "veg_only": "true" if veg_only else None,
        },
    )


@mcp.tool()
async def get_restaurant_details(restaurant_id: str) -> dict:
    """Get detailed information and full menu for a specific restaurant by ID or slug."""
    if not restaurant_id.strip():
        raise ValueError("restaurant_id is required.")
    return await commerce.request("GET", f"/restaurants/{quote(restaurant_id.strip(), safe='')}")


@mcp.tool()
async def get_menu(
    restaurant_id: str,
    veg_only: bool = False,
    category: Optional[str] = None,
) -> dict:
    """Retrieve the menu for a restaurant with optional vegetarian and category filters."""
    return await commerce.request(
        "GET",
        f"/restaurants/{quote(restaurant_id.strip(), safe='')}/menu",
        params={"veg_only": "true" if veg_only else None, "category": category},
    )


@mcp.tool()
async def search_food(
    query: Optional[str] = None,
    veg_only: bool = False,
    max_price: Optional[float] = None,
    available_only: bool = False,
) -> dict:
    """Search across all restaurant menus for specific dishes, dietary tags, or max price."""
    return await commerce.request(
        "GET",
        "/food/search",
        params={
            "q": query,
            "veg_only": "true" if veg_only else None,
            "max_price": max_price,
            "available_only": "true" if available_only else None,
        },
    )


@mcp.tool()
async def add_to_cart(
    menu_item_id: str,
    quantity: int = 1,
    special_instructions: str = "",
    replace_cart: bool = False,
    user_id: str = "user-mcp-default",
) -> dict:
    """Add a dish to the authenticated user's cart by menu item ID or dish name."""
    if quantity < 1 or quantity > 20:
        raise ValueError("quantity must be between 1 and 20.")
    return await commerce.request(
        "POST",
        "/cart/items",
        user_id=user_id,
        json_body={
            "menu_item_id": menu_item_id,
            "quantity": quantity,
            "special_instructions": special_instructions,
            "replace_cart": replace_cart,
        },
    )


@mcp.tool()
async def update_cart(
    menu_item_id: str,
    quantity: int,
    user_id: str = "user-mcp-default",
) -> dict:
    """Update quantity of a cart item (0 removes the item)."""
    if quantity < 0 or quantity > 20:
        raise ValueError("quantity must be between 0 and 20.")
    return await commerce.request(
        "PATCH",
        f"/cart/items/{quote(menu_item_id.strip(), safe='')}",
        user_id=user_id,
        json_body={"quantity": quantity},
    )


@mcp.tool()
async def remove_from_cart(menu_item_id: str, user_id: str = "user-mcp-default") -> dict:
    """Remove an item from the user's cart."""
    return await commerce.request("DELETE", f"/cart/items/{quote(menu_item_id.strip(), safe='')}", user_id=user_id)


@mcp.tool()
async def get_cart(user_id: str = "user-mcp-default") -> dict:
    """Get the current cart items along with subtotal, GST, delivery fee, and total."""
    return await commerce.request("GET", "/cart", user_id=user_id)


@mcp.tool()
async def place_order(
    delivery_address: str,
    contact_phone: str = "",
    payment_method: str = "UPI (Simulated)",
    notes: str = "",
    user_id: str = "user-mcp-default",
) -> dict:
    """Place a food order from the user's active cart. Requires a valid delivery address."""
    if len(delivery_address.strip()) < 6:
        raise ValueError("delivery_address must be at least 6 characters.")
    return await commerce.request(
        "POST",
        "/orders",
        user_id=user_id,
        json_body={
            "delivery_address": delivery_address.strip(),
            "contact_phone": contact_phone,
            "payment_method": payment_method,
            "notes": notes,
        },
    )


@mcp.tool()
async def track_order(
    order_id: Optional[str] = None,
    advance_simulation: bool = False,
    user_id: str = "user-mcp-default",
) -> dict:
    """Track a specific order ID (or list all orders if omitted). Supports simulated status progression."""
    if not order_id or not order_id.strip():
        return await commerce.request("GET", "/orders", user_id=user_id)
    if advance_simulation:
        return await commerce.request(
            "POST", f"/orders/{quote(order_id.strip(), safe='')}/advance", user_id=user_id
        )
    return await commerce.request("GET", f"/orders/{quote(order_id.strip(), safe='')}", user_id=user_id)


async def health(_request):
    return JSONResponse({"status": "ok", "service": "twiggy-mcp-server", "transport": "streamable-http"})


@asynccontextmanager
async def lifespan(_app: Starlette):
    async with mcp.session_manager.run():
        yield


app = Starlette(
    lifespan=lifespan,
    routes=[
        Route("/health", health),
        Mount("/", app=mcp.streamable_http_app()),
    ],
)
app.add_middleware(BearerAuthMiddleware)

if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("MCP_PORT", "8001"))
    uvicorn.run(app, host="0.0.0.0", port=port)
