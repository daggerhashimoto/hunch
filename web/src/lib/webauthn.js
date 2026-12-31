// Native browser WebAuthn (secp256r1 / ES256) helpers for Soroban SafeBetPasskey smart wallets

const P256_N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const P256_HALF_N = P256_N >> 1n;

export function bufferToBase64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(b64u) {
  const pad = "=".repeat((4 - (b64u.length % 4)) % 4);
  const b64 = (b64u + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function bytesToBigInt(bytes) {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  return n;
}

function bigIntToBytes32(val) {
  const out = new Uint8Array(32);
  let v = val;
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/**
 * Parses ASN.1 DER ECDSA signature from WebAuthn into 64-byte low-S normalized (r || s)
 * required by Stellar Soroban's native `secp256r1_verify`.
 */
function derToLowS64(derBuf) {
  const der = new Uint8Array(derBuf);
  if (der[0] !== 0x30) throw new Error("Invalid DER signature header");
  let offset = 2;
  if (der[1] & 0x80) offset += der[1] & 0x7f;

  if (der[offset] !== 0x02) throw new Error("Invalid DER R marker");
  const rLen = der[offset + 1];
  const rBytes = der.slice(offset + 2, offset + 2 + rLen);
  offset += 2 + rLen;

  if (der[offset] !== 0x02) throw new Error("Invalid DER S marker");
  const sLen = der[offset + 1];
  const sBytes = der.slice(offset + 2, offset + 2 + sLen);

  const r = bytesToBigInt(rBytes);
  let s = bytesToBigInt(sBytes);
  if (s > P256_HALF_N) {
    s = P256_N - s;
  }

  const out = new Uint8Array(64);
  out.set(bigIntToBytes32(r), 0);
  out.set(bigIntToBytes32(s), 32);
  return out;
}

export function isWebAuthnSupported() {
  return (
    typeof window !== "undefined" &&
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials?.create === "function"
  );
}

// Select an existing wallet on this device. This only discovers its public
// address. Each transaction still needs its own Soroban authorization.
export async function chooseBrowserPasskey() {
  const assertion = await navigator.credentials.get({
    publicKey: {
      rpId: window.location.hostname,
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      userVerification: "required",
      timeout: 60_000,
    },
  });
  if (!assertion?.rawId) throw Error("Passkey selection canceled.");
  return bufferToBase64Url(assertion.rawId);
}

/**
 * Creates a real ES256 (secp256r1) Passkey in the browser and extracts the
 * 65-byte uncompressed public key (0x04 || X || Y) from SPKI.
 */
export async function createBrowserPasskey(displayName) {
  if (!isWebAuthnSupported()) {
    throw new Error("Passkeys are not supported in this browser.");
  }
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const userId = crypto.getRandomValues(new Uint8Array(16));
  const rpId = window.location.hostname || "localhost";

  const cred = await navigator.credentials.create({
    publicKey: {
      challenge,
      rp: { name: "Hunch", id: rpId },
      user: {
        id: userId,
        name: displayName || "Hunch Player",
        displayName: displayName || "Hunch Player",
      },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }], // ES256 = secp256r1
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
      timeout: 60_000,
    },
  });

  if (!cred || !cred.response) {
    throw new Error("Passkey registration cancelled.");
  }

  const spki = cred.response.getPublicKey?.();
  if (!spki) {
    throw new Error("Browser did not expose SPKI public key.");
  }
  const spkiBytes = new Uint8Array(spki);
  // Standard X.509 SPKI for P-256 ends with the 65-byte uncompressed point (0x04 || X || Y)
  const pubKey65 = spkiBytes.slice(spkiBytes.length - 65);
  if (pubKey65.length !== 65 || pubKey65[0] !== 0x04) {
    throw new Error("Unexpected P-256 public key format from authenticator.");
  }

  return {
    credentialId: bufferToBase64Url(cred.rawId),
    publicKeyHex: bytesToHex(pubKey65),
  };
}

/**
 * Signs a 32-byte Soroban authorization payload using the user's real browser Passkey.
 */
export async function signWithBrowserPasskey(credentialIdBase64Url, payloadBase64Url) {
  const challenge = base64UrlToBytes(payloadBase64Url);
  const rpId = window.location.hostname || "localhost";

  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge,
      rpId,
      allowCredentials: [
        {
          id: base64UrlToBytes(credentialIdBase64Url),
          type: "public-key",
        },
      ],
      userVerification: "preferred",
      timeout: 60_000,
    },
  });

  if (!assertion || !assertion.response) {
    throw new Error("Passkey signature cancelled.");
  }

  const resp = assertion.response;
  const sig64 = derToLowS64(resp.signature);

  return {
    authenticatorDataBase64Url: bufferToBase64Url(resp.authenticatorData),
    clientDataJsonBase64Url: bufferToBase64Url(resp.clientDataJSON),
    signatureHex: bytesToHex(sig64),
  };
}
