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

import path from 'path';
import { promises as fs } from 'fs';
import matter from 'gray-matter';
import { In } from 'typeorm';
import { TermsOfServiceResponse, UserTosResponse } from '../controller/response/terms-of-service-response';
import User, { TermsOfServiceStatus } from '../entity/user/user';
import TermsOfServiceAcceptance from '../entity/user/terms-of-service-acceptance';
import { ConfigurationError, NotFoundError } from '../errors';
import WithManager from '../database/with-manager';

/**
 * @module terms-of-service
 */

const TOS_DIR = path.join(__dirname, '../../static/terms-of-service');

export interface TermsOfService {
  versionNumber: string;
  date: Date;
  content: string;
}

export default class TermsOfServiceService extends WithManager {
  /**
   * Get the current TOS version (highest version number).
   * Throws an error if no TOS files exist.
   */
  public static async getCurrentVersion(): Promise<string> {
    const versions = await TermsOfServiceService.listVersions();
    if (versions.length === 0) {
      throw new ConfigurationError('No terms of service versions found');
    }
    return versions[versions.length - 1];
  }

  /**
   * Derive the TOS status of a user from their acceptance records
   * against the current TOS version.
   */
  public async getUserTosStatus(user: Pick<User, 'id' | 'tosRequired'>): Promise<TermsOfServiceStatus> {
    if (!user.tosRequired) return TermsOfServiceStatus.NOT_REQUIRED;
    const versionNumber = await TermsOfServiceService.getCurrentVersion();
    const acceptance = await this.manager.findOne(TermsOfServiceAcceptance, {
      where: { userId: user.id, versionNumber },
    });
    return acceptance ? TermsOfServiceStatus.ACCEPTED : TermsOfServiceStatus.NOT_ACCEPTED;
  }

  /**
   * Compute the TOS status of each given user against the current version.
   * Uses a single acceptance lookup for all users, so it is safe to call on
   * paginated lists without incurring a query per user.
   * @param users - The users to compute the status for.
   * @returns A map from user id to their computed {@link TermsOfServiceStatus}.
   */
  public async getUsersTosStatus(
    users: Pick<User, 'id' | 'tosRequired'>[],
  ): Promise<Map<number, TermsOfServiceStatus>> {
    const statuses = new Map<number, TermsOfServiceStatus>();
    const requiredIds = [...new Set(users.filter((u) => u.tosRequired).map((u) => u.id))];

    users.filter((u) => !u.tosRequired).forEach((u) => statuses.set(u.id, TermsOfServiceStatus.NOT_REQUIRED));
    if (requiredIds.length === 0) return statuses;

    const versionNumber = await TermsOfServiceService.getCurrentVersion();
    const acceptances = await this.manager.find(TermsOfServiceAcceptance, {
      where: { userId: In(requiredIds), versionNumber },
    });
    const acceptedIds = new Set(acceptances.map((a) => a.userId));
    requiredIds.forEach((id) => statuses.set(
      id,
      acceptedIds.has(id) ? TermsOfServiceStatus.ACCEPTED : TermsOfServiceStatus.NOT_ACCEPTED,
    ));
    return statuses;
  }

  /**
   * The ids of the given users that accepted the current terms of service, or did not
   * have to. Users who must accept them are left out until they have.
   * @param users - The users to check.
   * @returns The ids of the users who accepted the current terms or need not accept them.
   */
  public async getUsersAcceptedCurrent(
    users: Pick<User, 'id' | 'tosRequired'>[],
  ): Promise<Set<number>> {
    const requiredIds = [...new Set(users.filter((u) => u.tosRequired).map((u) => u.id))];
    const accepted = await this.getAcceptedCurrentIds(requiredIds);
    users.filter((u) => !u.tosRequired).forEach((u) => accepted.add(u.id));
    return accepted;
  }

  /**
   * Whether all given users that are required to accept the TOS
   * have accepted the current version.
   * @param users - The users to check.
   */
  public async haveUsersAcceptedCurrent(users: Pick<User, 'id' | 'tosRequired'>[]): Promise<boolean> {
    const requiredIds = [...new Set(users.filter((u) => u.tosRequired).map((u) => u.id))];
    const accepted = await this.getAcceptedCurrentIds(requiredIds);
    return requiredIds.every((id) => accepted.has(id));
  }

  /**
   * The ids among the given required users that have a current acceptance record.
   * @param userIds - The users that are required to accept the terms of service.
   */
  private async getAcceptedCurrentIds(userIds: number[]): Promise<Set<number>> {
    if (userIds.length === 0) return new Set();
    const versionNumber = await TermsOfServiceService.getCurrentVersion();
    const acceptances = await this.manager.find(TermsOfServiceAcceptance, {
      where: { userId: In(userIds), versionNumber },
    });
    return new Set(acceptances.map((acceptance) => acceptance.userId));
  }

  /**
   * Get all TOS acceptance records of a user, ordered by acceptance date.
   */
  public async getAcceptances(userId: number): Promise<TermsOfServiceAcceptance[]> {
    return this.manager.find(TermsOfServiceAcceptance, {
      where: { userId },
      order: { createdAt: 'ASC' },
    });
  }

  /**
   * Get the TOS status of a user together with their acceptance history.
   */
  public async getUserTosResponse(user: Pick<User, 'id' | 'tosRequired'>): Promise<UserTosResponse> {
    const [status, currentVersion, acceptances] = await Promise.all([
      this.getUserTosStatus(user),
      TermsOfServiceService.getCurrentVersion(),
      this.getAcceptances(user.id),
    ]);

    return {
      status,
      currentVersion,
      acceptances: acceptances.map((acceptance) => ({
        versionNumber: acceptance.versionNumber,
        acceptedAt: acceptance.createdAt.toISOString(),
      })),
    };
  }

  public static asTermsOfServiceResponse(tos: TermsOfService): TermsOfServiceResponse {
    return {
      versionNumber: tos.versionNumber,
      date: tos.date.toISOString(),
      content: tos.content,
    };
  }

  /**
   * Parse the required leading YAML frontmatter block holding the effective date.
   * Throws if the frontmatter or its date is missing or invalid.
   */
  private static parseFrontmatter(raw: string, version: string): { date: Date; content: string } {
    const { data, content } = matter(raw);
    if (!(data.date instanceof Date) && typeof data.date !== 'string') {
      throw new ConfigurationError(`Terms of service version v${version} has a missing or invalid frontmatter date`);
    }
    const date = data.date instanceof Date ? data.date : new Date(data.date);
    if (Number.isNaN(date.getTime())) {
      throw new ConfigurationError(`Terms of service version v${version} has a missing or invalid frontmatter date`);
    }
    return { date, content };
  }

  /**
   * List all available TOS versions, sorted ascending by version number.
   */
  public static async listVersions(): Promise<string[]> {
    const files = await fs.readdir(TOS_DIR);
    return files
      .filter((f) => f.endsWith('.md'))
      // Strip the ".md" extension.
      .map((f) => f.slice(0, -3))
      .sort((a, b) => {
        const aParts = a.split('.').map((p) => Number(p));
        const bParts = b.split('.').map((p) => Number(p));
        const len = Math.max(aParts.length, bParts.length);
        for (let i = 0; i < len; i++) {
          const aVal = aParts[i] ?? 0;
          const bVal = bParts[i] ?? 0;
          if (aVal !== bVal) {
            return aVal - bVal;
          }
        }
        return 0;
      });
  }

  /**
   * Get a specific TOS revision by version string (e.g. "1.0").
   * Throws an error if the version does not exist.
   */
  public static async getTermsOfService(version: string): Promise<TermsOfService> {
    // Reject path separators and ".." so the version cannot escape the TOS directory.
    if (/[/\\]|\.\./.test(version)) {
      throw new NotFoundError(`Terms of service version v${version} not found`);
    }
    const filePath = path.join(TOS_DIR, `${version}.md`);
    let raw: string;
    try {
      raw = await fs.readFile(filePath, 'utf-8');
    } catch {
      throw new NotFoundError(`Terms of service version v${version} not found`);
    }
    const { date, content } = TermsOfServiceService.parseFrontmatter(raw, version);
    return { versionNumber: version, date, content };
  }

  /**
   * Get the latest TOS revision (highest version number).
   * Throws an error if no TOS files exist.
   */
  public static async getLatestTermsOfService(): Promise<TermsOfService> {
    const latest = await TermsOfServiceService.getCurrentVersion();
    return TermsOfServiceService.getTermsOfService(latest);
  }
}

