import type { Meta, StoryObj } from '@storybook/react-vite';
import type { ColumnDef } from '@tanstack/react-table';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Badge } from './Badge';
import { DataTable } from './DataTable';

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
