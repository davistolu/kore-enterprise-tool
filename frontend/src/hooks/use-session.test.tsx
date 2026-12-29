import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SESSION_KEY, useCanFor } from './use-session';

const person = (user: string, branch: string, department: string) => ({ user: { id: user }, branch: { id: branch }, department: { id: department } });

function ask(scope: string | undefined, who: ReturnType<typeof person>) {
  const client = new QueryClient();
  client.setQueryData(SESSION_KEY, { id: 'me', branch: { id: 'kano' }, department: { id: 'field' }, permissions: { 'employees.view_private': scope } });
  return renderHook(() => useCanFor(who), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> }).result.current('employees.view_private');
}

it('only offers what the permission reaches on this person’s record', () => {
  const colleague = person('them', 'kano', 'field');
  expect(ask('OWN', colleague)).toBe(false);
  expect(ask('OWN', person('me', 'lagos', 'hr'))).toBe(true);
  expect(ask('DEPARTMENT', colleague)).toBe(true);
  expect(ask('DEPARTMENT', person('them', 'kano', 'hr'))).toBe(false);
  expect(ask('BRANCH', person('them', 'kano', 'hr'))).toBe(true);
  expect(ask('ALL', person('them', 'lagos', 'hr'))).toBe(true);
  expect(ask(undefined, colleague)).toBe(false);
});
