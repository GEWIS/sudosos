import type { BaseUserResponse, UserResponse } from '@sudosos/api';

export function recipientName(user: Pick<BaseUserResponse, 'firstName' | 'lastName'>): string {
  return [user.firstName, user.lastName].filter(Boolean).join(' ');
}

export function recipientNumber(user: Pick<UserResponse, 'id' | 'memberId'>): string {
  return typeof user.memberId === 'number' ? `m${user.memberId}` : `E${user.id}`;
}
