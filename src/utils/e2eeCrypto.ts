const KEY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64u: string): Uint8Array {
  const norm = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (norm.length % 4)) % 4;
  const padded = norm + '='.repeat(padLen);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getSubtleCrypto(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('E2EE_UNSUPPORTED_CONTEXT');
  }
  return subtle;
}

export function normalizeSecretKeyInput(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
}

export function generateSchoolSecretKey(): string {
  const rand = new Uint8Array(20);
  globalThis.crypto.getRandomValues(rand);
  const chars: string[] = [];
  for (let i = 0; i < rand.length; i++) {
    chars.push(KEY_ALPHABET[rand[i] % KEY_ALPHABET.length]);
  }
  // Format: AB2-XXXXX-XXXXX-XXXXX-XXXXX (20 chars from 32-symbol alphabet = 100 bits high-entropy passphrase)
  const raw = chars.join('');
  return `AB2-${raw.slice(0, 5)}-${raw.slice(5, 10)}-${raw.slice(10, 15)}-${raw.slice(15, 20)}`;
}

export function isValidSchoolSecretKeyFormat(secretKey: string): boolean {
  const normalized = normalizeSecretKeyInput(secretKey).replace(/-/g, '');
  return normalized.length >= 16;
}

async function deriveKeyMaterialBytes(secretKey: string): Promise<ArrayBuffer> {
  const subtle = getSubtleCrypto();
  const normalized = normalizeSecretKeyInput(secretKey);
  const encoded = new TextEncoder().encode(`ab2-e2ee-v1:${normalized}`);
  return subtle.digest('SHA-256', encoded);
}

/**
 * Computes a public SHA-256 fingerprint of the derived AES key material.
 * Stored in Firestore strictly for verifying that two devices hold the same key
 * without ever transmitting or storing the actual key.
 */
export async function computeSecretKeyFingerprint(secretKey: string): Promise<string> {
  const subtle = getSubtleCrypto();
  const material = await deriveKeyMaterialBytes(secretKey);
  const domainTagged = new Uint8Array(material.byteLength + 12);
  domainTagged.set(new TextEncoder().encode('fingerprint:'), 0);
  domainTagged.set(new Uint8Array(material), 12);
  const fpBuf = await subtle.digest('SHA-256', domainTagged);
  return bytesToHex(new Uint8Array(fpBuf));
}

async function importAesGcmKey(secretKey: string): Promise<CryptoKey> {
  const subtle = getSubtleCrypto();
  const keyBytes = await deriveKeyMaterialBytes(secretKey);
  return subtle.importKey('raw', keyBytes, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptJsonPayload(
  secretKey: string,
  payload: unknown
): Promise<{ iv: string; ciphertext: string; keyFingerprint: string }> {
  const subtle = getSubtleCrypto();
  const [aesKey, keyFingerprint] = await Promise.all([
    importAesGcmKey(secretKey),
    computeSecretKeyFingerprint(secretKey),
  ]);
  const ivBytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(ivBytes);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
  const cipherBuf = await subtle.encrypt(
    { name: 'AES-GCM', iv: ivBytes },
    aesKey,
    plainBytes
  );
  return {
    iv: bytesToBase64Url(ivBytes),
    ciphertext: bytesToBase64Url(new Uint8Array(cipherBuf)),
    keyFingerprint,
  };
}

export async function decryptJsonPayload<T>(
  secretKey: string,
  ivB64u: string,
  ciphertextB64u: string
): Promise<T> {
  const subtle = getSubtleCrypto();
  const aesKey = await importAesGcmKey(secretKey);
  const ivBytes = base64UrlToBytes(ivB64u);
  const cipherBytes = base64UrlToBytes(ciphertextB64u);
  const ivCopy = new Uint8Array(ivBytes.length);
  ivCopy.set(ivBytes);
  const cipherCopy = new Uint8Array(cipherBytes.length);
  cipherCopy.set(cipherBytes);
  const plainBuf = await subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy },
    aesKey,
    cipherCopy
  );
  const text = new TextDecoder().decode(plainBuf);
  return JSON.parse(text) as T;
}
