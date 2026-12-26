# Twiggy Genie — Agentic Food Ordering over MCP

> **India AI Open – Round 2 Submission (AI Engineer / Build)**
> Agentic food ordering platform connecting **Google Gemini** to a real **Commerce API** and **SQLite** database over an authenticated **Streamable HTTP Model Context Protocol (MCP)** server.

---

## 1. Project Overview

Twiggy Genie lets users discover restaurants, browse menus, manage a live shopping cart, place food orders, and track delivery status using natural language — powered by real MCP tool discovery (`tools/list`) and invocation (`tools/call`) instead of hardcoded responses.

**Important Transparency Note:** All restaurant catalogs, menu items, prices, payments, and delivery status updates are **simulated demo data** clearly labeled in the UI and API responses (`isSimulated: true`).

---

## 2. System Architecture

The repository cleanly separates the three core components so they communicate strictly over REST and Streamable HTTP MCP while sharing the same SQLite commerce database (`twiggy.db`):

```mermaid
flowchart LR
    U[User Browser] -->|React + TS + SSE| W[Genie AI Web App]
    W -->|REST + Bearer Auth| C[Twiggy Commerce API]
    W -->|POST /api/chat/sessions/:id/stream| G[Gemini Agent Orchestrator]
    G -->|Interactions API gemini-helium| AI[(Google Gemini API)]
    G -->|Streamable HTTP JSON-RPC /mcp + Bearer| M[Twiggy MCP Server]
    M -->|Authenticated REST| C
    C -->|Parameterized SQL| DB[(SQLite twiggy.db)]
```

### Runtime & Reference Implementations

1. **Integrated Full-Stack App (Live on port `3000`)**
   - `src/` — React 19 + TypeScript + Vite + Tailwind CSS Genie AI Web App
   - `server/commerce/` — Express REST Commerce API backed by SQLite (`node:sqlite`)
   - `server/mcp/` — Official `@modelcontextprotocol/sdk` Streamable HTTP MCP Server at `/mcp`
   - `server/genie/` — Server-side Google Gemini (`@google/genai` `ai.interactions.create`, `gemini-helium`) calling live `/mcp` tools and streaming SSE updates
2. **Standalone Python Services (Round 2 Reference Stack)**
   - `commerce_api/` — Python **FastAPI** + **SQLite** Commerce API (port `8000`)
   - `mcp_server/` — Official **Python MCP SDK** (`FastMCP`) Streamable HTTP server with Bearer authentication middleware (port `8001`)

---

## 3. Exposed MCP Tools (10 Tools)

| Tool Name | Purpose | Key Parameters |
| :--- | :--- | :--- |
| `search_restaurants` | Search restaurants by keyword, cuisine, location, or pure-veg | `query`, `cuisine`, `location`, `veg_only` |
| `get_restaurant_details` | Fetch full restaurant profile and menu | `restaurant_id` |
| `get_menu` | Retrieve restaurant menu filtered by veg or category | `restaurant_id`, `veg_only`, `category` |
| `search_food` | Search dishes across all menus with optional max price | `query`, `veg_only`, `max_price`, `available_only` |
| `add_to_cart` | Add available dish to user cart (rejects sold-out/conflicts) | `menu_item_id`, `quantity`, `special_instructions`, `replace_cart` |
| `update_cart` | Update cart item quantity (`0` removes item) | `menu_item_id`, `quantity` |
| `remove_from_cart` | Remove a dish from the cart | `menu_item_id` |
| `get_cart` | Fetch cart items, subtotal, GST (5%), delivery & platform fees, total | *(none)* |
| `place_order` | Persist confirmed order (`TWG-YYYYMMDD-XXXXXX`) & empty cart | `delivery_address`, `contact_phone`, `payment_method`, `notes` |
| `track_order` | Track/list orders and optionally simulate status advancement | `order_id`, `advance_simulation` |

---

## 4. Environment Variables

Copy `.env.example` to `.env` and configure:

```env
GEMINI_API_KEY="your-gemini-api-key"
MCP_AUTH_TOKEN="your-strong-random-mcp-bearer-token"
TWIGGY_DB_PATH="./twiggy.db"
COMMERCE_API_URL="http://localhost:8000"
APP_URL="http://localhost:3000"
```

Security guarantees:
- `GEMINI_API_KEY` and `MCP_AUTH_TOKEN` are **never** exposed to frontend bundles.
- Passwords are hashed with `scrypt` + per-user random salt + `timingSafeEqual`.
- Session Bearer tokens are stored hashed (SHA-256) in SQLite and kept in JS memory on the client.
- All SQL queries use parameterized placeholders (`?`).
- Unauthenticated `/mcp` and protected cart/order endpoints return HTTP `401`.

---

## 5. Running the Application

### Option A: Integrated Full-Stack App (Recommended for single-command demo)

```bash
npm install
npm run dev
# Opens on http://localhost:3000
# Commerce API: http://localhost:3000/api/commerce/*
# MCP Server:   http://localhost:3000/mcp
```

### Option B: Standalone Python FastAPI + Official Python MCP SDK

Terminal 1 — **Twiggy Commerce API (FastAPI)**:
```bash
cd commerce_api
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export MCP_AUTH_TOKEN="change-me-strong-token"
uvicorn commerce_api.main:app --host 0.0.0.0 --port 8000 --reload
```

Terminal 2 — **Twiggy MCP Server (Official Python MCP SDK)**:
```bash
cd mcp_server
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export MCP_AUTH_TOKEN="change-me-strong-token"
export COMMERCE_API_URL="http://localhost:8000"
python -m mcp_server.server
# Streamable HTTP MCP endpoint running on http://localhost:8001/mcp
```

---

## 6. Testing

### Node Unit & Integration Tests (Commerce API, Pricing, MCP Streamable HTTP)
```bash
npm test
```

### Python FastAPI & MCP Tests
```bash
pytest commerce_api/tests/test_api.py
pytest mcp_server/tests/test_mcp.py
```

### Direct `curl` Test Against Authenticated `/mcp`
```bash
curl -X POST http://localhost:3000/mcp \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -H "Authorization: Bearer $MCP_AUTH_TOKEN" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
```

You can also test all 10 live MCP tools directly inside the web app under **MCP Explorer**.

---

## 7. Example Conversations

- **User:** `I want to order vegetarian food.`
  **Genie:** Calls `search_restaurants({ query: "vegetarian" })` and renders pure-veg and veg-friendly restaurant cards.
- **User:** `Show me the menu of the first restaurant.`
  **Genie:** Calls `get_menu({ restaurant_id: "rest-dakshin" })` and displays dishes with live prices and availability.
- **User:** `Add two masala dosas to my cart.`
  **Genie:** Calls `add_to_cart({ menu_item_id: "Masala Dosa", quantity: 2 })`, updates the live right-side cart panel (`₹280` subtotal + GST + fees), and confirms.
- **User:** `Place my order to 42 Indiranagar 100ft Rd, Bengaluru.`
  **Genie:** Calls `place_order(...)`, returns the persisted order ID (`TWG-...`), clears the cart, and opens live order tracking.

---

## 8. Deployment

- **Integrated App:** `npm run build` followed by `NODE_ENV=production npm start` (serves built React SPA, `/api/commerce/*`, `/api/chat/*`, and `/mcp` on `PORT`).
- **Python Services:** Deploy `commerce_api` and `mcp_server` as separate Cloud Run / Render / Railway containers sharing a persistent SQLite volume (or Postgres in multi-instance production) with `MCP_AUTH_TOKEN` injected via secrets manager.
