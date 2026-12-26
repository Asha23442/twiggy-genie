import type { OrderStatus } from '../types';

export function formatINR(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  return `₹${safe.toFixed(safe % 1 === 0 ? 0 : 2)}`;
}

export function formatTimeShort(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDateShort(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getStatusAccent(status: OrderStatus): {
  text: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'delivered':
      return { text: 'text-emerald-700', bg: 'bg-emerald-50', border: 'border-emerald-200' };
    case 'cancelled':
      return { text: 'text-rose-700', bg: 'bg-rose-50', border: 'border-rose-200' };
    case 'out_for_delivery':
      return { text: 'text-orange-700', bg: 'bg-orange-50', border: 'border-orange-200' };
    case 'preparing':
      return { text: 'text-violet-700', bg: 'bg-violet-50', border: 'border-violet-200' };
    case 'confirmed':
      return { text: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200' };
    default:
      return { text: 'text-slate-700', bg: 'bg-slate-100', border: 'border-slate-200' };
  }
}

export function getDefaultSampleArgs(toolName: string): Record<string, unknown> {
  switch (toolName) {
    case 'search_restaurants':
      return { query: 'vegetarian' };
    case 'get_restaurant_details':
      return { restaurant_id: 'rest-dakshin' };
    case 'get_menu':
      return { restaurant_id: 'rest-dakshin', veg_only: true };
    case 'search_food':
      return { query: 'dosa', veg_only: true };
    case 'add_to_cart':
      return { menu_item_id: 'item-dakshin-1', quantity: 2 };
    case 'update_cart':
      return { menu_item_id: 'item-dakshin-1', quantity: 1 };
    case 'remove_from_cart':
      return { menu_item_id: 'item-dakshin-1' };
    case 'get_cart':
      return {};
    case 'place_order':
      return {
        delivery_address: '42 Indiranagar 100 Feet Road, Bengaluru 560038',
        payment_method: 'UPI (Simulated)',
      };
    case 'track_order':
      return { order_id: '', advance_simulation: false };
    default:
      return {};
  }
}
