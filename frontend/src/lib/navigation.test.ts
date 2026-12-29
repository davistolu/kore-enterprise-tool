import { expect, it } from 'vitest';
import { currentItem } from './navigation';

it('finds the menu item a page belongs to', () => {
  expect(currentItem('/')?.label).toBe('Home');
  expect(currentItem('/spending')?.label).toBe('Expenses');
  expect(currentItem('/spending/01a2bf0d')?.label).toBe('Expenses');
  expect(currentItem('/spending/budgets')?.label).toBe('Budgets');
  expect(currentItem('/recruitment/applicants/01a2bf0d')?.label).toBe('Applicants');
  expect(currentItem('/nothing-here')).toBeUndefined();
});
