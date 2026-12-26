import { useState } from 'react';
import {
  CheckCircle2,
  Circle,
  Clock,
  FastForward,
  MapPin,
  ReceiptText,
  XCircle,
} from 'lucide-react';
import type { Order } from '../types';
import { formatDateShort, formatINR, formatTimeShort, getStatusAccent } from '../utils/format';

interface OrdersViewProps {
  orders: Order[];
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string) => void;
  onAdvanceOrder: (orderId: string) => Promise<void>;
  onCancelOrder: (orderId: string) => Promise<void>;
  onGoToBrowse: () => void;
}

export function OrdersView({
  orders,
  selectedOrderId,
  onSelectOrder,
  onAdvanceOrder,
  onCancelOrder,
  onGoToBrowse,
}: OrdersViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const selectedOrder =
    orders.find((o) => o.id === selectedOrderId) ?? orders[0] ?? null;

  const handleAdvance = async (orderId: string) => {
    setBusyId(orderId);
    setActionError(null);
    try {
      await onAdvanceOrder(orderId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to advance order.');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (orderId: string) => {
    setBusyId(orderId);
    setActionError(null);
    try {
      await onCancelOrder(orderId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to cancel order.');
    } finally {
      setBusyId(null);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-white genie-canvas-aura">
        <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-50 to-violet-50 border border-blue-100 flex items-center justify-center text-blue-500 mb-3.5 animate-float-soft">
          <ReceiptText className="w-6 h-6" />
        </div>
        <h1 className="font-display text-lg font-bold text-slate-900">No orders yet</h1>
        <p className="mt-1 text-sm text-slate-500 max-w-sm">
          Place an order through Twiggy Genie or the Browse Menu screen to track live progress here.
        </p>
        <button
          type="button"
          onClick={onGoToBrowse}
          className="mt-4 px-5 py-2.5 text-sm font-semibold text-white bg-gradient-to-r from-orange-600 to-amber-500 hover:from-orange-700 hover:to-amber-600 rounded-lg shadow-sm shadow-orange-200 transition-all hover:-translate-y-0.5 cursor-pointer"
        >
          Browse restaurants
        </button>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto workspace-scroll bg-white genie-canvas-aura px-4 sm:px-6 lg:px-10 py-6">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="p-5 rounded-2xl bg-gradient-to-r from-blue-50/80 via-white to-violet-50/70 border border-slate-200/80">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900">
            Orders &amp; <span className="brand-gradient-text">live tracking</span>
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Simulated delivery progression stored in SQLite. Advance any active order to test tracking.
          </p>
        </div>

        {actionError && (
          <div role="alert" className="p-3 text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-lg">
            {actionError}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Order list */}
          <div className="lg:col-span-5 space-y-2.5">
            {orders.map((order) => {
              const active = selectedOrder?.id === order.id;
              const accent = getStatusAccent(order.status);
              return (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => onSelectOrder(order.id)}
                  className={`w-full text-left p-4 rounded-xl border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                    active
                      ? 'bg-violet-50/60 border-violet-300'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-slate-900">
                      {order.id}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-semibold rounded border whitespace-nowrap ${accent.text} ${accent.bg} ${accent.border}`}
                    >
                      {order.statusLabel}
                    </span>
                  </div>
                  <p className="mt-1.5 text-sm font-semibold text-slate-900">
                    {order.restaurantName}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    {order.items.reduce((s, i) => s + i.quantity, 0)} item(s) ·{' '}
                    <span className="font-mono font-medium text-slate-700">
                      {formatINR(order.total)}
                    </span>{' '}
                    · {formatDateShort(order.createdAt)}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Selected order detail & timeline */}
          {selectedOrder && (
            <div className="lg:col-span-7 border border-slate-200 rounded-xl bg-white p-5 sm:p-6 space-y-6">
              <div className="space-y-3 pb-4 border-b border-slate-100">
                <div>
                  <p className="text-xs text-slate-500">Order ID</p>
                  <h2 className="font-mono text-lg font-bold text-slate-900 whitespace-nowrap">
                    {selectedOrder.id}
                  </h2>
                  <p className="mt-0.5 text-sm font-medium text-slate-700">
                    {selectedOrder.restaurantName}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  {selectedOrder.status !== 'delivered' &&
                    selectedOrder.status !== 'cancelled' && (
                      <button
                        type="button"
                        disabled={busyId === selectedOrder.id}
                        onClick={() => void handleAdvance(selectedOrder.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-60 rounded-lg shadow-sm shadow-blue-200 transition-all hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap cursor-pointer"
                      >
                        <FastForward className="w-3.5 h-3.5" />
                        {busyId === selectedOrder.id ? 'Updating...' : 'Simulate next status'}
                      </button>
                    )}

                  {['placed', 'confirmed', 'preparing'].includes(selectedOrder.status) && (
                    <button
                      type="button"
                      disabled={busyId === selectedOrder.id}
                      onClick={() => void handleCancel(selectedOrder.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Cancel order
                    </button>
                  )}
                </div>
              </div>

              {/* Delivery metadata */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600">
                <div className="flex items-start gap-2">
                  <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-800">Delivery address</p>
                    <p className="mt-0.5 leading-relaxed">{selectedOrder.deliveryAddress}</p>
                  </div>
                </div>
                <div className="flex items-start gap-2">
                  <Clock className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold text-slate-800">Estimated arrival</p>
                    <p className="mt-0.5 tabular-nums">
                      {selectedOrder.status === 'delivered'
                        ? 'Delivered'
                        : selectedOrder.status === 'cancelled'
                          ? 'Cancelled'
                          : `${selectedOrder.etaMinutes} minutes`}
                      {' · '}
                      {selectedOrder.paymentMethod}
                    </p>
                  </div>
                </div>
              </div>

              {/* Timeline Stepper */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold text-slate-500">Order progress</h3>
                  {selectedOrder.status !== 'cancelled' && (
                    <span className="font-mono text-[11px] font-semibold text-blue-700 tabular-nums">
                      {Math.round(
                        (selectedOrder.timeline.filter((s) => s.completed).length /
                          Math.max(1, selectedOrder.timeline.length)) *
                          100,
                      )}
                      %
                    </span>
                  )}
                </div>
                {selectedOrder.status !== 'cancelled' && (
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden mb-4">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-600 via-blue-500 to-emerald-500 animate-gradient-pan transition-all duration-500"
                      style={{
                        width: `${Math.round(
                          (selectedOrder.timeline.filter((s) => s.completed).length /
                            Math.max(1, selectedOrder.timeline.length)) *
                            100,
                        )}%`,
                      }}
                    />
                  </div>
                )}
                <ol className="space-y-3.5">
                  {selectedOrder.timeline.map((step, idx) => (
                    <li key={`${step.status}-${idx}`} className="flex items-start gap-3">
                      <div className="mt-0.5 shrink-0">
                        {step.status === 'cancelled' ? (
                          <XCircle className="w-5 h-5 text-rose-600" />
                        ) : step.completed ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        ) : (
                          <Circle className="w-5 h-5 text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p
                            className={`text-sm font-semibold ${
                              step.completed ? 'text-slate-900' : 'text-slate-400'
                            }`}
                          >
                            {step.label}
                          </p>
                          {step.timestamp && (
                            <span className="font-mono text-[11px] text-slate-400 tabular-nums shrink-0">
                              {formatTimeShort(step.timestamp)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-500">{step.description}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </div>

              {/* Receipt breakdown */}
              <div className="pt-4 border-t border-slate-200 space-y-2">
                <h3 className="text-xs font-semibold text-slate-500 mb-2">Receipt</h3>
                <ul className="space-y-1.5 text-xs">
                  {selectedOrder.items.map((item) => (
                    <li
                      key={item.menuItemId}
                      className="flex items-center justify-between gap-2 tabular-nums"
                    >
                      <span className="text-slate-700">
                        {item.quantity} × {item.name}
                      </span>
                      <span className="font-mono text-slate-900">
                        {formatINR(item.lineTotal)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="pt-2 border-t border-slate-100 space-y-1 text-xs text-slate-600 tabular-nums">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span className="font-mono">{formatINR(selectedOrder.subtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>GST (5%)</span>
                    <span className="font-mono">{formatINR(selectedOrder.gstAmount)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Delivery fee</span>
                    <span className="font-mono">
                      {selectedOrder.deliveryFee === 0
                        ? 'Free'
                        : formatINR(selectedOrder.deliveryFee)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Platform fee</span>
                    <span className="font-mono">{formatINR(selectedOrder.platformFee)}</span>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-200 text-sm font-bold text-slate-900">
                    <span>Total paid</span>
                    <span className="font-mono">{formatINR(selectedOrder.total)}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
