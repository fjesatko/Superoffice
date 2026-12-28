import { apiFetch } from './api';

function bufferToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToUint8Array(b64u: string): Uint8Array<ArrayBuffer> {
  const normalized = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isBiometricSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof window.PublicKeyCredential !== 'undefined' &&
    typeof navigator.credentials !== 'undefined'
  );
}

function getWebAuthnBlockReason(): string {
  if (typeof window === 'undefined') return 'WebAuthn není v tomto prostředí k dispozici.';
  const origin = window.location.origin;
  const host = window.location.hostname;
  const isIp = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.includes(':');
  const checks = [
    `origin=${origin}`,
    `secure=${String(window.isSecureContext)}`,
    `pkc=${String(typeof window.PublicKeyCredential !== 'undefined')}`,
    `creds=${String(typeof navigator.credentials !== 'undefined')}`,
  ].join(', ');

  if (!window.isSecureContext) {
    return `Prohlížeč nepovažuje připojení za zabezpečené (self-signed certifikát nebo HTTP). Použij platný HTTPS certifikát nebo localhost. [${checks}]`;
  }
  if (isIp && host !== '127.0.0.1') {
    return `WebAuthn nefunguje přes IP adresu (${host}). Otevři aplikaci přes doménové jméno (např. https://office.domena.cz) nebo localhost. [${checks}]`;
  }
  if (typeof window.PublicKeyCredential === 'undefined' || typeof navigator.credentials === 'undefined') {
    return `Tento prohlížeč nebo vestavěný WebView nepodporuje WebAuthn API (zkus Chrome, Safari nebo Edge mimo iframe). [${checks}]`;
  }
  return `Biometrika není dostupná. [${checks}]`;
}

export async function registerBiometricPasskey(deviceName?: string) {
  if (!isBiometricSupported()) {
    throw new Error(getWebAuthnBlockReason());
  }

  const options = await apiFetch<{
    challenge: string;
    rp: { name: string; id: string };
    user: { id: string; name: string; displayName: string };
    pubKeyCredParams: PublicKeyCredentialParameters[];
    authenticatorSelection: AuthenticatorSelectionCriteria;
    excludeCredentials: Array<{ type: 'public-key'; id: string }>;
    timeout: number;
  }>('/auth/passkeys/register/options', { method: 'POST' });

  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: base64UrlToUint8Array(options.challenge),
      rp: options.rp,
      user: {
        id: base64UrlToUint8Array(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName,
      },
      pubKeyCredParams: options.pubKeyCredParams,
      authenticatorSelection: options.authenticatorSelection,
      excludeCredentials: options.excludeCredentials.map((c) => ({
        type: 'public-key',
        id: base64UrlToUint8Array(c.id),
      })),
      timeout: options.timeout,
    },
  })) as PublicKeyCredential | null;

  if (!cred) {
    throw new Error('Registrace biometriky byla zrušena.');
  }

  const resp = cred.response as AuthenticatorAttestationResponse;
  const spki = resp.getPublicKey?.();
  if (!spki) {
    throw new Error('Prohlížeč neposkytl veřejný klíč (zkus novější Chrome, Safari nebo Edge).');
  }
  const alg = resp.getPublicKeyAlgorithm?.() ?? -7;

  return apiFetch<{
    ok: boolean;
    passkey: { id: string; deviceName: string; createdAt: string; lastUsedAt: string | null };
  }>('/auth/passkeys/register/verify', {
    method: 'POST',
    body: JSON.stringify({
      credentialId: cred.id,
      clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
      publicKeySpki: bufferToBase64Url(spki),
      algorithm: alg,
      deviceName: deviceName?.trim() || undefined,
    }),
  });
}

export async function loginWithBiometricPasskey(email?: string) {
  if (!isBiometricSupported()) {
    throw new Error(getWebAuthnBlockReason());
  }

  const options = await apiFetch<{
    challenge: string;
    rpId: string;
    userVerification: UserVerificationRequirement;
    allowCredentials: Array<{ type: 'public-key'; id: string }>;
    timeout: number;
  }>('/auth/passkeys/login/options', {
    method: 'POST',
    body: JSON.stringify({ email: email?.trim() || undefined }),
  });

  const assertion = (await navigator.credentials.get({
    publicKey: {
      challenge: base64UrlToUint8Array(options.challenge),
      rpId: options.rpId,
      userVerification: options.userVerification,
      allowCredentials:
        options.allowCredentials.length > 0
          ? options.allowCredentials.map((c) => ({
              type: 'public-key',
              id: base64UrlToUint8Array(c.id),
            }))
          : undefined,
      timeout: options.timeout,
    },
  })) as PublicKeyCredential | null;

  if (!assertion) {
    throw new Error('Biometrické ověření bylo zrušeno.');
  }

  const resp = assertion.response as AuthenticatorAssertionResponse;
  return apiFetch('/auth/passkeys/login/verify', {
    method: 'POST',
    body: JSON.stringify({
      credentialId: assertion.id,
      clientDataJSON: bufferToBase64Url(resp.clientDataJSON),
      authenticatorData: bufferToBase64Url(resp.authenticatorData),
      signature: bufferToBase64Url(resp.signature),
    }),
  });
}
