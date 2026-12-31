// Only the two production hosts can reach the private Testnet Durable Object.
// Keep preview deployments isolated from the faucet and guest wallets.
export async function onRequest({ request, env }) {
  const { origin } = new URL(request.url);
  const fail = (error, status) => Response.json({ error }, { status });
  if (!["https://hunch.today", "https://hunch-today.pages.dev"].includes(origin)) {
    return fail("Open hunch.today to use Stellar Testnet.", 403);
  }
  if (!["GET", "POST"].includes(request.method)) return fail("Method not allowed", 405);
  if (request.method === "POST") {
    if (request.headers.get("Origin") !== origin) return fail("Open the app to continue.", 403);
    if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
      return fail("Expected JSON", 415);
    }
    const size = Number(request.headers.get("Content-Length"));
    if (size <= 0 || size > 65536) return fail("Invalid request size", 413);
  }
  const stub = env.HUNCH.get(env.HUNCH.idFromName("testnet-v1"));
  const response = await stub.fetch(request);
  const outgoing = new Response(response.body, response);
  outgoing.headers.set("Cache-Control", "private, no-store");
  outgoing.headers.set("X-Content-Type-Options", "nosniff");
  return outgoing;
}
