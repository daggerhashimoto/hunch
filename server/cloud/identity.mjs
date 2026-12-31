import { env } from "cloudflare:workers";

export function relayerSecret() {
  if (!env.RELAYER_SECRET) throw Error("Testnet relay is not configured");
  return env.RELAYER_SECRET.trim();
}
