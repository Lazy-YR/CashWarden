const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const KDF_ITERATIONS = 150000
const PIN_CHECK_VALUE = 'cashwarden-vault-check-v1'

export function bufToB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

export function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64)
  const buffer = new ArrayBuffer(binary.length)
  const out = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return bytes
}

export function randomId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return bufToB64(randomBytes(16)).replace(/[^a-zA-Z0-9]/g, '').slice(0, 22)
}

export async function deriveKEK(pin: string, saltB64: string, iterations = KDF_ITERATIONS): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', encoder.encode(pin), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64ToBytes(saltB64) as BufferSource, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function generateVaultKey(): Promise<CryptoKey> {
  return crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

export async function encryptBytes(key: CryptoKey, data: BufferSource): Promise<{ iv: string; data: ArrayBuffer }> {
  const iv = randomBytes(12)
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, data)
  return { iv: bufToB64(iv), data: cipher }
}

export async function decryptBytes(key: CryptoKey, ivB64: string, data: BufferSource): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64ToBytes(ivB64) as BufferSource }, key, data)
}

/** Packs an encrypted payload as "<iv>.<ciphertext>" so one string holds both. */
export async function encryptString(key: CryptoKey, text: string): Promise<string> {
  const { iv, data } = await encryptBytes(key, encoder.encode(text))
  return `${iv}.${bufToB64(data)}`
}

export async function decryptString(key: CryptoKey, payload: string): Promise<string> {
  const [iv, cipher] = payload.split('.')
  if (!iv || !cipher) throw new Error('Malformed encrypted payload')
  const plain = await decryptBytes(key, iv, b64ToBytes(cipher))
  return decoder.decode(plain)
}

export async function encryptJson<T>(key: CryptoKey, value: T): Promise<string> {
  return encryptString(key, JSON.stringify(value))
}

export async function decryptJson<T>(key: CryptoKey, payload: string): Promise<T> {
  return JSON.parse(await decryptString(key, payload)) as T
}

export async function wrapVaultKey(vaultKey: CryptoKey, kek: CryptoKey): Promise<{ cipher: string; iv: string }> {
  const raw = await crypto.subtle.exportKey('raw', vaultKey)
  const { iv, data } = await encryptBytes(kek, raw)
  return { cipher: bufToB64(data), iv }
}

export async function unwrapVaultKey(wrapped: { cipher: string; iv: string }, kek: CryptoKey): Promise<CryptoKey> {
  const raw = await decryptBytes(kek, wrapped.iv, b64ToBytes(wrapped.cipher))
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

export async function createPinCheck(kek: CryptoKey): Promise<string> {
  return encryptString(kek, PIN_CHECK_VALUE)
}

export async function verifyPinCheck(kek: CryptoKey, pinCheck: string): Promise<boolean> {
  try {
    return (await decryptString(kek, pinCheck)) === PIN_CHECK_VALUE
  } catch {
    return false
  }
}

export async function createBiometricWrap(vaultKey: CryptoKey): Promise<{ deviceKey: CryptoKey; wrappedKey: { cipher: string; iv: string } }> {
  const deviceKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const raw = await crypto.subtle.exportKey('raw', vaultKey)
  const { iv, data } = await encryptBytes(deviceKey, raw)
  return { deviceKey, wrappedKey: { cipher: bufToB64(data), iv } }
}

export async function unwrapWithDeviceKey(deviceKey: CryptoKey, wrapped: { cipher: string; iv: string }): Promise<CryptoKey> {
  const raw = await decryptBytes(deviceKey, wrapped.iv, b64ToBytes(wrapped.cipher))
  return crypto.subtle.importKey('raw', raw, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt'])
}

/** PBKDF2 + AES-GCM used for portable .cwbackup files. */
export async function encryptBackupArchive(passphrase: string, payload: unknown): Promise<string> {
  const salt = bufToB64(randomBytes(16))
  const key = await deriveKEK(passphrase, salt, KDF_ITERATIONS)
  const { iv, data } = await encryptBytes(key, encoder.encode(JSON.stringify(payload)))
  return JSON.stringify({
    format: 'cwbackup',
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: KDF_ITERATIONS,
    salt,
    iv,
    data: bufToB64(data),
  })
}

export async function decryptBackupArchive<T>(passphrase: string, archiveText: string): Promise<T> {
  let parsed: {
    format?: string
    version?: number
    iterations?: number
    salt?: string
    iv?: string
    data?: string
  }
  try {
    parsed = JSON.parse(archiveText)
  } catch {
    throw new Error('This file is not a CashWarden backup.')
  }
  if (parsed.format !== 'cwbackup' || !parsed.salt || !parsed.iv || !parsed.data) {
    throw new Error('This file is not a CashWarden backup.')
  }
  const key = await deriveKEK(passphrase, parsed.salt, parsed.iterations ?? KDF_ITERATIONS)
  const plain = await decryptBytes(key, parsed.iv, b64ToBytes(parsed.data))
  return JSON.parse(decoder.decode(plain)) as T
}
