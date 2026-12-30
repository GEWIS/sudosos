import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getAllApiKeysOptions,
  getAllApiKeysQueryKey,
  getApiKeyScopesOptions,
} from '../generated/@tanstack/react-query.gen';
import { createApiKey, revokeApiKey, rollApiKey, updateApiKey } from '../generated/sdk.gen';
import type {
  ApiKeyResponse,
  ApiKeyScopeResponse,
  ApiKeyWithSecretResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

const AUDIT_LOG_PREFIX = [{ _id: 'getAllAuditLogEntries' }] as const;

export type ApiKeyErrorKind =
  | 'duplicate-name'
  | 'escalation'
  | 'changed'
  | 'expired'
  | 'not-found'
  | 'failed';

export interface CreateApiKeyVariables {
  name: string;
  expiresOn: string | null;
  scopes: readonly ApiKeyScopeResponse[];
}

export type ApiKeyChanges = Partial<CreateApiKeyVariables>;

export interface UpdateApiKeyVariables {
  apiKey: Pick<ApiKeyResponse, 'id' | 'revision'>;
  changes: ApiKeyChanges;
}

export interface RollApiKeyVariables {
  id: number;
  revision: number;
  expiresOn: string | null;
}

export interface RevokeApiKeyVariables {
  id: number;
}

export function apiKeyErrorKind(error: unknown): ApiKeyErrorKind {
  if (!(error instanceof ApiError)) return 'failed';
  const { details } = error;
  const code =
    typeof details === 'object' && details !== null && 'code' in details ? details.code : undefined;
  switch (code) {
    case 'DUPLICATE_API_KEY_NAME':
      return 'duplicate-name';
    case 'SCOPE_ESCALATION':
      return 'escalation';
    case 'API_KEY_CHANGED':
      return 'changed';
    case 'API_KEY_EXPIRED':
      return 'expired';
    case 'API_KEY_NOT_FOUND':
      return 'not-found';
    default:
      return 'failed';
  }
}

function scopeId({ entity, action, attributes }: ApiKeyScopeResponse): string {
  return JSON.stringify([entity, action, [...attributes].sort()]);
}

export function hasSameScopes(
  a: readonly ApiKeyScopeResponse[],
  b: readonly ApiKeyScopeResponse[],
): boolean {
  const wanted = new Set(a.map(scopeId));
  return a.length === b.length && b.every((scope) => wanted.has(scopeId(scope)));
}

function matchesChanges(apiKey: ApiKeyResponse, changes: ApiKeyChanges): boolean {
  return (
    (changes.name === undefined || changes.name === apiKey.name) &&
    (changes.expiresOn === undefined || changes.expiresOn === apiKey.expiresOn) &&
    (changes.scopes === undefined || hasSameScopes(changes.scopes, apiKey.scopes))
  );
}

export const apiKeysKey = () => getAllApiKeysQueryKey();

export function apiKeysOptions() {
  return { ...getAllApiKeysOptions(), staleTime: 0, networkMode: 'always' as const };
}

export function apiKeyScopesOptions() {
  return { ...getApiKeyScopesOptions(), staleTime: 0 };
}

export function useApiKeys(options: { enabled: boolean }) {
  return useQuery({ ...apiKeysOptions(), enabled: options.enabled });
}

export function useApiKeyScopes(options: { enabled: boolean }) {
  return useQuery({ ...apiKeyScopesOptions(), enabled: options.enabled });
}

function toScopes(scopes: readonly ApiKeyScopeResponse[]): ApiKeyScopeResponse[] {
  return scopes.map(({ entity, action, attributes }) => ({
    entity,
    action,
    attributes: [...attributes],
  }));
}

const sharedOptions = (client: QueryClient) => ({
  retry: false,
  networkMode: 'always' as const,
  onSettled: (_data: unknown, error: unknown) => {
    const reload = Promise.all([
      client.invalidateQueries({ queryKey: apiKeysKey() }),
      client.invalidateQueries({ queryKey: AUDIT_LOG_PREFIX }),
    ]);
    return error ? reload : undefined;
  },
});

export const createApiKeyOptions = (client: QueryClient) => ({
  ...sharedOptions(client),
  gcTime: 0,
  mutationFn: async ({
    name,
    expiresOn,
    scopes,
  }: CreateApiKeyVariables): Promise<ApiKeyWithSecretResponse> => {
    const { data } = await createApiKey({
      body: { name, expiresOn, scopes: toScopes(scopes) },
      throwOnError: true,
    });
    return data;
  },
});

async function findSavedKey(
  client: QueryClient,
  { apiKey, changes }: UpdateApiKeyVariables,
): Promise<ApiKeyResponse | undefined> {
  const apiKeys = await client
    .fetchQuery({ ...apiKeysOptions(), retry: false })
    .catch(() => undefined);
  const current = apiKeys?.find(({ id }) => id === apiKey.id);
  return current && current.revision !== apiKey.revision && matchesChanges(current, changes)
    ? current
    : undefined;
}

export const updateApiKeyOptions = (client: QueryClient) => ({
  ...sharedOptions(client),
  mutationFn: async (variables: UpdateApiKeyVariables): Promise<ApiKeyResponse> => {
    const { apiKey, changes } = variables;
    try {
      const { data } = await updateApiKey({
        path: { id: apiKey.id },
        body: {
          ...changes,
          scopes: changes.scopes && toScopes(changes.scopes),
          revision: apiKey.revision,
        },
        throwOnError: true,
      });
      return data;
    } catch (error) {
      const mayBeSaved = ['failed', 'changed'].includes(apiKeyErrorKind(error));
      const saved = mayBeSaved ? await findSavedKey(client, variables) : undefined;
      if (saved) return saved;
      throw error;
    }
  },
});

export const rollApiKeyOptions = (client: QueryClient) => ({
  ...sharedOptions(client),
  gcTime: 0,
  mutationFn: async ({
    id,
    revision,
    expiresOn,
  }: RollApiKeyVariables): Promise<ApiKeyWithSecretResponse> => {
    const { data } = await rollApiKey({
      path: { id },
      body: { revision, expiresOn },
      throwOnError: true,
    });
    return data;
  },
});

export const revokeApiKeyOptions = (client: QueryClient) => ({
  ...sharedOptions(client),
  mutationFn: async ({ id }: RevokeApiKeyVariables): Promise<void> => {
    await revokeApiKey({ path: { id }, throwOnError: true });
  },
});

export function useCreateApiKey() {
  return useMutation(createApiKeyOptions(useQueryClient()));
}

export function useUpdateApiKey() {
  return useMutation(updateApiKeyOptions(useQueryClient()));
}

export function useRollApiKey() {
  return useMutation(rollApiKeyOptions(useQueryClient()));
}

export function useRevokeApiKey() {
  return useMutation(revokeApiKeyOptions(useQueryClient()));
}
