import { useNavigate } from 'react-router';

/**
 * Opens a record that was just added from a form in the address bar (`?new=1`).
 * Closing that form also changes the address, which would cancel this move, so it waits until the form has closed.
 */
export function useOpenNew() {
  const navigate = useNavigate();
  return (to: string) => {
    setTimeout(() => void navigate(to));
  };
}
