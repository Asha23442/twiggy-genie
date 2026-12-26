import os
import pytest
from fastapi.testclient import TestClient

os.environ["MCP_AUTH_TOKEN"] = "test-secret-token-12345"
os.environ["TWIGGY_DB_PATH"] = ":memory:"

from commerce_api.main import app  # noqa: E402
from commerce_api.seed import seed_if_empty  # noqa: E402


@pytest.fixture
def client(tmp_path):
    db_file = str(tmp_path / "test_twiggy.db")
    os.environ["TWIGGY_DB_PATH"] = db_file
    seed_if_empty(db_file)
    return TestClient(app)


HEADERS = {"Authorization": "Bearer test-secret-token-12345", "X-Twiggy-User-Id": "pytest-user"}


def test_list_and_filter_restaurants(client):
    res = client.get("/restaurants?veg_only=true")
    assert res.status_code == 200
    data = res.json()
    assert data["count"] >= 1
    assert all(r["isVegOnly"] for r in data["restaurants"])


def test_cart_requires_auth(client):
    res = client.get("/cart")
    assert res.status_code == 401


def test_end_to_end_order_flow(client):
    # Add two Masala Dosas
    add = client.post("/cart/items", json={"menu_item_id": "item-dakshin-1", "quantity": 2}, headers=HEADERS)
    assert add.status_code == 201
    assert add.json()["subtotal"] == 280

    # Sold out item rejected
    sold_out = client.post("/cart/items", json={"menu_item_id": "item-dakshin-6", "quantity": 1}, headers=HEADERS)
    assert sold_out.status_code == 409

    # Place order
    order_res = client.post(
        "/orders",
        json={"delivery_address": "100 Feet Road, Indiranagar, Bengaluru"},
        headers=HEADERS,
    )
    assert order_res.status_code == 201
    order = order_res.json()
    assert order["id"].startswith("TWG-")

    # Advance status
    adv = client.post(f"/orders/{order['id']}/advance", headers=HEADERS)
    assert adv.status_code == 200
    assert adv.json()["status"] == "confirmed"
