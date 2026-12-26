import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Menu, ShoppingBag, X } from 'lucide-react';
import {
  addToCart,
  advanceOrder,
  cancelOrderApi,
  clearCartApi,
  createChatSession,
  createGuestSession,
  deleteChatSession,
  fetchCart,
  fetchChatMessages,
  fetchChatSessions,
  fetchOrders,
  loginAccount,
  placeOrder,
  registerAccount,
  removeFromCart,
  streamGenieChat,
  updateCartQty,
  ApiError,
} from './api';
import { AuthModal } from './components/AuthModal';
import { BrowseView } from './components/BrowseView';
import { CartPanel } from './components/CartPanel';
import { ChatView } from './components/ChatView';
import { McpExplorerView } from './components/McpExplorerView';
import { OrdersView } from './components/OrdersView';
import { Sidebar } from './components/Sidebar';
import type {
  AppView,
  AuthUser,
  CartSummary,
  ChatAttachment,
  ChatMessage,
  ChatSession,
  MenuItem,
  Order,
  Restaurant,
  ToolTrace,
} from './types';

const EMPTY_CART: CartSummary = {
  items: [],
  restaurantId: null,
  restaurantName: null,
  itemCount: 0,
  subtotal: 0,
  gstAmount: 0,
  deliveryFee: 0,
  platformFee: 0,
  total: 0,
  freeDeliveryThreshold: 499,
  amountForFreeDelivery: 499,
};

const VIEW_TITLES: Record<AppView, string> = {
  chat: 'Genie Chat',
  browse: 'Browse Menu',
  orders: 'Orders & Tracking',
  mcp: 'MCP Explorer',
};

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('chat');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [cart, setCart] = useState<CartSummary>(EMPTY_CART);
  const [orders, setOrders] = useState<Order[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [browseRestaurant, setBrowseRestaurant] = useState<Restaurant | null>(null);

  const [streaming, setStreaming] = useState(false);
  const [activeToolCall, setActiveToolCall] = useState<{
    toolName: string;
    arguments: Record<string, unknown>;
  } | null>(null);
  const [chatError, setChatError] = useState<string | null>(null);
  const [cartBusy, setCartBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [conflictItem, setConflictItem] = useState<MenuItem | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const hydrateUserWorkspace = useCallback(async () => {
    const [freshCart, freshOrders, freshSessions] = await Promise.all([
      fetchCart(),
      fetchOrders(),
      fetchChatSessions(),
    ]);
    setCart(freshCart);
    setOrders(freshOrders);
    if (freshSessions.length > 0) {
      setSessions(freshSessions);
      setActiveSessionId(freshSessions[0].id);
      const msgs = await fetchChatMessages(freshSessions[0].id);
      setMessages(msgs);
    } else {
      const created = await createChatSession('New Order Chat');
      setSessions([created]);
      setActiveSessionId(created.id);
      setMessages([]);
    }
  }, []);

  // Boot guest session automatically on load
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { user: guestUser } = await createGuestSession();
        if (cancelled) return;
        setUser(guestUser);
        await hydrateUserWorkspace();
      } catch (err) {
        if (!cancelled) {
          setBootError(
            err instanceof Error
              ? err.message
              : 'Unable to connect to Twiggy Commerce API.',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [hydrateUserWorkspace]);

  const handleSelectSession = async (sessionId: string) => {
    setActiveSessionId(sessionId);
    setChatError(null);
    try {
      const msgs = await fetchChatMessages(sessionId);
      setMessages(msgs);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to load chat.');
    }
  };

  const handleNewChat = async () => {
    setChatError(null);
    setActiveView('chat');
    try {
      const created = await createChatSession('New Order Chat');
      setSessions((prev) => [created, ...prev]);
      setActiveSessionId(created.id);
      setMessages([]);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to create chat.');
    }
  };

  const handleDeleteSession = async (sessionId: string) => {
    try {
      await deleteChatSession(sessionId);
      const remaining = sessions.filter((s) => s.id !== sessionId);
      setSessions(remaining);
      if (activeSessionId === sessionId) {
        if (remaining.length > 0) {
          await handleSelectSession(remaining[0].id);
        } else {
          await handleNewChat();
        }
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Failed to delete chat.');
    }
  };

  const refreshCommerceData = useCallback(async () => {
    try {
      const [freshCart, freshOrders] = await Promise.all([fetchCart(), fetchOrders()]);
      setCart(freshCart);
      setOrders(freshOrders);
    } catch {
      // Quietly ignore transient background sync failures
    }
  }, []);

  const handleSendMessage = async (text: string) => {
    if (!activeSessionId || streaming) return;
    setChatError(null);
    setStreaming(true);
    setActiveToolCall(null);

    const tempAssistantId = `stream_${Date.now()}`;
    const collectedTraces: ToolTrace[] = [];
    const collectedAttachments: ChatAttachment[] = [];
    let streamedText = '';

    // Optimistic placeholder for instant feedback
    const optimisticUserId = `temp_user_${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      {
        id: optimisticUserId,
        sessionId: activeSessionId,
        role: 'user',
        content: text,
        toolTraces: [],
        attachments: [],
        createdAt: new Date().toISOString(),
      },
      {
        id: tempAssistantId,
        sessionId: activeSessionId,
        role: 'assistant',
        content: '',
        toolTraces: [],
        attachments: [],
        createdAt: new Date().toISOString(),
        isStreaming: true,
      },
    ]);

    try {
      await streamGenieChat(activeSessionId, text, {
        onUserMessage: (savedUser) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === optimisticUserId ? savedUser : m)),
          );
          setSessions((prev) =>
            prev.map((s) =>
              s.id === activeSessionId && s.title === 'New Order Chat'
                ? { ...s, title: savedUser.content.slice(0, 56) }
                : s,
            ),
          );
        },
        onToolCall: (call) => {
          setActiveToolCall({ toolName: call.toolName, arguments: call.arguments });
        },
        onToolResult: (trace) => {
          setActiveToolCall(null);
          collectedTraces.push(trace);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId
                ? { ...m, toolTraces: [...collectedTraces] }
                : m,
            ),
          );
        },
        onAttachment: (att) => {
          if (att.type === 'cart') {
            const existingIdx = collectedAttachments.findIndex((a) => a.type === 'cart');
            if (existingIdx >= 0) collectedAttachments.splice(existingIdx, 1);
          }
          collectedAttachments.push(att);
          if (att.type === 'order') {
            void refreshCommerceData();
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId
                ? { ...m, attachments: [...collectedAttachments] }
                : m,
            ),
          );
        },
        onCartUpdated: (freshCart) => {
          setCart(freshCart);
        },
        onToken: (chunk) => {
          streamedText += chunk;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === tempAssistantId ? { ...m, content: streamedText } : m,
            ),
          );
        },
        onDone: ({ message, cart: freshCart }) => {
          setCart(freshCart);
          setMessages((prev) =>
            prev.map((m) => (m.id === tempAssistantId ? message : m)),
          );
          void fetchOrders().then(setOrders).catch(() => {});
        },
        onError: (errMsg) => {
          setChatError(errMsg);
          setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
        },
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Streaming connection failed.');
      setMessages((prev) => prev.filter((m) => m.id !== tempAssistantId));
    } finally {
      setStreaming(false);
      setActiveToolCall(null);
    }
  };

  const handleAddToCart = async (item: MenuItem, replaceCart = false) => {
    setCartBusy(true);
    try {
      const updated = await addToCart({
        menuItemId: item.id,
        quantity: 1,
        replaceCart,
      });
      setCart(updated);
      setConflictItem(null);
      showToast('success', `Added ${item.name} to cart.`);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'RESTAURANT_CONFLICT') {
        setConflictItem(item);
        return;
      }
      showToast('error', err instanceof Error ? err.message : 'Unable to add item.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleUpdateCartQty = async (menuItemId: string, quantity: number) => {
    setCartBusy(true);
    try {
      const updated = await updateCartQty(menuItemId, quantity);
      setCart(updated);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to update cart.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleRemoveCartItem = async (menuItemId: string) => {
    setCartBusy(true);
    try {
      const updated = await removeFromCart(menuItemId);
      setCart(updated);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to remove item.');
    } finally {
      setCartBusy(false);
    }
  };

  const handleClearCart = async () => {
    setCartBusy(true);
    try {
      const updated = await clearCartApi();
      setCart(updated);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Unable to clear cart.');
    } finally {
      setCartBusy(false);
    }
  };

  const handlePlaceOrder = async (payload: {
    deliveryAddress: string;
    contactPhone: string;
    paymentMethod: string;
    notes: string;
  }) => {
    const order = await placeOrder(payload);
    setCart(EMPTY_CART);
    setOrders((prev) => [order, ...prev]);
    setSelectedOrderId(order.id);
    setMobileCartOpen(false);
    setActiveView('orders');
    showToast('success', `Order ${order.id} placed successfully.`);
  };

  const handleAdvanceOrder = async (orderId: string) => {
    const updated = await advanceOrder(orderId);
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    showToast('success', `Order ${updated.id} moved to ${updated.statusLabel}.`);
  };

  const handleCancelOrder = async (orderId: string) => {
    const updated = await cancelOrderApi(orderId);
    setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
    showToast('success', `Order ${updated.id} cancelled.`);
  };

  const handleViewRestaurantMenu = (restaurant: Restaurant) => {
    setBrowseRestaurant(restaurant);
    setActiveView('browse');
  };

  const handleLogin = async (payload: { email: string; password: string }) => {
    const result = await loginAccount(payload);
    setUser(result.user);
    await hydrateUserWorkspace();
    showToast('success', `Signed in as ${result.user.name}.`);
  };

  const handleRegister = async (payload: { email: string; name: string; password: string }) => {
    const result = await registerAccount(payload);
    setUser(result.user);
    await hydrateUserWorkspace();
    showToast('success', `Welcome, ${result.user.name}.`);
  };

  return (
    <div className="h-screen w-full flex flex-col overflow-hidden bg-white text-slate-900">
      <div className="h-[3px] w-full header-rainbow-bar shrink-0" aria-hidden="true" />
      <div className="flex-1 flex min-h-0 overflow-hidden">
      {/* Left Sidebar */}
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        sessions={sessions}
        activeSessionId={activeSessionId}
        onSelectSession={(id) => void handleSelectSession(id)}
        onNewChat={() => void handleNewChat()}
        onDeleteSession={(id) => void handleDeleteSession(id)}
        orderCount={orders.length}
        user={user}
        onOpenAuth={() => setAuthModalOpen(true)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Clean compact top bar */}
        <header className="h-14 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-slate-200 bg-white shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-lg lg:hidden cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h2 className="font-display text-[15px] font-bold text-slate-900 truncate whitespace-nowrap">
              {VIEW_TITLES[activeView]}
            </h2>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setMobileCartOpen(true)}
              aria-label={`Open cart with ${cart.itemCount} items`}
              className="xl:hidden inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ShoppingBag className="w-3.5 h-3.5" />
              <span className="tabular-nums">Cart ({cart.itemCount})</span>
            </button>
          </div>
        </header>

        {/* Active workspace */}
        <main key={activeView} className="flex-1 min-h-0 overflow-hidden animate-enter">
          {bootError ? (
            <div className="h-full flex items-center justify-center p-6">
              <div className="max-w-md p-6 border border-rose-200 bg-rose-50 rounded-xl text-sm text-rose-800 space-y-2">
                <p className="font-semibold">Connection error</p>
                <p>{bootError}</p>
              </div>
            </div>
          ) : activeView === 'chat' ? (
            <ChatView
              messages={messages}
              activeToolCall={activeToolCall}
              streaming={streaming}
              error={chatError}
              onDismissError={() => setChatError(null)}
              onSendMessage={(msg) => void handleSendMessage(msg)}
              cart={cart}
              onAddToCart={(item) => void handleAddToCart(item)}
              onUpdateCartQty={(item, qty) => void handleUpdateCartQty(item.id, qty)}
              onViewRestaurantMenu={handleViewRestaurantMenu}
              onOpenOrder={(order) => {
                setSelectedOrderId(order.id);
                setActiveView('orders');
              }}
              cartBusy={cartBusy}
            />
          ) : activeView === 'browse' ? (
            <BrowseView
              cart={cart}
              initialRestaurant={browseRestaurant}
              onClearInitialRestaurant={() => setBrowseRestaurant(null)}
              onAddToCart={(item) => void handleAddToCart(item)}
              onUpdateCartQty={(item, qty) => void handleUpdateCartQty(item.id, qty)}
              cartBusy={cartBusy}
            />
          ) : activeView === 'orders' ? (
            <OrdersView
              orders={orders}
              selectedOrderId={selectedOrderId}
              onSelectOrder={setSelectedOrderId}
              onAdvanceOrder={handleAdvanceOrder}
              onCancelOrder={handleCancelOrder}
              onGoToBrowse={() => setActiveView('browse')}
            />
          ) : (
            <McpExplorerView onOrderOrCartMutated={() => void refreshCommerceData()} />
          )}
        </main>
      </div>

      {/* Live Right Cart Panel */}
      <CartPanel
        cart={cart}
        onUpdateQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onClearCart={handleClearCart}
        onPlaceOrder={handlePlaceOrder}
        busy={cartBusy}
        mobileOpen={mobileCartOpen}
        onCloseMobile={() => setMobileCartOpen(false)}
      />

      {/* Restaurant Conflict Confirmation Dialog */}
      {conflictItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="conflict-title"
        >
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-2xl shadow-xl p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-orange-600 shrink-0 mt-0.5" />
              <div>
                <h3 id="conflict-title" className="font-display text-base font-bold text-slate-900">
                  Replace cart items?
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Your cart has items from <span className="font-semibold">{cart.restaurantName}</span>. Do you want to clear it and add <span className="font-semibold">{conflictItem.name}</span> instead?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConflictItem(null)}
                className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Keep current cart
              </button>
              <button
                type="button"
                onClick={() => void handleAddToCart(conflictItem, true)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-orange-600 hover:bg-orange-700 rounded-lg cursor-pointer"
              >
                Replace cart
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Optional Account Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onLogin={handleLogin}
        onRegister={handleRegister}
      />

      {/* Toast notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 left-1/2 z-50 flex items-center gap-2.5 px-4 py-2.5 text-xs font-semibold rounded-xl shadow-lg border animate-toast-rise ${
            toast.type === 'success'
              ? 'bg-gradient-to-r from-slate-900 via-violet-950 to-slate-900 text-white border-violet-800/60'
              : 'bg-gradient-to-r from-rose-600 to-orange-600 text-white border-rose-700'
          }`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="ml-1 opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      </div>
    </div>
  );
}
