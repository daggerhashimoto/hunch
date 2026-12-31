// Pure in-memory checks of the application and the exact guest envelope.
// No CLI key or network access is used.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { Account, Keypair, Networks, nativeToScVal } from "@stellar/stellar-base";
import { createStore } from "../src/store.mjs";

const relay = Keypair.random();
process.env.RELAYER_SECRET = relay.secret();
const { server, CONTRACTS, submitSignedXdr } = await import("../src/stellar.mjs");
const { createApi } = await import("../src/api.mjs");
const store = createStore(new DatabaseSync(":memory:"));
const after = [];
const api = createApi({ store, afterWrite: () => after.push(1), hosted: true });
const run = (path, body, cookie = "", id = "") =>
  api({
    method: "POST",
    path,
    body,
    headers: new Headers({ Cookie: cookie, "X-Hunch-Request-Id": id }),
  });
server.getAccount = async (pub) => new Account(pub, "12");
server.simulateTransaction = async (tx) => {
  const fn = tx.operations[0].func.invokeContract().functionName().toString();
  const mock = {
    name: "USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
    balance: 25000000000n,
  };
  assert(Object.hasOwn(mock, fn));
  return { result: { retval: nativeToScVal(mock[fn]) } };
};
let envelope;
server.sendTransaction = async (tx) => {
  envelope = tx;
  return { hash: tx.hash().toString("hex"), status: "PENDING" };
};
server.getTransaction = async () => ({ status: "SUCCESS" });
const response = await run("/api/guest/create", { displayName: "Mobile" });
assert.equal(response.status, 200);
const result = await response.json();
assert.equal(result.faucetUsdc, 250);
assert(!("secret" in result));
const [create, trust, pay] = envelope.operations;
assert.equal(envelope.source, relay.publicKey());
assert.equal(envelope.signatures.length, 2);
assert.equal(create.destination, result.address);
assert.equal(trust.source, result.address);
assert.equal(trust.line.contractId(Networks.TESTNET), CONTRACTS.usdc);
assert.equal(pay.asset.contractId(Networks.TESTNET), CONTRACTS.usdc);
assert.equal(pay.destination, result.address);
assert.equal(Number(pay.amount), 250);
assert.equal(store.hasFaucetClaim(result.address), true);
const cookie = response.headers.get("set-cookie");
for (const flag of ["__Host-hunch-guest=", "Secure", "HttpOnly", "Path=/", "SameSite=Strict"]) {
  assert(cookie.includes(flag));
}
assert.equal(after.length, 1);
const session = cookie.split(";")[0];
const action = { address: result.address, action: "trust_usdc" };
assert.equal((await run("/api/guest/action", action)).status, 403);
server.prepareTransaction = async (tx) => tx;
const requestId = crypto.randomUUID();
const readReceipt = (id) => api({ method: "GET", path: "/api/receipt/" + id });
const submit = () => run("/api/guest/action", action, session, requestId);
const inflight = submit();
assert.equal((await readReceipt(requestId)).status, 202);
assert.equal((await submit()).status, 409);
const confirmed = await inflight;
assert.equal(confirmed.status, 200);
const original = await confirmed.json();
for (let i = 0; i < 2; i++) assert.deepEqual(await (await readReceipt(requestId)).json(), original);
assert.equal((await submit()).status, 409);
assert.equal((await readReceipt(crypto.randomUUID())).status, 404);
assert.equal((await readReceipt("bad-id")).status, 400);
assert.equal((await run("/api/guest/action", action, session, "bad-id")).status, 400);
console.log("Receipt recovery and duplicate prevention verified during and after submission");
assert.equal(envelope.source, result.address);
assert.equal((await run("/api/guest/logout", {}, session)).status, 200);
assert.equal((await run("/api/guest/action", action, session)).status, 403);
assert.equal(after.length, 2);

store.putPending("a", { test: true });
assert.deepEqual(store.takePending("a"), { test: true });
assert.equal(store.takePending("a"), null);
assert.equal(store.consume("test", 1, 1000), true);
assert.equal(store.consume("test", 1, 1000), false);
console.log("Testnet guest funding, session lifecycle and single-use signing records OK");

// The network accepted the envelope, but its response and first status read
// were lost. Look up the original hash without a second broadcast.
let broadcasts = 0;
let polls = 0;
server.sendTransaction = async () => {
  broadcasts++;
  throw Error("Lost RPC connection");
};
server.getTransaction = async (hash) => {
  assert.equal(hash, envelope.hash().toString("hex"));
  if (!polls++) throw Error("Interrupted read");
  return { status: "SUCCESS" };
};
const receipt = await submitSignedXdr(envelope.toXDR());
assert.equal(receipt.txHash, envelope.hash().toString("hex"));
assert.equal(broadcasts, 1);
assert.equal(polls, 2);
server.sendTransaction = async () => ({ status: "ERROR" });
await assert.rejects(submitSignedXdr(envelope.toXDR()), /did not accept/);
assert.equal(polls, 2);
console.log("Interrupted transaction status reads recover without sending twice");
