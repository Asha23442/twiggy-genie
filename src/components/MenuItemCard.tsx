import { Minus, Plus } from 'lucide-react';
import type { MenuItem } from '../types';
import { formatINR } from '../utils/format';
import { FoodImage } from './FoodImage';

interface MenuItemCardProps {
  item: MenuItem;
  cartQuantity: number;
  onAdd: (item: MenuItem) => void;
  onUpdateQty: (item: MenuItem, quantity: number) => void;
  busy?: boolean;
  showRestaurantName?: boolean;
}

export function MenuItemCard({
  item,
  cartQuantity,
  onAdd,
  onUpdateQty,
  busy = false,
  showRestaurantName = false,
}: MenuItemCardProps) {
  return (
    <article
      className={`group flex gap-3.5 p-3.5 bg-white border border-slate-200 rounded-xl transition-all duration-200 ${
        item.isAvailable
          ? 'hover:border-orange-200 hover:shadow-sm hover:shadow-orange-100/70 hover:-translate-y-0.5'
          : 'opacity-70 bg-slate-50/70'
      }`}
    >
      <div className="flex-1 min-w-0 flex flex-col">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span
            className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border shrink-0 ${
              item.isVeg ? 'border-emerald-600' : 'border-rose-600'
            }`}
            title={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}
            aria-label={item.isVeg ? 'Vegetarian' : 'Non-vegetarian'}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                item.isVeg ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            />
          </span>
          <span className="truncate">
            {item.category}
            {item.isBestseller ? (
              <span className="text-orange-600 font-semibold"> · Bestseller</span>
            ) : null}
            {showRestaurantName && item.restaurantName ? ` · ${item.restaurantName}` : ''}
          </span>
        </div>

        <h4 className="mt-1 text-sm font-semibold text-slate-900 leading-snug">
          {item.name}
        </h4>

        <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
          {item.description}
        </p>

        <div className="mt-auto pt-2.5 flex items-center justify-between gap-3">
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="font-mono text-sm font-semibold text-slate-900">
              {formatINR(item.price)}
            </span>
            {item.calories ? (
              <span className="text-[11px] text-slate-400">{item.calories} kcal</span>
            ) : null}
          </div>

          {!item.isAvailable ? (
            <span className="text-xs font-medium text-rose-600 whitespace-nowrap">
              Sold out
            </span>
          ) : cartQuantity > 0 ? (
            <div className="inline-flex items-center border border-orange-300 bg-orange-50 rounded-lg overflow-hidden shrink-0 animate-pop-in">
              <button
                type="button"
                disabled={busy}
                onClick={() => onUpdateQty(item, cartQuantity - 1)}
                aria-label={`Decrease quantity of ${item.name}`}
                className="w-8 h-8 flex items-center justify-center text-orange-700 hover:bg-orange-100 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <span
                key={cartQuantity}
                className="w-7 text-center font-mono text-xs font-bold text-orange-800 tabular-nums animate-pop-in"
              >
                {cartQuantity}
              </span>
              <button
                type="button"
                disabled={busy || cartQuantity >= 20}
                onClick={() => onUpdateQty(item, cartQuantity + 1)}
                aria-label={`Increase quantity of ${item.name}`}
                className="w-8 h-8 flex items-center justify-center text-orange-700 hover:bg-orange-100 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => onAdd(item)}
              aria-label={`Add ${item.name} to cart`}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-700 hover:to-amber-600 disabled:opacity-50 rounded-lg shadow-xs shadow-orange-200 transition-all duration-150 active:scale-95 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              Add
            </button>
          )}
        </div>
      </div>

      {item.imageUrl && (
        <div className="w-24 h-24 rounded-lg overflow-hidden bg-slate-100 shrink-0 self-center">
          <FoodImage
            src={item.imageUrl}
            alt={item.name}
            label={item.name}
            accent={item.isVeg ? 'emerald' : 'orange'}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </div>
      )}
    </article>
  );
}
