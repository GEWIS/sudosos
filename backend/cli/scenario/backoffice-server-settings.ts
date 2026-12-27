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

import type { Command } from 'commander';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import ProductCategory from '../../src/entity/product/product-category';
import { emitJson, withBackend } from './core';

async function readServerSettings() {
  const maintenanceMode = (await ServerSettingsStore.getSettingFromDatabase('maintenanceMode')) === true;
  const wrappedEnabled = (await ServerSettingsStore.getSettingFromDatabase('wrappedEnabled')) === true;
  const serviceMessage = await ServerSettingsStore.getSettingFromDatabase('serviceMessage');
  const openingCategories = await ServerSettingsStore.getSettingFromDatabase('openingCategories');
  return {
    ok: true, maintenanceMode, wrappedEnabled, serviceMessage, openingCategories,
  };
}

/** Set the categories tills open on, by name. A name left out clears that category. */
export async function setOpeningCategories(names: { before?: string; from?: string }) {
  const idOf = async (name?: string) => (
    name === undefined ? null : (await ProductCategory.findOneOrFail({ where: { name } })).id
  );
  await ServerSettingsStore.getInstance().setSetting('openingCategories', {
    beforeAlcoholTimeId: await idOf(names.before),
    fromAlcoholTimeId: await idOf(names.from),
  });
}

/** `backoffice/operations/server-settings`: maintenance and Wrapped toggles, the service message and the opening categories. */
export function register(program: Command): void {
  program
    .command('set-wrapped-enabled')
    .description('Turn the wrappedEnabled server setting on or off through ServerSettingsStore')
    .option('--on', 'Enable Wrapped')
    .option('--off', 'Disable Wrapped')
    .action(async (opts: { on?: boolean; off?: boolean }) => {
      if (opts.on === opts.off) throw new Error('Pass exactly one of --on or --off.');
      const result = await withBackend(async () => {
        await ServerSettingsStore.getInstance().setSetting('wrappedEnabled', opts.on === true);
        return readServerSettings();
      });
      emitJson(result);
    });

  program
    .command('set-service-message')
    .description('Set the serviceMessage server setting through ServerSettingsStore')
    .requiredOption('--message <text>', 'Text of the message, empty to remove it')
    .action(async (opts: { message: string }) => {
      const result = await withBackend(async () => {
        await ServerSettingsStore.getInstance().setSetting('serviceMessage', opts.message);
        return readServerSettings();
      });
      emitJson(result);
    });

  program
    .command('set-opening-categories')
    .description('Set the product categories tills open on, or clear the ones left out')
    .option('--before <name>', 'Category before alcohol time')
    .option('--from <name>', 'Category from alcohol time')
    .action(async (opts: { before?: string; from?: string }) => {
      emitJson(await withBackend(async () => {
        await setOpeningCategories(opts);
        return readServerSettings();
      }));
    });

  program
    .command('inspect-server-settings')
    .description('Show the stored maintenanceMode, wrappedEnabled, serviceMessage and openingCategories server settings')
    .action(async () => {
      const result = await withBackend(async () => readServerSettings());
      emitJson(result);
    });
}
