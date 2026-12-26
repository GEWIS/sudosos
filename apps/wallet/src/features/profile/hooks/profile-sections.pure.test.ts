import type { PermissionEntry } from '@sudosos/api';
import { SUPER_ADMIN_PERMISSIONS } from '@sudosos/api/testing';
import { describe, expect, it } from 'vitest';
import {
  acceptedTerms,
  formatLongDate,
  inactiveNotice,
  profileSections,
  profileSectionsWhileLoading,
} from './profile-sections.pure';

const buyer: PermissionEntry[] = [
  { action: 'get', relation: 'own', resource: 'User', attributes: ['*'] },
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['pin', 'nfcCode'] },
];
const superAdmin = SUPER_ADMIN_PERMISSIONS;
const reader: PermissionEntry[] = [{ action: 'get', relation: 'own', resource: 'User', attributes: ['*'] }];
const localUser: PermissionEntry[] = [
  ...buyer,
  { action: 'update', relation: 'own', resource: 'Authenticator', attributes: ['password'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['email'] },
  { action: 'update', relation: 'own', resource: 'User', attributes: ['extensiveDataProcessing'] },
];
const consenter: PermissionEntry[] = [
  ...buyer,
  { action: 'update', relation: 'own', resource: 'User', attributes: ['extensiveDataProcessing'] },
];
const exporter: PermissionEntry[] = [
  ...buyer,
  { action: 'get', relation: 'own', resource: 'UserDataExport', attributes: ['*'] },
];

describe('profileSections', () => {
  it('shows a member their GEWIS number and never the SudoSOS id', () => {
    const sections = profileSections({ id: 4242, type: 'MEMBER', memberId: 7001 }, buyer);
    expect(sections.number).toBe('7001');
    expect(sections.number).not.toContain('E');
    expect(sections.number).not.toContain('4242');
    expect(sections).toMatchObject({ isMember: true, accountKind: 'member', showPassword: false, showTill: true });
  });

  it('gives a member without a member number no number at all', () => {
    expect(profileSections({ id: 4242, type: 'MEMBER' }, buyer).number).toBe('');
  });

  it.each(['LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE', 'ORGAN'])('numbers a %s account E{id}', (type) => {
    expect(profileSections({ id: 42, type, memberId: 7001 }, buyer).number).toBe('E42');
  });

  it('gives a local account a validity date and the password form', () => {
    const sections = profileSections({ id: 42, type: 'LOCAL_USER', expiryDate: '2027-03-03T00:00:00Z' }, localUser);
    expect(sections).toMatchObject({ accountKind: 'local', showValidUntil: true, showPassword: true, showTosRow: true });
    expect(profileSections({ id: 42, type: 'LOCAL_USER', expiryDate: null }, localUser).showValidUntil).toBe(false);
  });

  it('offers the password form only with the grant to change the password', () => {
    expect(profileSections({ id: 42, type: 'LOCAL_USER' }, buyer).showPassword).toBe(false);
    expect(profileSections({ id: 42, type: 'LOCAL_ADMIN' }, superAdmin).showPassword).toBe(true);
  });

  it('offers a local account the email change only with the grant to change the email', () => {
    expect(profileSections({ id: 42, type: 'LOCAL_USER' }, localUser).showEmailChange).toBe(true);
    expect(profileSections({ id: 42, type: 'LOCAL_USER' }, consenter).showEmailChange).toBe(false);
  });

  it.each(['MEMBER', 'LOCAL_ADMIN', 'INVOICE', 'ORGAN'])('keeps the email of a %s account read-only, even with every grant', (type) => {
    expect(profileSections({ id: 42, type }, superAdmin).showEmailChange).toBe(false);
  });

  it.each(['MEMBER', 'INVOICE', 'ORGAN'])('gives a %s account no Password row, even with every grant', (type) => {
    expect(profileSections({ id: 42, type }, buyer).showPassword).toBe(false);
    expect(profileSections({ id: 42, type }, superAdmin).showPassword).toBe(false);
    expect(profileSections({ id: 42, type }, localUser).showPassword).toBe(false);
  });

  it.each(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN'])('gives a %s account the consent switch with the grant', (type) => {
    expect(profileSections({ id: 42, type }, consenter).showConsent).toBe(true);
    expect(profileSections({ id: 42, type }, buyer).showConsent).toBe(false);
  });

  it.each(['INVOICE', 'ORGAN'])('gives a %s account the privacy copy only, even with every grant', (type) => {
    expect(profileSections({ id: 42, type }, superAdmin).showConsent).toBe(false);
    expect(profileSections({ id: 42, type }, superAdmin).showDataExport).toBe(false);
  });

  it.each(['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN'])('offers personal data export for a %s account only with the grant', (type) => {
    expect(profileSections({ id: 42, type }, exporter).showDataExport).toBe(true);
    expect(profileSections({ id: 42, type }, buyer).showDataExport).toBe(false);
  });

  it('gives an invoice account no Password row and no terms line', () => {
    const sections = profileSections({ id: 42, type: 'INVOICE' }, buyer);
    expect(sections).toMatchObject({ accountKind: 'invoice', showPassword: false, showTosRow: false, showTill: true });
  });

  it('gives an organ no till card or card unlink, even when its permissions would allow them', () => {
    expect(profileSections({ id: 42, type: 'ORGAN' }, superAdmin).showTill).toBe(false);
    expect(profileSections({ id: 42, type: 'ORGAN' }, superAdmin).showUnlink).toBe(false);
  });

  it('shows the till card only when the PIN may be changed', () => {
    expect(profileSections({ id: 42, type: 'LOCAL_USER' }, reader).showTill).toBe(false);
    expect(profileSections({ id: 42, type: 'LOCAL_ADMIN' }, superAdmin).showTill).toBe(true);
  });

  it('offers to unlink a card only with the grant to delete it', () => {
    const unlinker: PermissionEntry[] = [
      ...buyer,
      { action: 'delete', relation: 'own', resource: 'Authenticator', attributes: ['nfcCode'] },
    ];
    expect(profileSections({ id: 42, type: 'MEMBER' }, buyer).showUnlink).toBe(false);
    expect(profileSections({ id: 42, type: 'MEMBER' }, unlinker).showUnlink).toBe(true);
  });

  it('shows the receipts row to anyone who may read the preferences, and lets them change only with the update grant', () => {
    const readEmails = { action: 'get', relation: 'own', resource: 'UserNotificationPreference', attributes: ['*'] };
    const updateEmails = { ...readEmails, action: 'update' };
    expect(profileSections({ id: 42, type: 'ORGAN' }, [readEmails, updateEmails])).toMatchObject({
      showReceipts: true,
      receiptsEditable: true,
    });
    expect(profileSections({ id: 42, type: 'MEMBER' }, [readEmails])).toMatchObject({
      showReceipts: true,
      receiptsEditable: false,
    });
    expect(profileSections({ id: 42, type: 'MEMBER' }, buyer)).toMatchObject({ showReceipts: false, receiptsEditable: false });
  });

  it('hides the terms row when the account does not need the terms', () => {
    expect(profileSections({ id: 1, type: 'MEMBER', tosRequired: false }, buyer).showTosRow).toBe(false);
    expect(profileSections({ id: 1, type: 'MEMBER', acceptedToS: 'NOT_REQUIRED' }, buyer).showTosRow).toBe(false);
    expect(profileSections({ id: 1, type: 'MEMBER', acceptedToS: 'ACCEPTED' }, buyer).showTosRow).toBe(true);
  });

  it('shows the nickname row only for a nickname with text', () => {
    expect(profileSections({ id: 1, type: 'MEMBER', nickname: 'Annie' }, buyer).showNickname).toBe(true);
    expect(profileSections({ id: 1, type: 'MEMBER', nickname: ' ' }, buyer).showNickname).toBe(false);
  });
});

describe('profileSectionsWhileLoading', () => {
  it.each(['LOCAL_USER', 'LOCAL_ADMIN'])('keeps room for the validity row of a %s account', (type) => {
    expect(profileSectionsWhileLoading({ id: 42, type }, buyer).showValidUntil).toBe(true);
  });

  it.each(['MEMBER', 'INVOICE', 'ORGAN'])('keeps no validity row for a %s account', (type) => {
    expect(profileSectionsWhileLoading({ id: 42, type }, buyer).showValidUntil).toBe(false);
  });

  it('predicts the same cards as the loaded page', () => {
    expect(profileSectionsWhileLoading({ id: 42, type: 'MEMBER' }, [...consenter, ...exporter])).toMatchObject({
      showPassword: false,
      showConsent: true,
      showDataExport: true,
      showTill: true,
      showTosRow: true,
      showNickname: false,
    });
    expect(profileSectionsWhileLoading({ id: 42, type: 'LOCAL_USER' }, localUser)).toMatchObject({
      showPassword: true,
      showConsent: true,
      showDataExport: false,
    });
  });
});

describe('inactiveNotice', () => {
  const now = new Date('2026-12-17T12:00:00Z');

  it('stays away from active accounts', () => {
    expect(inactiveNotice({ id: 1, type: 'MEMBER', active: true }, now)).toBeNull();
  });

  it('dates a local account only when its validity has run out', () => {
    expect(inactiveNotice({ id: 1, type: 'MEMBER', active: false }, now)).toBe('member');
    expect(inactiveNotice({ id: 1, type: 'LOCAL_USER', active: false, expiryDate: '2026-12-01T00:00:00Z' }, now)).toBe('since');
    expect(inactiveNotice({ id: 1, type: 'LOCAL_USER', active: false, expiryDate: '2027-03-01T00:00:00Z' }, now)).toBe('other');
    expect(inactiveNotice({ id: 1, type: 'INVOICE', active: false, expiryDate: '2026-12-01T00:00:00Z' }, now)).toBe('other');
  });
});

describe('acceptedTerms', () => {
  it('names the newest acceptance of the current version', () => {
    expect(
      acceptedTerms({
        status: 'ACCEPTED',
        currentVersion: '1.0',
        acceptances: [
          { versionNumber: '1.0', acceptedAt: '2026-09-02T10:00:00Z' },
          { versionNumber: '0.9', acceptedAt: '2026-10-01T10:00:00Z' },
          { versionNumber: '1.0', acceptedAt: '2026-01-02T10:00:00Z' },
        ],
      }),
    ).toEqual({ versionNumber: '1.0', acceptedAt: '2026-09-02T10:00:00Z' });
  });

  it('names nothing when the terms are not required or never accepted', () => {
    expect(acceptedTerms({ status: 'NOT_REQUIRED', currentVersion: '1.0', acceptances: [] })).toBeNull();
    expect(acceptedTerms({ status: 'ACCEPTED', currentVersion: '1.0', acceptances: [] })).toBeNull();
    expect(acceptedTerms(undefined)).toBeNull();
  });
});

it('formats dates in the reader’s language on the Dutch calendar day', () => {
  expect(formatLongDate('2027-03-02T23:30:00Z', 'en')).toBe('March 3, 2027');
  expect(formatLongDate('2027-03-02T23:30:00Z', 'nl')).toBe('3 maart 2027');
});
