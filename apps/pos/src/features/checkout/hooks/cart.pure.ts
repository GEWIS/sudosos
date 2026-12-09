export interface CartLine {
  containerId: number;
  productId: number;
  productRevision: number;
  unitPriceInclVatCents: number;
  alcoholPercentage: number;
  count: number;
}

function sameLine(a: Omit<CartLine, 'count'>, b: Omit<CartLine, 'count'>): boolean {
  return (
    a.containerId === b.containerId &&
    a.productId === b.productId &&
    a.productRevision === b.productRevision
  );
}

export function addCartLine(lines: readonly CartLine[], incoming: CartLine): CartLine[] {
  if (incoming.count <= 0) return [...lines];
  const index = lines.findIndex((line) => sameLine(line, incoming));
  if (index === -1) {
    return [...lines, { ...incoming }];
  }
  return lines.map((line, idx) =>
    idx === index ? { ...line, count: line.count + incoming.count } : line,
  );
}

export function decrementCartLine(
  lines: readonly CartLine[],
  target: Pick<CartLine, 'containerId' | 'productId' | 'productRevision'>,
  amount = 1,
): CartLine[] {
  if (amount <= 0) return [...lines];
  const result: CartLine[] = [];
  for (const line of lines) {
    if (
      line.containerId === target.containerId &&
      line.productId === target.productId &&
      line.productRevision === target.productRevision
    ) {
      const nextCount = line.count - amount;
      if (nextCount > 0) {
        result.push({ ...line, count: nextCount });
      }
    } else {
      result.push(line);
    }
  }
  return result;
}

export function cartTotalCents(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPriceInclVatCents * line.count, 0);
}

export function cartItemCount(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.count, 0);
}

export function hasAlcoholicItem(lines: readonly CartLine[]): boolean {
  return lines.some((line) => line.alcoholPercentage > 0 && line.count > 0);
}

export function violatesDebtLimit(
  lines: readonly CartLine[],
  buyerBalanceCents: number | null,
  canGoIntoDebt: boolean,
): boolean {
  if (canGoIntoDebt || buyerBalanceCents === null) return false;
  return buyerBalanceCents - cartTotalCents(lines) < 0;
}
