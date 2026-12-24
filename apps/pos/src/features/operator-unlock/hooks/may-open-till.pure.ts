import {
  isTillAdmin,
  type PointOfSaleAssociateUsersResponse,
  type TillPerson,
} from '@sudosos/api';

export function mayOpenTill(
  person: TillPerson,
  { owner, ownerMembers, cashiers }: PointOfSaleAssociateUsersResponse,
): boolean {
  if (isTillAdmin(person)) return true;
  return [owner, ...ownerMembers, ...cashiers].some(({ id }) => id === person.user.id);
}
