import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const fixturesDir = path.dirname(fileURLToPath(import.meta.url));
const e2eDir = path.resolve(fixturesDir, '..');
const repoRoot = path.resolve(e2eDir, '..');
const backendDir = path.join(repoRoot, 'backend');
const tsNodeBin = path.join(backendDir, 'node_modules', '.bin', 'ts-node');

export interface VerifyEnvironment {
  backendUrl: string;
  walletUrl: string;
  posUrl: string;
  backofficeUrl: string;
  gewisdbStubUrl: string;
  mailUrl: string;
  noStripeUrl: string;
  stripeProcessingFile: string;
  scenarioUrl: string;
  dataDir: string;
  proofDir: string;
}

let cachedWorkers: VerifyEnvironment[] | null = null;

function workerPool(): VerifyEnvironment[] | null {
  if (cachedWorkers !== null) return cachedWorkers;
  const raw = process.env.VERIFY_WORKERS_JSON;
  if (!raw) return null;
  cachedWorkers = JSON.parse(raw) as VerifyEnvironment[];
  return cachedWorkers;
}

export function getVerifyEnv(): VerifyEnvironment {
  const pool = workerPool();
  if (pool && pool.length > 0) {
    const rawIndex = Number(process.env.TEST_PARALLEL_INDEX ?? '0');
    const index = Number.isInteger(rawIndex) && rawIndex >= 0 ? rawIndex % pool.length : 0;
    const entry = pool[index];
    if (entry) return entry;
  }
  return {
    backendUrl: process.env.VERIFY_BACKEND_URL ?? 'http://127.0.0.1:3100/v1',
    walletUrl: process.env.VERIFY_WALLET_URL ?? 'http://127.0.0.1:5373',
    posUrl: process.env.VERIFY_POS_URL ?? 'http://127.0.0.1:5374',
    backofficeUrl: process.env.VERIFY_BACKOFFICE_URL ?? 'http://127.0.0.1:5375/backoffice/',
    gewisdbStubUrl: process.env.VERIFY_GEWISDB_STUB_URL ?? '',
    mailUrl: process.env.VERIFY_MAIL_URL ?? '',
    noStripeUrl: process.env.VERIFY_NO_STRIPE ?? '',
    stripeProcessingFile: process.env.VERIFY_STRIPE_PROCESSING_FILE ?? '',
    scenarioUrl: process.env.VERIFY_SCENARIO_URL ?? '',
    dataDir: process.env.VERIFY_DATA_DIR ?? path.join(backendDir, 'data'),
    proofDir: process.env.VERIFY_PROOF_DIR ?? path.join(e2eDir, 'proof', 'latest'),
  };
}

export async function runScenario<T>(args: string[]): Promise<T> {
  const { scenarioUrl } = getVerifyEnv();
  if (scenarioUrl) {
    const response = await fetch(scenarioUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ args }),
    });
    const body = (await response.json()) as { ok?: boolean; payload?: T; error?: string };
    if (!response.ok || body.ok !== true) {
      throw new Error(body.error ?? `Scenario server failed for args: ${args.join(' ')}`);
    }
    return body.payload as T;
  }

  const compiled = process.env.VERIFY_SCENARIO_JS;
  const [command, prefix] = compiled ? [process.execPath, [compiled]] : [tsNodeBin, ['-T', 'cli/scenario.ts']];
  const { stdout } = await execFileAsync(command, [...prefix, ...args], {
    cwd: backendDir,
    env: {
      ...process.env,
      NODE_NO_WARNINGS: '1',
    },
    maxBuffer: 10 * 1024 * 1024,
  });

  const lines = stdout
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const lastLine = lines.at(-1);
  if (!lastLine) {
    throw new Error(`Scenario CLI produced empty stdout for args: ${args.join(' ')}`);
  }
  return JSON.parse(lastLine) as T;
}

export interface ArrangedUserResult {
  ok: true;
  user: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    type: string;
    active: boolean;
  };
  credentials: {
    email: string;
    password: string;
    pin: string;
  };
  balanceCents: number;
}

export interface ArrangedPaymentRequestResult {
  ok: true;
  paymentRequest: {
    uuid: string;
    status: string;
    amount: { amount: number; currency: string; precision: number };
    expiresAt: string;
    description: string | null;
    paidAt: string | null;
    cancelledAt: string | null;
  };
}

export type PaymentRequestState =
  | 'pending'
  | 'expired'
  | 'cancelled'
  | 'paid-online'
  | 'paid-marked';

export interface InspectedPaymentRequestResult {
  ok: true;
  paymentRequest: ArrangedPaymentRequestResult['paymentRequest'] & {
    for: { id: number };
    createdBy: { id: number };
    cancelledBy: { id: number } | null;
    fulfilledBy: { id: number } | null;
  };
  transfers: Array<{
    amountCents: number;
    fromId: number | null;
    toId: number | null;
    description: string;
  }>;
  checkouts: Array<{ stripeId: string; cancelledWithApi: boolean }>;
  audits: Array<{ action: string; actorId: number | null; changes: Record<string, unknown> | null }>;
  balanceCents: number;
  fineCents: number;
}

export interface InspectedUserResult {
  ok: true;
  user: {
    id: number;
    email: string;
    active: boolean;
    deleted: boolean;
    extensiveDataProcessing: boolean;
    lastSeen: string | null;
    tosStatus: 'ACCEPTED' | 'NOT_ACCEPTED' | 'NOT_REQUIRED';
  };
  balanceCents: number;
}

export interface ArrangedResetTokenResult {
  ok: true;
  accountMail: string;
  token: string;
  expires: string;
}

export interface InspectedResetTokenResult {
  ok: true;
  userExists: boolean;
  resetToken: { hash: string; expires: string } | null;
  resetTokens: Array<{ hash: string; expires: string }>;
}

export interface ArrangedQrSessionResult {
  ok: true;
  sessionId: string;
  pointOfSale: { id: number; name: string };
}

export interface InspectedQrSessionResult {
  ok: true;
  status: 'PENDING' | 'CONFIRMED' | 'EXPIRED' | 'CANCELLED';
  userId: number | null;
}

export interface BalanceVerificationResult {
  ok: boolean;
  checkedUsers: number;
  drifts: Array<{
    userId: number;
    recomputedCents: number;
    serviceCents: number;
  }>;
}

export interface ProfileMemberResult {
  ok: true;
  user: {
    id: number;
    email: string;
    type: string;
    nickname: string | null;
  };
  memberId: number;
}

export interface ArrangedOrganMemberResult {
  ok: true;
  userId: number;
  organ: {
    id: number;
    firstName: string;
    deleted: boolean;
  };
}

export interface ArrangedCustomRoleResult {
  ok: true;
  userId: number;
  role: {
    id: number;
    name: string;
  };
  permissionsCount: number;
}

export interface AccessRoleResult {
  id: number;
  name: string;
}

export interface InspectedRolePermission {
  action: string;
  relation: string;
  entity: string;
  attributes: string[];
}

export interface InspectedRole {
  id: number;
  name: string;
  systemDefault: boolean;
  permissions: InspectedRolePermission[];
  userIds: number[];
}

export interface ArrangedPosLesserTokenResult {
  ok: true;
  userId: number;
  pin: string;
  posId: number;
  posUserId: number;
  posName: string;
  apiKey: string;
}

export interface ArrangedUserFineResult {
  ok: true;
  userId: number;
  balanceCents: number;
  fineCents: number;
  waivedCents: number;
}

export interface ArrangedSharedOrganSaleResult {
  ok: true;
  transactionId: number;
  buyerId: number;
  sellerOrganId: number;
  posOrganId: number;
  posId: number;
  priceCents: number;
}

export interface BannerFixture {
  id: number;
  name: string;
  image: string | null;
  duration: number;
  active: boolean;
  startDate: string;
  endDate: string;
  imageExists: boolean;
}

export interface ArrangedBannersResult {
  ok: true;
  prefix: string;
  banners: BannerFixture[];
}

export interface InspectedBannersResult {
  ok: true;
  banners: BannerFixture[];
  imageCount: number;
}

export interface ServerSettingsResult {
  ok: true;
  maintenanceMode: boolean;
  wrappedEnabled: boolean;
  serviceMessage: string;
  openingCategories: { beforeAlcoholTimeId: number | null; fromAlcoholTimeId: number | null };
}

export interface ArrangedSyncLdapUserResult {
  ok: true;
  userId: number;
  type: string;
}

export interface InspectedSyncTargetResult {
  ok: true;
  userId: number;
  type: string;
  firstName: string;
  lastName: string;
  email: string;
  active: boolean;
  deleted: boolean;
  memberId: number | null;
  memberLinked: boolean;
  ldapLinked: boolean;
  ldapUuid: string | null;
  balanceCents: number;
}

export const GEWISDB_STUB_MEMBER_IDS = {
  passed: 9101,
  expired: 9102,
  deleted: 9103,
  failing: 9104,
} as const;

const cachedAdminTokens = new Map<string, string>();

async function getAdminToken(backendUrl: string): Promise<string> {
  const cached = cachedAdminTokens.get(backendUrl);
  if (cached) return cached;
  const loginRes = await fetch(`${backendUrl}/authentication/mock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: 1, nonce: randomUUID() }),
  });
  if (!loginRes.ok) {
    throw new Error(`Admin mock login for setMaintenance failed with ${loginRes.status}`);
  }
  const { token } = (await loginRes.json()) as { token?: string };
  if (!token) {
    throw new Error('Admin mock login for setMaintenance returned no JWT token');
  }
  cachedAdminTokens.set(backendUrl, token);
  return token;
}

export const scenario = {
  reset() {
    return runScenario<{ ok: true; seededUsers: number }>(['reset']);
  },

  arrangeUser(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    type?: 'LOCAL_USER' | 'LOCAL_ADMIN' | 'MEMBER' | 'INVOICE';
    password?: string;
    pin?: string;
    balanceCents?: number;
    canGoIntoDebt?: boolean;
    skipTos?: boolean;
    inactive?: boolean;
    testLogin?: boolean;
  }) {
    const args = ['arrange-user', '--email', params.email];
    if (params.firstName) args.push('--first-name', params.firstName);
    if (params.lastName) args.push('--last-name', params.lastName);
    if (params.type) args.push('--type', params.type);
    if (params.password) args.push('--password', params.password);
    if (params.pin) args.push('--pin', params.pin);
    if (params.balanceCents !== undefined) args.push('--balance', String(params.balanceCents));
    if (params.canGoIntoDebt) args.push('--can-go-into-debt');
    if (params.skipTos) args.push('--skip-tos');
    if (params.inactive) args.push('--inactive');
    if (params.testLogin) args.push('--test-login');
    return runScenario<ArrangedUserResult>(args);
  },

  profileMember(params: { email: string; memberId: number; nickname?: string }) {
    const args = ['profile-member', '--email', params.email, '--member-id', String(params.memberId)];
    if (params.nickname !== undefined) args.push('--nickname', params.nickname);
    return runScenario<ProfileMemberResult>(args);
  },

  profileNfc(params: { email: string; code: string }) {
    return runScenario<{ ok: true; nfcCode: string }>([
      'profile-nfc',
      '--email',
      params.email,
      '--code',
      params.code,
    ]);
  },

  arrangeOrganMember(params: { email: string; organName: string; deletedOrgan?: boolean }) {
    const args = ['arrange-organ-member', '--email', params.email, '--organ-name', params.organName];
    if (params.deletedOrgan) args.push('--deleted-organ');
    return runScenario<ArrangedOrganMemberResult>(args);
  },

  arrangeCustomRole(params: {
    email: string;
    roleName: string;
    permissions?: readonly string[];
  }) {
    const args = ['arrange-custom-role', '--email', params.email, '--role-name', params.roleName];
    for (const permission of params.permissions ?? []) {
      args.push('--permission', permission);
    }
    return runScenario<ArrangedCustomRoleResult>(args);
  },

  accessRole(params: { name: string; permissions?: readonly string[]; ldapGroup?: string }) {
    const args = ['access-role', '--name', params.name];
    for (const permission of params.permissions ?? []) {
      args.push('--permission', permission);
    }
    if (params.ldapGroup !== undefined) args.push('--ldap-group', params.ldapGroup);
    return runScenario<AccessRoleResult>(args);
  },

  inspectRole(name: string) {
    return runScenario<InspectedRole | null>(['inspect-role', '--name', name]);
  },

  arrangeApiKey(params: {
    name: string;
    createdByEmail: string;
    scopes: readonly string[] | 'all';
    expiresInDays?: number;
    lastUsedDaysAgo?: number;
  }) {
    const args = ['arrange-api-key', '--name', params.name, '--created-by-email', params.createdByEmail];
    if (params.scopes === 'all') args.push('--all-scopes');
    else for (const scope of params.scopes) args.push('--scope', scope);
    if (params.expiresInDays !== undefined) args.push(`--expires-in-days=${params.expiresInDays}`);
    if (params.lastUsedDaysAgo !== undefined) {
      args.push('--last-used-days-ago', String(params.lastUsedDaysAgo));
    }
    return runScenario<ArrangedApiKeyResult>(args);
  },

  inspectApiKey(name: string) {
    return runScenario<InspectedApiKey | null>(['inspect-api-key', '--name', name]);
  },

  arrangePosLesserToken(params: { email: string; pin?: string; posName?: string }) {
    const args = ['arrange-pos-lesser-token', '--email', params.email];
    if (params.pin !== undefined) args.push('--pin', params.pin);
    if (params.posName !== undefined) args.push('--pos-name', params.posName);
    return runScenario<ArrangedPosLesserTokenResult>(args);
  },

  arrangeUserFine(params: {
    email: string;
    debtCents: number;
    fineCents: number;
    waivedCents?: number;
  }) {
    const args = [
      'arrange-user-fine',
      '--email',
      params.email,
      '--debt-cents',
      String(params.debtCents),
      '--fine-cents',
      String(params.fineCents),
    ];
    if (params.waivedCents !== undefined) {
      args.push('--waived-cents', String(params.waivedCents));
    }
    return runScenario<ArrangedUserFineResult>(args);
  },

  arrangeSharedOrganSale(params: {
    buyerEmail: string;
    sellerOrganName: string;
    posOrganName: string;
    priceCents: number;
    productName?: string;
    buyerCreditCents?: number;
  }) {
    const args = [
      'arrange-shared-organ-sale',
      '--buyer-email',
      params.buyerEmail,
      '--seller-organ-name',
      params.sellerOrganName,
      '--pos-organ-name',
      params.posOrganName,
      '--price-cents',
      String(params.priceCents),
    ];
    if (params.productName !== undefined) {
      args.push('--product-name', params.productName);
    }
    if (params.buyerCreditCents !== undefined) {
      args.push('--buyer-credit-cents', String(params.buyerCreditCents));
    }
    return runScenario<ArrangedSharedOrganSaleResult>(args);
  },

  updateUser(params: { email: string; firstName?: string; lastName?: string }) {
    const args = ['update-user', '--email', params.email];
    if (params.firstName !== undefined) args.push('--first-name', params.firstName);
    if (params.lastName !== undefined) args.push('--last-name', params.lastName);
    return runScenario<{ ok: true; user: { id: number; firstName: string; lastName: string } }>(args);
  },

  deleteUser(email: string) {
    return runScenario<{ ok: true; user: { id: number; deleted: boolean } }>([
      'delete-user',
      '--email',
      email,
    ]);
  },

  inspectUser(email: string) {
    return runScenario<InspectedUserResult>(['inspect-user', '--email', email]);
  },

  arrangeResetToken(params: { email: string; expired?: boolean }) {
    const args = ['arrange-reset-token', '--email', params.email];
    if (params.expired) args.push('--expired');
    return runScenario<ArrangedResetTokenResult>(args);
  },

  inspectResetToken(email: string) {
    return runScenario<InspectedResetTokenResult>(['inspect-reset-token', '--email', email]);
  },

  async setMaintenance(enabled: boolean): Promise<{ ok: true; maintenanceMode: boolean }> {
    const { backendUrl } = getVerifyEnv();
    const token = await getAdminToken(backendUrl);
    const updateRes = await fetch(`${backendUrl}/server-settings/maintenance-mode`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ enabled }),
    });
    if (!updateRes.ok) {
      throw new Error(`PUT /server-settings/maintenance-mode failed with ${updateRes.status}`);
    }
    return { ok: true, maintenanceMode: enabled };
  },

  setWrappedEnabled(enabled: boolean) {
    return runScenario<ServerSettingsResult>(['set-wrapped-enabled', enabled ? '--on' : '--off']);
  },

  setServiceMessage(message: string) {
    return runScenario<ServerSettingsResult>(['set-service-message', '--message', message]);
  },

  clearOpeningCategories() {
    return runScenario<ServerSettingsResult>(['set-opening-categories']);
  },

  inspectServerSettings() {
    return runScenario<ServerSettingsResult>(['inspect-server-settings']);
  },

  arrangeSyncLdapUser(params: {
    email: string;
    type?: 'MEMBER' | 'ORGAN' | 'INTEGRATION';
    uuid?: string;
  }) {
    const args = [
      'arrange-sync-ldap-user',
      '--email',
      params.email,
      '--uuid',
      params.uuid ?? randomUUID().replace(/-/g, ''),
    ];
    if (params.type) args.push('--type', params.type);
    return runScenario<ArrangedSyncLdapUserResult>(args);
  },

  inspectSyncTarget(email: string) {
    return runScenario<InspectedSyncTargetResult>(['inspect-sync-target', '--email', email]);
  },

  async setGewisdbStubHealth(healthy: boolean): Promise<{ healthy: boolean }> {
    const { gewisdbStubUrl } = getVerifyEnv();
    if (!gewisdbStubUrl) throw new Error('VERIFY_GEWISDB_STUB_URL is not set.');
    const res = await fetch(`${gewisdbStubUrl}/control`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ healthy }),
    });
    if (!res.ok) {
      throw new Error(`GEWISDB stub control failed with ${res.status}`);
    }
    return (await res.json()) as { healthy: boolean };
  },

  arrangeQrSession(params: { name?: string; cancelled?: boolean } = {}) {
    const args = ['arrange-qr-session'];
    if (params.name) args.push('--name', params.name);
    if (params.cancelled) args.push('--cancelled');
    return runScenario<ArrangedQrSessionResult>(args);
  },

  inspectQrSession(sessionId: string) {
    return runScenario<InspectedQrSessionResult>(['inspect-qr-session', '--session-id', sessionId]);
  },

  arrangePaymentRequest(params: {
    forUserId: number;
    createdByUserId?: number;
    amountCents: number;
    expiresHours?: number;
    expiresSeconds?: number;
    description?: string;
    state?: PaymentRequestState;
    actorUserId?: number;
    reason?: string;
    createdAt?: string;
  }) {
    const args = [
      'arrange-payment-request',
      '--for-user',
      String(params.forUserId),
      '--amount',
      String(params.amountCents),
    ];
    if (params.createdByUserId !== undefined) {
      args.push('--created-by', String(params.createdByUserId));
    }
    if (params.expiresHours !== undefined) {
      args.push('--expires-hours', String(params.expiresHours));
    }
    if (params.description !== undefined) {
      args.push('--description', params.description);
    }
    if (params.expiresSeconds !== undefined) {
      args.push('--expires-seconds', String(params.expiresSeconds));
    }
    if (params.state !== undefined) args.push('--state', params.state);
    if (params.actorUserId !== undefined) args.push('--actor-user', String(params.actorUserId));
    if (params.reason !== undefined) args.push('--reason', params.reason);
    if (params.createdAt !== undefined) args.push('--created-at', params.createdAt);
    return runScenario<ArrangedPaymentRequestResult>(args);
  },

  transitionPaymentRequest(params: {
    uuid: string;
    state: PaymentRequestState;
    actorUserId: number;
  }) {
    return runScenario<ArrangedPaymentRequestResult>([
      'transition-payment-request',
      '--id',
      params.uuid,
      '--state',
      params.state,
      '--actor-user',
      String(params.actorUserId),
    ]);
  },

  inspectPaymentRequest(uuid: string) {
    return runScenario<InspectedPaymentRequestResult>(['inspect-payment-request', '--id', uuid]);
  },

  verifyBalances(userId?: number) {
    const args = ['verify-balances'];
    if (userId !== undefined) args.push('--user-id', String(userId));
    return runScenario<BalanceVerificationResult>(args);
  },

  arrangeBanners(params: { prefix?: string; extra?: number; adminEmail?: string } = {}) {
    const args = ['arrange-banners'];
    if (params.prefix) args.push('--prefix', params.prefix);
    if (params.extra !== undefined) args.push('--extra', String(params.extra));
    if (params.adminEmail) args.push('--admin-email', params.adminEmail);
    return runScenario<ArrangedBannersResult>(args);
  },

  inspectBanners(params: { name?: string; prefix?: string } = {}) {
    const args = ['inspect-banners'];
    if (params.name !== undefined) args.push('--name', params.name);
    if (params.prefix !== undefined) args.push('--prefix', params.prefix);
    return runScenario<InspectedBannersResult>(args);
  },

  inspectBannerFile(filename: string) {
    return runScenario<{ ok: true; filename: string; exists: boolean }>([
      'inspect-banner-file',
      '--filename',
      filename,
    ]);
  },

  cleanupBanners(prefix?: string) {
    const args = ['cleanup-banners'];
    if (prefix) args.push('--prefix', prefix);
    return runScenario<{ ok: true; prefix: string; deleted: Array<{ id: number; name: string }> }>(args);
  },

  arrangeCatalogOrgan(params: { name: string; selfService?: boolean; deleted?: boolean }) {
    const args = ['arrange-catalog-organ', '--name', params.name];
    if (params.selfService) args.push('--self-service');
    if (params.deleted) args.push('--deleted');
    return runScenario<ArrangedCatalogOrganResult>(args);
  },

  arrangeOctober(params: { bramLeaves?: boolean; bacPayoutTwice?: boolean } = {}) {
    const args = ['arrange-october'];
    if (params.bramLeaves) args.push('--bram-leaves');
    if (params.bacPayoutTwice) args.push('--bac-payout-twice');
    return runScenario<ArrangedOctoberResult>(args);
  },

  setHighVatGroup(vatGroupId: number) {
    return runScenario<{ ok: true; vatGroupId: number }>([
      'set-high-vat-group',
      '--vat-group-id',
      String(vatGroupId),
    ]);
  },

  arrangeVatGroup(params: {
    name: string;
    percentage: number;
    hidden?: boolean;
    deleted?: boolean;
  }) {
    const args = [
      'arrange-vat-group',
      '--name',
      params.name,
      '--percentage',
      String(params.percentage),
    ];
    if (params.hidden) args.push('--hidden');
    if (params.deleted) args.push('--deleted');
    return runScenario<ArrangedVatGroupResult>(args);
  },

  arrangeProductCategory(params: { name: string; parentName?: string }) {
    const args = ['arrange-product-category', '--name', params.name];
    if (params.parentName) args.push('--parent-name', params.parentName);
    return runScenario<ArrangedProductCategoryResult>(args);
  },

  arrangeProduct(params: {
    name: string;
    organName: string;
    priceCents: number;
    vatName: string;
    categoryName: string;
    alcohol?: number;
    featured?: boolean;
    preferred?: boolean;
    priceList?: boolean;
  }) {
    const args = [
      'arrange-product',
      '--name',
      params.name,
      '--organ-name',
      params.organName,
      '--price-cents',
      String(params.priceCents),
      '--vat-name',
      params.vatName,
      '--category-name',
      params.categoryName,
    ];
    if (params.alcohol !== undefined) args.push('--alcohol', String(params.alcohol));
    if (params.featured) args.push('--featured');
    if (params.preferred) args.push('--preferred');
    if (params.priceList) args.push('--price-list');
    return runScenario<ArrangedProductResult>(args);
  },

  arrangeContainer(params: {
    name: string;
    organName: string;
    isPublic?: boolean;
    productIds?: readonly number[];
  }) {
    const args = ['arrange-container', '--name', params.name, '--organ-name', params.organName];
    if (params.isPublic) args.push('--public');
    for (const id of params.productIds ?? []) {
      args.push('--product-id', String(id));
    }
    return runScenario<ArrangedContainerResult>(args);
  },

  inspectCatalog(params: { productId?: number; containerId?: number; categoryId?: number }) {
    const args = ['inspect-catalog'];
    if (params.productId !== undefined) args.push('--product-id', String(params.productId));
    if (params.containerId !== undefined) args.push('--container-id', String(params.containerId));
    if (params.categoryId !== undefined) args.push('--category-id', String(params.categoryId));
    return runScenario<InspectedCatalogResult>(args);
  },

  arrangePos(params: {
    name: string;
    organName: string;
    useAuthentication?: boolean;
    containerIds?: readonly number[];
    cashierRoleNames?: readonly string[];
  }) {
    const args = ['arrange-pos', '--name', params.name, '--organ-name', params.organName];
    if (params.useAuthentication) args.push('--use-authentication');
    for (const id of params.containerIds ?? []) args.push('--container-id', String(id));
    for (const name of params.cashierRoleNames ?? []) args.push('--cashier-role-name', name);
    return runScenario<ArrangedPosResult>(args);
  },

  arrangePosPurchase(params: { posId: number } & ({ buyerEmail: string } | { card: true })) {
    const args = ['arrange-pos-purchase', '--pos-id', String(params.posId)];
    if ('card' in params) args.push('--card');
    else args.push('--buyer-email', params.buyerEmail);
    return runScenario<{ ok: true; transactionId: number; cents: number }>(args);
  },

  inspectPos(posId: number) {
    return runScenario<InspectedPosResult>(['inspect-pos', '--pos-id', String(posId)]);
  },

  deletePos(posId: number) {
    return runScenario<{ ok: true; posId: number }>(['delete-pos', '--pos-id', String(posId)]);
  },

  unpairPos(posId: number) {
    return runScenario<{ ok: true; posId: number }>(['unpair-pos', '--pos-id', String(posId)]);
  },

  inspectTillPairAudit(posId: number) {
    return runScenario<{
      ok: true;
      posId: number;
      entries: Array<{
        id: number;
        actorId: number | null;
        changes: { method?: string; authenticatedAtPointOfSaleId?: number } | null;
      }>;
    }>(['inspect-till-pair-audit', '--pos-id', String(posId)]);
  },

  arrangeCheckout(
    params: {
      selfService?: boolean;
      earlierSales?: boolean;
      lowBalance?: boolean;
      drinks?: boolean;
    } = {},
  ) {
    const args = ['arrange-checkout'];
    if (params.selfService) args.push('--self-service');
    if (params.earlierSales) args.push('--earlier-sales');
    if (params.lowBalance) args.push('--low-balance');
    if (params.drinks) args.push('--drinks');
    return runScenario<ArrangedCheckoutResult>(args);
  },

  arrangeQuickBuy(params: { staffed?: boolean } = {}) {
    const args = ['arrange-quick-buy'];
    if (params.staffed) args.push('--staffed');
    return runScenario<ArrangedQuickBuyResult>(args);
  },

  arrangeQuickBuyPurchases(till: ArrangedQuickBuyResult, purchases: readonly QuickBuyPurchases[]) {
    const { pos, container, products } = till;
    return runScenario<{ ok: true }>([
      'arrange-quick-buy-purchases',
      '--target',
      JSON.stringify({ pos, container, ownerId: pos.ownerId, products }),
      '--purchases',
      JSON.stringify(purchases),
    ]);
  },

  inspectQuickBuy(posId: number) {
    return runScenario<{
      ok: true;
      spots: { userId: number | null; productId: number; spot: number }[];
    }>(['inspect-quick-buy', '--pos-id', String(posId)]);
  },

  arrangeCheckoutMembers(params: { posId: number; keep: number; count: number; left?: number[] }) {
    const { posId, keep, count, left = [] } = params;
    const args = ['arrange-checkout-members'];
    args.push('--pos-id', String(posId), '--keep', String(keep), '--count', String(count));
    if (left.length > 0) args.push('--left', left.join(','));
    return runScenario<{ ok: true }>(args);
  },

  arrangePosBanners(params: { prefix?: string } = {}) {
    const args = ['arrange-pos-banners'];
    if (params.prefix) args.push('--prefix', params.prefix);
    return runScenario<{ ok: true; banners: BannerFixture[] }>(args);
  },

  arrangeTillToken(params: { posId: number; expiresInDays?: number }) {
    const args = ['arrange-till-token', '--pos-id', String(params.posId)];
    if (params.expiresInDays !== undefined) {
      args.push('--expires-in-days', String(params.expiresInDays));
    }
    return runScenario<ArrangedTillTokenResult>(args);
  },

  expireTillPairing(sessionId: string) {
    return runScenario<TillPairingResult>(['expire-till-pairing', '--session-id', sessionId]);
  },

  inspectTillPairing(sessionId: string) {
    return runScenario<TillPairingResult>(['inspect-till-pairing', '--session-id', sessionId]);
  },

  arrangeInvoiceSale(params: {
    buyerEmail: string;
    items: ReadonlyArray<{ rate: number; priceCents: number; qty?: number; name?: string }>;
    sellerOrganName?: string;
    posName?: string;
    paidByTerminal?: boolean;
    createdAt?: string;
  }) {
    const args = ['arrange-invoice-sale', '--buyer-email', params.buyerEmail];
    if (params.sellerOrganName) args.push('--seller-organ-name', params.sellerOrganName);
    if (params.posName) args.push('--pos-name', params.posName);
    for (const item of params.items) {
      const parts = [String(item.rate), String(item.priceCents)];
      if (item.qty !== undefined || item.name !== undefined) {
        parts.push(String(item.qty ?? 1));
      }
      if (item.name !== undefined) {
        parts.push(item.name);
      }
      args.push('--item', parts.join(':'));
    }
    if (params.paidByTerminal) args.push('--paid-by-terminal');
    if (params.createdAt) args.push('--created-at', params.createdAt);
    return runScenario<ArrangedInvoiceSaleResult>(args);
  },

  arrangeInvoice(params: {
    recipientEmail: string;
    reference: string;
    description?: string;
    transactionIds?: readonly number[];
    amountCents?: number;
    date?: string;
    addressee?: string;
    attention?: string;
    street?: string;
    postalCode?: string;
    city?: string;
    country?: string;
    state?: 'CREATED' | 'SENT' | 'PAID' | 'DELETED';
    driftCents?: number;
    count?: number;
  }) {
    const args = [
      'arrange-invoice',
      '--recipient-email',
      params.recipientEmail,
      '--reference',
      params.reference,
    ];
    if (params.description !== undefined) args.push('--description', params.description);
    for (const id of params.transactionIds ?? []) {
      args.push('--transaction-id', String(id));
    }
    if (params.amountCents !== undefined) args.push('--amount-cents', String(params.amountCents));
    if (params.date !== undefined) args.push('--date', params.date);
    if (params.addressee !== undefined) args.push('--addressee', params.addressee);
    if (params.attention !== undefined) args.push('--attention', params.attention);
    if (params.street !== undefined) args.push('--street', params.street);
    if (params.postalCode !== undefined) args.push('--postal-code', params.postalCode);
    if (params.city !== undefined) args.push('--city', params.city);
    if (params.country !== undefined) args.push('--country', params.country);
    if (params.state !== undefined) args.push('--state', params.state);
    if (params.driftCents !== undefined) args.push('--drift-cents', String(params.driftCents));
    if (params.count !== undefined) args.push('--count', String(params.count));
    return runScenario<ArrangedInvoiceResult>(args);
  },

  inspectInvoice(params: { invoiceId?: number; recipientEmail?: string } = {}) {
    const args = ['inspect-invoice'];
    if (params.invoiceId !== undefined) args.push('--invoice-id', String(params.invoiceId));
    if (params.recipientEmail !== undefined) args.push('--recipient-email', params.recipientEmail);
    return runScenario<InspectedInvoiceResult>(args);
  },

  arrangePayoutRequest(params: {
    forUserId: number;
    createdById?: number;
    actorUserId?: number;
    bankAccountName?: string;
    bankAccountNumber?: string;
    state?: 'created' | 'approved' | 'denied' | 'cancelled';
    createdAt?: string;
    markRequesterDeleted?: boolean;
    closeAccount?: boolean;
  }) {
    const args = ['arrange-payout-request', '--for-user', String(params.forUserId)];
    if (params.createdById !== undefined) args.push('--created-by', String(params.createdById));
    if (params.actorUserId !== undefined) args.push('--actor-user', String(params.actorUserId));
    if (params.bankAccountName !== undefined) args.push('--bank-account-name', params.bankAccountName);
    if (params.bankAccountNumber !== undefined)
      args.push('--bank-account-number', params.bankAccountNumber);
    if (params.state !== undefined) args.push('--state', params.state);
    if (params.createdAt !== undefined) args.push('--created-at', params.createdAt);
    if (params.markRequesterDeleted) args.push('--mark-requester-deleted');
    if (params.closeAccount) args.push('--close-account');
    return runScenario<ArrangedPayoutRequestResult>(args);
  },

  transitionPayoutRequest(params: {
    id: number;
    state: 'approved' | 'denied' | 'cancelled';
    actorUserId: number;
    seenAmountCents?: number;
  }) {
    const args = [
      'transition-payout-request',
      '--id',
      String(params.id),
      '--state',
      params.state,
      '--actor-user',
      String(params.actorUserId),
    ];
    if (params.seenAmountCents !== undefined)
      args.push('--seen-amount', String(params.seenAmountCents));
    return runScenario<TransitionedPayoutRequestResult>(args);
  },

  inspectPayoutRequest(id: number) {
    return runScenario<InspectedPayoutRequestResult>(['inspect-payout-request', '--id', String(id)]);
  },

  arrangeSellerPayout(params: {
    organId: number;
    actorUserId?: number;
    startDate: string;
    endDate: string;
    reference: string;
    reversed?: boolean;
    skipPdf?: boolean;
  }) {
    const args = [
      'arrange-seller-payout',
      '--organ-id',
      String(params.organId),
      '--start-date',
      params.startDate,
      '--end-date',
      params.endDate,
      '--reference',
      params.reference,
    ];
    if (params.actorUserId !== undefined) args.push('--actor-user', String(params.actorUserId));
    if (params.reversed) args.push('--reversed');
    if (params.skipPdf) args.push('--skip-pdf');
    return runScenario<ArrangedSellerPayoutResult>(args);
  },

  inspectSellerPayout(id: number) {
    return runScenario<InspectedSellerPayoutResult>(['inspect-seller-payout', '--id', String(id)]);
  },

  arrangeTillSales(params: {
    sales: Array<{
      buyerEmail?: string;
      buyerId?: number;
      cashierEmail?: string;
      cashierId?: number;
      at?: string;
      items: Array<{ product: string; amount: number }>;
    }>;
  }) {
    return runScenario<ArrangedTillSalesResult>([
      'arrange-till-sales',
      '--sales',
      JSON.stringify(params.sales),
    ]);
  },

  arrangeTransactionLock(params: {
    transactionId: number;
    terminal?: boolean;
    invoiced?: boolean;
    deletedTill?: boolean;
    deletedContainer?: boolean;
    sellerPayout?: boolean;
    containerId?: number;
    containerName?: string;
    sellerId?: number;
    start?: string;
    end?: string;
    reference?: string;
  }) {
    const args = ['arrange-transaction-lock', '--transaction-id', String(params.transactionId)];
    if (params.terminal) args.push('--terminal');
    if (params.invoiced) args.push('--invoiced');
    if (params.deletedTill) args.push('--deleted-till');
    if (params.deletedContainer) args.push('--deleted-container');
    if (params.sellerPayout) args.push('--seller-payout');
    if (params.containerId !== undefined) args.push('--container-id', String(params.containerId));
    if (params.containerName !== undefined) args.push('--container-name', params.containerName);
    if (params.sellerId !== undefined) args.push('--seller-id', String(params.sellerId));
    if (params.start !== undefined) args.push('--start', params.start);
    if (params.end !== undefined) args.push('--end', params.end);
    if (params.reference !== undefined) args.push('--reference', params.reference);
    return runScenario<ArrangedTransactionLockResult>(args);
  },

  arrangeTransfers(params: {
    annaEmail: string;
    bramEmail: string;
    carlaEmail: string;
    lastMonth?: string;
    thisMonth?: string;
  }) {
    const args = [
      'arrange-transfers',
      '--kinds',
      '--anna-email',
      params.annaEmail,
      '--bram-email',
      params.bramEmail,
      '--carla-email',
      params.carlaEmail,
    ];
    if (params.lastMonth !== undefined) args.push('--last-month', params.lastMonth);
    if (params.thisMonth !== undefined) args.push('--this-month', params.thisMonth);
    return runScenario<ArrangedTransfersResult>(args);
  },

  inspectTransaction(id: number) {
    return runScenario<InspectedTransactionResult>(['inspect-transaction', '--id', String(id)]);
  },

  inspectTransfer(id: number) {
    return runScenario<InspectedTransferResult>(['inspect-transfer', '--id', String(id)]);
  },

  arrangeDebtor(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    type: 'MEMBER' | 'LOCAL_USER' | 'LOCAL_ADMIN' | 'INVOICE' | 'ORGAN';
    balanceHistory: Array<{ at: string; cents: number }>;
    inactive?: boolean;
    nfc?: boolean;
    deleted?: boolean;
  }) {
    const args = [
      'arrange-debtor',
      '--email',
      params.email,
      '--type',
      params.type,
      '--balance-history',
      params.balanceHistory.map(({ at, cents }) => `${at}=${cents}`).join(','),
    ];
    if (params.firstName !== undefined) args.push('--first-name', params.firstName);
    if (params.lastName !== undefined) args.push('--last-name', params.lastName);
    if (params.inactive) args.push('--inactive');
    if (params.nfc) args.push('--nfc');
    if (params.deleted) args.push('--deleted');
    return runScenario<ArrangedDebtorResult>(args);
  },

  arrangeFineRound(params: { at: string; referenceDate: string; userEmails?: string[] }) {
    return runScenario<ArrangedFineRoundResult>([
      'arrange-fine-round',
      '--at',
      params.at,
      '--reference-date',
      params.referenceDate,
      ...(params.userEmails ?? []).flatMap((email) => ['--user', email]),
    ]);
  },

  arrangeWaiver(params: { email: string; totalCents: number; at: string }) {
    return runScenario<ArrangedWaiverResult>([
      'arrange-waiver',
      '--email',
      params.email,
      '--total-cents',
      String(params.totalCents),
      '--at',
      params.at,
    ]);
  },

  arrangeIdleUser(params: {
    email: string;
    firstName?: string;
    lastName?: string;
    balanceCents: number;
    idleYears: number;
    warnedAt?: string;
    chargedAt?: string;
    feeCents?: number;
  }) {
    const args = [
      'arrange-idle-user',
      '--email',
      params.email,
      '--balance-cents',
      String(params.balanceCents),
      '--idle-years',
      String(params.idleYears),
    ];
    if (params.firstName !== undefined) args.push('--first-name', params.firstName);
    if (params.lastName !== undefined) args.push('--last-name', params.lastName);
    if (params.warnedAt !== undefined) args.push('--warned-at', params.warnedAt);
    if (params.chargedAt !== undefined) args.push('--charged-at', params.chargedAt);
    if (params.feeCents !== undefined) args.push('--fee-cents', String(params.feeCents));
    return runScenario<ArrangedIdleUserResult>(args);
  },

  arrangeWriteOff(params: { email: string; at?: string }) {
    const args = ['arrange-write-off', '--email', params.email];
    if (params.at !== undefined) args.push('--at', params.at);
    return runScenario<ArrangedWriteOffResult>(args);
  },

  arrangeDebtReport(params: { kind: DebtReportKind; from: string; to: string; reference: string }) {
    return runScenario<ArrangedDebtReportResult>([
      'arrange-debt-report',
      '--kind',
      params.kind,
      '--from',
      params.from,
      '--to',
      params.to,
      '--reference',
      params.reference,
    ]);
  },

  inspectDebtReport(params: { id: number; kind: DebtReportKind }) {
    return runScenario<InspectedDebtReportResult>([
      'inspect-debt-report',
      '--id',
      String(params.id),
      '--kind',
      params.kind,
    ]);
  },

  inspectDebt(email: string) {
    return runScenario<InspectedDebtResult>(['inspect-debt', '--email', email]);
  },

  inspectFineRounds() {
    return runScenario<InspectedFineRoundsResult>(['inspect-fine-rounds']);
  },

  inspectDebtAudit(params: { entityType: DebtAuditEntityType; entityId: number }) {
    return runScenario<InspectedDebtAuditResult>([
      'inspect-debt-audit',
      '--entity-type',
      params.entityType,
      '--entity-id',
      String(params.entityId),
    ]);
  },

  arrangeAuditEntries(entries: readonly AuditEntryInput[]) {
    return runScenario<ArrangedAuditEntriesResult>([
      'arrange-audit-entries',
      '--entries',
      JSON.stringify(entries),
    ]);
  },
};

export interface ArrangedPayoutRequestResult {
  ok: true;
  id: number;
  payoutRequest: {
    id: number;
    status: 'CREATED' | 'APPROVED' | 'DENIED' | 'CANCELLED';
    amount: { amount: number; currency: string; precision: number };
    bankAccountName: string;
    bankAccountNumber: string;
    closeAccount: boolean;
    requestedBy: { id: number; firstName: string; lastName: string };
    approvedBy?: { id: number; firstName: string; lastName: string };
    statuses: Array<{
      id: number;
      state: 'CREATED' | 'APPROVED' | 'DENIED' | 'CANCELLED';
      changedBy?: { id: number; firstName: string; lastName: string };
    }>;
  };
  requesterBalanceCents: number;
}

export interface TransitionedPayoutRequestResult {
  ok: true;
  payoutRequest: ArrangedPayoutRequestResult['payoutRequest'];
  requesterBalanceCents: number;
}

export interface InspectedPayoutRequestResult {
  ok: true;
  found: boolean;
  payoutRequest: ArrangedPayoutRequestResult['payoutRequest'] | null;
  transferId?: number | null;
  transferAmountCents?: number | null;
  transferDescription?: string | null;
  requesterBalanceCents?: number;
  requesterActive?: boolean;
  requesterDeleted?: boolean;
  closeAccount?: boolean;
  pdfCount?: number;
  auditActions?: string[];
}

export interface CheckoutPerson {
  id: number;
  name: string;
  memberNumber: number;
  pin: string;
}

export interface CheckoutProduct {
  id: number;
  revision: number;
  name: string;
  priceCents: number;
}

export interface ArrangedCheckoutResult {
  ok: true;
  adminId: number;
  pos: { id: number; revision: number; name: string; ownerId: number };
  container: { id: number; revision: number };
  products: Record<
    'cola' | 'colaZero' | 'appleJuice' | 'blond' | 'weizen' | 'bitterballen' | 'toastie',
    CheckoutProduct
  >;
  cashiers: Record<'alice' | 'bob', CheckoutPerson>;
  buyers: Record<
    | 'elias'
    | 'mila'
    | 'nora'
    | 'robin'
    | 'zoe'
    | 'zoeJanssens'
    | 'anna'
    | 'zoran'
    | 'tess'
    | 'wilhelmina',
    CheckoutPerson
  >;
}

export interface ArrangedQuickBuyResult extends Omit<ArrangedCheckoutResult, 'products'> {
  products: ArrangedCheckoutResult['products'] &
    Record<'ipa' | 'radler' | 'fanta' | 'water' | 'chips' | 'nachos', CheckoutProduct>;
}

export interface QuickBuyPurchases {
  buyerId: number;
  product: keyof ArrangedQuickBuyResult['products'];
  count: number;
}

export interface ArrangedPosResult {
  ok: true;
  pos: { id: number; name: string; ownerId: number };
}

export interface InspectedPosResult {
  ok: true;
  pos: {
    id: number;
    name: string;
    useAuthentication: boolean;
    themeOverride: string | null;
    currentRevision: number;
    deletedAt: string | null;
    ownerId: number;
    user: { id: number; type: string; active: boolean; deleted: boolean };
    containerIds: number[];
    cashierRoles: string[];
    auditActions: string[];
  };
}

export interface ArrangedTillTokenResult {
  ok: true;
  posId: number;
  posUserId: number;
  token: string;
}

export interface TillPairingResult {
  ok: true;
  session: {
    sessionId: string;
    status: 'PENDING' | 'APPROVED' | 'EXPIRED' | 'CLOSED';
    failedAttempts: number;
    pointOfSaleId: number | null;
    approvedById: number | null;
    expiresAt: string;
  };
}

export interface ArrangedInvoiceSaleResult {
  ok: true;
  transactionId: number;
  buyerId: number;
  sellerOrganId: number;
  posId: number;
  totalCents: number;
  paidByTerminal: boolean;
  createdAt: string;
}

export interface ArrangedInvoiceResult {
  ok: true;
  invoiceId: number;
  invoiceIds: number[];
  reference: string;
  state: 'CREATED' | 'SENT' | 'PAID' | 'DELETED';
  totalCents: number;
  transferCents: number;
  driftCents: number;
  recipientId: number;
  transactionIds: number[];
}

export interface InspectedInvoiceResult {
  ok: true;
  totalInvoiceCount: number;
  totalTransferCount: number;
  recipientBalanceCents?: number | null;
  invoice?: {
    id: number;
    reference: string;
    description: string;
    addressee: string;
    attention: string | null;
    street: string;
    postalCode: string;
    city: string;
    country: string;
    state: 'CREATED' | 'SENT' | 'PAID' | 'DELETED';
    transferCents: number;
    creditTransferCents: number | null;
    linkedRowCount: number;
    deletedEntryCount: number;
    recipientId: number;
    recipientBalanceCents: number;
    pdfDownloadName: string | null;
    pdfHash: string | null;
  } | null;
}

export interface ArrangedCatalogOrganResult {
  ok: true;
  organ: {
    id: number;
    firstName: string;
    active: boolean;
    deleted: boolean;
    productSelfService: boolean;
  };
}

export interface ArrangedOctoberResult {
  ok: true;
  users: Record<string, number>;
  balances: Record<string, number>;
}

export interface ArrangedVatGroupResult {
  ok: true;
  vatGroup: {
    id: number;
    name: string;
    percentage: number;
    hidden: boolean;
    deleted: boolean;
  };
}

export interface ArrangedProductCategoryResult {
  ok: true;
  category: {
    id: number;
    name: string;
    parentId: number | null;
  };
}

export interface ArrangedProductResult {
  ok: true;
  product: {
    id: number;
    name: string;
    revision: number;
    priceInclVat: { amount: number };
    priceExclVat: { amount: number };
    image?: string | null;
  };
}

export interface ArrangedContainerResult {
  ok: true;
  container: {
    id: number;
    name: string;
    revision: number;
    public: boolean;
  };
}

export interface InspectedCatalogResult {
  ok: true;
  baseFileCount: number;
  product?: {
    id: number;
    currentRevision: number;
    deletedAt: string | null;
    ownerId: number;
    image: string | null;
    auditActions: string[];
  } | null;
  container?: {
    id: number;
    currentRevision: number;
    deletedAt: string | null;
    public: boolean;
    ownerId: number;
    productIds: number[];
    productRevisions: Array<{ id: number; revision: number; amount: number }>;
    auditActions: string[];
  } | null;
  category?: {
    id: number;
    name: string;
    parentId: number | null;
  } | null;
}

export type AuditEntryInput = {
  action: string;
  entityType: string;
  entityId?: string | number;
  changes?: Readonly<Record<string, unknown>>;
  at: string;
} & ({ actorId: number } | { systemActor: string } | { removedAccount: string });

export interface ArrangedAuditEntriesResult {
  ok: true;
  ids: number[];
}

export interface ArrangedTillSalesResult {
  ok: true;
  till: {
    pointOfSaleId: number;
    revision: number;
    products: Array<{ productId: number; name: string; priceCents: number }>;
  };
  sales: Array<{
    transactionId: number;
    buyerId: number;
    buyerEmail: string;
    totalCents: number;
    createdAt: string;
  }>;
}

export interface ArrangedTransactionLockResult {
  ok: true;
  transactionId: number;
  invoiceId?: number;
  terminalPaymentId?: number;
  pointOfSaleId?: number;
  containerId?: number;
  containerName?: string;
  sellerPayoutId?: number;
}

export interface ArrangedTransfersResult {
  ok: true;
  lastMonth: {
    depositTransferId: number;
    fineTransferId: number;
    waiverTransferId: number;
    payoutTransferId: number;
    manualTransferId: number;
  };
  thisMonth: { depositTransferId: number };
  balances: { anna: number; bram: number; carla: number };
}

export interface InspectedTransactionResult {
  ok: true;
  exists: boolean;
  id: number;
  createdAt?: string;
  fromId?: number;
  createdById?: number;
  pointOfSaleId?: number;
  pointOfSaleRevision?: number;
  rows?: Array<{
    toId: number;
    containerId: number;
    productId: number;
    revision: number;
    amount: number;
    priceCents: number;
    invoiceId: number | null;
  }>;
  balances?: Array<{ userId: number; balanceCents: number }>;
  audits?: Array<{ action: string; actorName: string; changes: unknown }>;
}

export interface InspectedTransferResult {
  ok: true;
  exists: boolean;
  id: number;
  description?: string;
  amountCents?: number;
  fromId?: number | null;
  toId?: number | null;
  links?: Record<string, boolean>;
  balances?: Array<{ userId: number; balanceCents: number }>;
  audits?: Array<{ action: string; actorName: string; changes: unknown }>;
}

export interface ArrangedSellerPayoutResult {
  ok: true;
  payout: {
    id: number;
    reference: string;
    startDate: string;
    endDate: string;
    reversedAt: string | null;
    amount: { amount: number; currency: string; precision: number };
    requestedBy: { id: number; firstName: string; lastName: string };
  };
  pdfId: number | null;
  organBalanceCents: number;
}

export interface InspectedSellerPayoutResult {
  ok: true;
  exists: boolean;
  id: number;
  payout?: ArrangedSellerPayoutResult['payout'];
  linkedSubTransactionIds?: number[];
  pdfIds?: number[];
  auditActions?: string[];
  organBalanceCents?: number;
}

export type DebtReportKind = 'fines' | 'inactivity-fees';

export type DebtAuditEntityType =
  | 'Fine'
  | 'FineHandoutEvent'
  | 'UserFineGroup'
  | 'FineReport'
  | 'WriteOff'
  | 'InactiveAdministrativeCost'
  | 'InactiveAdministrativeCostReport';

export interface ArrangedDebtorResult {
  ok: true;
  user: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    type: string;
    active: boolean;
    deleted: boolean;
  };
  balanceHistory: Array<{ at: string; balanceCents: number }>;
  balanceCents: number;
}

export interface ArrangedFineRoundResult {
  ok: true;
  roundId: number;
  createdAt: string;
  referenceDate: string;
  fines: Array<{
    id: number;
    userId: number;
    email: string;
    amountCents: number;
    transferId: number;
  }>;
  movedRoundIds: number[];
}

export interface ArrangedWaiverResult {
  ok: true;
  userId: number;
  fineGroupId: number;
  transferId: number;
  amountCents: number;
  totalCents: number;
  balanceCents: number;
}

export interface ArrangedIdleUserResult {
  ok: true;
  user: { id: number; email: string; firstName: string; lastName: string };
  lastActivity: string;
  warnedAt: string | null;
  fee: { id: number; amountCents: number; transferId: number; createdAt: string } | null;
  balanceCents: number;
}

export interface ArrangedWriteOffResult {
  ok: true;
  writeOffId: number;
  userId: number;
  amountCents: number;
  transferId: number;
  balanceCents: number;
}

export interface InspectedDebtReport {
  id: number;
  fromDate: string;
  toDate: string;
  reference: string;
  createdById: number;
  cancelledAt: string | null;
  count: number;
  handedOutCents?: number;
  waivedCount?: number;
  waivedCents?: number;
  totalInclVatCents: number;
  totalExclVatCents: number;
  vatCents: number;
  vatPercentage: number;
}

export interface DebtReportPdfVersion {
  id: number;
  createdAt: string;
  documentVersion: number;
}

export interface DebtAuditEntry {
  id: number;
  createdAt: string;
  action: string;
  actorId: number | null;
  actorName: string;
  changes: Record<string, unknown> | null;
}

export interface ArrangedDebtReportResult {
  ok: true;
  kind: DebtReportKind;
  report: InspectedDebtReport;
  pdfVersions: DebtReportPdfVersion[];
}

export interface InspectedDebtReportResult {
  ok: true;
  kind: DebtReportKind;
  report: InspectedDebtReport | null;
  pdfVersions: DebtReportPdfVersion[];
  audits: DebtAuditEntry[];
}

export interface InspectedFine {
  id: number;
  createdAt: string;
  amountCents: number;
  referenceBalanceCents: number | null;
  transferId: number | null;
  reported: boolean;
}

export interface InspectedDebtFine extends InspectedFine {
  fineGroupId: number;
  roundId: number;
}

export interface InspectedWaiver {
  transferId: number;
  createdAt: string;
  amountCents: number;
  fineGroupId: number;
}

export interface InspectedDebtResult {
  ok: true;
  user: {
    id: number;
    email: string;
    firstName: string;
    lastName: string;
    type: string;
    active: boolean;
    deleted: boolean;
    canGoIntoDebt: boolean;
  };
  balanceCents: number;
  inactiveNotificationSentAt: string | null;
  hasNfc: boolean;
  currentFines: {
    id: number;
    createdAt: string;
    fines: InspectedDebtFine[];
    waivers: InspectedWaiver[];
  } | null;
  fines: InspectedDebtFine[];
  waivers: InspectedWaiver[];
  writeOffs: Array<{
    id: number;
    createdAt: string;
    amountCents: number;
    transfer: {
      id: number;
      createdAt: string;
      fromId: number | null;
      toId: number | null;
      amountCents: number;
      vatGroup: { id: number; percentage: number } | null;
    } | null;
  }>;
  inactivityFees: Array<{
    id: number;
    createdAt: string;
    amountCents: number;
    transferId: number;
    reported: boolean;
  }>;
  notifications: Array<{ type: string; handler: string | null; createdAt: string }>;
}

export interface InspectedFineRoundsResult {
  ok: true;
  rounds: Array<{
    id: number;
    referenceDate: string;
    createdAt: string;
    createdBy: { id: number; name: string } | null;
    reported: boolean;
    fines: Array<InspectedFine & { userId: number; email: string }>;
  }>;
}

export interface InspectedDebtAuditResult {
  ok: true;
  entityType: DebtAuditEntityType;
  entityId: string;
  audits: DebtAuditEntry[];
}

export interface ArrangedApiKeyResult {
  id: number;
  name: string;
  prefix: string;
  expiresOn: string | null;
  secret: string;
}

export interface InspectedApiKey {
  id: number;
  name: string;
  prefix: string;
  createdBy: { id: number; firstName: string; lastName: string };
  createdAt: string;
  expiresOn: string | null;
  expired: boolean;
  lastUsedAt: string | null;
  revision: number;
  scopes: { entity: string; action: string; attributes: string[] }[];
}

export interface LocalLoginResponse {
  token: string;
  user: { id: number; email: string; firstName: string; lastName: string };
}

export async function loginLocalViaApi(
  accountMail: string,
  password: string,
): Promise<LocalLoginResponse> {
  const { backendUrl } = getVerifyEnv();
  const res = await fetch(`${backendUrl}/authentication/local`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accountMail, password }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Local login failed (${res.status}): ${body}`);
  }
  return (await res.json()) as LocalLoginResponse;
}

export async function loginMockViaApi(userId: number): Promise<LocalLoginResponse> {
  const { backendUrl } = getVerifyEnv();
  const res = await fetch(`${backendUrl}/authentication/mock`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, nonce: randomUUID() }),
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Mock login failed (${res.status}): ${body}`);
  }
  return (await res.json()) as LocalLoginResponse;
}

export function requestKeyLogin(params: { posUserId: number; apiKey: string }): Promise<Response> {
  return fetch(`${getVerifyEnv().backendUrl}/authentication/key`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId: params.posUserId, key: params.apiKey }),
  });
}

export function requestWithToken(
  path: string,
  token: string,
  { method = 'GET', body }: { method?: string; body?: unknown } = {},
): Promise<Response> {
  return fetch(`${getVerifyEnv().backendUrl}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export async function mintPosLesserToken(params: {
  posUserId: number;
  apiKey: string;
  userId: number;
  posId: number;
  pin: string;
}): Promise<LocalLoginResponse> {
  const { backendUrl } = getVerifyEnv();
  const keyRes = await requestKeyLogin(params);
  if (!keyRes.ok) {
    const body = await keyRes.text();
    throw new Error(`POS key login failed (${keyRes.status}): ${body}`);
  }
  const posAuth = (await keyRes.json()) as { token: string };
  const pinRes = await fetch(`${backendUrl}/authentication/pin`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${posAuth.token}`,
    },
    body: JSON.stringify({
      userId: params.userId,
      pin: params.pin,
      posId: params.posId,
    }),
  });
  if (!pinRes.ok) {
    const body = await pinRes.text();
    throw new Error(`POS PIN login failed (${pinRes.status}): ${body}`);
  }
  return (await pinRes.json()) as LocalLoginResponse;
}
