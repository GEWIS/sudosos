// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StoryDeck } from './StoryDeck';

function renderDeck() {
  render(
    <StoryDeck
      cards={[
        { id: 'first', label: 'First', content: 'One' },
        { id: 'second', label: 'Second', content: 'Two' },
      ]}
      index={0}
      label="Deck"
      labels={{
        previous: 'Previous',
        next: 'Next',
        pause: 'Pause',
        resume: 'Resume',
        close: 'Close',
        card: (label) => label,
      }}
      onClose={() => {}}
      onIndexChange={() => {}}
    />,
  );
}

function stubReducedMotion(matches: boolean) {
  vi.stubGlobal('matchMedia', () => ({ matches, addEventListener: () => {}, removeEventListener: () => {} }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('StoryDeck and reduced motion', () => {
  it('runs the progress bar that moves the deck on', () => {
    stubReducedMotion(false);
    renderDeck();
    expect(screen.getByTestId('story-progress')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  it('never moves on by itself with reduced motion, so there is nothing to pause', () => {
    stubReducedMotion(true);
    renderDeck();
    expect(screen.queryByTestId('story-progress')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Next' })).toBeTruthy();
  });
});
