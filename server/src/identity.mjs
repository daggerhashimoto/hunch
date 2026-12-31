import { execFileSync } from "node:child_process";

export function relayerSecret() {
  return (
    process.env.RELAYER_SECRET ||
    execFileSync("stellar", ["keys", "secret", "safebet-admin", "--quiet"], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${process.env.HOME}/.cargo/bin:${process.env.PATH}` },
    })
  ).trim();
}
