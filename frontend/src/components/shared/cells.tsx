import type { ReactNode } from 'react';
import { Link } from 'react-router';

/** The first column of a list: a real link, so it works with the keyboard and opens in a new tab. */
export const TitleCell = ({ to, title, detail }: { to: string; title: ReactNode; detail?: ReactNode }) => (
  <span className="block min-w-48"><Link to={to} onClick={(e) => e.stopPropagation()} className="font-medium hover:underline">{title}</Link>{detail && <span className="block text-[13px] text-muted">{detail}</span>}</span>
);
export const None = ({ children = 'None' }: { children?: ReactNode }) => <span className="text-muted">{children}</span>;
