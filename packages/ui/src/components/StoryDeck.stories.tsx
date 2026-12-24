import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { expect, fireEvent, fn, userEvent, waitFor, within } from 'storybook/test';
import { StoryDeck, type StoryDeckCard, type StoryDeckProps } from './StoryDeck';

const TONES = ['tomato', 'amber', 'bottle', 'cobalt', 'pink', 'mint', 'foam', 'plum'] as const;

function toneCard(tone: (typeof TONES)[number]): StoryDeckCard {
  return {
    id: tone,
    label: `Tone ${tone}`,
    className: `wrapped-tone-${tone} bg-wrapped-surface text-wrapped-ink`,
    content: (
      <div className="flex h-full flex-col items-start gap-6 px-6">
        <p className="sudosos-story-rise font-wrapped text-7xl leading-none capitalize">{tone}</p>
        <p className="font-wrapped text-4xl text-wrapped-pop">Large figures</p>
        <p className="text-lg">Body text sits on the surface in the ink colour.</p>
        <p className="rounded-2xl bg-wrapped-pop px-4 py-3 text-wrapped-pop-ink">Text on the pop colour.</p>
        <button className="min-h-11 rounded-full border-2 border-current px-5 font-semibold" type="button">
          Action in {tone}
        </button>
      </div>
    ),
  };
}

const onClose = fn();
const onIndexChange = fn();

function ControlledDeck({ index: initialIndex, ...props }: StoryDeckProps) {
  const [index, setIndex] = useState(initialIndex);
  return (
    <div className="h-[44rem] w-full max-w-[24.375rem] overflow-hidden">
      <StoryDeck
        {...props}
        index={index}
        onIndexChange={(next) => {
          props.onIndexChange(next);
          setIndex(next);
        }}
      />
    </div>
  );
}

const meta: Meta<typeof StoryDeck> = {
  title: 'Primitives/StoryDeck',
  component: StoryDeck,
  render: (args) => <ControlledDeck {...args} />,
  args: {
    label: 'Example deck',
    cards: TONES.map(toneCard),
    index: 0,
    onIndexChange,
    onClose,
    defaultPaused: true,
    labels: {
      previous: 'Previous',
      next: 'Next',
      pause: 'Pause',
      resume: 'Resume',
      close: 'Close',
      card: (label, position, total) => `${label}, ${position} of ${total}`,
    },
  },
  beforeEach: () => {
    onClose.mockClear();
    onIndexChange.mockClear();
  },
};

export default meta;
type Story = StoryObj<typeof StoryDeck>;

export const Tones: Story = {};

export const Playing: Story = { args: { defaultPaused: false } };

export const ButtonsAndKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const previous = canvas.getByRole('button', { name: 'Previous' });
    await expect(previous).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(previous);
    await expect(onIndexChange).not.toHaveBeenCalled();

    await userEvent.click(canvas.getByRole('button', { name: 'Next' }));
    await expect(canvas.getByRole('region', { name: 'Tone amber, 2 of 8' })).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    await expect(canvas.getByRole('region', { name: 'Tone bottle, 3 of 8' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(canvas.getByRole('region', { name: 'Tone amber, 2 of 8' })).toHaveFocus();

    await userEvent.keyboard(' ');
    await expect(canvas.getByRole('button', { name: 'Pause' })).toBeVisible();
    await userEvent.keyboard(' ');
    await expect(canvas.getByRole('button', { name: 'Resume' })).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect(onClose).toHaveBeenCalledOnce();
  },
};

export const LastCard: Story = {
  args: { index: TONES.length - 1, defaultPaused: false, cardDurationMs: 50 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-disabled', 'true');
    await expect(canvas.queryByRole('button', { name: 'Pause' })).toBeNull();
    await expect(canvas.queryByTestId('story-progress')).toBeNull();
    await userEvent.keyboard('{ArrowRight}');
    await expect(onIndexChange).not.toHaveBeenCalled();
  },
};

export const SingleCard: Story = {
  args: { cards: [toneCard('cobalt')] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('button', { name: 'Next' })).toBeNull();
    await expect(canvas.queryByRole('button', { name: 'Previous' })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
    await expect(onClose).toHaveBeenCalledOnce();
  },
};

export const MovesOnByItself: Story = {
  args: { defaultPaused: false, cardDurationMs: 300, cards: [toneCard('tomato'), toneCard('amber')] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const second = await canvas.findByRole('region', { name: 'Tone amber, 2 of 2' });
    await expect(second).not.toHaveFocus();
    await expect(onIndexChange.mock.calls).toEqual([[1]]);
    await waitFor(() => expect(canvasElement.querySelectorAll('section')).toHaveLength(1));
  },
};

export const KeepsKeyboardAfterMovingOn: Story = {
  args: { cardDurationMs: 300, cards: [toneCard('tomato'), toneCard('amber'), toneCard('mint')] },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }));
    await expect(canvas.getByRole('region', { name: 'Tone amber, 2 of 3' })).toHaveFocus();
    await userEvent.keyboard(' ');
    await canvas.findByRole('region', { name: 'Tone mint, 3 of 3' });
    await expect(canvas.getByRole('group', { name: 'Example deck' })).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect(canvas.getByRole('region', { name: 'Tone amber, 2 of 3' })).toHaveFocus();
  },
};

const deckOf = (element: HTMLElement) => element.closest<HTMLElement>('[data-sudosos-story-deck]')!;

export const TapSwipeAndHold: Story = {
  args: { defaultPaused: false, cardDurationMs: 60_000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const card = (name: string) => canvas.getByRole('region', { name });
    const press = async (target: HTMLElement, from: number, to: number) => {
      const bounds = deckOf(target).getBoundingClientRect();
      const at = (ratio: number) => ({
        pointerId: 1,
        isPrimary: true,
        button: 0,
        clientX: bounds.left + bounds.width * ratio,
        clientY: bounds.top + bounds.height / 2,
      });
      deckOf(target).setPointerCapture = () => {};
      await fireEvent.pointerDown(target, at(from));
      await expect(canvas.getByTestId('story-progress')).toHaveStyle({ animationPlayState: 'paused' });
      await fireEvent.pointerUp(target, at(to));
    };
    await press(card('Tone tomato, 1 of 8'), 0.8, 0.8);
    await press(card('Tone amber, 2 of 8'), 0.8, 0.3);
    await press(card('Tone bottle, 3 of 8'), 0.1, 0.1);
    await press(card('Tone amber, 2 of 8'), 0.3, 0.8);
    await expect(card('Tone tomato, 1 of 8')).toBeVisible();
    await expect(canvas.getByTestId('story-progress')).toHaveStyle({ animationPlayState: 'running' });
  },
};

export const FastTapsDuringTheTransition: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const deck = canvas.getByRole('group', { name: 'Example deck' });
    deck.setPointerCapture = () => {};
    const { left, top, width, height } = deck.getBoundingClientRect();
    const at = { pointerId: 1, isPrimary: true, button: 0, clientX: left + width * 0.8, clientY: top + height / 2 };
    for (const name of ['Tone amber, 2 of 8', 'Tone bottle, 3 of 8', 'Tone cobalt, 4 of 8']) {
      const hit = document.elementFromPoint(at.clientX, at.clientY) ?? deck;
      await fireEvent.pointerDown(hit, at);
      await fireEvent.pointerUp(hit, at);
      await expect(canvas.getByRole('region', { name })).toBeInTheDocument();
    }
  },
};

export const UsingACardPausesIt: Story = {
  args: { defaultPaused: false, cardDurationMs: 60_000 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Action in tomato' }));
    await expect(canvas.getByRole('region', { name: 'Tone tomato, 1 of 8' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Resume' })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Next' }));
    await expect(canvas.getByRole('button', { name: 'Pause' })).toBeVisible();
  },
};
