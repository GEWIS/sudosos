import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColumnDef } from '@tanstack/react-table';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Badge } from './Badge';
import { DataTable, type DataTableSort } from './DataTable';

interface SampleMutation {
  id: number;
  description: string;
  amount: string;
  status: 'Paid' | 'Pending';
}

const columns: ColumnDef<SampleMutation>[] = [
  { accessorKey: 'description', header: 'Description' },
  { accessorKey: 'amount', header: 'Amount' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => (
      <Badge variant={row.original.status === 'Paid' ? 'default' : 'secondary'}>
        {row.original.status}
      </Badge>
    ),
  },
];

const meta: Meta = {
  title: 'Primitives/DataTable',
};

export default meta;
type Story = StoryObj;

const sampleRows: SampleMutation[] = [
  { id: 1, description: 'Stripe top-up', amount: '+15.00 EUR', status: 'Paid' },
  { id: 2, description: 'Borrel purchase', amount: '-2.50 EUR', status: 'Paid' },
];

export const Populated: Story = {
  render: () => <DataTable columns={columns} data={sampleRows} />,
};

export const Empty: Story = {
  render: () => <DataTable columns={columns} data={[]} emptyMessage="No transactions yet." />,
};

const onRowClick = fn();

export const ClickableRows: Story = {
  beforeEach: () => {
    onRowClick.mockClear();
  },
  render: () => (
    <DataTable
      columns={columns}
      data={sampleRows}
      isRowClickable={(row) => row.id === 1}
      onRowClick={onRowClick}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByText('Stripe top-up'));
    await expect(onRowClick).toHaveBeenCalledTimes(1);
    await expect(onRowClick).toHaveBeenCalledWith(sampleRows[0]);
    await userEvent.click(canvas.getByText('Borrel purchase'));
    await expect(onRowClick).toHaveBeenCalledTimes(1);
  },
};

function SortedTable() {
  const [sort, setSort] = useState<DataTableSort>({ id: 'description', direction: 'asc' });
  const rows = [...sampleRows].sort((a, b) => {
    const order = a.description.localeCompare(b.description);
    return sort.direction === 'asc' ? order : -order;
  });
  return (
    <DataTable
      columns={columns}
      data={rows}
      sorting={{
        columnIds: ['description'],
        current: sort,
        onSort: (id) => setSort({ id, direction: sort.direction === 'asc' ? 'desc' : 'asc' }),
      }}
    />
  );
}

export const Sortable: Story = {
  render: () => <SortedTable />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const header = canvas.getByRole('columnheader', { name: 'Description' });
    await expect(header).toHaveAttribute('aria-sort', 'ascending');
    await userEvent.tab();
    await expect(within(header).getByRole('button')).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(header).toHaveAttribute('aria-sort', 'descending');
    await expect(canvas.getAllByRole('row')[1]).toHaveTextContent('Stripe top-up');
    const amount = canvas.getByRole('columnheader', { name: 'Amount' });
    await expect(within(amount).queryByRole('button')).toBeNull();
  },
};

export const InCard: Story = {
  render: () => (
    <div className="grid gap-6">
      <div data-testid="loading">
        <DataTable columns={columns} data={[]} inCard loading onRowClick={fn()} skeletonRows={2} />
      </div>
      <div data-testid="loaded">
        <DataTable
          columns={columns}
          data={sampleRows}
          inCard
          isRowClickable={(row) => row.id === 1}
          onRowClick={fn()}
        />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const heights = (id: string) =>
      [...canvas.getByTestId(id).querySelectorAll('tr')].map(
        (row) => row.getBoundingClientRect().height,
      );
    await expect(heights('loading')).toEqual(heights('loaded'));
    const chevrons = canvas.getByTestId('loaded').querySelectorAll('tbody svg');
    await expect(chevrons).toHaveLength(1);
  },
};
