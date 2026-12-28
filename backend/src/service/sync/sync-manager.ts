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

import WithManager from '../../database/with-manager';
import { SyncService } from './sync-service';
import log4js, { Logger } from 'log4js';
import { RateLimitedError } from '../../errors';

/** How often one rate-limited call is tried again before its service is stopped. */
const MAX_RETRIES = 3;

/** The shortest single wait, for a service that asks for no time or for a time that has passed. */
const MIN_WAIT_MS = 1_000;

/** The longest single wait. A service that asks for more is stopped. */
const MAX_WAIT_MS = 60_000;

/**
 * The longest all waits of one run may take together. The nightly run should be done before the
 * balance sync starts half an hour later, and an open LDAP connection sits idle during the waits.
 */
const MAX_RUN_WAIT_MS = 10 * 60_000;

export interface SyncResults<T> {
  passed: T[];
  failed: T[];
  skipped: T[];
  /**
   * Entities that a rate-limited service could not check, in the order of the run. They are also in
   * one of the other lists, based on what the other services found.
   */
  unchecked: T[];
}

export type ReportProgress<T> = (result: SyncResults<T>, total: number) => Promise<void>;

/**
 * How a single run deals with rate limits. It belongs to the run and not to the manager, so every
 * run tries all services again.
 */
interface RateLimitState<S> {
  /** Services that get no more calls in this run. */
  stopped: Set<S>;
  /** How long the run may still wait in total. */
  waitLeftMs: number;
}

interface ServiceSyncOutcome<S> {
  service: S;
  status: 'passed' | 'failed' | 'skipped';
  threw?: boolean;
  /** The service should have checked the entity, but a rate limit prevented it. */
  rateLimited?: boolean;
}

/**
 * The id of a sync target, so log lines carry the id instead of the whole entity.
 */
function entityId(entity: unknown): unknown {
  return (entity as { id?: unknown } | undefined)?.id;
}

export default abstract class SyncManager<T, S extends SyncService<T>> extends WithManager {

  protected readonly services: S[];

  protected logger: Logger;

  constructor(services: S[]) {
    super();
    this.logger = log4js.getLogger(this.constructor.name);
    this.configureLogger(this.logger);
    this.services = services;
  }

  abstract getTargets(): Promise<T[]>;

  /**
   * Syncs all targets with every service.
   * @param isDryRun - Whether to leave out all changes.
   * @param report - Called before every entity. The run stops when it throws.
   * @param startAt - The id of the entity to start with. The entities before it come last. Pass the
   * first unchecked one of the previous run, or the entities at the end are never checked when the
   * rate limit is too low for a whole run.
   */
  async run(isDryRun: boolean = false, report?: ReportProgress<T>, startAt?: unknown): Promise<SyncResults<T>> {
    this.logger.trace('sync.run.started', { isDryRun });
    const result: SyncResults<T> = {
      passed: [],
      failed: [],
      skipped: [],
      unchecked: [],
    };

    let entities: T[];
    try {
      entities = SyncManager.rotate(await this.getTargets(), startAt);
    } catch (error) {
      this.logger.error('sync.targets.failed');
      throw error;
    }

    const limits: RateLimitState<S> = {
      stopped: new Set(),
      waitLeftMs: MAX_RUN_WAIT_MS,
    };

    try {
      await this.pre(limits);
    } catch (error) {
      this.logger.error('sync.pre.failed');
      await this.post();
      throw error;
    }

    try {
      for (const entity of entities) {
        if (report) await report(result, entities.length);
        const outcomes = await this.syncWithServices(entity, isDryRun, limits);

        if (outcomes.some((outcome) => outcome.rateLimited)) result.unchecked.push(entity);

        if (outcomes.every((outcome) => outcome.status === 'skipped')) {
          this.logger.trace('sync.entity_skipped', { id: entityId(entity) });
          result.skipped.push(entity);
          continue;
        }

        const failures = outcomes.filter((outcome) => outcome.status === 'failed');
        if (failures.length > 0) {
          this.logger.warn('sync.entity_failed', { id: entityId(entity) });
          result.failed.push(entity);

          for (const failure of failures) {
            if (!failure.threw) {
              await this.downWithService(failure.service, entity, isDryRun);
            }
          }
        } else {
          this.logger.trace('sync.entity_passed', { id: entityId(entity) });
          result.passed.push(entity);
        }
      }
    } finally {
      await this.post();
    }
    if (result.unchecked.length > 0) {
      this.logger.warn('sync.incomplete', { unchecked: result.unchecked.length, total: entities.length });
    }
    return result;
  }

  async runDry(report?: ReportProgress<T>): Promise<SyncResults<T>> {
    return this.run(true, report);
  }

  /** Moves the entities before `startAt` to the end. Keeps the order when `startAt` is not a target. */
  private static rotate<E>(entities: E[], startAt: unknown): E[] {
    if (startAt === undefined) return entities;
    const start = entities.findIndex((entity) => entityId(entity) === startAt);
    return start > 0 ? [...entities.slice(start), ...entities.slice(0, start)] : entities;
  }

  /**
   * Calls a service, and tries again after the time it asks for when it limits requests.
   * @param service - The service that `call` uses.
   * @param limits - The state of the run. The service is added to `stopped` when waiting is not possible.
   * @param call - The call to make, which must be safe to repeat.
   * @throws RateLimitedError when the service is stopped for the rest of the run.
   */
  private async callWithinLimits<R>(service: S, limits: RateLimitState<S>, call: () => Promise<R>): Promise<R> {
    for (let retries = 0; ; retries++) {
      try {
        return await call();
      } catch (error) {
        if (!(error instanceof RateLimitedError)) throw error;

        const { retryAfterMs } = error;
        const waitMs = retryAfterMs === undefined ? undefined : Math.max(retryAfterMs, MIN_WAIT_MS);
        const details = { service: service.constructor.name, retries, retryAfterMs, waitLeftMs: limits.waitLeftMs };
        if (retries === MAX_RETRIES || waitMs === undefined
          || waitMs > Math.min(MAX_WAIT_MS, limits.waitLeftMs)) {
          limits.stopped.add(service);
          this.logger.warn('sync.rate_limited', details);
          throw error;
        }

        this.logger.trace('sync.rate_limit_wait', details);
        limits.waitLeftMs -= waitMs;
        await new Promise<void>((resolve) => { setTimeout(resolve, waitMs); });
      }
    }
  }

  private async syncWithServices(
    entity: T, isDryRun: boolean, limits: RateLimitState<S>,
  ): Promise<ServiceSyncOutcome<S>[]> {
    const outcomes: ServiceSyncOutcome<S>[] = [];

    for (const service of this.services) {
      try {
        if (limits.stopped.has(service)) {
          // An entity that the service would have skipped anyway does not count as unchecked.
          outcomes.push({ service, status: 'skipped', rateLimited: await service.guard(entity) });
          continue;
        }
        const result = await this.callWithinLimits(service, limits, () => service.up(entity, isDryRun));
        const status = result.skipped ? 'skipped' : result.result ? 'passed' : 'failed';
        outcomes.push({ service, status });
      } catch (error) {
        if (error instanceof RateLimitedError) {
          // Nothing is known about this entity, so it must not count as failed or reach `down`.
          outcomes.push({ service, status: 'skipped', rateLimited: true });
          continue;
        }
        this.logger.error('sync.entity.failed', {
          id: entityId(entity),
          service: service.constructor.name,
        });
        outcomes.push({ service, status: 'failed', threw: true });
      }
    }

    return outcomes;
  }

  private async downWithService(service: S, entity: T, isDryRun: boolean): Promise<void> {
    try {
      await service.down(entity, isDryRun);
    } catch {
      this.logger.error('sync.down.failed', {
        id: entityId(entity),
        service: service.constructor.name,
      });
    }
  }

  async fetch(): Promise<void> {
    for (const service of this.services) {
      try {
        await service.pre();
        await service.fetch();
      } catch (error) {
        this.logger.error('sync.fetch.failed', { service: service.constructor.name }, error);
      }

      try {
        await service.post();
      } catch {
        this.logger.error('sync.post.failed', { service: service.constructor.name });
      }
    }
  }

  /**
   * Prepares every service for a run.
   * @param limits - The rate limit state of the run. Without it, a rate-limited service is not waited for.
   * @throws RateLimitedError when rate limits leave no service to run. Otherwise the others go on.
   */
  async pre(limits: RateLimitState<S> = { stopped: new Set(), waitLeftMs: 0 }): Promise<void> {
    for (const service of this.services) {
      try {
        await this.callWithinLimits(service, limits, () => service.pre());
      } catch (error) {
        if (!(error instanceof RateLimitedError) || limits.stopped.size === this.services.length) throw error;
      }
    }
  }

  async post(): Promise<void> {
    for (const service of this.services) {
      try {
        await service.post();
      } catch {
        this.logger.error('sync.post.failed', { service: service.constructor.name });
      }
    }
  }
}
