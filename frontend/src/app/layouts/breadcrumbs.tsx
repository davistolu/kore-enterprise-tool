import { Fragment } from 'react';
import { Link, useLocation } from 'react-router';
import { ChevronRight } from 'lucide-react';
import { currentItem } from '@/lib/navigation';

const EXTRA: Record<string, string> = { '/account': 'My account', '/notifications': 'Notifications', '/help': 'Help' };
/** Pages inside a section that aren't a single record. */
const INSIDE: Record<string, string> = { '/approvals/rules': 'Who approves what', '/tasks/checklists': 'Checklists', '/assets/categories': 'Categories', '/stock/items': 'Items', '/stock/stores': 'Stores', '/people/new': 'New' };

/** Group, section, and "Details" for a single record. The page heading names the record itself. */
export function Breadcrumbs() {
  const path = useLocation().pathname;
  const crumbs: { label: string; to?: string }[] = [];
  if (EXTRA[path]) crumbs.push({ label: EXTRA[path] });
  else {
    const found = currentItem(path);
    if (!found) return <div />;
    if (found.group) crumbs.push({ label: found.group });
    const inside = path !== found.to;
    crumbs.push({ label: found.label, to: inside ? found.to : undefined });
    if (inside) crumbs.push({ label: INSIDE[path] ?? 'Details' });
  }
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted max-md:hidden">
      {crumbs.map((c, i) => (
        <Fragment key={c.label}>
          {i > 0 && <ChevronRight className="size-3.5 shrink-0" />}
          {c.to ? <Link to={c.to} className="truncate hover:text-ink">{c.label}</Link> : <span aria-current={i === crumbs.length - 1 ? 'page' : undefined} className={i === crumbs.length - 1 ? 'truncate text-ink' : 'truncate'}>{c.label}</span>}
        </Fragment>
      ))}
    </nav>
  );
}
