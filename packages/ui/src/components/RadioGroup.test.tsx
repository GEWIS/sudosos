import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RadioGroup } from './RadioGroup';

const options = [
  { value: 'never', label: 'Never' },
  { value: 'always', label: 'Always' },
] as const;

afterEach(cleanup);

describe('<RadioGroup />', () => {
  it('names the group and each answer, and marks the chosen one', () => {
    render(<RadioGroup legend="Email receipts" onValueChange={vi.fn()} options={options} value="always" />);
    expect(screen.getByRole('radiogroup', { name: 'Email receipts' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((radio) => radio.getAttribute('aria-checked'))).toEqual(['false', 'true']);
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual(['Never', 'Always']);
  });

  it('reports a pick through its label', () => {
    const onValueChange = vi.fn();
    render(<RadioGroup legend="Email receipts" onValueChange={onValueChange} options={options} value="never" />);
    act(() => screen.getByText('Always').click());
    expect(onValueChange).toHaveBeenCalledWith('always');
  });

  it('is busy and ignores picks while pending, but stays focusable', () => {
    const onValueChange = vi.fn();
    render(<RadioGroup legend="Email receipts" onValueChange={onValueChange} options={options} pending value="never" />);
    expect(screen.getByRole('radiogroup').getAttribute('aria-busy')).toBe('true');
    const always = screen.getByRole('radio', { name: 'Always' });
    expect(always.hasAttribute('disabled')).toBe(false);
    expect(always.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(always);
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('disables every answer when disabled', () => {
    render(<RadioGroup disabled labelledBy="title" onValueChange={vi.fn()} options={options} value={null} />);
    expect(screen.getAllByRole('radio').every((radio) => radio.hasAttribute('disabled'))).toBe(true);
    expect(screen.getByRole('radiogroup').getAttribute('aria-labelledby')).toBe('title');
  });

  it('points at its description', () => {
    render(
      <RadioGroup describedBy="error" legend="Email receipts" onValueChange={vi.fn()} options={options} value="never" />,
    );
    expect(screen.getByRole('radiogroup').getAttribute('aria-describedby')).toBe('error');
  });
});
