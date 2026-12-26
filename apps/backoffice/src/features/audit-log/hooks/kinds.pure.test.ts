import { describe, expect, it } from 'vitest';
import { CHANGE_OPTIONS } from './changes.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { actionsOfKinds, ALL_ACTIONS, ALL_KINDS, isAuditAction, KIND_OF_ACTION } from './kinds.pure';

type Labels = { [key: string]: string | Labels };

function labelAt(labels: Labels, path: readonly string[]): unknown {
  return path.reduce<string | Labels | undefined>(
    (at, key) => (typeof at === 'object' ? at[key] : undefined),
    labels,
  );
}

describe('kinds and actions', () => {
  it('stores some actions under another kind than their name says', () => {
    expect(KIND_OF_ACTION['organ.update_members']).toBe('User');
    expect(KIND_OF_ACTION['fine.waive']).toBe('UserFineGroup');
    expect(KIND_OF_ACTION['fine.handout']).toBe('FineHandoutEvent');
  });

  it('offers the actions of the chosen kinds, or all of them', () => {
    expect(actionsOfKinds([])).toEqual(ALL_ACTIONS);
    expect(actionsOfKinds(['VatGroup', 'Fine'])).toEqual([
      'vat_group.create',
      'vat_group.update',
      'fine.delete',
    ]);
  });

  it('recognises only recorded actions', () => {
    expect(isAuditAction('role.assign')).toBe(true);
    expect(isAuditAction('role.rename')).toBe(false);
    expect(isAuditAction('toString')).toBe(false);
  });

  it.each([
    ['English', en],
    ['Dutch', nl],
  ])('has %s words for every kind, action and known option', (_, labels) => {
    const paths = [
      ...ALL_KINDS.map((kind) => ['kinds', kind]),
      ...ALL_ACTIONS.map((action) => ['events', ...action.split('.')]),
      ...Object.entries(CHANGE_OPTIONS).flatMap(([field, options]) =>
        options.map((option) => ['changes', 'options', field, option]),
      ),
    ];
    const missing = paths.filter((path) => typeof labelAt(labels, path) !== 'string');
    expect(missing).toEqual([]);
    expect(ALL_KINDS).toHaveLength(26);
  });
});
