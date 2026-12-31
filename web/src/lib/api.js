import { chooseBrowserPasskey, createBrowserPasskey, signWithBrowserPasskey } from "./webauthn.js";

const API_BASE = import.meta.env.VITE_API_BASE || "";
const TESTNET = "Test SDF Network ; September 2015";

// A suspended tab can miss a successful POST response. Only read the
// receipt of that specific request. Never send a signed action twice.
async function recoverReceipt(id) {
  const deadline = Date.now() + 60_000;
  let misses = 0;
  do {
    try {
      const response = await fetch(API_BASE + "/api/receipt/" + id, {
        cache: "no-store",
        signal: AbortSignal.timeout?.(6000),
      });
      if (response.status === 404 && ++misses >= 2) break;
      if (response.status === 200) {
        const receipt = await response.json();
        if (/^[0-9a-f]{64}$/.test(receipt.txHash)) return receipt;
      }
    } catch {
      // The connection may still be offline.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  } while (Date.now() < deadline);
  throw Error("Confirmation unavailable. Check your wallet and My picks before trying again.");
}

async function jsonReq(path, opts = {}, requestId) {
  const headers = { "Content-Type": "application/json" };
  if (requestId) headers["X-Hunch-Request-Id"] = requestId;
  let res, data;
  try {
    res = await fetch(API_BASE + path, { ...opts, headers });
    data = await res.json();
  } catch (error) {
    if (requestId) return recoverReceipt(requestId);
    throw error;
  }
  if (!res.ok) {
    if (requestId && res.status >= 500 && !data.error) return recoverReceipt(requestId);
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function submit(path, body) {
  return jsonReq(path, { method: "POST", body: JSON.stringify(body) }, crypto.randomUUID());
}

export function fetchState() {
  return jsonReq("/api/state");
}

export function fetchPortfolio(address) {
  return jsonReq(`/api/user/${encodeURIComponent(address)}`);
}

export async function registerPasskeyAccount(displayName) {
  const { credentialId, publicKeyHex } = await createBrowserPasskey(displayName);
  const reg = await jsonReq("/api/passkey/register", {
    method: "POST",
    body: JSON.stringify({ credentialId, publicKeyHex, displayName }),
  });
  return {
    address: reg.address,
    displayName: reg.displayName,
    authType: "passkey",
    credentialId: reg.credentialId,
    faucetUsdc: reg.faucetUsdc,
    deployTxHash: reg.deployTxHash,
  };
}

export async function openPasskeyWallet() {
  const credentialId = await chooseBrowserPasskey();
  const { address, displayName } = await jsonReq("/api/passkey/lookup", {
    method: "POST",
    body: JSON.stringify({ credentialId }),
  });
  return { address, displayName, authType: "passkey", credentialId };
}

export async function createGuestSession(displayName) {
  const g = await jsonReq("/api/guest/create", {
    method: "POST",
    body: JSON.stringify({ displayName }),
  });
  return {
    address: g.address,
    displayName: g.displayName,
    authType: "guest",
    faucetUsdc: g.faucetUsdc,
    faucetTxHash: g.faucetTxHash,
  };
}

export function endGuestSession() {
  return jsonReq("/api/guest/logout", { method: "POST", body: "{}", keepalive: true });
}

// Browser extensions speak through the SDK. Some in-wallet browsers also
// provide a compatible object directly.
async function freighter() {
  const api = window.freighterApi || (await import("@stellar/varial-sdk")).default;
  if (api.isConnected && !(await api.isConnected()).isConnected) {
    throw Error(
      "Freighter isn’t connected. Open the wallet extension or use a passkey or guest account.",
    );
  }
  return api;
}

async function checkWalletNetwork(api) {
  if (!api.getNetwork) return;
  const { networkPassphrase, error } = await api.getNetwork();
  if (error || networkPassphrase !== TESTNET) {
    throw Error("Switch your wallet to Stellar Testnet, then try again.");
  }
}

export async function connectFreighterSession() {
  const api = await freighter();
  const access = await api.requestAccess();
  if (access?.error) throw Error(access.error.message || "Wallet connection canceled.");
  const address = typeof access === "string" ? access : access?.address;
  if (!address) throw new Error("Freighter connection cancelled.");
  await checkWalletNetwork(api);
  return {
    address,
    displayName: `${address.slice(0, 5)}...${address.slice(-4)}`,
    authType: "freighter",
  };
}

export async function claimFaucet(address) {
  return submit("/api/faucet", { address });
}

/**
 * Unified contract action executor across all 3 auth paths (Passkey, Guest, Freighter).
 */
export async function executeAction(session, action, params = {}) {
  if (!session?.address) {
    throw new Error("Please sign in first.");
  }

  if (session.authType === "passkey") {
    const prep = await submit("/api/passkey/prepare", { address: session.address, action, params });
    if (!prep.requiresSignature) {
      return prep;
    }
    const sig = await signWithBrowserPasskey(session.credentialId, prep.signaturePayloadBase64Url);
    return submit("/api/passkey/submit", {
      challengeId: prep.challengeId,
      ...sig,
      userAddress: session.address,
      action,
      params,
    });
  }

  if (session.authType === "guest") {
    return submit("/api/guest/action", { address: session.address, action, params });
  }

  if (session.authType === "freighter") {
    const api = await freighter();
    await checkWalletNetwork(api);
    const prep = await jsonReq("/api/freighter/prepare", {
      method: "POST",
      body: JSON.stringify({ address: session.address, action, params }),
    });
    const signed = await api.signTransaction(prep.xdr, {
      networkPassphrase: TESTNET,
      address: session.address,
    });
    if (signed?.error) throw Error(signed.error.message || "Wallet signature canceled.");
    if (signed?.signerAddress && signed.signerAddress !== session.address) {
      throw Error("Your wallet account changed. Reconnect before signing.");
    }
    const signedXdr = typeof signed === "string" ? signed : signed?.signedTxXdr;
    if (!signedXdr) throw new Error("Freighter signing cancelled.");
    return submit("/api/freighter/submit", { signedXdr, address: session.address, action, params });
  }

  throw new Error("Unknown wallet session type.");
}
