import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Money } from './Money';

describe('<Money /> tone normalization', () => {
  it('renders normalized 0,00 in neutral tone for fractional and non-finite inputs', () => {
    render(
      <>
        <Money cents={-0.5} data-testid="hero-neg-frac" variant="hero" />
        <Money cents={Number.NEGATIVE_INFINITY} data-testid="hero-neg-inf" variant="hero" />
        <Money cents={0.5} data-testid="delta-pos-frac" variant="delta" />
        <Money cents={-0.5} data-testid="delta-neg-frac" variant="delta" />
      </>,
    );

    expect(screen.getByTestId('hero-neg-frac').className).toContain('text-foreground');
    expect(screen.getByTestId('hero-neg-frac').className).not.toContain('text-destructive');
    expect(screen.getByTestId('hero-neg-inf').className).toContain('text-foreground');
    expect(screen.getByTestId('hero-neg-inf').className).not.toContain('text-destructive');
    expect(screen.getByTestId('delta-pos-frac').className).toContain('text-muted-foreground');
    expect(screen.getByTestId('delta-pos-frac').className).not.toContain('text-success');
    expect(screen.getByTestId('delta-neg-frac').className).toContain('text-muted-foreground');
  });
});
