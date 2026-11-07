import { defineConfig } from "drizzle-kit";

// Accept a full DATABASE_URL, or compose one from discrete DB_* parts
// (how render.yaml wires the MySQL service). Same logic as
// server/_core/env.ts resolveDatabaseUrl().
function resolveConnectionString(): string {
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

const connectionString = resolveConnectionString();
if (!connectionString) {
  throw new Error(
    "DATABASE_URL is required to run drizzle commands (or set DB_HOST, DB_USER, DB_PASSWORD and DB_NAME)"
  );
}

export default defineConfig({
  schema: "./drizzle/schema.ts",
  out: "./drizzle",
  dialect: "mysql",
  dbCredentials: {
    url: connectionString,
  },
});
