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

import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import express, { Application } from 'express';
import { DataSource } from 'typeorm';
import { SwaggerSpecification } from 'swagger-model-validator';
import {
  findUnknownPermissionReason,
  findVocabularyEntry,
  PERMISSION_VOCABULARY,
  PermissionVocabularyEntry,
} from '../../../src/rbac/permission-vocabulary';
import RbacController from '../../../src/controller/rbac-controller';
import PermissionVocabularyResponse from '../../../src/controller/response/rbac/permission-vocabulary-response';
import RoleManager from '../../../src/rbac/role-manager';
import Swagger from '../../../src/start/swagger';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import DefaultRoles from '../../../src/rbac/default-roles';
import RBACService from '../../../src/service/rbac-service';
import User, { UserType } from '../../../src/entity/user/user';
import TokenHandler from '../../../src/authentication/token-handler';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { signTokenFor } from '../../helpers/user-factory';

const SRC_DIR = path.join(process.cwd(), 'src');

/**
 * A `.can(roles, action, relations, entity, attributes)` call found in `src/`.
 * The literal fields are only set when the argument is a literal.
 */
interface CanCall {
  file: string;
  location: string;
  actionText: string;
  entityText: string;
  action?: string;
  entity?: string;
  relation?: string;
  attributes?: string[];
}

/**
 * A call site whose action or entity is not a string literal, with every
 * `[entity, action]` pair it can check. A call site is identified by its file and
 * the source text of its action and entity arguments.
 */
interface DynamicCallSite {
  file: string;
  actionText: string;
  entityText: string;
  pairs: [entity: string, action: string][];
}

/**
 * Every call site that passes a computed action or entity. The scan cannot read the
 * pairs these call sites check, so they are listed by hand. A new dynamic call site
 * fails the test until it is added here, and its pairs must be in the vocabulary.
 */
const DYNAMIC_CALL_SITES: DynamicCallSite[] = [
  {
    // Meta-check in RBACService.permissionsBeyond: checks whether the actor already holds
    // each target permission rule being added or assigned, so it introduces no policy pairs.
    file: 'service/rbac-service.ts',
    actionText: 'p.action',
    entityText: 'p.entity',
    pairs: [],
  },
];

function stringLiteral(node: ts.Expression | undefined): string | undefined {
  if (node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))) return node.text;
  return undefined;
}

function stringLiterals(node: ts.Expression | undefined): string[] | undefined {
  if (!node || !ts.isArrayLiteralExpression(node)) return undefined;
  const values = node.elements.map((e) => stringLiteral(e));
  return values.every((v) => v !== undefined) ? values : undefined;
}

function findCanCalls(): CanCall[] {
  const files = (fs.readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' }))
    .filter((f) => f.endsWith('.ts'))
    .map((f) => f.split(path.sep).join('/'))
    .sort();

  const calls: CanCall[] = [];
  for (const file of files) {
    const source = ts.createSourceFile(
      file, fs.readFileSync(path.join(SRC_DIR, file), 'utf8'), ts.ScriptTarget.Latest, true,
    );
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)
        && ts.isPropertyAccessExpression(node.expression)
        && node.expression.name.text === 'can') {
        const [, action, relation, entity, attributes] = node.arguments;
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
        calls.push({
          file,
          location: `src/${file}:${line + 1}`,
          actionText: action?.getText(source) ?? '',
          entityText: entity?.getText(source) ?? '',
          action: stringLiteral(action),
          entity: stringLiteral(entity),
          relation: stringLiteral(relation),
          attributes: stringLiterals(attributes),
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return calls;
}

function findDynamicCallSite(call: CanCall): DynamicCallSite | undefined {
  return DYNAMIC_CALL_SITES.find((site) => site.file === call.file
    && site.actionText === call.actionText
    && site.entityText === call.entityText);
}

function isLiteralPair(call: CanCall): boolean {
  return call.action !== undefined && call.entity !== undefined;
}

function pairKey(entity: string, action: string): string {
  return `${entity} ${action}`;
}

describe('PermissionVocabulary', () => {
  const calls = findCanCalls();

  describe('PERMISSION_VOCABULARY', () => {
    it('should list every pair a call checks with literals', () => {
      const missing = calls
        .filter((call) => isLiteralPair(call) && !findVocabularyEntry(call.entity, call.action))
        .map((call) => `${call.location}: ${pairKey(call.entity, call.action)}`);

      expect(missing).to.deep.equal([]);
    });

    it('should document every call that computes its action or entity', () => {
      const undocumented = calls
        .filter((call) => !isLiteralPair(call) && !findDynamicCallSite(call))
        .map((call) => `${call.location}: action ${call.actionText}, entity ${call.entityText}`);

      expect(undocumented).to.deep.equal([]);
    });

    it('should list every pair a documented dynamic call site can check', () => {
      const missing = DYNAMIC_CALL_SITES
        .flatMap((site) => site.pairs.map(([entity, action]) => ({ site, entity, action })))
        .filter(({ entity, action }) => !findVocabularyEntry(entity, action))
        .map(({ site, entity, action }) => `src/${site.file}: ${pairKey(entity, action)}`);

      expect(missing).to.deep.equal([]);
    });

    it('should not keep documented dynamic call sites that no longer exist', () => {
      const stale = DYNAMIC_CALL_SITES
        .filter((site) => !calls.some((call) => !isLiteralPair(call) && findDynamicCallSite(call) === site))
        .map((site) => `src/${site.file}: action ${site.actionText}, entity ${site.entityText}`);

      expect(stale).to.deep.equal([]);
    });

    it('should list every relation a call passes as a literal', () => {
      const missing = calls
        .filter((call) => isLiteralPair(call) && call.relation !== undefined)
        .filter((call) => !findVocabularyEntry(call.entity, call.action)?.relations.includes(call.relation))
        .map((call) => `${call.location}: ${pairKey(call.entity, call.action)} ${call.relation}`);

      expect(missing).to.deep.equal([]);
    });

    it('should list every named attribute a call passes as a literal', () => {
      const missing = calls
        .filter((call) => isLiteralPair(call) && call.attributes !== undefined)
        .flatMap((call) => call.attributes
          .filter((attribute) => attribute !== '*')
          .filter((attribute) => !findVocabularyEntry(call.entity, call.action)?.attributes.includes(attribute))
          .map((attribute) => `${call.location}: ${pairKey(call.entity, call.action)} ${attribute}`));

      expect(missing).to.deep.equal([]);
    });

    it('should only list pairs that some call checks', () => {
      const checked = new Set([
        ...calls.filter(isLiteralPair).map((call) => pairKey(call.entity, call.action)),
        ...DYNAMIC_CALL_SITES.flatMap((site) => site.pairs.map(([entity, action]) => pairKey(entity, action))),
      ]);
      const unchecked = PERMISSION_VOCABULARY
        .map((entry) => pairKey(entry.entity, entry.action))
        .filter((key) => !checked.has(key));

      expect(unchecked).to.deep.equal([]);
    });

    it('should be sorted by entity and then action, without duplicates', () => {
      const isBefore = (a: PermissionVocabularyEntry, b: PermissionVocabularyEntry) => a.entity < b.entity
        || (a.entity === b.entity && a.action < b.action);
      const outOfOrder = PERMISSION_VOCABULARY
        .filter((entry, i) => i > 0 && !isBefore(PERMISSION_VOCABULARY[i - 1], entry))
        .map((entry) => pairKey(entry.entity, entry.action));

      expect(outOfOrder).to.deep.equal([]);
    });

    it('should list the relation all for every pair', () => {
      const withoutAll = PERMISSION_VOCABULARY
        .filter((entry) => !entry.relations.includes('all'))
        .map((entry) => pairKey(entry.entity, entry.action));

      expect(withoutAll).to.deep.equal([]);
    });
  });

  describe('findVocabularyEntry', () => {
    it('should return the entry for a checked pair', () => {
      expect(findVocabularyEntry('User', 'get')).to.equal(
        PERMISSION_VOCABULARY.find((entry) => entry.entity === 'User' && entry.action === 'get'),
      );
    });

    it('should return undefined for a pair that no call checks', () => {
      expect(findVocabularyEntry('User', 'Get')).to.be.undefined;
      expect(findVocabularyEntry('Users', 'get')).to.be.undefined;
    });
  });

  describe('DefaultRoles', () => {
    it('should only grant permissions that some access check asks about', () => {
      const unknown = DefaultRoles.definitions.flatMap((role) => RBACService.definitionToRules(role.permissions)
        .map((rule) => findUnknownPermissionReason(rule))
        .filter((reason) => reason !== undefined)
        .map((reason) => `${role.name}: ${reason}`));
      expect(unknown).to.deep.equal([]);
    });

    it('should grant Super admin every permission in the vocabulary', () => {
      const superAdmin = DefaultRoles.definitions.find((role) => role.name === 'Super admin');
      const rules = RBACService.definitionToRules(superAdmin.permissions);
      const missing = PERMISSION_VOCABULARY.flatMap((entry) => entry.relations
        .filter((relation) => !rules.some((r) => r.entity === entry.entity && r.action === entry.action
          && r.relation === relation && r.attributes.includes('*')))
        .map((relation) => `${entry.entity}/${entry.action}/${relation}`));
      expect(missing).to.deep.equal([]);
    });
  });

  describe('GET /rbac/vocabulary', () => {
    let ctx: {
      connection: DataSource,
      app: Application,
      specification: SwaggerSpecification,
      userToken: string,
      adminToken: string,
    };

    beforeAll(async () => {
      const connection = await database.initialize();
      const app = express();
      const specification = await Swagger.initialize(app);

      const [user, admin] = await User.save([{
        firstName: 'User',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      }, {
        firstName: 'Admin',
        type: UserType.LOCAL_ADMIN,
        active: true,
        tosRequired: true,
      }]);

      await DefaultRoles.synchronize();
      const roleManager = await new RoleManager().initialize();

      const tokenHandler = new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      });
      const userToken = await signTokenFor(user, tokenHandler);
      const adminToken = await signTokenFor(admin, tokenHandler, 'nonce admin');

      const controller = new RbacController({ specification, roleManager });
      app.use(express.json());
      app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
      app.use('/rbac', controller.getRouter());

      ctx = { connection, app, specification, userToken, adminToken };
    });

    afterAll(async () => {
      await finishTestDB(ctx.connection);
    });

    it('should return an HTTP 200 with the vocabulary', async () => {
      const res = await request(ctx.app)
        .get('/rbac/vocabulary')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const vocabulary = res.body as PermissionVocabularyResponse[];
      expect(vocabulary.every((entry) => ctx.specification.validateModel(
        'PermissionVocabularyResponse', entry, false, true,
      ).valid)).to.be.true;
      expect(vocabulary).to.deep.equal(PERMISSION_VOCABULARY);
    });

    it('should return an HTTP 403 if no permissions', async () => {
      const res = await request(ctx.app)
        .get('/rbac/vocabulary')
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });
  });
});
