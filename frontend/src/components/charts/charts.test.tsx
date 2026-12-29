import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { Chart, steps } from './charts';

it('counts in steps people use', () => {
  expect(steps(29)).toEqual([0, 10, 20, 30]);
  expect(steps(2_440_000)).toEqual([0, 1_000_000, 2_000_000, 3_000_000]);
  expect(steps(3)).toEqual([0, 1, 2, 3]);
  expect(steps(0)).toEqual([0]);
});

it('writes every amount beside its bar, so nothing needs hovering', () => {
  render(<Chart title="By category" kind="bars" unit="number" series={['Expenses']} points={[{ name: 'Fuel', values: [12] }, { name: 'Office supplies', values: [3] }]} />);
  expect(screen.getByText('Office supplies')).toBeInTheDocument();
  expect(screen.getByText('12')).toBeInTheDocument();
});

it('names each series when there is more than one, and says so when there is nothing', () => {
  const { rerender } = render(<Chart title="Doors" kind="bars" unit="number" series={['Let in', 'Refused']} points={[{ name: 'Gate', values: [4, 1] }]} />);
  expect(screen.getByText('Refused')).toBeInTheDocument();
  rerender(<Chart title="Doors" kind="bars" unit="number" series={['Let in', 'Refused']} points={[]} />);
  expect(screen.getByText('Nothing to show for this time.')).toBeInTheDocument();
});
