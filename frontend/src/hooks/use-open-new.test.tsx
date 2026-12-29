import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { expect, it } from 'vitest';
import { FormDrawer } from '@kore/ui/components/forms/form-drawer';
import { useListState } from '@kore/ui/hooks/use-list-state';
import { useOpenNew } from './use-open-new';

function List() {
  const list = useListState('');
  const openNew = useOpenNew();
  const form = useForm({ defaultValues: {} });
  return <FormDrawer open={list.values.new === '1'} onClose={() => list.set({ new: null })} form={form} title="Add" saveLabel="Save" success="Saved" onSave={async () => openNew('/things/7')}><p>Fields</p></FormDrawer>;
}

it('opens the new record even though closing the form changes the address', async () => {
  const router = createMemoryRouter([{ path: '/things', element: <List /> }, { path: '/things/:id', element: <h1>The new thing</h1> }], { initialEntries: ['/things?new=1'] });
  render(<RouterProvider router={router} />);
  await userEvent.click(await screen.findByRole('button', { name: 'Save' }));
  expect(await screen.findByText('The new thing')).toBeInTheDocument();
  expect(router.state.location.pathname).toBe('/things/7');
});
