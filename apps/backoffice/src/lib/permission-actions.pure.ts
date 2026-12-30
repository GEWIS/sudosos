import type { RbacAction } from '@sudosos/api';

export const KNOWN_ACTIONS = [
  'get',
  'create',
  'update',
  'delete',
  'acceptToS',
  'authenticate',
  'override',
  'notify',
  'approve',
  'retry',
  'cancel',
] as const satisfies readonly RbacAction[];

export type KnownAction = (typeof KNOWN_ACTIONS)[number];

export function isKnownAction(action: string): action is KnownAction {
  return (KNOWN_ACTIONS as readonly string[]).includes(action);
}

function actionRank(action: string): number {
  return isKnownAction(action) ? KNOWN_ACTIONS.indexOf(action) : KNOWN_ACTIONS.length;
}

export function compareActions(a: string, b: string): number {
  return actionRank(a) - actionRank(b) || a.localeCompare(b, 'en');
}
