import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Send,
  Wrench,
} from 'lucide-react';
import type {
  CartSummary,
  ChatAttachment,
  ChatMessage,
  MenuItem,
  Order,
  Restaurant,
  ToolTrace,
} from '../types';
import { formatINR, formatTimeShort, getStatusAccent } from '../utils/format';
import { MenuItemCard } from './MenuItemCard';
import { RestaurantCard } from './RestaurantCard';

interface ChatViewProps {
  messages: ChatMessage[];
  activeToolCall: { toolName: string; arguments: Record<string, unknown> } | null;
  streaming: boolean;
  error: string | null;
  onDismissError: () => void;
  onSendMessage: (message: string) => void;
  cart: CartSummary;
  onAddToCart: (item: MenuItem) => void;
  onUpdateCartQty: (item: MenuItem, qty: number) => void;
  onViewRestaurantMenu: (restaurant: Restaurant) => void;
  onOpenOrder: (order: Order) => void;
  cartBusy?: boolean;
}

const STARTER_PROMPTS = [
  {
    text: 'I want to order vegetarian food.',
    accent: 'bg-emerald-50/70 hover:bg-emerald-50 border-emerald-200/80 hover:border-emerald-300 text-emerald-950',
    arrow: 'text-emerald-500 group-hover:text-emerald-700',
    delay: 'animate-enter-delay-1',
  },
  {
    text: 'Show me South Indian dosas under ₹200.',
    accent: 'bg-orange-50/70 hover:bg-orange-50 border-orange-200/80 hover:border-orange-300 text-orange-950',
    arrow: 'text-orange-500 group-hover:text-orange-700',
    delay: 'animate-enter-delay-2',
  },
  {
    text: 'Recommend biryani restaurants and show their bestsellers.',
    accent: 'bg-violet-50/70 hover:bg-violet-50 border-violet-200/80 hover:border-violet-300 text-violet-950',
    arrow: 'text-violet-500 group-hover:text-violet-700',
    delay: 'animate-enter-delay-3',
  },
  {
    text: 'What is currently in my cart?',
    accent: 'bg-blue-50/70 hover:bg-blue-50 border-blue-200/80 hover:border-blue-300 text-blue-950',
    arrow: 'text-blue-500 group-hover:text-blue-700',
    delay: 'animate-enter-delay-4',
  },
];

export function ChatView({
  messages,
  activeToolCall,
  streaming,
  error,
  onDismissError,
  onSendMessage,
  cart,
  onAddToCart,
  onUpdateCartQty,
  onViewRestaurantMenu,
  onOpenOrder,
  cartBusy = false,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, activeToolCall, error]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || streaming) return;
    setInput('');
    onSendMessage(trimmed);
  };

  const getCartQty = (menuItemId: string): number =>
    cart.items.find((i) => i.menuItemId === menuItemId)?.quantity ?? 0;

  return (
    <div className="flex flex-col h-full min-h-0 bg-white genie-canvas-aura">
      {/* Scrollable conversation area */}
      <div className="flex-1 overflow-y-auto workspace-scroll px-4 sm:px-6 lg:px-10 py-6">
        <div className="max-w-3xl mx-auto">
          {messages.length === 0 ? (
            <div className="py-10 sm:py-16">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-violet-600 via-blue-600 to-orange-500 animate-gradient-pan animate-float-soft flex items-center justify-center text-white font-display font-bold text-xl mb-6 shadow-lg shadow-violet-200/80">
                T
              </div>

              <h1 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 leading-tight animate-enter">
                Order food naturally,{' '}
                <span className="brand-gradient-text">powered by MCP.</span>
              </h1>
              <p className="mt-3 text-[15px] text-slate-600 max-w-xl leading-relaxed animate-enter-delay-1">
                Ask Twiggy Genie to discover restaurants, compare dishes, add items to your live cart, place orders, and track delivery progress using authenticated tool calls.
              </p>

              <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt.text}
                    type="button"
                    onClick={() => onSendMessage(prompt.text)}
                    className={`group flex items-center justify-between gap-3 p-4 text-left border rounded-xl transition-all duration-200 hover:-translate-y-0.5 hover:shadow-sm active:translate-y-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${prompt.accent} ${prompt.delay}`}
                  >
                    <span className="text-sm font-semibold leading-snug">
                      {prompt.text}
                    </span>
                    <ArrowRight
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-1 ${prompt.arrow}`}
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-6 pb-4">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col animate-enter ${
                    msg.role === 'user' ? 'items-end' : 'items-start'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] sm:max-w-[75%] px-4 py-2.5 rounded-2xl rounded-tr-sm bg-gradient-to-r from-violet-700 to-indigo-700 text-white text-sm leading-relaxed shadow-sm shadow-violet-200/70">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="w-full space-y-3">
                      <div className="flex items-center gap-2 text-xs text-slate-500">
                        <span className="w-5 h-5 rounded-md bg-gradient-to-br from-violet-600 via-blue-600 to-orange-500 flex items-center justify-center text-white font-display font-bold text-[10px] shadow-xs">
                          G
                        </span>
                        <span className="font-semibold text-slate-900">Twiggy Genie</span>
                        {msg.createdAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{formatTimeShort(msg.createdAt)}</span>
                          </>
                        )}
                      </div>

                      {msg.toolTraces.length > 0 && (
                        <ToolTraceList traces={msg.toolTraces} />
                      )}

                      {msg.content && (
                        <div className="text-[14.5px] leading-relaxed text-slate-800 whitespace-pre-wrap max-w-[68ch]">
                          {msg.content}
                          {msg.isStreaming && (
                            <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-gradient-to-b from-violet-600 to-orange-500 animate-pulse" />
                          )}
                        </div>
                      )}

                      {msg.attachments.length > 0 && (
                        <div className="space-y-4 pt-1">
                          {msg.attachments.map((att, idx) => (
                            <AttachmentBlock
                              key={`${msg.id}-att-${idx}`}
                              attachment={att}
                              getCartQty={getCartQty}
                              onAddToCart={onAddToCart}
                              onUpdateCartQty={onUpdateCartQty}
                              onViewRestaurantMenu={onViewRestaurantMenu}
                              onOpenOrder={onOpenOrder}
                              cartBusy={cartBusy}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}

              {/* Active streaming tool call indicator */}
              {streaming && (
                <div className="flex items-center gap-2.5 text-xs font-medium text-violet-800 bg-gradient-to-r from-violet-50 to-blue-50 border border-violet-200 px-3.5 py-2 rounded-lg w-fit shadow-xs animate-enter">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-violet-600 shrink-0" />
                  <span>
                    {activeToolCall
                      ? `Calling MCP tool: ${activeToolCall.toolName}`
                      : 'Thinking with Gemini...'}
                  </span>
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mt-4 flex items-start justify-between gap-3 p-3.5 text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl animate-enter"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={onDismissError}
                className="text-xs font-semibold text-rose-700 hover:underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="border-t border-slate-200/80 bg-white/90 backdrop-blur-sm px-4 sm:px-6 lg:px-10 py-3.5 shrink-0">
        <form
          onSubmit={handleSubmit}
          className="max-w-3xl mx-auto flex items-end gap-2.5 bg-white border border-slate-200 shadow-sm shadow-slate-100 focus-within:border-violet-400 focus-within:ring-2 focus-within:ring-violet-100 rounded-xl p-2 transition-all"
        >
          <label htmlFor="genie-chat-input" className="sr-only">
            Message Twiggy Genie
          </label>
          <textarea
            id="genie-chat-input"
            ref={inputRef}
            rows={1}
            value={input}
            disabled={streaming}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Ask for vegetarian food, show a menu, add masala dosas, or place your order..."
            className="flex-1 bg-transparent px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 resize-none focus:outline-none max-h-32"
          />
          <button
            type="submit"
            disabled={streaming || !input.trim()}
            aria-label="Send message"
            className="h-9 px-3.5 flex items-center gap-1.5 text-sm font-semibold text-white bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-700 hover:to-blue-700 disabled:from-slate-200 disabled:to-slate-200 disabled:text-slate-400 rounded-lg transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
}

function ToolTraceList({ traces }: { traces: ToolTrace[] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="border border-slate-200 rounded-lg bg-[#F7F8FB] overflow-hidden max-w-2xl">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-xs text-slate-700 hover:bg-slate-100/80 transition-colors cursor-pointer"
        aria-expanded={expanded}
      >
        <span className="flex items-center gap-2 min-w-0">
          <Wrench className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="font-medium truncate">
            {traces.length} MCP tool {traces.length === 1 ? 'call' : 'calls'}:{' '}
            <span className="font-mono text-slate-900">
              {traces.map((t) => t.toolName).join(', ')}
            </span>
          </span>
        </span>
        {expanded ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-slate-200 divide-y divide-slate-200 bg-white">
          {traces.map((trace) => (
            <div key={trace.id} className="p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-blue-700">
                  {trace.toolName}
                </span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    trace.isError ? 'text-rose-600' : 'text-slate-500'
                  }`}
                >
                  {trace.isError ? 'Error' : 'OK'} · {trace.durationMs}ms
                </span>
              </div>
              <pre className="p-2 rounded bg-slate-50 border border-slate-100 font-mono text-[11px] text-slate-700 overflow-x-auto max-h-40">
                {JSON.stringify(
                  { arguments: trace.arguments, result: trace.result },
                  null,
                  2,
                )}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AttachmentBlock({
  attachment,
  getCartQty,
  onAddToCart,
  onUpdateCartQty,
  onViewRestaurantMenu,
  onOpenOrder,
  cartBusy,
}: {
  attachment: ChatAttachment;
  getCartQty: (id: string) => number;
  onAddToCart: (item: MenuItem) => void;
  onUpdateCartQty: (item: MenuItem, qty: number) => void;
  onViewRestaurantMenu: (restaurant: Restaurant) => void;
  onOpenOrder: (order: Order) => void;
  cartBusy: boolean;
}) {
  if (attachment.type === 'restaurants' && Array.isArray(attachment.data)) {
    const restaurants = attachment.data as Restaurant[];
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {restaurants.slice(0, 6).map((rest) => (
          <RestaurantCard
            key={rest.id}
            restaurant={rest}
            onViewMenu={onViewRestaurantMenu}
            compact
          />
        ))}
      </div>
    );
  }

  if (attachment.type === 'menu' && attachment.data && typeof attachment.data === 'object') {
    const payload = attachment.data as { restaurant: Restaurant | null; items: MenuItem[] };
    const items = Array.isArray(payload.items) ? payload.items : [];
    if (items.length === 0) return null;
    return (
      <div className="space-y-2.5">
        {payload.restaurant && (
          <p className="text-xs font-semibold text-slate-600">
            Menu · {payload.restaurant.name} ({items.length} items)
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {items.slice(0, 8).map((item) => (
            <MenuItemCard
              key={item.id}
              item={item}
              cartQuantity={getCartQty(item.id)}
              onAdd={onAddToCart}
              onUpdateQty={onUpdateCartQty}
              busy={cartBusy}
              showRestaurantName={!payload.restaurant}
            />
          ))}
        </div>
      </div>
    );
  }

  if (attachment.type === 'order' && attachment.data && typeof attachment.data === 'object') {
    const order = attachment.data as Order;
    const accent = getStatusAccent(order.status);
    return (
      <div className="p-4 border border-slate-200 rounded-xl bg-white max-w-lg space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs text-slate-500">Order confirmed</p>
              <p className="font-mono text-sm font-bold text-slate-900">{order.id}</p>
            </div>
          </div>
          <span
            className={`px-2 py-0.5 text-xs font-semibold rounded border ${accent.text} ${accent.bg} ${accent.border}`}
          >
            {order.statusLabel}
          </span>
        </div>

        <div className="text-xs text-slate-600 space-y-1 border-t border-slate-100 pt-2.5">
          <p className="font-semibold text-slate-800">{order.restaurantName}</p>
          <p className="tabular-nums">
            {order.items?.length ?? 0} item(s) · Total{' '}
            <span className="font-mono font-semibold text-slate-900">
              {formatINR(order.total)}
            </span>{' '}
            · ETA {order.etaMinutes} min
          </p>
          <p className="text-slate-500 truncate">To: {order.deliveryAddress}</p>
        </div>

        <button
          type="button"
          onClick={() => onOpenOrder(order)}
          className="text-xs font-semibold text-blue-700 hover:text-blue-800 inline-flex items-center gap-1 cursor-pointer"
        >
          Track order status
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return null;
}
