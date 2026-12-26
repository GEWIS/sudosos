import {
  hasSameScopes,
  type ApiKeyChanges,
  type ApiKeyErrorKind,
  type ApiKeyResponse,
  type ApiKeyScopeResponse,
} from '@sudosos/api';
import { z } from 'zod';
import { currentExpiry, DEFAULT_EXPIRY, expiryDay, expirySchema } from './expiry.pure';

export const API_KEY_NAME_MAX_LENGTH = 64;

export const apiKeyFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'nameRequired')
    .max(API_KEY_NAME_MAX_LENGTH, 'nameTooLong'),
  expiry: expirySchema,
  scopes: z
    .array(z.object({ entity: z.string(), action: z.string(), attributes: z.array(z.string()) }))
    .min(1, 'scopesRequired'),
});

export type ApiKeyFormValues = z.infer<typeof apiKeyFormSchema>;

export interface ApiKeyFields {
  name: string;
  expiresOn: string | null;
  scopes: ApiKeyScopeResponse[];
}

export const EMPTY_API_KEY_FORM: ApiKeyFormValues = {
  name: '',
  expiry: DEFAULT_EXPIRY,
  scopes: [],
};

export function apiKeyFormValues(apiKey: ApiKeyResponse): ApiKeyFormValues {
  return { name: apiKey.name, expiry: currentExpiry(apiKey), scopes: apiKey.scopes };
}

export function apiKeyFields({ name, expiry, scopes }: ApiKeyFormValues, today: string): ApiKeyFields {
  return { name: name.trim(), expiresOn: expiryDay(expiry, today), scopes };
}

export function apiKeyChanges(
  apiKey: Pick<ApiKeyResponse, 'name' | 'expiresOn' | 'scopes'>,
  { name, expiresOn, scopes }: ApiKeyFields,
): ApiKeyChanges {
  return {
    ...(name === apiKey.name ? {} : { name }),
    ...(expiresOn === apiKey.expiresOn ? {} : { expiresOn }),
    ...(hasSameScopes(scopes, apiKey.scopes) ? {} : { scopes }),
  };
}

export function isApiKeyNameTaken(
  apiKeys: readonly Pick<ApiKeyResponse, 'id' | 'name'>[],
  name: string,
  ownId?: number,
): boolean {
  const wanted = name.trim().toLowerCase();
  return apiKeys.some(({ id, name: taken }) => id !== ownId && taken.toLowerCase() === wanted);
}

export function saveErrorKey(kind: Exclude<ApiKeyErrorKind, 'duplicate-name'>) {
  switch (kind) {
    case 'escalation':
      return 'errors.escalation';
    case 'changed':
      return 'errors.changed';
    case 'expired':
      return 'errors.expired';
    case 'not-found':
      return 'errors.notFound';
    case 'failed':
      return 'errors.failed';
  }
}

export function rollErrorKey(kind: ApiKeyErrorKind) {
  switch (kind) {
    case 'escalation':
      return 'roll.needsScopes';
    case 'changed':
      return 'roll.changed';
    case 'not-found':
      return 'errors.notFound';
    default:
      return 'roll.unconfirmed';
  }
}

export function closesKey(kind: ApiKeyErrorKind | null): boolean {
  return kind === 'expired' || kind === 'not-found';
}
