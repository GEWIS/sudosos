import { describe, expect, it } from 'vitest';
import { formatPairingCode, pairingAddress } from './pairing-code.pure';

describe('pairing code', () => {
  it('splits the code into two groups of three', () => {
    expect(formatPairingCode('K7M4PX')).toBe('K7M-4PX');
  });

  it('shows the address without the protocol and the session', () => {
    expect(pairingAddress('https://sudosos.gewis.nl/pair?session=abc')).toBe('sudosos.gewis.nl/pair');
  });
});
