import { createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from 'node:crypto';

/** Ed25519 keys, as base64url DER. The private half is made on the machine that uses it and never sent anywhere. */
export interface KeyPair {
  publicKey: string;
  privateKey: string;
}

export function newKeyPair(): KeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64url'), privateKey: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url') };
}

const readPublic = (key: string) => createPublicKey({ key: Buffer.from(key, 'base64url'), type: 'spki', format: 'der' });

export function isPublicKey(key: string): boolean {
  try {
    return readPublic(key).asymmetricKeyType === 'ed25519';
  } catch {
    return false;
  }
}

export const signText = (text: string, privateKey: string) => sign(null, Buffer.from(text), createPrivateKey({ key: Buffer.from(privateKey, 'base64url'), type: 'pkcs8', format: 'der' })).toString('base64url');

export function verifyText(text: string, signature: string, publicKey: string): boolean {
  try {
    return verify(null, Buffer.from(text), readPublic(publicKey), Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}

export const newNonce = () => randomBytes(32).toString('base64url');
