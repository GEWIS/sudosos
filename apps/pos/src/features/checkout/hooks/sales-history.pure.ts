export function newOnTop(sales: readonly { id: number }[], seenIds: ReadonlySet<number>): number {
  const firstSeen = sales.findIndex(({ id }) => seenIds.has(id));
  return firstSeen === -1 ? sales.length : firstSeen;
}

export function saleTime(createdAt: string, today: number, language: string): string {
  const moment = new Date(createdAt);
  const isToday = moment.toDateString() === new Date(today).toDateString();
  const locale = language === 'nl' ? 'nl-NL' : 'en-GB';
  const time = moment.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (isToday) return time;
  return `${moment.toLocaleDateString(locale, { day: 'numeric', month: 'short' })} ${time}`;
}
