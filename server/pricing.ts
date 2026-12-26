import type { OrderStatus, OrderTimelineEvent } from './types.ts';

export const GST_RATE = 0.05;
export const PLATFORM_FEE = 7;
export const FREE_DELIVERY_THRESHOLD = 499;
export const DEFAULT_DELIVERY_FEE = 39;

export function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

export interface PricingInputItem {
  price: number;
  quantity: number;
}

export interface PricingBreakdown {
  itemCount: number;
  subtotal: number;
  gstAmount: number;
  deliveryFee: number;
  platformFee: number;
  total: number;
  freeDeliveryThreshold: number;
  amountForFreeDelivery: number;
}

export function calculateCartPricing(
  items: PricingInputItem[],
  baseDeliveryFee: number = DEFAULT_DELIVERY_FEE,
): PricingBreakdown {
  const validItems = items.filter((i) => i.quantity > 0 && i.price >= 0);
  if (validItems.length === 0) {
    return {
      itemCount: 0,
      subtotal: 0,
      gstAmount: 0,
      deliveryFee: 0,
      platformFee: 0,
      total: 0,
      freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
      amountForFreeDelivery: FREE_DELIVERY_THRESHOLD,
    };
  }

  const itemCount = validItems.reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = roundMoney(
    validItems.reduce((sum, item) => sum + item.price * item.quantity, 0),
  );
  const gstAmount = roundMoney(subtotal * GST_RATE);
  const deliveryFee =
    subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : roundMoney(Math.max(0, baseDeliveryFee));
  const platformFee = PLATFORM_FEE;
  const total = roundMoney(subtotal + gstAmount + deliveryFee + platformFee);
  const amountForFreeDelivery = roundMoney(Math.max(0, FREE_DELIVERY_THRESHOLD - subtotal));

  return {
    itemCount,
    subtotal,
    gstAmount,
    deliveryFee,
    platformFee,
    total,
    freeDeliveryThreshold: FREE_DELIVERY_THRESHOLD,
    amountForFreeDelivery,
  };
}

export const ORDER_STATUS_FLOW: OrderStatus[] = [
  'placed',
  'confirmed',
  'preparing',
  'out_for_delivery',
  'delivered',
];

export const ORDER_STATUS_META: Record<
  OrderStatus,
  { label: string; description: string; defaultEtaMinutes: number }
> = {
  placed: {
    label: 'Order Placed',
    description: 'Order received and sent to restaurant kitchen.',
    defaultEtaMinutes: 32,
  },
  confirmed: {
    label: 'Confirmed',
    description: 'Restaurant accepted your order.',
    defaultEtaMinutes: 27,
  },
  preparing: {
    label: 'Preparing',
    description: 'Freshly cooking and packing your dishes.',
    defaultEtaMinutes: 18,
  },
  out_for_delivery: {
    label: 'Out for Delivery',
    description: 'Delivery partner is on the way to your address.',
    defaultEtaMinutes: 8,
  },
  delivered: {
    label: 'Delivered',
    description: 'Order delivered. Enjoy your meal!',
    defaultEtaMinutes: 0,
  },
  cancelled: {
    label: 'Cancelled',
    description: 'This order was cancelled.',
    defaultEtaMinutes: 0,
  },
};

export function getNextOrderStatus(current: OrderStatus): OrderStatus | null {
  if (current === 'cancelled' || current === 'delivered') {
    return null;
  }
  const idx = ORDER_STATUS_FLOW.indexOf(current);
  if (idx === -1 || idx >= ORDER_STATUS_FLOW.length - 1) {
    return null;
  }
  return ORDER_STATUS_FLOW[idx + 1];
}

export function buildOrderTimeline(
  currentStatus: OrderStatus,
  createdAtIso: string,
  updatedAtIso: string,
): OrderTimelineEvent[] {
  if (currentStatus === 'cancelled') {
    return [
      {
        status: 'placed',
        label: ORDER_STATUS_META.placed.label,
        description: ORDER_STATUS_META.placed.description,
        timestamp: createdAtIso,
        completed: true,
      },
      {
        status: 'cancelled',
        label: ORDER_STATUS_META.cancelled.label,
        description: ORDER_STATUS_META.cancelled.description,
        timestamp: updatedAtIso,
        completed: true,
      },
    ];
  }

  const currentIdx = ORDER_STATUS_FLOW.indexOf(currentStatus);
  const baseMs = Date.parse(createdAtIso) || Date.now();
  const updatedMs = Date.parse(updatedAtIso) || baseMs;

  return ORDER_STATUS_FLOW.map((status, idx) => {
    const completed = idx <= currentIdx;
    const stepTime =
      idx === 0
        ? createdAtIso
        : idx === currentIdx
          ? updatedAtIso
          : completed
            ? new Date(baseMs + Math.round(((updatedMs - baseMs) * idx) / Math.max(1, currentIdx))).toISOString()
            : '';

    return {
      status,
      label: ORDER_STATUS_META[status].label,
      description: ORDER_STATUS_META[status].description,
      timestamp: stepTime,
      completed,
    };
  });
}

export function generateOrderId(date: Date = new Date(), randomSuffix?: string): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const suffix = (
    randomSuffix ?? Math.random().toString(36).slice(2, 8).toUpperCase()
  ).replace(/[^A-Z0-9]/g, '').slice(0, 6).padEnd(6, 'X');
  return `TWG-${yyyy}${mm}${dd}-${suffix}`;
}
