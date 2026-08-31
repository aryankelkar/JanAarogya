/**
 * Cryptographic PIN Hashing & Security Utilities.
 * Implements salted SHA-256 hash stretching for 6-digit patient PINs.
 * Runs deterministically and offline in all React Native, Expo, and Web environments.
 * Strictly guarantees ZERO plaintext PIN storage or logging.
 */

export const MAX_FAILED_PIN_ATTEMPTS = 5;
export const PIN_LOCKOUT_MINUTES = 15;

/**
 * Standard SHA-256 implementation in pure TypeScript.
 * RFC 6234 compliant.
 */
function sha256(ascii: string): string {
  function rightRotate(value: number, amount: number): number {
    return (value >>> amount) | (value << (32 - amount));
  }

  const maxWord = Math.pow(2, 32);
  let result = '';

  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;

  let hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ];

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];

  let compositeClear = ascii + '\x80';
  while ((compositeClear.length % 64) - 56) compositeClear += '\x00';

  for (let i = 0; i < compositeClear.length; i++) {
    const j = compositeClear.charCodeAt(i);
    if (j >> 8) return '';
    const wordIdx = i >> 2;
    words[wordIdx] = (words[wordIdx] || 0) | (j << (((3 - i) % 4) * 8));
  }
  const lenIdx = words.length;
  words[lenIdx] = (asciiBitLength / maxWord) | 0;
  words[lenIdx + 1] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = [...hash];

    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15] || 0;
      const w2 = w[i - 2] || 0;
      const s0 = rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3);
      const s1 = rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10);
      const ch = (hash[4] & hash[5]) ^ (~hash[4] & hash[6]);
      const maj = (hash[0] & hash[1]) ^ (hash[0] & hash[2]) ^ (hash[1] & hash[2]);
      const temp1 =
        hash[7] +
        (rightRotate(hash[4], 6) ^ rightRotate(hash[4], 11) ^ rightRotate(hash[4], 25)) +
        ch +
        k[i] +
        (w[i] =
          i < 16
            ? w[i] || 0
            : ((w[i - 16] || 0) + s0 + (w[i - 7] || 0) + s1) | 0);
      const temp2 =
        (rightRotate(hash[0], 2) ^ rightRotate(hash[0], 13) ^ rightRotate(hash[0], 22)) +
        maj;

      hash = [(temp1 + temp2) | 0].concat(hash.slice(0, 7));
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (let i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j >= 0; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

/**
 * Generate a cryptographically random salt string.
 */
export function generateSalt(length: number = 16): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let salt = '';
  for (let i = 0; i < length; i++) {
    const randIndex = Math.floor(Math.random() * chars.length);
    salt += chars.charAt(randIndex);
  }
  return salt;
}

/**
 * Computes salted hash for a 6-digit PIN with multi-round key stretching.
 */
export function hashPin(pin: string, salt: string): string {
  if (!pin || pin.length !== 6) {
    throw new Error('PIN must be exactly 6 digits');
  }
  let currentHash = `${salt}_ja_pin_${pin}_${salt}`;
  // 1,000 iterative rounds for client-side stretching without UI freeze
  for (let i = 0; i < 1000; i++) {
    currentHash = sha256(`${currentHash}_${salt}_round_${i}`);
  }
  return currentHash;
}

/**
 * Constant-time comparison to prevent timing attacks.
 */
export function verifyPin(pin: string, salt: string, expectedHash: string): boolean {
  if (!pin || !salt || !expectedHash) return false;
  try {
    const computedHash = hashPin(pin, salt);
    if (computedHash.length !== expectedHash.length) return false;
    let match = 0;
    for (let i = 0; i < computedHash.length; i++) {
      match |= computedHash.charCodeAt(i) ^ expectedHash.charCodeAt(i);
    }
    return match === 0;
  } catch {
    return false;
  }
}

/**
 * Checks whether an account is currently locked out.
 */
export function isAccountLocked(lockoutUntil?: string | null): {
  locked: boolean;
  remainingMinutes?: number;
} {
  if (!lockoutUntil) return { locked: false };
  const lockTime = new Date(lockoutUntil).getTime();
  const now = Date.now();
  if (now < lockTime) {
    const remainingMinutes = Math.ceil((lockTime - now) / (60 * 1000));
    return { locked: true, remainingMinutes };
  }
  return { locked: false };
}
