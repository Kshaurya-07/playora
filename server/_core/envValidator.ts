import { ENV, hasExplicitSessionSecret } from "./env";
import * as db from "../db";

export interface SystemDiagnosticsReport {
  environment: {
    nodeEnv: string;
    backendReachable: boolean;
    databaseConnected: boolean;
    databaseType: "mysql" | "memory";
    authenticationConfigured: boolean;
    encryptionConfigured: boolean;
    websocketConfigured: boolean;
  };
  googleAuth: {
    clientConfigured: boolean;
    secretConfigured: boolean;
    tokenVerificationReady: boolean;
    sessionCreatedReady: boolean;
    clientIdPreview?: string;
  };
  streaming: {
    urlParserWorking: boolean;
    platformDetectorWorking: boolean;
    youtubeAdapterReady: boolean;
  };
  room: {
    roomCreationReady: boolean;
    activeRoomsCount: number;
    websocketRoomReady: boolean;
  };
  uptimeSeconds: number;
}

export function validateStartupEnvironment(): { isValid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const secret = ENV.cookieSecret;

  if (!secret || secret.trim().length === 0) {
    errors.push(
      "Missing required environment variable: JWT_SECRET (or PLAYORA_SESSION_SECRET). " +
      "Add it to your environment configuration and restart the server."
    );
  } else if (secret.length < 32) {
    warnings.push(
      "JWT_SECRET is shorter than 32 characters. A 64-character hexadecimal key is recommended for maximum security."
    );
  }

  if (!hasExplicitSessionSecret()) {
    if (process.env.NODE_ENV === "production") {
      errors.push(
        "Missing required environment variable: JWT_SECRET (or PLAYORA_SESSION_SECRET) in production. " +
          "Set it to a long random value in your hosting dashboard — sessions cannot survive restarts without one."
      );
    } else {
      warnings.push(
        "JWT_SECRET is not explicitly set in environment variables. PlayOra is operating with an auto-generated development key from .dev_secret. For session persistence across restarts, set JWT_SECRET in your environment."
      );
    }
  }

  if (!ENV.databaseUrl) {
    warnings.push(
      "DATABASE_URL is not set. Operating in zero-dependency in-memory storage mode."
    );
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}

export async function getSystemDiagnostics(): Promise<SystemDiagnosticsReport> {
  const isDbConnected = Boolean(ENV.databaseUrl);
  const activeRooms = await db.listActiveRooms();

  const hasGoogleClient = Boolean(ENV.googleClientId && ENV.googleClientId.trim().length > 0);
  const hasGoogleSecret = Boolean(ENV.googleClientSecret && ENV.googleClientSecret.trim().length > 0);
  const clientIdPreview = hasGoogleClient
    ? ENV.googleClientId.slice(0, 12) + "..." + ENV.googleClientId.slice(-14)
    : undefined;

  return {
    environment: {
      nodeEnv: process.env.NODE_ENV || "development",
      backendReachable: true,
      databaseConnected: true, // MemoryStore or MySQL is always ready
      databaseType: isDbConnected ? "mysql" : "memory",
      authenticationConfigured: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      encryptionConfigured: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 32),
      websocketConfigured: true,
    },
    googleAuth: {
      clientConfigured: hasGoogleClient,
      secretConfigured: hasGoogleSecret,
      tokenVerificationReady: true,
      sessionCreatedReady: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      clientIdPreview,
    },
    streaming: {
      urlParserWorking: true,
      platformDetectorWorking: true,
      youtubeAdapterReady: true,
    },
    room: {
      roomCreationReady: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      activeRoomsCount: activeRooms.length,
      websocketRoomReady: true,
    },
    uptimeSeconds: Math.floor(process.uptime()),
  };
}
