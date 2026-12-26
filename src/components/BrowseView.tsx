import { useEffect, useState } from 'react';
import { ArrowLeft, Clock, MapPin, Search, Star } from 'lucide-react';
import { fetchRestaurantMenu, fetchRestaurants, searchFood } from '../api';
import type { CartSummary, MenuItem, Restaurant } from '../types';
import { formatINR } from '../utils/format';
import { FoodImage } from './FoodImage';
import { MenuItemCard } from './MenuItemCard';
import { RestaurantCard } from './RestaurantCard';

interface BrowseViewProps {
  cart: CartSummary;
  initialRestaurant: Restaurant | null;
  onClearInitialRestaurant: () => void;
  onAddToCart: (item: MenuItem) => void;
  onUpdateCartQty: (item: MenuItem, qty: number) => void;
  cartBusy?: boolean;
}

const CUISINES = ['All', 'South Indian', 'Hyderabadi', 'North Indian', 'Italian', 'Asian', 'Healthy'];

export function BrowseView({
  cart,
  initialRestaurant,
  onClearInitialRestaurant,
  onAddToCart,
  onUpdateCartQty,
  cartBusy = false,
}: BrowseViewProps) {
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [vegOnly, setVegOnly] = useState(false);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [matchingDishes, setMatchingDishes] = useState<MenuItem[]>([]);
  const [selectedRestaurant, setSelectedRestaurant] = useState<Restaurant | null>(initialRestaurant);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [menuVegOnly, setMenuVegOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialRestaurant) {
      setSelectedRestaurant(initialRestaurant);
      onClearInitialRestaurant();
    }
  }, [initialRestaurant, onClearInitialRestaurant]);

  // Load restaurants and matching dishes
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const trimmed = query.trim();

    const load = async () => {
      try {
        const restList = await fetchRestaurants({
          query: trimmed || undefined,
          cuisine,
          vegOnly,
        });
        if (!cancelled) setRestaurants(restList);

        if (trimmed) {
          const dishes = await searchFood({ query: trimmed, vegOnly });
          if (!cancelled) setMatchingDishes(dishes);
        } else if (!cancelled) {
          setMatchingDishes([]);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load catalog.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    const timer = setTimeout(() => void load(), trimmed ? 160 : 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, cuisine, vegOnly]);

  // Load selected restaurant menu
  useEffect(() => {
    if (!selectedRestaurant) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetchRestaurantMenu(selectedRestaurant.id)
      .then((res) => {
        if (!cancelled) setMenuItems(res.items);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load menu.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedRestaurant]);

  const getCartQty = (menuItemId: string): number =>
    cart.items.find((i) => i.menuItemId === menuItemId)?.quantity ?? 0;

  // Restaurant Menu Drill-Down View
  if (selectedRestaurant) {
    const visibleItems = menuVegOnly ? menuItems.filter((i) => i.isVeg) : menuItems;
    return (
      <div className="h-full overflow-y-auto workspace-scroll bg-white px-4 sm:px-6 lg:px-10 py-6">
        <div className="max-w-4xl mx-auto space-y-6">
          <button
            type="button"
            onClick={() => setSelectedRestaurant(null)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            All restaurants
          </button>

          <div className="flex flex-col sm:flex-row gap-5 p-5 rounded-2xl bg-gradient-to-r from-orange-50/70 via-white to-violet-50/60 border border-slate-200/80 items-stretch">
            <div className="w-full sm:w-52 h-36 rounded-xl overflow-hidden bg-slate-100 shrink-0">
              <FoodImage
                src={selectedRestaurant.imageUrl}
                alt={selectedRestaurant.name}
                label={selectedRestaurant.cuisine}
                accent={selectedRestaurant.isVegOnly ? 'emerald' : 'orange'}
              />
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between">
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900">
                  {selectedRestaurant.name}
                </h1>
                <p className="mt-1 text-sm text-slate-600">{selectedRestaurant.description}</p>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 tabular-nums">
                <span className="inline-flex items-center gap-1 font-semibold text-slate-900">
                  <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                  {selectedRestaurant.rating.toFixed(1)} ({selectedRestaurant.reviewCount})
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  {selectedRestaurant.deliveryTimeMin} min
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {selectedRestaurant.location}
                </span>
                <span aria-hidden="true">·</span>
                <span>Delivery {formatINR(selectedRestaurant.deliveryFee)}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Menu <span className="text-sm font-normal text-slate-500 tabular-nums">({visibleItems.length} dishes)</span>
            </h2>
            {!selectedRestaurant.isVegOnly && (
              <button
                type="button"
                onClick={() => setMenuVegOnly((v) => !v)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                  menuVegOnly
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                    : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                }`}
              >
                {menuVegOnly ? 'Veg only: On' : 'Veg only'}
              </button>
            )}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-32 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : error ? (
            <p className="text-sm text-rose-600">{error}</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pb-6">
              {visibleItems.map((item) => (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  cartQuantity={getCartQty(item.id)}
                  onAdd={onAddToCart}
                  onUpdateQty={onUpdateCartQty}
                  busy={cartBusy}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto workspace-scroll bg-white genie-canvas-aura px-4 sm:px-6 lg:px-10 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 p-5 rounded-2xl bg-gradient-to-r from-orange-50/80 via-white to-violet-50/70 border border-slate-200/80">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
              Browse <span className="brand-gradient-text">restaurants &amp; menus</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Simulated demo catalog served directly from the Twiggy Commerce API.
            </p>
          </div>
        </div>

        {/* Search & Filters */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <label htmlFor="catalog-search" className="sr-only">
                Search restaurants or dishes
              </label>
              <input
                id="catalog-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search dosa, biryani, pizza, Indiranagar..."
                className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-slate-200 rounded-lg shadow-xs focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
              />
            </div>

            <button
              type="button"
              onClick={() => setVegOnly((v) => !v)}
              className={`h-10 px-4 text-xs font-semibold rounded-lg border transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                vegOnly
                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm shadow-emerald-200'
                  : 'bg-white border-emerald-200 text-emerald-800 hover:bg-emerald-50'
              }`}
            >
              {vegOnly ? 'Pure veg only: On' : 'Pure veg only'}
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {CUISINES.map((c) => {
              const active = cuisine === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCuisine(c)}
                  className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-gradient-to-r from-violet-600 to-blue-600 text-white shadow-sm shadow-violet-200'
                      : 'bg-white border border-slate-200 text-slate-600 hover:border-violet-200 hover:text-violet-800 hover:bg-violet-50/60'
                  }`}
                >
                  {c}
                </button>
              );
            })}
          </div>
        </div>

        {error && (
          <div className="p-3.5 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
            {error}
          </div>
        )}

        {/* Matching Dishes when searching */}
        {query.trim() && matchingDishes.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-slate-900">
              Matching dishes{' '}
              <span className="text-xs font-normal text-slate-500 tabular-nums">
                ({matchingDishes.length})
              </span>
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {matchingDishes.slice(0, 6).map((item) => (
                <MenuItemCard
                  key={item.id}
                  item={item}
                  cartQuantity={getCartQty(item.id)}
                  onAdd={onAddToCart}
                  onUpdateQty={onUpdateCartQty}
                  busy={cartBusy}
                  showRestaurantName
                />
              ))}
            </div>
          </section>
        )}

        {/* Restaurants Grid */}
        <section className="space-y-3 pb-6">
          <h2 className="font-display text-base font-bold text-slate-900">
            Restaurants{' '}
            <span className="text-xs font-normal text-slate-500 tabular-nums">
              ({restaurants.length})
            </span>
          </h2>

          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-72 rounded-xl bg-slate-100 animate-pulse" />
              ))}
            </div>
          ) : restaurants.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 rounded-xl">
              <p className="text-sm font-semibold text-slate-800">No restaurants matched</p>
              <p className="mt-1 text-xs text-slate-500">
                Try clearing your filters or searching for another cuisine or dish.
              </p>
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCuisine('All');
                  setVegOnly(false);
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-violet-700 bg-violet-50 hover:bg-violet-100 rounded-lg cursor-pointer"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {restaurants.map((rest) => (
                <RestaurantCard
                  key={rest.id}
                  restaurant={rest}
                  onViewMenu={(r) => setSelectedRestaurant(r)}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
