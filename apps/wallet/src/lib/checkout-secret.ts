const CLIENT_SECRET = /^pi_\w+_secret_\w+$/;

const storageKey = (uuid: string) => `sudosos.checkout.${uuid.toLowerCase()}`;

export function rememberCheckoutSecret(uuid: string, clientSecret: string) {
  try {
    sessionStorage.setItem(storageKey(uuid), clientSecret);
  } catch {
    return;
  }
}

export function readCheckoutSecret(uuid: string) {
  try {
    const secret = sessionStorage.getItem(storageKey(uuid));
    return secret && CLIENT_SECRET.test(secret) ? secret : undefined;
  } catch {
    return undefined;
  }
}
