import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Minus,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { CartSummary } from '../types';
import { formatINR } from '../utils/format';

interface CartPanelProps {
  cart: CartSummary;
  onUpdateQty: (menuItemId: string, quantity: number) => Promise<void>;
  onRemoveItem: (menuItemId: string) => Promise<void>;
  onClearCart: () => Promise<void>;
  onPlaceOrder: (payload: {
    deliveryAddress: string;
    contactPhone: string;
    paymentMethod: string;
    notes: string;
  }) => Promise<void>;
  busy?: boolean;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function CartPanel({
  cart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onPlaceOrder,
  busy = false,
  mobileOpen = false,
  onCloseMobile,
}: CartPanelProps) {
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('UPI (Simulated)');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [placing, setPlacing] = useState(false);

  const [itemPulses, setItemPulses] = useState<
    Record<string, { kind: 'add' | 'update'; seq: number }>
  >({});
  const [headerPulseSeq, setHeaderPulseSeq] = useState(0);
  const [totalPulseSeq, setTotalPulseSeq] = useState(0);

  const prevItemsRef = useRef<Map<string, number>>(
    new Map(cart.items.map((item) => [item.menuItemId, item.quantity])),
  );
  const prevItemCountRef = useRef<number>(cart.itemCount);
  const prevTotalRef = useRef<number>(cart.total);
  const pulseSeqRef = useRef<number>(0);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const prevItems = prevItemsRef.current;
    const changed: Array<{ id: string; kind: 'add' | 'update'; seq: number }> = [];

    for (const item of cart.items) {
      const prevQty = prevItems.get(item.menuItemId);
      if (prevQty === undefined) {
        pulseSeqRef.current += 1;
        changed.push({ id: item.menuItemId, kind: 'add', seq: pulseSeqRef.current });
      } else if (prevQty !== item.quantity) {
        pulseSeqRef.current += 1;
        changed.push({ id: item.menuItemId, kind: 'update', seq: pulseSeqRef.current });
      }
    }

    if (changed.length > 0) {
      setItemPulses((prev) => {
        const next = { ...prev };
        for (const entry of changed) {
          next[entry.id] = { kind: entry.kind, seq: entry.seq };
        }
        return next;
      });

      const timer = window.setTimeout(() => {
        setItemPulses((prev) => {
          const next = { ...prev };
          let mutated = false;
          for (const entry of changed) {
            if (next[entry.id]?.seq === entry.seq) {
              delete next[entry.id];
              mutated = true;
            }
          }
          return mutated ? next : prev;
        });
      }, 850);
      timersRef.current.push(timer);
    }

    if (cart.itemCount !== prevItemCountRef.current) {
      setHeaderPulseSeq((n) => n + 1);
    }

    if (cart.total !== prevTotalRef.current && cart.items.length > 0) {
      setTotalPulseSeq((n) => n + 1);
    }

    prevItemsRef.current = new Map(
      cart.items.map((item) => [item.menuItemId, item.quantity]),
    );
    prevItemCountRef.current = cart.itemCount;
    prevTotalRef.current = cart.total;
  }, [cart.items, cart.itemCount, cart.total]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedAddress = address.trim();
    if (cart.items.length === 0) {
      setFormError('Add at least one dish before placing an order.');
      return;
    }
    if (trimmedAddress.length < 6) {
      setFormError('Please enter a delivery address (at least 6 characters).');
      return;
    }
    setPlacing(true);
    try {
      await onPlaceOrder({
        deliveryAddress: trimmedAddress,
        contactPhone: phone.trim(),
        paymentMethod,
        notes: notes.trim(),
      });
      setNotes('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setPlacing(false);
    }
  };

  const freeDeliveryProgress = Math.min(
    100,
    Math.round((cart.subtotal / Math.max(1, cart.freeDeliveryThreshold)) * 100),
  );

  const panel = (
    <aside
      aria-label="Live cart"
      className="flex flex-col h-full w-80 bg-white border-l border-slate-200"
    >
      {/* Header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/80 bg-gradient-to-r from-orange-50/70 via-white to-violet-50/50 shrink-0">
        <div className="flex items-center gap-2">
          <span
            key={headerPulseSeq}
            className={`w-7 h-7 rounded-lg bg-orange-100 text-orange-600 flex items-center justify-center ${
              headerPulseSeq > 0 ? 'animate-cart-icon-bounce' : ''
            }`}
          >
            <ShoppingBag className="w-3.5 h-3.5" />
          </span>
          <h2 className="font-display text-sm font-bold text-slate-900">Your Cart</h2>
          <span
            key={`badge-${cart.itemCount}-${headerPulseSeq}`}
            className={`font-mono text-xs font-semibold tabular-nums px-1.5 py-0.5 rounded-md ${
              headerPulseSeq > 0 ? 'animate-cart-qty-bounce' : ''
            } ${
              cart.itemCount > 0
                ? 'bg-orange-600 text-white'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            {cart.itemCount}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {cart.items.length > 0 && (
            <button
              type="button"
              disabled={busy || placing}
              onClick={() => void onClearCart()}
              aria-label="Clear cart"
              className="px-2 py-1 text-xs font-medium text-slate-500 hover:text-rose-600 rounded transition-colors cursor-pointer disabled:opacity-50"
            >
              Clear
            </button>
          )}
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close cart drawer"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md xl:hidden cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      {cart.items.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center px-6 text-center bg-gradient-to-b from-white via-orange-50/20 to-violet-50/30">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-orange-50 to-violet-50 border border-orange-100 flex items-center justify-center text-orange-400 mb-3.5 animate-float-soft">
            <ShoppingBag className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-slate-900">Your cart is empty</p>
          <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">
            Ask Genie for vegetarian dishes, dosas, or biryani — or add items directly from Browse Menu.
          </p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Restaurant header & free delivery bar */}
          <div className="px-4 py-3 bg-[#F7F8FB] border-b border-slate-200/80 shrink-0">
            <p className="text-xs text-slate-500">Ordering from</p>
            <p className="text-sm font-semibold text-slate-900 truncate">
              {cart.restaurantName}
            </p>

            <div className="mt-2.5">
              <div className="flex items-center justify-between text-[11px] mb-1">
                {cart.amountForFreeDelivery === 0 ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Free delivery unlocked
                  </span>
                ) : (
                  <span className="text-slate-600 tabular-nums">
                    Add {formatINR(cart.amountForFreeDelivery)} more for free delivery
                  </span>
                )}
              </div>
              <div className="h-2 w-full rounded-full bg-slate-200/80 overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-600 via-blue-500 to-orange-500 animate-gradient-pan transition-all duration-500"
                  style={{ width: `${freeDeliveryProgress}%` }}
                />
              </div>
            </div>
          </div>

          {/* Scrollable items + checkout form */}
          <div className="flex-1 overflow-y-auto workspace-scroll px-4 py-3 space-y-4">
            <ul className="divide-y divide-slate-100">
              {cart.items.map((item) => {
                const pulse = itemPulses[item.menuItemId];
                const isAdded = pulse?.kind === 'add';
                const isPulsing = Boolean(pulse);

                return (
                  <li
                    key={item.menuItemId}
                    data-cart-pulse={pulse?.kind ?? undefined}
                    className={`relative -mx-2 px-2 py-3 first:pt-1.5 rounded-lg ${
                      isAdded ? 'animate-cart-item-bounce' : ''
                    }`}
                  >
                    {pulse && (
                      <span
                        key={pulse.seq}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-lg bg-gradient-to-r from-orange-100/90 via-amber-50/75 to-violet-100/70 ring-1 ring-orange-300/70 animate-cart-highlight-pulse"
                      />
                    )}

                    <div className="relative flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 min-w-0">
                        <span
                          className={`mt-1 inline-flex items-center justify-center w-3 h-3 rounded-[2px] border shrink-0 ${
                            item.isVeg ? 'border-emerald-600' : 'border-rose-600'
                          }`}
                          aria-hidden="true"
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              item.isVeg ? 'bg-emerald-600' : 'bg-rose-600'
                            }`}
                          />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-slate-900 leading-snug">
                            {item.name}
                          </p>
                          <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
                            {formatINR(item.price)} each
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || placing}
                        onClick={() => void onRemoveItem(item.menuItemId)}
                        aria-label={`Remove ${item.name} from cart`}
                        className="p-1 text-slate-400 hover:text-rose-600 transition-colors cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="relative mt-2 flex items-center justify-between">
                      <div className="inline-flex items-center border border-slate-200 bg-white/90 rounded-md overflow-hidden">
                        <button
                          type="button"
                          disabled={busy || placing}
                          onClick={() => void onUpdateQty(item.menuItemId, item.quantity - 1)}
                          aria-label={`Decrease ${item.name} quantity`}
                          className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-orange-50 hover:text-orange-600 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <span
                          key={pulse ? `qty-${pulse.seq}` : `qty-${item.quantity}`}
                          className={`w-7 text-center font-mono text-xs font-semibold tabular-nums ${
                            isPulsing
                              ? 'text-orange-600 animate-cart-qty-bounce'
                              : 'text-slate-900'
                          }`}
                        >
                          {item.quantity}
                        </span>
                        <button
                          type="button"
                          disabled={busy || placing || item.quantity >= 20}
                          onClick={() => void onUpdateQty(item.menuItemId, item.quantity + 1)}
                          aria-label={`Increase ${item.name} quantity`}
                          className="w-7 h-7 flex items-center justify-center text-slate-600 hover:bg-orange-50 hover:text-orange-600 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <span
                        key={pulse ? `line-${pulse.seq}` : `line-${item.lineTotal}`}
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          isPulsing
                            ? 'text-orange-700 animate-cart-total-pulse'
                            : 'text-slate-900'
                        }`}
                      >
                        {formatINR(item.lineTotal)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            {/* Bill Summary */}
            <div className="pt-3 border-t border-slate-200 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono text-slate-900">{formatINR(cart.subtotal)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>GST (5%)</span>
                <span className="font-mono text-slate-900">{formatINR(cart.gstAmount)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Delivery fee</span>
                <span className="font-mono text-slate-900">
                  {cart.deliveryFee === 0 ? 'Free' : formatINR(cart.deliveryFee)}
                </span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Platform fee</span>
                <span className="font-mono text-slate-900">{formatINR(cart.platformFee)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-bold text-slate-900">
                <span>Total</span>
                <span
                  key={`total-${totalPulseSeq}`}
                  className={`font-mono ${
                    totalPulseSeq > 0 ? 'animate-cart-total-pulse' : ''
                  }`}
                >
                  {formatINR(cart.total)}
                </span>
              </div>
            </div>

            {/* Delivery Form */}
            <form id="place-order-form" onSubmit={(e) => void handleSubmit(e)} className="pt-3 border-t border-slate-200 space-y-3">
              <div>
                <label
                  htmlFor="delivery-address-input"
                  className="block text-xs font-semibold text-slate-700 mb-1"
                >
                  Delivery address
                </label>
                <textarea
                  id="delivery-address-input"
                  rows={2}
                  value={address}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    if (formError) setFormError(null);
                  }}
                  placeholder="Flat, street, area, city"
                  className="w-full px-3 py-2 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg resize-none focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                />
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                <div>
                  <label
                    htmlFor="contact-phone-input"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Phone (optional)
                  </label>
                  <input
                    id="contact-phone-input"
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className="w-full px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="payment-method-select"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Payment method
                  </label>
                  <select
                    id="payment-method-select"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                  >
                    <option value="UPI (Simulated)">UPI (Simulated)</option>
                    <option value="Card (Simulated)">Card (Simulated)</option>
                    <option value="Cash on Delivery (Simulated)">Cash on Delivery (Simulated)</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="order-notes-input"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    Notes (optional)
                  </label>
                  <input
                    id="order-notes-input"
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Less spicy, ring bell once"
                    className="w-full px-3 py-1.5 text-xs text-slate-900 bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-100"
                  />
                </div>
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 p-2.5 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}
            </form>
          </div>

          {/* Sticky Checkout Footer */}
          <div className="p-4 border-t border-slate-200 bg-gradient-to-t from-orange-50/40 to-white shrink-0">
            <button
              type="submit"
              form="place-order-form"
              disabled={placing || busy}
              className="w-full h-10 px-4 flex items-center justify-between text-sm font-semibold text-white bg-gradient-to-r from-orange-600 via-orange-500 to-amber-500 hover:from-orange-700 hover:via-orange-600 hover:to-amber-600 disabled:opacity-60 rounded-lg shadow-sm shadow-orange-200 transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-500"
            >
              <span>{placing ? 'Placing order...' : 'Place order'}</span>
              <span
                key={`cta-total-${totalPulseSeq}`}
                className={`font-mono tabular-nums ${
                  totalPulseSeq > 0 ? 'animate-cart-total-pulse' : ''
                }`}
              >
                {formatINR(cart.total)}
              </span>
            </button>
            <p className="mt-2 text-[11px] text-center text-slate-400">
              Simulated payment · No real charge
            </p>
          </div>
        </div>
      )}
    </aside>
  );

  return (
    <>
      <div className="hidden xl:block h-full shrink-0">{panel}</div>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 xl:hidden flex justify-end">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-xl">{panel}</div>
        </div>
      )}
    </>
  );
}
