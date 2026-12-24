import type { BaseUserResponse, PointOfSaleAssociateUsersResponse } from '@sudosos/api';

const COLUMNS = 3;
const FIRST_SLOT = { x: 67, y: 147 };
const COLUMN_STEP = 273.5;
const ROW_STEP = 96;

const byName = new Intl.Collator('nl', { sensitivity: 'base', numeric: true });

export interface CashierPlace {
  id: number;
  name: string;
  firstName: string;
  lastName: string;
  nickname?: string;
  slot: number | null;
}

function placeOf(
  { id, firstName, lastName, nickname }: BaseUserResponse,
  slot: number | null,
): CashierPlace {
  return {
    id,
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    nickname: nickname || undefined,
    slot,
  };
}

export function cashierPlaces(associates: PointOfSaleAssociateUsersResponse): CashierPlace[] {
  const { owner, ownerMembers, cashiers } = associates;
  const placed = new Set([owner.id, ...ownerMembers.map(({ id }) => id)]);
  const members = [...ownerMembers]
    .sort((a, b) => a.index - b.index)
    .map((member) => placeOf(member, member.index));
  const others = cashiers
    .filter(({ id }) => !placed.has(id))
    .map((cashier) => placeOf(cashier, null))
    .sort((a, b) => byName.compare(a.name, b.name) || a.id - b.id);
  return [...members, ...others];
}

export function slotBox(index: number): { x: number; y: number } {
  return {
    x: FIRST_SLOT.x + COLUMN_STEP * (index % COLUMNS),
    y: FIRST_SLOT.y + ROW_STEP * Math.floor(index / COLUMNS),
  };
}
