import {
  Compass,
  MessageSquare,
  Plus,
  ReceiptText,
  TerminalSquare,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import type { AppView, AuthUser, ChatSession } from '../types';

interface SidebarProps {
  activeView: AppView;
  onSelectView: (view: AppView) => void;
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (sessionId: string) => void;
  onNewChat: () => void;
  onDeleteSession: (sessionId: string) => void;
  orderCount: number;
  user: AuthUser | null;
  onOpenAuth: () => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

const NAV_ITEMS: Array<{
  id: AppView;
  label: string;
  icon: typeof MessageSquare;
  activeText: string;
  activeIcon: string;
  activeBg: string;
}> = [
  {
    id: 'chat',
    label: 'Genie Chat',
    icon: MessageSquare,
    activeText: 'text-violet-950',
    activeIcon: 'text-violet-600',
    activeBg: 'bg-white border-violet-200/90 shadow-sm shadow-violet-100',
  },
  {
    id: 'browse',
    label: 'Browse Menu',
    icon: Compass,
    activeText: 'text-orange-950',
    activeIcon: 'text-orange-600',
    activeBg: 'bg-white border-orange-200/90 shadow-sm shadow-orange-100',
  },
  {
    id: 'orders',
    label: 'Orders',
    icon: ReceiptText,
    activeText: 'text-blue-950',
    activeIcon: 'text-blue-600',
    activeBg: 'bg-white border-blue-200/90 shadow-sm shadow-blue-100',
  },
  {
    id: 'mcp',
    label: 'MCP Explorer',
    icon: TerminalSquare,
    activeText: 'text-indigo-950',
    activeIcon: 'text-indigo-600',
    activeBg: 'bg-white border-indigo-200/90 shadow-sm shadow-indigo-100',
  },
];

export function Sidebar({
  activeView,
  onSelectView,
  sessions,
  activeSessionId,
  onSelectSession,
  onNewChat,
  onDeleteSession,
  orderCount,
  user,
  onOpenAuth,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const content = (
    <aside className="flex flex-col h-full w-64 sidebar-gradient-bg border-r border-slate-200/90 select-none">
      {/* Brand header */}
      <div className="h-14 px-4 flex items-center justify-between border-b border-slate-200/70 shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelectView('chat');
            onCloseMobile?.();
          }}
          className="group flex items-center gap-2.5 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-md"
        >
          <span className="w-7 h-7 rounded-lg bg-gradient-to-br from-violet-600 via-blue-600 to-orange-500 animate-gradient-pan flex items-center justify-center text-white font-display font-bold text-sm shrink-0 shadow-sm shadow-violet-200 transition-transform duration-200 group-hover:scale-105">
            T
          </span>
          <span className="font-display text-[15px] font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Twiggy <span className="brand-gradient-text">Genie</span>
          </span>
        </button>

        {mobileOpen && (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-md lg:hidden cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Primary Action */}
      <div className="p-3 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile?.();
          }}
          className="w-full h-9 px-3 flex items-center justify-center gap-2 text-sm font-semibold text-white bg-gradient-to-r from-violet-600 via-indigo-600 to-blue-600 hover:from-violet-700 hover:via-indigo-700 hover:to-blue-700 rounded-lg shadow-sm shadow-violet-200/80 transition-all duration-200 hover:-translate-y-0.5 active:translate-y-0 whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <Plus className="w-4 h-4" />
          New chat
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Primary" className="px-2.5 space-y-1 shrink-0">
        {NAV_ITEMS.map(({ id, label, icon: Icon, activeText, activeIcon, activeBg }) => {
          const active = activeView === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                onSelectView(id);
                onCloseMobile?.();
              }}
              className={`w-full h-9 px-2.5 flex items-center justify-between gap-2 text-sm rounded-lg transition-all duration-200 whitespace-nowrap cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${
                active
                  ? `${activeBg} ${activeText} font-semibold border`
                  : 'text-slate-600 font-medium hover:bg-white/70 hover:text-slate-900 border border-transparent hover:translate-x-0.5'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon
                  className={`w-4 h-4 shrink-0 transition-colors ${
                    active ? activeIcon : 'text-slate-400'
                  }`}
                />
                <span>{label}</span>
              </span>
              {id === 'orders' && orderCount > 0 && (
                <span className="font-mono text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200/80 px-1.5 rounded tabular-nums animate-pop-in">
                  {orderCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Chat History */}
      <div className="mt-5 px-4 pb-1.5 shrink-0">
        <p className="text-xs font-semibold text-slate-500">Recent chats</p>
      </div>

      <div className="flex-1 overflow-y-auto workspace-scroll px-2.5 pb-3 space-y-0.5 min-h-0">
        {sessions.length === 0 ? (
          <p className="px-2.5 py-2 text-xs text-slate-400">
            Your conversations will appear here.
          </p>
        ) : (
          sessions.map((session) => {
            const isSelected = activeView === 'chat' && activeSessionId === session.id;
            return (
              <div
                key={session.id}
                className={`group flex items-center gap-1 rounded-lg transition-colors ${
                  isSelected
                    ? 'bg-violet-50 text-violet-900'
                    : 'text-slate-600 hover:bg-slate-200/50 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(session.id);
                    onSelectView('chat');
                    onCloseMobile?.();
                  }}
                  className="flex-1 min-w-0 text-left px-2.5 py-2 text-[13px] font-medium truncate cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 rounded-lg"
                >
                  {session.title}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSession(session.id)}
                  aria-label={`Delete chat "${session.title}"`}
                  className="p-1.5 mr-1 text-slate-400 hover:text-rose-600 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity rounded cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })
        )}
      </div>

      {/* Footer: Account & Simulated data note */}
      <div className="border-t border-slate-200 p-3 space-y-2.5 shrink-0">
        <button
          type="button"
          onClick={() => {
            onOpenAuth();
            onCloseMobile?.();
          }}
          className="w-full flex items-center gap-2.5 px-2 py-2 text-left rounded-lg hover:bg-slate-200/60 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
        >
          <UserCircle2 className="w-7 h-7 text-slate-400 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-slate-900 truncate">
              {user ? user.name : 'Connecting...'}
            </p>
            <p className="text-[11px] text-slate-500 truncate">
              {user?.isGuest ? 'Guest session · Sign in' : user?.email || 'Account'}
            </p>
          </div>
        </button>

        <p className="px-2 text-[11px] leading-snug text-slate-400">
          Simulated restaurant catalog &amp; order tracking data.
        </p>
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop sidebar */}
      <div className="hidden lg:block h-full shrink-0">{content}</div>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30 backdrop-blur-[1px]"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full shadow-xl">{content}</div>
        </div>
      )}
    </>
  );
}
