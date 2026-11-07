import crypto from "crypto";
import fs from "fs";
import path from "path";

let cachedRuntimeSecret: string | null = null;

/** True when a session secret was explicitly provided via environment. */
export function hasExplicitSessionSecret(): boolean {
  return Boolean(
    process.env.JWT_SECRET?.trim() ||
      process.env.PLAYORA_SESSION_SECRET?.trim() ||
      process.env.PLAYORA_ENCRYPTION_SECRET?.trim() ||
      process.env.SESSION_SECRET?.trim()
  );
}

function resolveSessionSecret(): string {
  if (cachedRuntimeSecret) {
    return cachedRuntimeSecret;
  }

  const envSecret =
    process.env.JWT_SECRET?.trim() ||
    process.env.PLAYORA_SESSION_SECRET?.trim() ||
    process.env.PLAYORA_ENCRYPTION_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim();

  if (envSecret && envSecret.length > 0) {
    cachedRuntimeSecret = envSecret;
    return envSecret;
  }

  // In production there is no safe fallback: an auto-generated secret
  // changes on every restart and silently invalidates every session.
  // Fail fast so the misconfiguration is visible instead of silently
  // logging users out after each deploy/restart.
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "JWT_SECRET (or PLAYORA_SESSION_SECRET) is required in production. " +
        "Set it to a long random value in your hosting dashboard " +
        "(e.g. node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"). " +
        "Auto-generated secrets are not used in production because they invalidate all sessions on restart."
    );
  }

  // Development / test only: reuse a local .dev_secret file if present,
  // otherwise generate one and persist it so dev sessions survive restarts.
  const devSecretPath = path.resolve(process.cwd(), ".dev_secret");
  try {
    if (fs.existsSync(devSecretPath)) {
      const saved = fs.readFileSync(devSecretPath, "utf-8").trim();
      if (saved.length >= 32) {
        cachedRuntimeSecret = saved;
        return saved;
      }
    }
    const generated = crypto.randomBytes(32).toString("hex");
    try {
      fs.writeFileSync(devSecretPath, generated, { encoding: "utf-8", mode: 0o600 });
    } catch {
      // In read-only filesystems or restricted containers, writing to disk may fail; safely continue
    }
    console.log("[Security] Initialized development session secret in .dev_secret");
    cachedRuntimeSecret = generated;
    return generated;
  } catch {
    // Ultimate fallback: generate high-entropy in-memory cryptographic secret
    const inMemorySecret = crypto.randomBytes(32).toString("hex");
    cachedRuntimeSecret = inMemorySecret;
    return inMemorySecret;
  }
}

/**
 * Resolve the MySQL connection URL. A full DATABASE_URL takes precedence;
 * otherwise compose one from discrete DB_HOST / DB_PORT / DB_USER /
 * DB_PASSWORD / DB_NAME parts (how render.yaml wires the MySQL service).
 * Returns "" when no database is configured (in-memory mode).
 */
function resolveDatabaseUrl(): string {
  const direct = process.env.DATABASE_URL?.trim();
  if (direct) return direct;
  const host = process.env.DB_HOST?.trim();
  const password = process.env.DB_PASSWORD;
  const name = process.env.DB_NAME?.trim() || "playora";
  if (!host || password === undefined) return "";
  const user = process.env.DB_USER?.trim() || "root";
  const port = process.env.DB_PORT?.trim() || "3306";
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
}

export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: resolveSessionSecret(),
  databaseUrl: resolveDatabaseUrl(),
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? process.env.VITE_GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
};
