/** Accept a single address. Recipient separators, display names and URI syntax are excluded. */
const MAILBOX = /^[a-z\d_+-]+(?:\.[a-z\d_+-]+)*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)*$/i;

export function purchaseReportRecipient(email: string | undefined) {
  const address = email?.trim();
  return address && MAILBOX.test(address) ? address : undefined;
}

export function purchaseReportHref(email: string | undefined, subject: string, lines: string[]) {
  const address = purchaseReportRecipient(email);
  if (!address) return undefined;
  const recipient = encodeURIComponent(address).replace('%40', '@');
  const headers = new URLSearchParams({
    subject: subject.replace(/[\r\n]+/g, ' '),
    body: lines.join('\n').replace(/\r\n|\r|\n/g, '\r\n'),
  });
  return `mailto:${recipient}?${headers.toString().replaceAll('+', '%20')}`;
}
