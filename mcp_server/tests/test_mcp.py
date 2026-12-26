import pytest
from mcp_server.server import add_to_cart, place_order, search_restaurants, mcp


@pytest.mark.asyncio
async def test_mcp_exposes_all_ten_tools():
    tools = await mcp.list_tools()
    names = {t.name for t in tools}
    expected = {
        "search_restaurants",
        "get_restaurant_details",
        "get_menu",
        "search_food",
        "add_to_cart",
        "update_cart",
        "remove_from_cart",
        "get_cart",
        "place_order",
        "track_order",
    }
    assert expected.issubset(names)


@pytest.mark.asyncio
async def test_invalid_inputs_rejected():
    with pytest.raises(ValueError):
        await add_to_cart(menu_item_id="item-dakshin-1", quantity=0)
    with pytest.raises(ValueError):
        await place_order(delivery_address="123")
