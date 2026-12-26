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

export interface SyncResults<T> {
  passed: T[];
  failed: T[];
  skipped: T[];
}

export type ReportProgress<T> = (result: SyncResults<T>, total: number) => Promise<void>;

interface ServiceSyncOutcome<S> {
  service: S;
  status: 'passed' | 'failed' | 'skipped';
  threw?: boolean;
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

  async run(isDryRun: boolean = false, report?: ReportProgress<T>): Promise<SyncResults<T>> {
    this.logger.trace('sync.run.started', { isDryRun });
    const result: SyncResults<T> = {
      passed: [],
      failed: [],
      skipped: [],
    };

    let entities: T[];
    try {
      entities = await this.getTargets();
    } catch (error) {
      this.logger.error('sync.targets.failed');
      throw error;
    }

    try {
      await this.pre();
    } catch (error) {
      this.logger.error('sync.pre.failed');
      await this.post();
      throw error;
    }

    try {
      for (const entity of entities) {
        if (report) await report(result, entities.length);
        const outcomes = await this.syncWithServices(entity, isDryRun);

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
    return result;
  }

  async runDry(report?: ReportProgress<T>): Promise<SyncResults<T>> {
    return this.run(true, report);
  }

  private async syncWithServices(entity: T, isDryRun: boolean): Promise<ServiceSyncOutcome<S>[]> {
    const outcomes: ServiceSyncOutcome<S>[] = [];

    for (const service of this.services) {
      try {
        const result = await service.up(entity, isDryRun);
        const status = result.skipped ? 'skipped' : result.result ? 'passed' : 'failed';
        outcomes.push({ service, status });
      } catch {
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

  async pre(): Promise<void> {
    for (const service of this.services) {
      await service.pre();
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
