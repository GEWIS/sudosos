import type { SessionState } from '@sudosos/api';

/** `/passwordreset?email=<email>&token=<token>`, as the reset email links it. */
export interface ResetLink {
  accountMail: string;
  /** Missing in the mail sent when a user's type changed: then only a new link helps. */
  token: string | null;
}

export interface GewiswebCallbackCredentials {
  token: string;
  /** `null` when this tab did not start the login (another tab, a replayed link). */
  nonce: string | null;
  next: string;
}

export interface GewiswebSignIn {
  next: string;
  attempt: Promise<SessionState>;
}

/**
 * Credentials a route guard read from the address bar before it removed them with a `replace`
 * navigation, so they stay out of history. Create one per router and pass it in the router
 * context: memory only, gone after a reload.
 */
export class CredentialHandoff {
  #resetLink: ResetLink | null = null;
  #gewiswebCallback: GewiswebCallbackCredentials | null = null;
  #gewiswebSignIn: GewiswebSignIn | null = null;

  public holdResetLink(link: ResetLink): void {
    this.#resetLink = link;
  }

  public resetLink(): ResetLink | null {
    return this.#resetLink;
  }

  public clearResetLink(): void {
    this.#resetLink = null;
  }

  public holdGewiswebCallback(credentials: GewiswebCallbackCredentials): void {
    this.#gewiswebCallback = credentials;
    this.#gewiswebSignIn = null;
  }

  /**
   * Sign in with the held GEWIS Web credentials, which this consumes. Concurrent loader runs
   * while the attempt is in flight get the same attempt instead of signing in twice. Once the
   * attempt settles (fulfills or rejects), the reference is dropped so no resolved session
   * (holding a JWT) or failed attempt is retained. Returns `null` when nothing usable was held.
   */
  public signInWithGewisweb(
    signIn: (credentials: { token: string; nonce: string }) => Promise<SessionState>,
  ): GewiswebSignIn | null {
    const held = this.#gewiswebCallback;
    this.#gewiswebCallback = null;
    if (held?.nonce) {
      const attempt = signIn({ token: held.token, nonce: held.nonce });
      const entry: GewiswebSignIn = { next: held.next, attempt };
      this.#gewiswebSignIn = entry;
      const clearIfCurrent = () => {
        if (this.#gewiswebSignIn === entry) {
          this.#gewiswebSignIn = null;
        }
      };
      void attempt.then(clearIfCurrent, clearIfCurrent);
    }
    return this.#gewiswebSignIn;
  }

  public clearGewiswebCallback(): void {
    this.#gewiswebCallback = null;
    this.#gewiswebSignIn = null;
  }
}
