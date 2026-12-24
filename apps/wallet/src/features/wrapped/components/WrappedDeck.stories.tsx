import type { WrappedResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import { buildDeck, shareFacts } from '../hooks/wrapped.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { wrappedOrgan, wrappedYear, wrappedYearBefore, wrappedYearWithoutPurchases } from './wrapped-fixtures';
import { WrappedDeck } from './WrappedDeck';
import { WrappedStage } from './WrappedStage';

const i18n = createSudososI18n({ en: { wrapped: en }, nl: { wrapped: nl } });
const onClose = fn();
const share = fn(async (data?: ShareData) => void data);

interface DeckStoryProps {
  wrapped: WrappedResponse;
  firstName: string;
  playing?: boolean;
}

function DeckStory({ wrapped, firstName, playing = false }: DeckStoryProps) {
  const [index, setIndex] = useState(0);
  return (
    <WrappedStage>
      <WrappedDeck
        cards={buildDeck(wrapped, wrappedYearBefore())}
        defaultPaused={!playing}
        facts={shareFacts(wrapped, firstName)}
        index={index}
        onClose={onClose}
        onIndexChange={setIndex}
      />
    </WrappedStage>
  );
}

const served = [wrappedOrgan(7, 'BAC', 0, 12, 214), wrappedOrgan(9, 'I.V.V.', 0, 1, 18)];

const meta: Meta<typeof DeckStory> = {
  title: 'Wallet/Wrapped/Deck',
  component: DeckStory,
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'phone' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: { wrapped: wrappedYear({ organs: served }), firstName: 'Anna' },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
    onClose.mockClear();
    share.mockClear();
    Object.assign(navigator, { canShare: () => true, share });
  },
};
export default meta;
type Story = StoryObj<typeof DeckStory>;

async function readCardLabels(canvasElement: HTMLElement): Promise<string[]> {
  const canvas = within(canvasElement);
  const labels: string[] = [];
  for (;;) {
    const card = canvasElement.querySelector('section:not([inert])');
    labels.push(card?.getAttribute('aria-label')?.split(',')[0] ?? '');
    const next = canvas.getByRole('button', { name: 'Next' });
    if (next.getAttribute('aria-disabled') === 'true') {
      await waitFor(() => expect(canvasElement.querySelectorAll('section')).toHaveLength(1));
      return labels;
    }
    await userEvent.click(next);
  }
}

export const FullYear: Story = {
  name: 'Full year, plays by itself',
  args: { playing: true },
};

export const FullYearWalkthrough: Story = {
  name: 'Full year, from the first card to Share',
  play: async ({ canvasElement }) => {
    await expect(await readCardLabels(canvasElement)).toEqual([
      'Welcome',
      'Purchases',
      'Your year',
      'Rhythm',
      'Streak',
      'Favourite product',
      'Top products',
      'Total spent',
      'Where it went',
      'Biggest round',
      'Top-ups and fines',
      'Serving for BAC',
      'Serving for I.V.V.',
      'Archetype',
      'Summary',
    ]);
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText('€312.40')).toBeVisible());
    await expect(canvas.queryByText('€5.00')).toBeNull();
    const shareButton = canvas.getByRole('button', { name: 'Share' });
    await waitFor(() => expect(shareButton).toHaveAttribute('aria-disabled', 'false'));
    await userEvent.click(shareButton);
    await expect(share).toHaveBeenCalledOnce();
    const files = share.mock.calls[0]?.[0]?.files ?? [];
    await expect(files.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: 'sudosos-wrapped-2027.png', type: 'image/png' },
    ]);
  },
};

export const OnlyServed: Story = {
  name: 'Only served at the bar, bought nothing',
  args: { wrapped: wrappedYearWithoutPurchases({ organs: served }), firstName: 'Bram' },
  play: async ({ canvasElement }) => {
    await expect(await readCardLabels(canvasElement)).toEqual([
      'Welcome',
      'Serving for BAC',
      'Serving for I.V.V.',
      'Archetype',
      'Summary',
    ]);
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText('Bartender')).toBeVisible());
    await expect(canvas.queryByText(/€/)).toBeNull();
    await expect(canvas.queryByText('Purchases')).toBeNull();
  },
};

export const OnLaptop: Story = {
  name: 'Full year on a laptop',
  globals: { viewport: { value: 'desktop' } },
};
