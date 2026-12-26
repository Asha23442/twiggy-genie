from typing import List, Optional
from pydantic import BaseModel, Field


class RestaurantOut(BaseModel):
    id: str
    name: str
    slug: str
    cuisine: str
    location: str
    area: str
    city: str
    rating: float
    reviewCount: int
    deliveryTimeMin: int
    deliveryFee: float
    minOrder: float
    isVegOnly: bool
    isOpen: bool
    priceTier: str
    description: str
    isSimulated: bool = True


class MenuItemOut(BaseModel):
    id: str
    restaurantId: str
    restaurantName: Optional[str] = None
    name: str
    description: str
    category: str
    price: float
    isVeg: bool
    isBestseller: bool
    isAvailable: bool
    spiceLevel: str
    prepTimeMin: int
    calories: Optional[int] = None


class AddCartItemRequest(BaseModel):
    menu_item_id: str = Field(..., min_length=1, max_length=120)
    quantity: int = Field(default=1, ge=1, le=20)
    special_instructions: str = Field(default="", max_length=240)
    replace_cart: bool = False


class UpdateCartItemRequest(BaseModel):
    quantity: int = Field(..., ge=0, le=20)


class PlaceOrderRequest(BaseModel):
    delivery_address: str = Field(..., min_length=6, max_length=300)
    contact_phone: str = Field(default="", max_length=20)
    payment_method: str = Field(default="Cash on Delivery (Simulated)", max_length=60)
    notes: str = Field(default="", max_length=280)
