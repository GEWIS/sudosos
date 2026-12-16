import type { SessionState } from '@sudosos/api';

export interface ResetLink {
  accountMail: string;
  token: string | null;
}

export interface GewiswebCallbackCredentials {
  token: string;
  nonce: string | null;
  next: string;
}

export interface GewiswebSignIn {
  next: string;
  attempt: Promise<SessionState>;
}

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
