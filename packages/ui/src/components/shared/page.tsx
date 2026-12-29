import { type ReactNode, useEffect } from 'react';

/** Standard page heading. Content below uses the full width of the window. */
export function Page({ title, description, actions, meta, children }: { title: string; description?: ReactNode; actions?: ReactNode; meta?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} | ${document.documentElement.dataset.app ?? 'Korè Enterprise'}`;
  }, [title]);
  return (
    <div className="px-4 pt-5 pb-10 sm:px-6 lg:px-8">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
            {meta}
          </div>
          {description && <p className="mt-0.5 text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
