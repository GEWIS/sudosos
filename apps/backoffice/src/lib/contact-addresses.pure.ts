const MAILBOX =
  /^[a-z\d_+-]+(?:\.[a-z\d_+-]+)*@[a-z\d](?:[a-z\d-]*[a-z\d])?(?:\.[a-z\d](?:[a-z\d-]*[a-z\d])?)*$/i;

export function safeEmailAddress(email: string | undefined): string | undefined {
  const address = email?.trim();
  return address && MAILBOX.test(address) ? address : undefined;
}
