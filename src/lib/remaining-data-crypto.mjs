const encoder = new TextEncoder();
const magic = encoder.encode('QILIVO01');
const sizeLimit = 32 * 1024 * 1024;
export const hex = (bytes) =>
  Array.from(new Uint8Array(bytes), (n) => n.toString(16).padStart(2, '0')).join('');
export async function readBytes(file, extra = 0) {
  if (!file || file.size > sizeLimit + extra) throw new Error('Choose a file up to 32 MiB.');
  return new Uint8Array(await file.arrayBuffer());
}
export const digest = async (bytes, algorithm = 'SHA-256') =>
  hex(await crypto.subtle.digest(algorithm, bytes));
export async function projectHmac(key) {
  if (!key?.trim())
    throw new Error('Enter your project key. Keep a private copy to reproduce these results.');
  return crypto.subtle.importKey('raw', encoder.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
}
export const mac = async (key, text) =>
  new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(text)));
const cleanName = (name) =>
  (name.split(/[\\/]/).pop() || 'file').replace(/[\u0000-\u001f<>:"|?*]/g, '_').slice(0, 180);
async function passwordKey(password, salt, usage) {
  if (!password) throw new Error('Enter a password.');
  const secret = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', iterations: 600000, salt },
    secret,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}
export async function encryptFile(file, password) {
  const bytes = await readBytes(file),
    name = encoder.encode(cleanName(file.name));
  const plain = new Uint8Array(2 + name.length + bytes.length);
  new DataView(plain.buffer).setUint16(0, name.length);
  plain.set(name, 2);
  plain.set(bytes, 2 + name.length);
  const header = new Uint8Array(36);
  header.set(magic);
  crypto.getRandomValues(header.subarray(8));
  const key = await passwordKey(password, header.slice(8, 24), 'encrypt');
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: header.slice(24), additionalData: header },
    key,
    plain,
  );
  return { name: 'encrypted.qilivo', blob: new Blob([header, cipher]) };
}
export async function decryptFile(file, password) {
  const encoded = await readBytes(file, 1024);
  if (encoded.length < 54 || !magic.every((v, i) => encoded[i] === v))
    throw new Error('Choose a Qilivo version 1 encrypted file.');
  const head = encoded.slice(0, 36),
    key = await passwordKey(password, head.slice(8, 24), 'decrypt');
  let plain;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: head.slice(24), additionalData: head },
        key,
        encoded.slice(36),
      ),
    );
  } catch {
    throw new Error('Unable to authenticate this file. Check the password and the file’s integrity.');
  }
  const length = new DataView(plain.buffer).getUint16(0);
  if (!length || length > plain.length - 2) throw new Error('Invalid encrypted filename.');
  return {
    name: cleanName(new TextDecoder('utf-8', { fatal: true }).decode(plain.slice(2, 2 + length))),
    blob: new Blob([plain.slice(2 + length)]),
  };
}
export async function signatureOp(file, pem, scheme, signature) {
  const sign = !signature,
    type = sign ? 'PRIVATE' : 'PUBLIC';
  const pattern = new RegExp(
    '^-----BEGIN ' + type + ' KEY-----([A-Za-z0-9+/=\\s]+)-----END ' + type + ' KEY-----$',
  );
  const parts = pattern.exec(pem.trim());
  if (!parts) throw new Error('Paste a PEM ' + (sign ? 'PKCS#8 private' : 'SPKI public') + ' key.');
  const bytes = Uint8Array.from(atob(parts[1].replace(/\s/g, '')), (c) => c.charCodeAt(0));
  const rsa = scheme === 'rsa',
    algorithm = rsa ? { name: 'RSA-PSS', hash: 'SHA-256' } : { name: 'ECDSA', namedCurve: 'P-256' };
  const params = rsa ? { name: 'RSA-PSS', saltLength: 32 } : { name: 'ECDSA', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey(sign ? 'pkcs8' : 'spki', bytes, algorithm, false, [
    sign ? 'sign' : 'verify',
  ]);
  const data = await readBytes(file);
  if (sign)
    return {
      name: cleanName(file.name) + '.sig',
      blob: new Blob([await crypto.subtle.sign(params, key, data)]),
    };
  return crypto.subtle.verify(params, key, await readBytes(signature), data);
}
