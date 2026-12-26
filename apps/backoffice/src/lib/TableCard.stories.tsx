import { createSudososI18n } from '@sudosos/i18n';
import { Badge, Button, type ColumnDef } from '@sudosos/ui';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import { ClearFiltersButton } from './ClearFiltersButton';
import { TableCard, type TableCardProps } from './TableCard';

interface Row {
  id: number;
  name: string;
  status: string;
}

const columns: ColumnDef<Row>[] = [
  { accessorKey: 'name', header: 'Name' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ row }) => <Badge variant="success">{row.original.status}</Badge>,
  },
  {
    id: 'actions',
    header: () => <span className="sr-only">Actions</span>,
    cell: () => (
      <Button size="sm" variant="outline">
        Edit
      </Button>
    ),
  },
];

const rows = Array.from({ length: 3 }, (_, index) => ({
  id: index + 1,
  name: `Record ${index + 1}`,
  status: 'Active',
}));

const args: TableCardProps<Row> = {
  state: 'loaded',
  columns,
  rows,
  tallRows: true,
  skeletonRows: 3,
  columnClassNames: { actions: 'text-right' },
  empty: { title: 'No records yet' },
  errorMessage: 'The records could not be loaded.',
  onRetry: fn(),
  onRowClick: fn(),
  pagination: {
    page: 1,
    pageSize: 20,
    totalCount: 45,
    onPageChange: fn(),
    onPageSizeChange: fn(),
  },
  'data-testid': 'records',
};

const i18n = createSudososI18n();

const meta: Meta<typeof TableCard<Row>> = {
  title: 'Backoffice/TableCard',
  component: TableCard<Row>,
  args,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Page 1 of 3 (45 total)')).toBeVisible();
  },
};

export const Loading: Story = { args: { state: 'loading', rows: [] } };

export const SameSizeWhileLoading: Story = {
  render: (props) => (
    <div className="grid gap-6">
      <TableCard {...props} data-testid="loaded" pagination={undefined} />
      <TableCard {...props} data-testid="skeleton" pagination={undefined} rows={[]} state="loading" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const size = (id: string) => {
      const card = canvas.getByTestId(id);
      return [card, ...card.querySelectorAll('tr')].map(
        (element) => element.getBoundingClientRect().height,
      );
    };
    await expect(size('skeleton')).toEqual(size('loaded'));
  },
};

export const Refreshing: Story = {
  args: { refreshing: true },
  parameters: { a11y: { config: { rules: [{ id: 'color-contrast', enabled: false }] } } },
};

export const Empty: Story = { args: { rows: [] } };

export const NoMatches: Story = {
  args: {
    rows: [],
    empty: {
      title: 'No records match these filters',
      action: <ClearFiltersButton>Clear filters</ClearFiltersButton>,
    },
  },
};

export const Failed: Story = { args: { state: 'error', rows: [] } };
