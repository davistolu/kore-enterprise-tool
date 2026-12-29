import { useRouteError } from 'react-router';
import { ErrorState } from '@kore/ui/components/feedback/states';
import { Button } from '@kore/ui/components/ui/button';

/** Catches a crash in one page and keeps the rest of the app usable. */
export function PageError() {
  const error = useRouteError();
  // A page file that no longer exists after an update. Reloading fetches the new version.
  const stale = error instanceof Error && /dynamically imported module|Importing a module script failed/i.test(error.message);
  if (stale) {
    return (
      <div className="grid place-items-center px-6 py-20 text-center">
        <p className="text-[15px] font-medium">Korè Enterprise was updated</p>
        <p className="mt-1 mb-4 text-muted">Reload to get the latest version.</p>
        <Button variant="primary" onClick={() => location.reload()}>Reload</Button>
      </div>
    );
  }
  return <ErrorState error={error} onRetry={() => location.reload()} />;
}
