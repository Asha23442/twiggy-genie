export type AppView = 'chat' | 'browse' | 'orders' | 'mcp';

export type OrderStatus =
  | 'placed'
  | 'confirmed'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface Restaurant {
  id: string;
  name: string;
  slug: string;
  cuisine: string;
  location: string;
  area: string;
  city: string;
  rating: number;
  reviewCount: number;
  deliveryTimeMin: number;
  deliveryFee: number;
  minOrder: number;
  isVegOnly: boolean;
  isOpen: boolean;
  priceTier: string;
  description: string;
  imageUrl: string | null;
  tags: string[];
  isSimulated: boolean;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  restaurantName?: string;
  name: string;
  description: string;
  category: string;
  price: number;
  isVeg: boolean;
  isBestseller: boolean;
  isAvailable: boolean;
  spiceLevel: 'none' | 'mild' | 'medium' | 'hot';
  prepTimeMin: number;
  imageUrl: string | null;
  calories: number | null;
}

export interface CartItem {
  id: number;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  isVeg: boolean;
  imageUrl: string | null;
  specialInstructions: string;
  lineTotal: number;
}

export interface CartSummary {
  items: CartItem[];
  restaurantId: string | null;
  restaurantName: string | null;
  itemCount: number;
  subtotal: number;
  gstAmount: number;
  deliveryFee: number;
  platformFee: number;
  total: number;
  freeDeliveryThreshold: number;
  amountForFreeDelivery: number;
}

export interface OrderTimelineEvent {
  status: OrderStatus;
  label: string;
  description: string;
  timestamp: string;
  completed: boolean;
}

export interface OrderItem {
  menuItemId: string;
  name: string;
  price: number;
  quantity: number;
  isVeg: boolean;
  lineTotal: number;
  specialInstructions: string;
}

export interface Order {
  id: string;
  userId: string;
  restaurantId: string;
  restaurantName: string;
  status: OrderStatus;
  statusLabel: string;
  items: OrderItem[];
  subtotal: number;
  gstAmount: number;
  deliveryFee: number;
  platformFee: number;
  total: number;
  deliveryAddress: string;
  contactPhone: string;
  paymentMethod: string;
  notes: string;
  etaMinutes: number;
  createdAt: string;
  updatedAt: string;
  timeline: OrderTimelineEvent[];
  isSimulated: boolean;
}

export interface AuthUser {
  id: string;
  email: string | null;
  name: string;
  isGuest: boolean;
  createdAt: string;
}

export interface ToolTrace {
  id: string;
  toolName: string;
  arguments: Record<string, unknown>;
  result: unknown;
  isError: boolean;
  durationMs: number;
  source: 'mcp';
}

export interface ChatAttachment {
  type: 'restaurants' | 'menu' | 'cart' | 'order';
  data: unknown;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  toolTraces: ToolTrace[];
  attachments: ChatAttachment[];
  createdAt: string;
  isStreaming?: boolean;
}

export interface ChatSession {
  id: string;
  userId: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type?: string;
    properties?: Record<string, { type?: string; description?: string; default?: unknown }>;
    required?: string[];
  };
}

export interface McpCallResponse {
  toolName: string;
  arguments: Record<string, unknown>;
  parsedResult: unknown;
  rawText: string;
  isError: boolean;
  durationMs: number;
  rpcEnvelope: unknown;
}
