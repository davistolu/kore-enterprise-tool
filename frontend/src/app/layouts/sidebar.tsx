import { useEffect, useRef } from 'react';
import { Link, useLocation } from 'react-router';
import { PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import { Tip } from '@kore/ui/components/ui/controls';
import { useCan } from '@/hooks/use-session';
import { cn } from '@kore/ui/lib/cn';
import { currentItem, NAVIGATION, type NavItem } from '@/lib/navigation';
import { useUiStore } from '@kore/ui/stores/ui-store';

function Item({ item, collapsed, onNavigate }: { item: NavItem; collapsed: boolean; onNavigate?: () => void }) {
  const isActive = currentItem(useLocation().pathname)?.to === item.to;
  const ref = useRef<HTMLAnchorElement>(null);
  // The menu is longer than most screens, so bring the current page's item into view.
  useEffect(() => {
    if (isActive) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [isActive]);
  const link = (
    <Link
      ref={ref} to={item.to} aria-current={isActive ? 'page' : undefined} onClick={onNavigate} aria-label={collapsed ? item.label : undefined}
      className={cn('group relative flex h-9 items-center gap-3 rounded-md px-3 text-sm transition-colors', isActive ? 'bg-surface font-medium text-brand' : 'text-ink-soft hover:bg-ink/4 hover:text-ink', collapsed && 'justify-center px-0')}
    >
          {isActive && <span aria-hidden className="accent-mark absolute top-1/2 -left-2 h-4 w-2 -translate-y-1/2" />}
          <item.icon className="size-[18px] shrink-0" strokeWidth={isActive ? 2 : 1.75} />
          {!collapsed && <span className="truncate">{item.label}</span>}
    </Link>
  );
  return <li>{collapsed ? <Tip label={item.label} side="right">{link}</Tip> : link}</li>;
}

/** `drawer` is the version that opens over the page on small screens. */
export function Sidebar({ drawer, onNavigate }: { drawer?: boolean; onNavigate?: () => void }) {
  const can = useCan();
  const stored = useUiStore((s) => s.sidebarCollapsed);
  const toggle = useUiStore((s) => s.toggleSidebar);
  const collapsed = stored && !drawer;
  const groups = NAVIGATION.map((g) => ({ ...g, items: g.items.filter((i) => !i.permission || can(i.permission)) })).filter((g) => g.items.length);
  return (
    <aside className={cn('flex h-full flex-col bg-rail', drawer ? 'w-full' : 'border-r border-line transition-[width]', !drawer && (collapsed ? 'w-16' : 'w-60'))}>
      <div className={cn('flex h-14 shrink-0 items-center gap-2.5', collapsed ? 'justify-center' : 'px-5')}>
        {collapsed ? <span aria-hidden className="accent-mark h-6 w-6" /> : (
          <>
            <img src="/kore-logo.png" alt="Korè" className="h-6 w-auto" />
            <span className="mt-1.5 text-[13px] text-muted">Enterprise</span>
          </>
        )}
      </div>
      <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {groups.map((g) => (
          <div key={g.label} className="mt-4 first:mt-2">
            {g.label && (collapsed ? <hr className="mx-2 mb-2 border-line-strong" /> : <h2 className="mb-1 px-3 text-xs text-muted">{g.label}</h2>)}
            <ul className="space-y-0.5">{g.items.map((i) => <Item key={i.to} item={i} collapsed={collapsed} onNavigate={onNavigate} />)}</ul>
          </div>
        ))}
      </nav>
      {!drawer && (
        <button type="button" onClick={toggle} aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} className={cn('flex h-11 shrink-0 items-center gap-3 border-t border-line text-[13px] text-muted hover:text-ink', collapsed ? 'justify-center' : 'px-6')}>
          {collapsed ? <PanelLeftOpen className="size-[18px]" /> : <><PanelLeftClose className="size-[18px]" /> Collapse</>}
        </button>
      )}
    </aside>
  );
}
