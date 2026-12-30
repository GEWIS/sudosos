/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * @module api-keys
 */

import { createHash, randomBytes } from 'node:crypto';
import log4js, { Logger } from 'log4js';
import { EntityManager, FindManyOptions, Raw } from 'typeorm';
import JsonWebToken from '../authentication/json-web-token';
import { CreateApiKeyRequest, RollApiKeyRequest, UpdateApiKeyRequest } from '../controller/request/api-key-request';
import { ApiKeyResponse, ApiKeyScopeOptionResponse } from '../controller/response/api-key-response';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import ApiKey, { API_KEY_NAME_MAX_LENGTH, API_KEY_SECRET_PREFIX } from '../entity/api-key';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import Permission from '../entity/rbac/permission';
import Role from '../entity/rbac/role';
import User, { TermsOfServiceStatus, UserType } from '../entity/user/user';
import { ApiKeyError } from '../errors';
import { isUniqueViolation } from '../helpers/database';
import { lockUsers } from '../helpers/lock-users';
import { toDutchDay } from '../helpers/timestamps';
import { API_KEY_SCOPES, ApiKeyScope } from '../rbac/api-key-scopes';
import type RoleManager from '../rbac/role-manager';
import AuditService, { AuditActor } from './audit-service';
import RBACService, { API_KEY_ROLE_PREFIX } from './rbac-service';
import UserService from './user-service';

const SECRET_BYTES = 32;
const VISIBLE_SECRET_CHARACTERS = 6;
const LAST_USED_INTERVAL_MS = 60 * 1000;

/**
 * Who changes an API key, and what they may do themselves.
 */
export interface ApiKeyActor {
  user: User;
  roles: string[];
  roleManager: RoleManager;
}

export interface ApiKeyWithSecret {
  apiKey: ApiKey;
  /** The full key, which is not stored. */
  secret: string;
}

export type ApiKeyAuthenticationResult =
  | { status: 'ACCEPTED', token: JsonWebToken }
  | { status: 'INVALID' }
  | { status: 'EXPIRED' };

/**
 * Creates, changes and checks API keys. See {@link api-keys} for how a key works.
 */
export default class ApiKeyService extends WithManager {
  private logger: Logger = log4js.getLogger('ApiKeyService');

  public constructor(manager?: EntityManager) {
    super(manager);
    this.configureLogger(this.logger);
  }

  /**
   * @param apiKey - The key, with its account, its creator and the permissions of its role loaded.
   */
  public static asApiKeyResponse(apiKey: ApiKey): ApiKeyResponse {
    return {
      id: apiKey.id,
      createdAt: apiKey.createdAt.toISOString(),
      name: apiKey.name,
      prefix: apiKey.prefix,
      createdBy: UserService.asBaseUserResponse(apiKey.createdBy, false),
      active: apiKey.user.active,
      expiresOn: apiKey.expiresOn,
      expired: apiKey.expired,
      lastUsedAt: apiKey.lastUsedAt?.toISOString() ?? null,
      revision: apiKey.revision,
      scopes: ApiKeyService.scopesOf(apiKey),
    };
  }

  public static asApiKeyScopeOptionResponses(): ApiKeyScopeOptionResponse[] {
    return API_KEY_SCOPES.map(({ entity, action, attributes, optionalAttributes }) => ({
      entity, action, attributes: [...attributes], optionalAttributes: [...optionalAttributes],
    }));
  }

  /** The scopes of a key in the order of {@link API_KEY_SCOPES}, so two lists can be compared. */
  private static scopesOf(apiKey: ApiKey): ApiKeyScope[] {
    return API_KEY_SCOPES.flatMap(({ entity, action }) => apiKey.role.permissions
      .filter((p) => p.entity === entity && p.action === action)
      .map(({ attributes }) => ({ entity, action, attributes })));
  }

  private static hashSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  private static generateSecret(): { secret: string, stored: Pick<ApiKey, 'secretHash' | 'prefix'> } {
    const secret = API_KEY_SECRET_PREFIX + randomBytes(SECRET_BYTES).toString('base64url');
    return {
      secret,
      stored: {
        secretHash: ApiKeyService.hashSecret(secret),
        prefix: secret.slice(0, API_KEY_SECRET_PREFIX.length + VISIBLE_SECRET_CHARACTERS),
      },
    };
  }

  private static parseName(rawName: string): string {
    const name = rawName.trim();
    if (name.length === 0 || name.length > API_KEY_NAME_MAX_LENGTH) {
      throw new ApiKeyError('INVALID_API_KEY_NAME', `The name must have 1 to ${API_KEY_NAME_MAX_LENGTH} characters.`);
    }
    return name;
  }

  private static parseExpiry(expiresOn: string | null): string | null {
    if (expiresOn === null) return null;
    const date = new Date(`${expiresOn}T00:00:00Z`);
    // Comparing the parsed date refuses other notations and days that do not exist.
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== expiresOn) {
      throw new ApiKeyError('INVALID_EXPIRY', 'The expiry date must be a day like 2030-12-31.');
    }
    if (expiresOn < toDutchDay(new Date())) {
      throw new ApiKeyError('INVALID_EXPIRY', 'The expiry date cannot be in the past.');
    }
    return expiresOn;
  }

  /**
   * Checks the scopes against {@link API_KEY_SCOPES}.
   * @returns The scopes with their fields in a fixed order.
   */
  private static parseScopes(scopes: ApiKeyScope[]): ApiKeyScope[] {
    if (scopes.length === 0) throw new ApiKeyError('SCOPE_NOT_ALLOWED', 'An API key needs at least one scope.');

    const seen = new Set<string>();
    return scopes.map(({ entity, action, attributes }) => {
      const name = `${action}:${entity}`;
      const option = API_KEY_SCOPES.find((o) => o.entity === entity && o.action === action);
      if (!option) throw new ApiKeyError('SCOPE_NOT_ALLOWED', `An API key cannot have the scope ${name}.`);
      if (seen.has(name)) throw new ApiKeyError('SCOPE_NOT_ALLOWED', `The scope ${name} is given twice.`);
      seen.add(name);

      const known = [...option.attributes, ...option.optionalAttributes];
      if (!option.attributes.every((a) => attributes.includes(a)) || !attributes.every((a) => known.includes(a))) {
        throw new ApiKeyError(
          'SCOPE_NOT_ALLOWED',
          `The scope ${name} needs the attributes ${option.attributes.join(', ')}`
            + `${option.optionalAttributes.length > 0 ? `, optionally with ${option.optionalAttributes.join(', ')}` : ''}.`,
        );
      }
      return { entity, action, attributes: known.filter((a) => attributes.includes(a)) };
    });
  }

  /** The scopes, or the fields of a scope, that `next` has and `current` does not. */
  private static addedScopes(current: ApiKeyScope[], next: ApiKeyScope[]): ApiKeyScope[] {
    return next.flatMap(({ entity, action, attributes }) => {
      const held = current.find((s) => s.entity === entity && s.action === action)?.attributes ?? [];
      const added = attributes.filter((a) => !held.includes(a));
      return added.length > 0 ? [{ entity, action, attributes: added }] : [];
    });
  }

  public static getOptions(params: { id?: number, secretHash?: string } = {}): FindManyOptions<ApiKey> {
    return {
      where: params,
      relations: { user: true, createdBy: true, role: { permissions: true } },
      order: { name: 'ASC' },
    };
  }

  /**
   * Returns every key that is not revoked, also when it expired.
   */
  public async getApiKeys(): Promise<ApiKey[]> {
    return this.manager.find(ApiKey, ApiKeyService.getOptions());
  }

  /**
   * Checks the secret of a request and records that the key was used, at most once a minute.
   * @param secret - The secret as the client sent it.
   * @returns The token that stands for the key during this request. It has no expiry of its own,
   * because it is never sent to the client.
   */
  public async authenticate(secret: string): Promise<ApiKeyAuthenticationResult> {
    const apiKey = await this.manager.findOne(ApiKey, {
      where: { secretHash: ApiKeyService.hashSecret(secret) },
      relations: { user: true, role: true },
    });
    if (!apiKey?.user.active) return { status: 'INVALID' };
    if (apiKey.expired) return { status: 'EXPIRED' };

    const overrideMaintenance = await this.manager.exists(Permission, {
      where: { roleId: apiKey.roleId, entity: 'Maintenance', action: 'override' },
    });
    await this.recordUse(apiKey);
    return {
      status: 'ACCEPTED',
      token: {
        user: apiKey.user,
        apiKey: true,
        roles: [apiKey.role.name],
        organs: [],
        acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
        overrideMaintenance,
      },
    };
  }

  private async recordUse({ id, secretHash, lastUsedAt }: ApiKey): Promise<void> {
    const now = new Date();
    if (lastUsedAt && now.getTime() - lastUsedAt.getTime() < LAST_USED_INTERVAL_MS) return;
    try {
      // Matching the hash keeps a request with the old secret from marking a rolled key as used.
      await this.manager.update(ApiKey, { id, secretHash }, { lastUsedAt: now });
    } catch (error) {
      this.logger.error('api_key.record_use.failed', { id }, error);
    }
  }

  /**
   * Creates a key with its account and private role.
   * @throws ApiKeyError when a value is invalid, the name is taken, or the actor does not have one
   * of the scopes.
   */
  public async createApiKey(request: CreateApiKeyRequest, actor: ApiKeyActor): Promise<ApiKeyWithSecret> {
    const name = ApiKeyService.parseName(request.name);
    const expiresOn = ApiKeyService.parseExpiry(request.expiresOn ?? null);
    const scopes = ApiKeyService.parseScopes(request.scopes);
    const { secret, stored } = ApiKeyService.generateSecret();

    return this.write(async (manager) => {
      const service = new ApiKeyService(manager);
      await service.assertNameIsFree(name);
      await service.assertHoldsScopes(actor, scopes);

      const user = await manager.save(User, {
        firstName: name,
        type: UserType.INTEGRATION,
        active: true,
        tosRequired: false,
      });
      const role = await manager.save(Role, { name: `${API_KEY_ROLE_PREFIX}${user.id}`, apiKey: true });
      await service.insertScopes(role.id, scopes);
      await manager.insert(ApiKey, {
        id: user.id, name, ...stored, expiresOn, roleId: role.id, createdById: actor.user.id,
      });

      await new AuditService(manager).log(actor.user, {
        action: AuditAction.API_KEY_CREATE,
        entityType: AuditEntityType.API_KEY,
        entityId: user.id,
        changes: { name, expiresOn, scopes },
      });
      return { apiKey: await service.findApiKey(user.id), secret };
    });
  }

  /**
   * Changes the name, expiry date or scopes of a key. Its secret stays the same.
   * @throws ApiKeyError when the key does not exist, expired or changed since `request.revision`, a
   * value is invalid, the name is taken, or the actor does not have a scope that is added.
   */
  public async updateApiKey(id: number, request: UpdateApiKeyRequest, actor: ApiKeyActor): Promise<ApiKey> {
    return this.write(async (manager) => {
      const service = new ApiKeyService(manager);
      const apiKey = await service.lockApiKey(id, request.revision);
      if (apiKey.expired) {
        throw new ApiKeyError('API_KEY_EXPIRED', 'This API key has expired. Roll it to use it again.');
      }

      const before = { name: apiKey.name, expiresOn: apiKey.expiresOn, scopes: ApiKeyService.scopesOf(apiKey) };
      const name = request.name === undefined ? before.name : ApiKeyService.parseName(request.name);
      const expiresOn = request.expiresOn === undefined
        ? before.expiresOn : ApiKeyService.parseExpiry(request.expiresOn);

      if (name !== before.name) {
        await service.assertNameIsFree(name, id);
        await manager.update(User, { id }, { firstName: name });
      }
      if (request.scopes !== undefined) {
        const scopes = ApiKeyService.parseScopes(request.scopes);
        await service.assertHoldsScopes(actor, ApiKeyService.addedScopes(before.scopes, scopes));
        await manager.delete(Permission, { roleId: apiKey.roleId });
        await service.insertScopes(apiKey.roleId, scopes);
      }
      await manager.update(ApiKey, { id }, { name, expiresOn, revision: apiKey.revision + 1 });

      const updated = await service.findApiKey(id);
      await new AuditService(manager).log(actor.user, {
        action: AuditAction.API_KEY_UPDATE,
        entityType: AuditEntityType.API_KEY,
        entityId: id,
        changes: AuditService.diff(before, { name, expiresOn, scopes: ApiKeyService.scopesOf(updated) }),
      });
      return updated;
    });
  }

  /**
   * Replaces the secret of a key, also when it expired. The old secret stops working at once.
   * The actor sees the new secret, so they need every scope of the key themselves.
   * @throws ApiKeyError when the key does not exist or changed since `request.revision`, the expiry
   * date is invalid, or the actor does not have one of the scopes.
   */
  public async rollApiKey(id: number, request: RollApiKeyRequest, actor: ApiKeyActor): Promise<ApiKeyWithSecret> {
    return this.write(async (manager) => {
      const service = new ApiKeyService(manager);
      const apiKey = await service.lockApiKey(id, request.revision);
      const expiresOn = ApiKeyService.parseExpiry(
        request.expiresOn === undefined ? apiKey.expiresOn : request.expiresOn,
      );
      await service.assertHoldsScopes(actor, ApiKeyService.scopesOf(apiKey));

      const { secret, stored } = ApiKeyService.generateSecret();
      await manager.update(ApiKey, { id }, {
        ...stored, expiresOn, lastUsedAt: null, revision: apiKey.revision + 1,
      });
      await new AuditService(manager).log(actor.user, {
        action: AuditAction.API_KEY_ROLL,
        entityType: AuditEntityType.API_KEY,
        entityId: id,
        changes: AuditService.diff({ expiresOn: apiKey.expiresOn }, { expiresOn }),
      });
      return { apiKey: await service.findApiKey(id), secret };
    });
  }

  /**
   * Revokes a key, so that it stops working at once, and closes its account.
   * @throws ApiKeyError when the key does not exist.
   */
  public async revokeApiKey(id: number, actor: User): Promise<void> {
    await this.write(async (manager) => {
      await new ApiKeyService(manager).lockApiKey(id);
      await new UserService(manager).closeUser(id, actor, true);
    });
  }

  /**
   * Deletes the key of an account that closes, with its private role. Does nothing for an account
   * without a key. Call it in the transaction that closes the account. Locking the user, as
   * {@link lockApiKey} also does, keeps the key from changing in the meantime.
   */
  public async deleteKeyOfClosedUser(userId: number, actor: AuditActor): Promise<void> {
    const apiKey = await this.manager.findOne(ApiKey, ApiKeyService.getOptions({ id: userId }));
    if (!apiKey) return;
    await this.manager.delete(ApiKey, { id: userId });
    await this.manager.delete(Permission, { roleId: apiKey.roleId });
    await this.manager.delete(Role, { id: apiKey.roleId });
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.API_KEY_DELETE,
      entityType: AuditEntityType.API_KEY,
      entityId: userId,
      changes: { name: apiKey.name, scopes: ApiKeyService.scopesOf(apiKey) },
    });
  }

  /** Runs a change in a transaction. Two changes at once can still pick the same name. */
  private async write<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await runInSerialTransaction(this.manager, work);
    } catch (error) {
      if (isUniqueViolation(error)) throw ApiKeyService.duplicateName();
      throw error;
    }
  }

  private static duplicateName(): ApiKeyError {
    return new ApiKeyError('DUPLICATE_API_KEY_NAME', 'Another API key already has this name.');
  }

  private async findApiKey(id: number): Promise<ApiKey> {
    return this.manager.findOneOrFail(ApiKey, ApiKeyService.getOptions({ id }));
  }

  /**
   * Locks a key and loads it. Call this first in the transaction: a check on a key that was read
   * before the lock can miss a scope that someone else just added. The lock is on the account of the
   * key, because closing the account deletes the key.
   * @param revision - The revision the change is based on, if that matters.
   */
  private async lockApiKey(id: number, revision?: number): Promise<ApiKey> {
    await lockUsers(this.manager, [id]);
    const apiKey = await this.manager.findOne(ApiKey, ApiKeyService.getOptions({ id }));
    if (!apiKey) throw new ApiKeyError('API_KEY_NOT_FOUND', 'API key not found.');
    if (revision !== undefined && revision !== apiKey.revision) {
      throw new ApiKeyError('API_KEY_CHANGED', 'Someone else changed this API key.');
    }
    return apiKey;
  }

  private async assertNameIsFree(name: string, excludeId?: number): Promise<void> {
    // The unique index ignores case on MariaDB, so compare the same way.
    const existing = await this.manager.findOne(ApiKey, {
      where: { name: Raw((alias) => `LOWER(${alias}) = :lower`, { lower: name.toLowerCase() }) },
    });
    if (existing && existing.id !== excludeId) throw ApiKeyService.duplicateName();
  }

  private async assertHoldsScopes({ roles, roleManager }: ApiKeyActor, scopes: ApiKeyScope[]): Promise<void> {
    const beyond = await new RBACService(this.manager).permissionsBeyond(
      roleManager, roles, scopes.map((scope) => ({ ...scope, relation: 'all' })),
    );
    if (beyond.length > 0) {
      const missing = beyond.map((p) => `${p.action}:${p.entity}`).join(', ');
      throw new ApiKeyError('SCOPE_ESCALATION', `You do not have these scopes yourself: ${missing}.`);
    }
  }

  private async insertScopes(roleId: number, scopes: ApiKeyScope[]): Promise<void> {
    await this.manager.insert(Permission, scopes.map((scope) => ({ ...scope, relation: 'all', roleId })));
  }
}
