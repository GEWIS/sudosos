import type { TillPairingFailure } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import type { PairFormValues } from '../hooks/pair-form.pure';
import type { PairableTill } from '../hooks/till-groups.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { PairPage } from './PairView';

const i18n = createSudososI18n({ en: { pair: en }, nl: { pair: nl } });
const onRetry = fn();
const onSubmit = fn<(values: PairFormValues) => Promise<TillPairingFailure | null>>();

const borrel: PairableTill = {
  id: 7,
  name: 'Borrel',
  useAuthentication: false,
  owner: { id: 1, firstName: 'Borrelcommissie' },
};
const lunch: PairableTill = { ...borrel, id: 8, name: 'Lunch', useAuthentication: true };
const manyTills: PairableTill[] = [
  lunch,
  borrel,
  {
    id: 9,
    name: 'Terrace till next to the entrance of the MetaForum building',
    useAuthentication: true,
    owner: { id: 2, firstName: 'Activiteitencommissie voor Buitengewoon Lange Commissienamen' },
  },
  { id: 10, name: 'Donaudampfschifffahrtsgesellschaftskapitaensbar', useAuthentication: false, owner: { id: 3, firstName: 'GEPWNAGE' } },
];
const longListOfTills: PairableTill[] = [
  borrel,
  lunch,
  { id: 11, name: 'Bar 2', useAuthentication: false, owner: { id: 1, firstName: 'Borrelcommissie' } },
  { id: 12, name: 'Terrace', useAuthentication: false, owner: { id: 1, firstName: 'Borrelcommissie' } },
  { id: 13, name: 'GEWIS Kiosk', useAuthentication: true, owner: { id: 4, firstName: 'GEWIS' } },
  { id: 14, name: 'Fridge', useAuthentication: true, owner: { id: 4, firstName: 'GEWIS' } },
  { id: 15, name: 'Coffee corner', useAuthentication: true, owner: { id: 5, firstName: 'Koffiecommissie' } },
  { id: 16, name: 'LAN bar', useAuthentication: false, owner: { id: 3, firstName: 'GEPWNAGE' } },
];

const meta: Meta<typeof PairPage> = {
  title: 'Wallet/Pair/PairPage',
  component: PairPage,
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  parameters: { layout: 'padded' },
  globals: { viewport: { value: 'phone' } },
  args: { state: 'ready', tills: [borrel, lunch], onSubmit },
  beforeEach: async () => {
    onRetry.mockClear();
    onSubmit.mockReset();
    onSubmit.mockResolvedValue(null);
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof PairPage>;

async function typeCodeAndSubmit(canvasElement: HTMLElement, till: string) {
  const canvas = within(canvasElement);
  await userEvent.click(canvas.getByRole('radio', { name: till }));
  await userEvent.type(canvas.getByRole('textbox', { name: 'Code on the till' }), 'k7m-4px');
  await userEvent.click(canvas.getByRole('button', { name: 'Pair till' }));
}

export const Loading: Story = {
  args: { state: 'loading' },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('heading', { name: 'Pair a till', level: 1 })).toBeVisible();
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading your tills');
    await expect(canvas.getByRole('button', { name: 'Pair till' })).toBeDisabled();
  },
};

export const Failed: Story = {
  args: { state: 'failed', onRetry },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('alert')).toHaveTextContent('Could not load your tills.');
    await userEvent.click(canvas.getByRole('button', { name: 'Try again' }));
    await expect(onRetry).toHaveBeenCalledOnce();
  },
};

export const Empty: Story = {
  args: { state: 'empty' },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('You have no tills to pair')).toBeVisible();
  },
};

export const OneTill: Story = {
  name: 'One till is preselected',
  args: { state: 'ready', tills: [borrel], onSubmit },
  play: async ({ canvasElement }) => {
    const radio = within(canvasElement).getByRole('radio', { name: 'Borrel' });
    await expect(radio).toBeChecked();
    await expect(radio).toHaveAccessibleDescription('A cashier rings up');
  },
};

export const ManyOwners: Story = {
  name: 'Many owners with long names act as one choice',
  args: { state: 'ready', tills: manyTills, onSubmit },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getAllByRole('radiogroup')).toHaveLength(1);
    await expect(canvas.getAllByRole('group').map((group) => group.firstElementChild?.textContent)).toEqual([
      'Activiteitencommissie voor Buitengewoon Lange Commissienamen',
      'Borrelcommissie',
      'GEPWNAGE',
    ]);
    const radios = canvas.getAllByRole('radio');
    for (const radio of radios) {
      await expect(radio).not.toBeChecked();
      await expect(radio.closest('label')!.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    }
    await userEvent.click(radios[0]!);
    await userEvent.keyboard('{ArrowDown}');
    await expect(canvas.getByRole('radio', { name: 'Borrel' })).toBeChecked();
    await expect(radios[0]).not.toBeChecked();
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientWidth,
    );
  },
};

export const LongList: Story = {
  name: 'Long list of tills offers search and keeps selection across filtering',
  args: { state: 'ready', tills: longListOfTills, onSubmit },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const search = canvas.getByRole('searchbox', { name: 'Search tills' });
    await expect(canvas.getAllByRole('radio')).toHaveLength(longListOfTills.length);

    await userEvent.click(canvas.getByRole('radio', { name: 'Borrel' }));
    await expect(canvas.getByRole('radio', { name: 'Borrel' })).toBeChecked();

    await userEvent.type(search, 'koffie');
    await expect(canvas.getAllByRole('radio')).toHaveLength(1);
    await expect(canvas.getByRole('radio', { name: 'Coffee corner' })).toBeVisible();

    await userEvent.clear(search);
    await userEvent.type(search, 'zzz');
    await expect(canvas.getByText('No tills match "zzz".')).toBeVisible();

    await userEvent.click(canvas.getByRole('button', { name: 'Clear search' }));
    await expect(canvas.getAllByRole('radio')).toHaveLength(longListOfTills.length);
    await expect(canvas.getByRole('radio', { name: 'Borrel' })).toBeChecked();
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(
      canvasElement.ownerDocument.documentElement.clientWidth,
    );
  },
};

export const MissingInput: Story = {
  name: 'Submitting without a till or a full code',
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole('textbox', { name: 'Code on the till' }), 'K7M');
    await userEvent.click(canvas.getByRole('button', { name: 'Pair till' }));
    await expect(await canvas.findByText('Choose a till.')).toBeVisible();
    await expect(canvas.getByText('Enter the six characters shown on the till.')).toBeVisible();
    await expect(onSubmit).not.toHaveBeenCalled();
  },
};

export const Submitting: Story = {
  name: 'Submitting sends the till and the normalized code once',
  play: async ({ canvasElement }) => {
    let finish: (failure: null) => void = () => undefined;
    onSubmit.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await typeCodeAndSubmit(canvasElement, 'Lunch');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('button', { name: 'Pairing…' })).toBeDisabled();
    await expect(canvas.getByRole('textbox', { name: 'Code on the till' })).toHaveValue('k7m-4px');
    await expect(onSubmit).toHaveBeenCalledOnce();
    await expect(onSubmit).toHaveBeenCalledWith({ tillId: 8, code: 'K7M4PX' });
    finish(null);
    await expect(await canvas.findByRole('button', { name: 'Pair till' })).toBeEnabled();
  },
};

export const WrongCode: Story = {
  play: async ({ canvasElement }) => {
    onSubmit.mockResolvedValue('wrong-code');
    await typeCodeAndSubmit(canvasElement, 'Borrel');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent('That code is wrong. Check the code on the till.');
    await expect(canvas.getByRole('textbox', { name: 'Code on the till' })).toHaveValue('k7m-4px');
    await expect(canvas.getByRole('radio', { name: 'Borrel' })).toBeChecked();
  },
};

export const SessionEnded: Story = {
  play: async ({ canvasElement }) => {
    onSubmit.mockResolvedValue('session-ended');
    await typeCodeAndSubmit(canvasElement, 'Borrel');
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'This code no longer works. Use the new code on the till.',
    );
    const code = canvas.getByRole('textbox', { name: 'Code on the till' });
    await expect(code).toHaveValue('');
    await waitFor(() => expect(code).toHaveFocus());
    await expect(canvas.getByRole('radio', { name: 'Borrel' })).toBeChecked();
  },
};

export const Approved: Story = {
  args: { state: 'approved', till: { name: 'Bar', selfService: true } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Bar is approved. Check that the till shows it.');
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

export const ApprovedStaffed: Story = {
  args: { state: 'approved', till: { name: 'Borrel', selfService: false } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent(
      'Borrel is approved. Now sign in on the till to open it.',
    );
    await expect(canvas.queryByRole('textbox')).toBeNull();
  },
};

export const Dutch: Story = {
  name: 'Dutch with long names',
  args: { state: 'ready', tills: manyTills, onSubmit },
  play: async ({ canvasElement }) => {
    try {
      await i18n.changeLanguage('nl');
      const canvas = within(canvasElement);
      await expect(await canvas.findByRole('heading', { name: 'Kassa koppelen' })).toBeVisible();
      await expect(canvas.getByRole('textbox', { name: 'Code op de kassa' })).toBeVisible();
    } finally {
      await i18n.changeLanguage('en');
    }
  },
};

export const SameSize: Story = {
  name: 'Loading and loaded keep the heading and card in place',
  parameters: { a11y: { test: 'off' } },
  render: () => (
    <div className="grid gap-10">
      <div data-testid="loading">
        <PairPage state="loading" />
      </div>
      <div data-testid="loaded">
        <PairPage onSubmit={onSubmit} state="ready" tills={[borrel]} />
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const measure = (testId: string) => {
      const frame = within(canvasElement).getByTestId(testId);
      const origin = frame.getBoundingClientRect();
      const heading = within(frame).getByRole('heading', { level: 1 }).getBoundingClientRect();
      const card = frame.firstElementChild!.getBoundingClientRect();
      return {
        headingTop: heading.top - origin.top,
        headingLeft: heading.left - origin.left,
        cardWidth: card.width,
        cardHeight: card.height,
      };
    };
    await expect(measure('loading')).toEqual(measure('loaded'));
  },
};
