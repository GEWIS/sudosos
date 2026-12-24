import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fn, userEvent, within } from 'storybook/test';
import { AuditLogContent, type AuditLogContentProps } from '../components/AuditLogContent';
import { actorLink, objectLink } from '../hooks/entry.pure';
import { EMPTY_SEARCH, parseAuditLogSearch } from '../hooks/search.pure';
import { PRICE_CHANGE, RoutedStory, SAMPLE_ENTRIES } from '../story-kit';

const meta: Meta<typeof AuditLogContent> = {
  title: 'Backoffice/AuditLog',
  component: AuditLogContent,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <RoutedStory>
        <div className="flex min-h-[50rem] flex-col p-6">
          <Story />
        </div>
      </RoutedStory>
    ),
  ],
  args: {
    state: 'loaded',
    entries: SAMPLE_ENTRIES,
    totalCount: 64,
    search: EMPTY_SEARCH,
    canReadPeople: true,
    trail: [{ label: 'Audit log', to: '/audit-log' }],
    linkToActor: (entry) => actorLink(entry, () => true),
    linkToObject: (entry) => objectLink(entry, () => true),
    onToggle: fn(),
    onShowObject: fn(),
    onShowPerson: fn(),
    onFilter: fn(),
    onPickPerson: fn(),
    onClear: fn(),
    onRetry: fn(),
    onPageChange: fn(),
    onPageSizeChange: fn(),
  },
};

export default meta;
type Story = StoryObj<typeof AuditLogContent>;

export const Loaded: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const [link] = await canvas.findAllByRole('link', { name: 'Piet Pietersen' });
    await expect(link).toBeVisible();
    await expect(canvas.queryByRole('link', { name: 'Point of Sale' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Updated product' }));
    await expect(args.onToggle).toHaveBeenCalledWith(PRICE_CHANGE.id);
  },
};

export const OpenEntries: Story = {
  args: { search: { ...EMPTY_SEARCH, open: SAMPLE_ENTRIES.map((entry) => entry.id) } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No details recorded')).toBeVisible();
    await expect(canvasElement).toHaveTextContent('€1.00 → €1.20');
  },
};

export const Filtered: Story = {
  args: {
    entries: [PRICE_CHANGE],
    totalCount: 1,
    personName: 'Piet Pietersen',
    search: parseAuditLogSearch({
      since: '2025-03-01',
      until: '2025-03-31',
      by: 'people',
      actor: '8',
      kind: 'Product',
      action: 'product.update',
      id: '12',
    }),
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('combobox', { name: 'Person' })).toHaveValue('Piet Pietersen');
    await expect(canvas.getByRole('textbox', { name: 'Number' })).toHaveValue('12');
  },
};

export const PersonWithoutUserAccess: Story = {
  args: {
    canReadPeople: false,
    personName: 'Account 8',
    linkToActor: () => undefined,
    search: { ...EMPTY_SEARCH, actor: 8 },
  },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Clear person' }));
    await expect(args.onFilter).toHaveBeenCalledWith({ actor: undefined });
  },
};

export const Empty: Story = {
  args: { entries: [], totalCount: 0 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Nothing in the audit log yet')).toBeVisible();
  },
};

export const NoMatches: Story = {
  args: { entries: [], totalCount: 0, search: { ...EMPTY_SEARCH, by: 'automatic' } },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No entries match these filters')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Clear filters' }));
    await expect(args.onClear).toHaveBeenCalled();
  },
};

export const Failed: Story = {
  args: { state: 'error', entries: [], totalCount: 0 },
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Try again' }));
    await expect(args.onRetry).toHaveBeenCalled();
  },
};

export const RefreshFailed: Story = {
  args: { refreshFailed: true },
};

export const NoAccess: Story = {
  args: { state: 'noAccess', entries: [], totalCount: 0 },
};

function Swap(props: AuditLogContentProps) {
  const [loaded, setLoaded] = useState(false);
  return (
    <div className="flex flex-col lg:min-h-0 lg:flex-1">
      <button className="sr-only" onClick={() => setLoaded(true)} type="button">
        Finish loading
      </button>
      <AuditLogContent {...props} state={loaded ? 'loaded' : 'loading'} />
    </div>
  );
}

export const Loading: Story = {
  render: (args) => <Swap {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const finish = await canvas.findByRole('button', { name: 'Finish loading' });
    const boxes = () =>
      [
        canvas.getByTestId('audit-log-card'),
        canvas.getByTestId('audit-log-pagination'),
        canvas.getAllByTestId('audit-log-row')[1]!,
        ...canvas.getAllByRole('columnheader'),
      ].map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect();
        return { x, y, width, height };
      });
    const before = boxes();
    await userEvent.click(finish);
    await canvas.findAllByRole('link', { name: 'Piet Pietersen' });
    await expect(boxes()).toEqual(before);
  },
};
