import {
  CREDITED_TRANSFER_CATEGORIES,
  DEBITED_TRANSFER_CATEGORIES,
  type TransferCategoryDefinition,
  type TransferSummaryResponse,
} from '@sudosos/api';
import type { TransferCategoryKey } from './transferCategory.pure';

export type SummaryTileDirection = 'credited' | 'debited' | 'between';

export interface TransferSummaryTile {
  key: TransferCategoryKey;
  category?: TransferCategoryKey;
  direction: SummaryTileDirection;
  count: number;
  amountCents: number;
}

export interface TransferSummaryGroups {
  credited: TransferSummaryTile[];
  debited: TransferSummaryTile[];
  betweenAccounts: TransferSummaryTile;
}

export interface TransferSummaryTotal {
  count: number;
  amountCents: number;
}

export interface TransferSummaryTotals {
  debited: TransferSummaryTotal;
  credited: TransferSummaryTotal;
  betweenAccounts: TransferSummaryTotal;
  total: TransferSummaryTotal;
}

const ALL_TILES = [...CREDITED_TRANSFER_CATEGORIES, ...DEBITED_TRANSFER_CATEGORIES] as const;

function tileFrom(
  definition: TransferCategoryDefinition,
  summary: TransferSummaryResponse,
  direction: SummaryTileDirection,
): TransferSummaryTile {
  const aggregate = summary[definition.summaryKey];
  return {
    key: definition.category,
    category: definition.category,
    direction,
    count: aggregate.count,
    amountCents: aggregate.total.amount,
  };
}

function sumTiles(tiles: readonly TransferSummaryTile[]): TransferSummaryTotal {
  return {
    count: tiles.reduce((total, tile) => total + tile.count, 0),
    amountCents: tiles.reduce((total, tile) => total + tile.amountCents, 0),
  };
}

export function summaryGroups(summary: TransferSummaryResponse): TransferSummaryGroups {
  const credited = CREDITED_TRANSFER_CATEGORIES.map((definition) => tileFrom(definition, summary, 'credited'));
  const debited = DEBITED_TRANSFER_CATEGORIES.map((definition) => tileFrom(definition, summary, 'debited'));
  const categoryCount = ALL_TILES.reduce((total, definition) => total + summary[definition.summaryKey].count, 0);
  const categoryAmount = ALL_TILES.reduce(
    (total, definition) => total + summary[definition.summaryKey].total.amount,
    0,
  );
  const betweenAccounts: TransferSummaryTile = {
    key: 'betweenAccounts',
    category: 'betweenAccounts',
    direction: 'between',
    count: Math.max(0, summary.total.count - categoryCount),
    amountCents: Math.max(0, summary.total.total.amount - categoryAmount),
  };
  return { credited, debited, betweenAccounts };
}

export function summaryTotals(groups: TransferSummaryGroups): TransferSummaryTotals {
  const debited = sumTiles(groups.debited);
  const credited = sumTiles(groups.credited);
  const betweenAccounts = {
    count: groups.betweenAccounts.count,
    amountCents: groups.betweenAccounts.amountCents,
  };
  return {
    debited,
    credited,
    betweenAccounts,
    total: {
      count: debited.count + credited.count + betweenAccounts.count,
      amountCents: debited.amountCents + credited.amountCents + betweenAccounts.amountCents,
    },
  };
}
