import crypto from 'node:crypto';

const EPHEMERAL_ANPR_SECRET = crypto.randomBytes(32);
const EPHEMERAL_RECORD_SECRET = crypto.randomBytes(32);

function getAnprPrimaryKey(): { key: Buffer; envConfigured: boolean } {
  const configured = (process.env.TESLA360_ANPR_HMAC_SECRET ?? '').trim();
  if (configured.length >= 16) {
    return { key: Buffer.from(configured, 'utf8'), envConfigured: true };
  }
  return { key: EPHEMERAL_ANPR_SECRET, envConfigured: false };
}

function getAnprPreviousKey(): Buffer | null {
  const prev = (process.env.TESLA360_ANPR_HMAC_SECRET_PREVIOUS ?? '').trim();
  return prev.length >= 16 ? Buffer.from(prev, 'utf8') : null;
}

function getRecordSigningKey(): Buffer {
  const configured = (process.env.TESLA360_ANPR_HMAC_SECRET ?? '').trim();
  if (configured.length >= 16) {
    return crypto.createHash('sha256').update(`record-scope:${configured}`).digest();
  }
  return EPHEMERAL_RECORD_SECRET;
}

export function normalizePlateInput(rawPlate: string): string {
  return String(rawPlate ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
}

export function maskPlateValue(normalizedPlate: string): string {
  const cleaned = normalizePlateInput(normalizedPlate);
  if (cleaned.length < 4) return 'Number plate not readable.';
  if (cleaned.length <= 6) {
    return `${cleaned.slice(0, 2)}${'*'.repeat(cleaned.length - 4)}${cleaned.slice(-2)}`;
  }
  return `${cleaned.slice(0, 4)}${'*'.repeat(cleaned.length - 8 > 0 ? cleaned.length - 8 : 2)}${cleaned.slice(-4)}`;
}

export interface PlateTokenResult {
  privacyToken: string;
  maskedPlate: string;
  algorithm: 'hmac-sha256';
  keyMode: 'env-configured' | 'ephemeral-runtime';
}

export function createPlateHmacToken(rawPlate: string): PlateTokenResult {
  const normalized = normalizePlateInput(rawPlate);
  if (normalized.length < 4) {
    throw new Error('Normalized plate must contain at least 4 alphanumeric characters.');
  }
  const { key, envConfigured } = getAnprPrimaryKey();
  const digest = crypto
    .createHmac('sha256', key)
    .update(`tesla360-anpr-v1:${normalized}`)
    .digest('hex')
    .slice(0, 32);

  return {
    privacyToken: `hmac-${digest}`,
    maskedPlate: maskPlateValue(normalized),
    algorithm: 'hmac-sha256',
    keyMode: envConfigured ? 'env-configured' : 'ephemeral-runtime',
  };
}

export function verifyPlateHmacToken(
  rawPlate: string,
  privacyToken: string
): { valid: boolean; rotatedMatch: boolean } {
  const normalized = normalizePlateInput(rawPlate);
  const candidate = String(privacyToken ?? '').trim().toLowerCase();
  if (normalized.length < 4 || !/^hmac-[0-9a-f]{32}$/.test(candidate)) {
    return { valid: false, rotatedMatch: false };
  }

  const candidateBuf = Buffer.from(candidate.slice(5), 'hex');
  const { key } = getAnprPrimaryKey();
  const expectedPrimary = Buffer.from(
    crypto
      .createHmac('sha256', key)
      .update(`tesla360-anpr-v1:${normalized}`)
      .digest('hex')
      .slice(0, 32),
    'hex'
  );

  if (
    expectedPrimary.length === candidateBuf.length &&
    crypto.timingSafeEqual(expectedPrimary, candidateBuf)
  ) {
    return { valid: true, rotatedMatch: false };
  }

  const prevKey = getAnprPreviousKey();
  if (prevKey) {
    const expectedPrev = Buffer.from(
      crypto
        .createHmac('sha256', prevKey)
        .update(`tesla360-anpr-v1:${normalized}`)
        .digest('hex')
        .slice(0, 32),
      'hex'
    );
    if (
      expectedPrev.length === candidateBuf.length &&
      crypto.timingSafeEqual(expectedPrev, candidateBuf)
    ) {
      return { valid: true, rotatedMatch: true };
    }
  }

  return { valid: false, rotatedMatch: false };
}

export function getAnprRetentionHours(): number {
  const raw = Number(process.env.TESLA360_ANPR_RETENTION_HOURS ?? '24');
  if (!Number.isFinite(raw)) return 24;
  return Math.max(1, Math.min(720, Math.round(raw)));
}

export function getAnprSecurityStatus(): {
  algorithm: 'hmac-sha256';
  envSecretConfigured: boolean;
  rotationKeyConfigured: boolean;
  rawPlatePersistenceAllowed: false;
  retentionHours: number;
} {
  return {
    algorithm: 'hmac-sha256',
    envSecretConfigured: (process.env.TESLA360_ANPR_HMAC_SECRET ?? '').trim().length >= 16,
    rotationKeyConfigured: getAnprPreviousKey() !== null,
    rawPlatePersistenceAllowed: false,
    retentionHours: getAnprRetentionHours(),
  };
}

export function createRecordOwnershipToken(scope: string, recordId: string): string {
  const key = getRecordSigningKey();
  const digest = crypto
    .createHmac('sha256', key)
    .update(`record-own:${scope}:${recordId}`)
    .digest('hex')
    .slice(0, 32);
  return `rec-${digest}`;
}

export function verifyRecordOwnershipToken(
  scope: string,
  recordId: string,
  token: string | undefined | null
): boolean {
  const raw = String(token ?? '').trim().toLowerCase();
  if (!scope || !recordId || !/^rec-[0-9a-f]{32}$/.test(raw)) return false;
  const expected = createRecordOwnershipToken(scope, recordId);
  const a = Buffer.from(raw, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
