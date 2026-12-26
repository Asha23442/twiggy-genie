import { Clock, MapPin, Star } from 'lucide-react';
import type { Restaurant } from '../types';
import { formatINR } from '../utils/format';
import { FoodImage } from './FoodImage';

interface RestaurantCardProps {
  restaurant: Restaurant;
  onViewMenu: (restaurant: Restaurant) => void;
  compact?: boolean;
}

export function RestaurantCard({
  restaurant,
  onViewMenu,
  compact = false,
}: RestaurantCardProps) {
  const accent = restaurant.isVegOnly ? 'emerald' : 'orange';

  return (
    <article className="group flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden transition-all duration-200 hover:-translate-y-1 hover:border-violet-200 hover:shadow-md hover:shadow-violet-100/60">
      <div className={`relative w-full overflow-hidden bg-slate-100 ${compact ? 'aspect-[16/10]' : 'aspect-[4/3]'}`}>
        <FoodImage
          src={restaurant.imageUrl}
          alt={restaurant.name}
          label={restaurant.cuisine}
          accent={accent}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </div>

      <div className="flex flex-col flex-1 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-slate-900 leading-snug line-clamp-1 group-hover:text-violet-900 transition-colors">
            {restaurant.name}
          </h3>
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200/70 px-1.5 py-0.5 rounded-md shrink-0 tabular-nums">
            <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
            {restaurant.rating.toFixed(1)}
          </span>
        </div>

        <p className="mt-1 text-xs text-slate-500 flex items-center flex-wrap gap-x-1.5 gap-y-0.5">
          <span className={restaurant.isVegOnly ? 'text-emerald-700 font-medium' : 'text-slate-600'}>
            {restaurant.cuisine}
          </span>
          <span aria-hidden="true">·</span>
          <span className={restaurant.isVegOnly ? 'text-emerald-700 font-medium' : ''}>
            {restaurant.isVegOnly ? 'Pure Veg' : 'Veg & Non-Veg'}
          </span>
          <span aria-hidden="true">·</span>
          <span>{restaurant.priceTier}</span>
        </p>

        {!compact && (
          <p className="mt-2 text-xs text-slate-600 line-clamp-2 leading-relaxed">
            {restaurant.description}
          </p>
        )}

        <div className="mt-auto pt-3 border-t border-slate-100 mt-3 space-y-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-500 min-w-0 tabular-nums">
            <span className="inline-flex items-center gap-1 shrink-0">
              <Clock className="w-3.5 h-3.5 text-blue-500" />
              {restaurant.deliveryTimeMin} min
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 truncate">
              <MapPin className="w-3.5 h-3.5 text-orange-500 shrink-0" />
              {restaurant.area}
            </span>
          </div>

          {!compact && (
            <p className="text-[11px] text-slate-400 tabular-nums">
              Delivery {formatINR(restaurant.deliveryFee)} · Min order {formatINR(restaurant.minOrder)}
            </p>
          )}

          <button
            type="button"
            onClick={() => onViewMenu(restaurant)}
            className="w-full py-2 text-xs font-semibold text-violet-700 bg-gradient-to-r from-violet-50 to-blue-50 hover:from-violet-600 hover:to-blue-600 hover:text-white border border-violet-200/70 hover:border-transparent rounded-lg transition-all duration-200 active:scale-[0.98] whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            View menu
          </button>
        </div>
      </div>
    </article>
  );
}
