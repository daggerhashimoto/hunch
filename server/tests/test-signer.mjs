// Freighter-compatible adapter for the Playwright tests. The disposable
// key stays in this process. Only the unsigned envelope and signature cross
// the browser boundary. This does not automate or claim to test an extension.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setTimeout as pause } from "node:timers/promises";
import { Address, Keypair, Networks, TransactionBuilder } from "@stellar/stellar-base";
import { Server } from "@stellar/stellar-sdk/no-axios/rpc";

const deployment = JSON.parse(readFileSync(new URL("../../deployed-testnet.json", import.meta.url)));
const allowed = {
  vault: ["deposit", "withdraw", "place_pick", "claim_ticket"],
  p2p: ["list_ticket", "cancel_listing", "buy_ticket", "place_bid", "accept_bid", "cancel_bid"],
  resolver: ["create_price_market", "resolve_price_market"],
  usdc: ["trust"],
};

export async function installTestSigner(page, origin) {
  assert.equal(deployment.networkPassphrase, Networks.TESTNET);
  const server = new Server("https://soroban-testnet.stellar.org");
  assert.equal((await server.getNetwork()).passphrase, Networks.TESTNET);
  const signer = Keypair.random();
  const address = signer.publicKey();
  const funding = await fetch("https://friendbot.stellar.org/?addr=" + address);
  assert(funding.ok, "Friendbot returned " + funding.status);
  await funding.body.cancel();
  for (let i = 0; ; i++) {
    try {
      await server.getAccount(address);
      break;
    } catch (error) {
      if (i === 8) throw error;
      await pause(1000);
    }
  }
  await page.exposeBinding("hunchTestSign", ({ frame }, xdr, opts) => {
    assert.equal(frame, page.mainFrame());
    assert.equal(new URL(frame.url()).origin, origin);
    assert.equal(opts.networkPassphrase, Networks.TESTNET);
    assert.equal(opts.address, address);
    const tx = TransactionBuilder.fromXDR(xdr, Networks.TESTNET);
    assert.equal(tx.source, address);
    assert.equal(tx.operations.length, 1);
    const op = tx.operations[0];
    assert.equal(op.type, "invokeHostFunction");
    const invocation = op.func.invokeContract();
    const contract = Address.fromScAddress(invocation.contractAddress()).toString();
    const method = invocation.functionName().toString();
    assert(
      Object.entries(allowed).some(
        ([id, methods]) => deployment.contracts[id] === contract && methods.includes(method),
      ),
    );
    tx.sign(signer);
    return { signedTxXdr: tx.toXDR(), signerAddress: address };
  });
  await page.addInitScript(
    ({ address, networkPassphrase }) => {
      window.freighterApi = {
        isConnected: async () => ({ isConnected: true }),
        requestAccess: async () => ({ address }),
        getNetwork: async () => ({ networkPassphrase }),
        signTransaction: (xdr, opts) => window.hunchTestSign(xdr, opts),
      };
    },
    { address, networkPassphrase: Networks.TESTNET },
  );
  return address;
}
