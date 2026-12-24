import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { NoticeScreen } from './NoticeScreen';
import { PairedScreen } from './PairedScreen';
import { UnpairedScreen, type UnpairedScreenProps } from './UnpairedScreen';

const i18n = createSudososI18n({ en: { 'till-pairing': en }, nl: { 'till-pairing': nl } });

const meta: Meta = {
  title: 'POS/Till pairing',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj;

const ready: UnpairedScreenProps['pairing'] = {
  state: 'ready',
  code: 'K7M4PX',
  pairUrl: 'https://sudosos.gewis.nl/pair?session=2f1c9d0e-7a54-4a6e-9f51-0c6f5f0b1c11',
};

export const Unpaired: Story = {
  render: () => <UnpairedScreen lostPairing={false} pairing={ready} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('pairing-code')).toHaveTextContent('K7M-4PX');
    await expect(canvas.getByRole('img', { name: 'QR code to pair this till' })).toBeVisible();
    await expect(canvas.getByText('No camera? Open sudosos.gewis.nl/pair')).toBeVisible();
  },
};

export const UnpairedOnTablet: Story = {
  ...Unpaired,
  globals: { viewport: { value: 'tillTablet' } },
};

export const UnpairedLoading: Story = {
  render: () => <UnpairedScreen lostPairing={false} pairing={{ state: 'loading' }} />,
};

export const LostPairing: Story = {
  render: () => <UnpairedScreen lostPairing pairing={ready} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByRole('status')).toHaveTextContent(
      'This till is no longer paired.',
    );
  },
};

export const EveryStateKeepsItsPlace: Story = {
  parameters: {
    a11y: {
      config: {
        rules: [
          { id: 'landmark-no-duplicate-main', enabled: false },
          { id: 'landmark-unique', enabled: false },
        ],
      },
    },
  },
  render: () => (
    <>
      <UnpairedScreen lostPairing={false} pairing={{ state: 'loading' }} />
      <UnpairedScreen lostPairing={false} pairing={ready} />
      <UnpairedScreen lostPairing pairing={ready} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const boxesOf = (elements: HTMLElement[]) =>
      elements.map((element) => {
        const frame = element.closest('main')!.getBoundingClientRect();
        const box = element.getBoundingClientRect();
        return { x: box.x - frame.x, y: box.y - frame.y, width: box.width, height: box.height };
      });
    for (const boxes of [
      boxesOf(canvas.getAllByRole('heading', { name: 'Pair this till' })),
      boxesOf(canvas.getAllByTestId('pairing-qr')),
    ]) {
      await expect(boxes).toHaveLength(3);
      await expect(boxes[1]).toEqual(boxes[0]);
      await expect(boxes[2]).toEqual(boxes[0]);
    }
  },
};

export const Checking: Story = { render: () => <NoticeScreen state="checking" /> };
export const Offline: Story = { render: () => <NoticeScreen state="offline" /> };
export const Maintenance: Story = { render: () => <NoticeScreen state="maintenance" /> };
export const Failed: Story = { render: () => <NoticeScreen state="failed" /> };

export const PairedStaffed: Story = {
  render: () => <PairedScreen name="Borrel" ownerName="Borrelcommissie" selfService={false} />,
};

export const PairedSelfServiceLongName: Story = {
  render: () => (
    <PairedScreen
      name="Bestuurskamer en gemeenschappelijke ruimte zelfbediening"
      ownerName="Bijzondere Activiteiten en Borrelcommissie"
      selfService
    />
  ),
};
