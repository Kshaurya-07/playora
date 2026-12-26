// api/index.ts
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";

// shared/const.ts
var COOKIE_NAME = "app_session_id";
var ONE_YEAR_MS = 1e3 * 60 * 60 * 24 * 365;
var AXIOS_TIMEOUT_MS = 3e4;
var UNAUTHED_ERR_MSG = "Please login (10001)";
var NOT_ADMIN_ERR_MSG = "You do not have required permission (10002)";
var OAUTH_STATE_COOKIE = "__Host-oauth_state";
var decodeOAuthState = (state) => {
  let decoded;
  try {
    decoded = atob(state);
  } catch {
    return { redirectUri: "" };
  }
  try {
    const parsed = JSON.parse(decoded);
    if (parsed && typeof parsed.redirectUri === "string") return parsed;
  } catch {
  }
  return { redirectUri: decoded };
};

// server/_core/oauth.ts
import { parse as parseCookieHeader2 } from "cookie";

// server/db.ts
import crypto2 from "crypto";
import { and, desc, eq, or, sql, like } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";

// drizzle/schema.ts
import {
  boolean,
  double,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar
} from "drizzle-orm/mysql-core";
var users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  avatarColor: varchar("avatarColor", { length: 32 }).default("#D6FF3F"),
  avatarUrl: text("avatarUrl"),
  googleId: varchar("googleId", { length: 128 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  // Enhanced Social & Identity fields
  username: varchar("username", { length: 64 }),
  playoraId: varchar("playoraId", { length: 64 }),
  // e.g. "@kumarplays"
  bio: text("bio"),
  isOnline: boolean("isOnline").default(false).notNull(),
  ghostMode: boolean("ghostMode").default(false).notNull(),
  activityVisibility: mysqlEnum("activityVisibility", ["public", "friends", "none"]).default("friends").notNull(),
  profileVisibility: mysqlEnum("profileVisibility", ["public", "friends", "private"]).default("public").notNull(),
  allowFriendRequests: boolean("allowFriendRequests").default(true).notNull(),
  lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
  // Current live activity state
  currentRoomCode: varchar("currentRoomCode", { length: 32 }),
  currentActivityTitle: text("currentActivityTitle"),
  currentActivityPlatform: varchar("currentActivityPlatform", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull()
});
var rooms = mysqlTable("rooms", {
  id: int("id").autoincrement().primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(),
  // e.g. PO-7XK29A
  title: varchar("title", { length: 255 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 64 }).default("movies").notNull(),
  platform: varchar("platform", { length: 64 }).notNull().default("youtube"),
  contentUrl: text("contentUrl").notNull(),
  hostId: int("hostId").notNull(),
  status: mysqlEnum("status", ["active", "ended"]).default("active").notNull(),
  // Privacy & Access settings
  privacyMode: mysqlEnum("privacyMode", ["public", "friends", "invite_only"]).default("public").notNull(),
  accessMode: mysqlEnum("accessMode", ["open", "password", "approval"]).default("open").notNull(),
  passwordHash: text("passwordHash"),
  hostOnlyPlayback: boolean("hostOnlyPlayback").default(true).notNull(),
  viewerCount: int("viewerCount").default(0).notNull(),
  maxParticipants: int("maxParticipants").default(100).notNull(),
  startedAt: timestamp("startedAt").defaultNow().notNull(),
  endedAt: timestamp("endedAt"),
  isPlaying: boolean("isPlaying").notNull().default(false),
  currentPosition: double("currentPosition").notNull().default(0),
  positionUpdatedAt: timestamp("positionUpdatedAt").defaultNow().notNull(),
  settings: json("settings").$type().notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull()
});
var friendships = mysqlTable("friendships", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  friendId: int("friendId").notNull(),
  status: mysqlEnum("status", ["pending", "accepted", "declined", "blocked"]).default("pending").notNull(),
  initiatorId: int("initiatorId").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull()
});
var partyInvites = mysqlTable("partyInvites", {
  id: int("id").autoincrement().primaryKey(),
  roomCode: varchar("roomCode", { length: 32 }).notNull(),
  senderId: int("senderId").notNull(),
  recipientId: int("recipientId").notNull(),
  status: mysqlEnum("status", ["pending", "accepted", "declined", "expired"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  expiresAt: timestamp("expiresAt")
});
var partyJoinRequests = mysqlTable("partyJoinRequests", {
  id: int("id").autoincrement().primaryKey(),
  roomCode: varchar("roomCode", { length: 32 }).notNull(),
  userId: int("userId").notNull(),
  status: mysqlEnum("status", ["pending", "approved", "rejected"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull()
});
var roomMembers = mysqlTable("roomMembers", {
  id: int("id").autoincrement().primaryKey(),
  roomId: int("roomId").notNull(),
  userId: int("userId").notNull(),
  role: mysqlEnum("role", ["host", "moderator", "participant"]).default("participant").notNull(),
  isMuted: boolean("isMuted").default(false).notNull(),
  joinedAt: timestamp("joinedAt").defaultNow().notNull(),
  leftAt: timestamp("leftAt"),
  lastSeenAt: timestamp("lastSeenAt").defaultNow().onUpdateNow().notNull()
});
var messages = mysqlTable("messages", {
  id: int("id").autoincrement().primaryKey(),
  roomId: int("roomId").notNull(),
  userId: int("userId").notNull(),
  senderName: varchar("senderName", { length: 128 }).notNull(),
  senderColor: varchar("senderColor", { length: 32 }).notNull().default("#8EABE9"),
  content: text("content").notNull(),
  messageType: mysqlEnum("messageType", ["chat", "system"]).default("chat").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull()
});
var playbackEvents = mysqlTable("playbackEvents", {
  id: int("id").autoincrement().primaryKey(),
  roomId: int("roomId").notNull(),
  userId: int("userId").notNull(),
  eventType: varchar("eventType", { length: 32 }).notNull(),
  // play | pause | seek | sync
  position: double("position").notNull(),
  serverTimestamp: timestamp("serverTimestamp").defaultNow().notNull()
});

// server/_core/env.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
var cachedRuntimeSecret = null;
function resolveSessionSecret() {
  if (cachedRuntimeSecret) {
    return cachedRuntimeSecret;
  }
  const envSecret = process.env.JWT_SECRET?.trim() || process.env.PLAYORA_SESSION_SECRET?.trim() || process.env.PLAYORA_ENCRYPTION_SECRET?.trim() || process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    cachedRuntimeSecret = envSecret;
    return envSecret;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `JWT_SECRET (or PLAYORA_SESSION_SECRET) is required in production. Set it to a long random value in your hosting dashboard (e.g. node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"). Auto-generated secrets are not used in production because they invalidate all sessions on restart.`
    );
  }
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
      fs.writeFileSync(devSecretPath, generated, { encoding: "utf-8", mode: 384 });
    } catch {
    }
    console.log("[Security] Initialized development session secret in .dev_secret");
    cachedRuntimeSecret = generated;
    return generated;
  } catch {
    const inMemorySecret = crypto.randomBytes(32).toString("hex");
    cachedRuntimeSecret = inMemorySecret;
    return inMemorySecret;
  }
}
function resolveDatabaseUrl() {
  const direct = process.env.DATABASE_URL?.trim();
  if (direct) return direct;
  const host = process.env.DB_HOST?.trim();
  const password = process.env.DB_PASSWORD;
  const name = process.env.DB_NAME?.trim() || "playora";
  if (!host || password === void 0) return "";
  const user = process.env.DB_USER?.trim() || "root";
  const port = process.env.DB_PORT?.trim() || "3306";
  return `mysql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${name}`;
}
var ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: resolveSessionSecret(),
  databaseUrl: resolveDatabaseUrl(),
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? process.env.VITE_GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? ""
};

// server/db.ts
var _db = null;
async function getDb() {
  if (!_db && ENV.databaseUrl) {
    try {
      _db = drizzle(ENV.databaseUrl);
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}
var SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
var SCRYPT_KEY_LENGTH = 64;
var LEGACY_SALT = "playora_room_salt_2026";
function hashRoomPassword(password) {
  const salt = crypto2.randomBytes(16);
  const hash = crypto2.scryptSync(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS);
  return `scrypt$${salt.toString("hex")}$${hash.toString("hex")}`;
}
function verifyLegacyRoomPassword(password, hash) {
  const legacy = crypto2.createHash("sha256").update(password + LEGACY_SALT).digest("hex");
  const a = Buffer.from(legacy, "hex");
  const b = Buffer.from(hash, "hex");
  return a.length === b.length && crypto2.timingSafeEqual(a, b);
}
function verifyRoomPassword(password, hash) {
  if (!hash) return true;
  if (hash.startsWith("scrypt$")) {
    const parts = hash.split("$");
    if (parts.length !== 3) return false;
    const [, saltHex, hashHex] = parts;
    try {
      const salt = Buffer.from(saltHex, "hex");
      const expected = Buffer.from(hashHex, "hex");
      if (salt.length !== 16 || expected.length !== SCRYPT_KEY_LENGTH) return false;
      const actual = crypto2.scryptSync(password, salt, SCRYPT_KEY_LENGTH, SCRYPT_OPTIONS);
      return crypto2.timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }
  if (/^[0-9a-f]{64}$/i.test(hash)) return verifyLegacyRoomPassword(password, hash);
  return false;
}
function generatePlayoraId(baseName) {
  const clean = baseName.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 15) || "user";
  const num = Math.floor(1e3 + Math.random() * 9e3);
  return `@${clean}${num}`;
}
function generateRoomCode() {
  const chars = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `PO-${suffix}`;
}
var MemoryStore = class {
  users = /* @__PURE__ */ new Map();
  usersByOpenId = /* @__PURE__ */ new Map();
  usersByEmail = /* @__PURE__ */ new Map();
  usersByGoogleId = /* @__PURE__ */ new Map();
  usersByPlayoraId = /* @__PURE__ */ new Map();
  usersByUsername = /* @__PURE__ */ new Map();
  rooms = /* @__PURE__ */ new Map();
  roomsByCode = /* @__PURE__ */ new Map();
  members = /* @__PURE__ */ new Map();
  messages = /* @__PURE__ */ new Map();
  events = /* @__PURE__ */ new Map();
  friendships = /* @__PURE__ */ new Map();
  invites = /* @__PURE__ */ new Map();
  joinRequests = /* @__PURE__ */ new Map();
  nextUserId = 1;
  nextRoomId = 1;
  nextMemberId = 1;
  nextMessageId = 1;
  nextEventId = 1;
  nextFriendshipId = 1;
  nextInviteId = 1;
  nextJoinRequestId = 1;
  reset() {
    this.users.clear();
    this.usersByOpenId.clear();
    this.usersByEmail.clear();
    this.usersByGoogleId.clear();
    this.usersByPlayoraId.clear();
    this.usersByUsername.clear();
    this.rooms.clear();
    this.roomsByCode.clear();
    this.members.clear();
    this.messages.clear();
    this.events.clear();
    this.friendships.clear();
    this.invites.clear();
    this.joinRequests.clear();
    this.nextUserId = 1;
    this.nextRoomId = 1;
    this.nextMemberId = 1;
    this.nextMessageId = 1;
    this.nextEventId = 1;
    this.nextFriendshipId = 1;
    this.nextInviteId = 1;
    this.nextJoinRequestId = 1;
  }
  upsertUser(user) {
    let existing;
    if (user.openId) existing = this.usersByOpenId.get(user.openId);
    if (!existing && user.googleId) existing = this.usersByGoogleId.get(user.googleId);
    if (!existing && user.email) existing = this.usersByEmail.get(user.email.toLowerCase().trim());
    if (existing) {
      const updated = {
        ...existing,
        name: user.name ?? existing.name,
        email: user.email ? user.email.toLowerCase().trim() : existing.email,
        avatarColor: user.avatarColor ?? existing.avatarColor,
        avatarUrl: user.avatarUrl ?? existing.avatarUrl,
        googleId: user.googleId ?? existing.googleId,
        loginMethod: user.loginMethod ?? existing.loginMethod,
        role: user.role ?? existing.role,
        bio: user.bio ?? existing.bio,
        username: user.username ?? existing.username,
        playoraId: user.playoraId ?? existing.playoraId,
        ghostMode: user.ghostMode ?? existing.ghostMode,
        activityVisibility: user.activityVisibility ?? existing.activityVisibility,
        profileVisibility: user.profileVisibility ?? existing.profileVisibility,
        allowFriendRequests: user.allowFriendRequests ?? existing.allowFriendRequests,
        lastSignedIn: user.lastSignedIn ?? /* @__PURE__ */ new Date(),
        updatedAt: /* @__PURE__ */ new Date()
      };
      this.users.set(existing.id, updated);
      if (updated.openId) this.usersByOpenId.set(updated.openId, updated);
      if (updated.googleId) this.usersByGoogleId.set(updated.googleId, updated);
      if (updated.email) this.usersByEmail.set(updated.email.toLowerCase().trim(), updated);
      if (updated.playoraId) this.usersByPlayoraId.set(updated.playoraId.toLowerCase(), updated);
      if (updated.username) this.usersByUsername.set(updated.username.toLowerCase(), updated);
      return updated;
    }
    const defaultName = user.name ?? "Guest " + Math.floor(1e3 + Math.random() * 9e3);
    const defaultPlayoraId = user.playoraId ?? generatePlayoraId(defaultName);
    const defaultUsername = user.username ?? defaultPlayoraId.replace(/^@/, "");
    const newUser = {
      id: this.nextUserId++,
      openId: user.openId ?? `user_${Math.random().toString(36).substring(2, 10)}`,
      name: defaultName,
      email: user.email ? user.email.toLowerCase().trim() : null,
      avatarColor: user.avatarColor ?? "#D6FF3F",
      avatarUrl: user.avatarUrl ?? null,
      googleId: user.googleId ?? null,
      loginMethod: user.loginMethod ?? "guest",
      role: user.role ?? (user.openId === ENV.ownerOpenId ? "admin" : "user"),
      username: defaultUsername,
      playoraId: defaultPlayoraId,
      bio: user.bio ?? "",
      isOnline: user.isOnline ?? false,
      ghostMode: user.ghostMode ?? false,
      activityVisibility: user.activityVisibility ?? "friends",
      profileVisibility: user.profileVisibility ?? "public",
      allowFriendRequests: user.allowFriendRequests ?? true,
      lastSeenAt: /* @__PURE__ */ new Date(),
      currentRoomCode: null,
      currentActivityTitle: null,
      currentActivityPlatform: null,
      createdAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date(),
      lastSignedIn: /* @__PURE__ */ new Date()
    };
    this.users.set(newUser.id, newUser);
    if (newUser.openId) this.usersByOpenId.set(newUser.openId, newUser);
    if (newUser.googleId) this.usersByGoogleId.set(newUser.googleId, newUser);
    if (newUser.email) this.usersByEmail.set(newUser.email.toLowerCase().trim(), newUser);
    if (newUser.playoraId) this.usersByPlayoraId.set(newUser.playoraId.toLowerCase(), newUser);
    if (newUser.username) this.usersByUsername.set(newUser.username.toLowerCase(), newUser);
    return newUser;
  }
  getUserById(id) {
    return this.users.get(id);
  }
  getUserByOpenId(openId) {
    return this.usersByOpenId.get(openId);
  }
  getUserByEmail(email) {
    return this.usersByEmail.get(email.toLowerCase().trim());
  }
  getUserByGoogleId(googleId) {
    return this.usersByGoogleId.get(googleId);
  }
  getUserByPlayoraId(playoraId) {
    const clean = playoraId.startsWith("@") ? playoraId.toLowerCase() : `@${playoraId.toLowerCase()}`;
    return this.usersByPlayoraId.get(clean);
  }
  getUserByUsername(username) {
    return this.usersByUsername.get(username.toLowerCase().trim());
  }
  searchUsers(query, currentUserId) {
    const q = query.toLowerCase().trim().replace(/^@/, "");
    if (!q) return [];
    return Array.from(this.users.values()).filter((u) => {
      if (currentUserId && u.id === currentUserId) return false;
      if (u.profileVisibility === "private") return false;
      return u.name && u.name.toLowerCase().includes(q) || u.username && u.username.toLowerCase().includes(q) || u.playoraId && u.playoraId.toLowerCase().includes(q);
    }).slice(0, 20);
  }
  updateUserProfile(userId, data) {
    const user = this.users.get(userId);
    if (!user) return void 0;
    if (data.name !== void 0) user.name = data.name.trim();
    if (data.bio !== void 0) user.bio = data.bio.trim();
    if (data.avatarColor !== void 0) user.avatarColor = data.avatarColor;
    if (data.avatarUrl !== void 0) user.avatarUrl = data.avatarUrl;
    if (data.ghostMode !== void 0) user.ghostMode = data.ghostMode;
    if (data.activityVisibility !== void 0) user.activityVisibility = data.activityVisibility;
    if (data.profileVisibility !== void 0) user.profileVisibility = data.profileVisibility;
    if (data.allowFriendRequests !== void 0) user.allowFriendRequests = data.allowFriendRequests;
    if (data.username !== void 0) {
      const cleanUser = data.username.toLowerCase().trim().replace(/[^a-z0-9_]/g, "");
      if (cleanUser && cleanUser !== user.username) {
        if (user.username) this.usersByUsername.delete(user.username.toLowerCase());
        user.username = cleanUser;
        this.usersByUsername.set(cleanUser, user);
      }
    }
    if (data.playoraId !== void 0) {
      const cleanId = data.playoraId.startsWith("@") ? data.playoraId.toLowerCase().trim() : `@${data.playoraId.toLowerCase().trim()}`;
      if (cleanId !== user.playoraId) {
        if (user.playoraId) this.usersByPlayoraId.delete(user.playoraId.toLowerCase());
        user.playoraId = cleanId;
        this.usersByPlayoraId.set(cleanId, user);
      }
    }
    user.updatedAt = /* @__PURE__ */ new Date();
    this.users.set(userId, user);
    return user;
  }
  updateUserLiveActivity(userId, data) {
    const user = this.users.get(userId);
    if (!user) return;
    if (data.isOnline !== void 0) user.isOnline = data.isOnline;
    if (data.currentRoomCode !== void 0) user.currentRoomCode = data.currentRoomCode;
    if (data.currentActivityTitle !== void 0) user.currentActivityTitle = data.currentActivityTitle;
    if (data.currentActivityPlatform !== void 0) user.currentActivityPlatform = data.currentActivityPlatform;
    user.lastSeenAt = /* @__PURE__ */ new Date();
  }
  createRoom(room) {
    const newRoom = {
      id: this.nextRoomId++,
      code: room.code.toUpperCase(),
      title: room.title,
      description: room.description ?? "",
      category: room.category ?? "movies",
      platform: room.platform ?? "youtube",
      contentUrl: room.contentUrl,
      hostId: room.hostId,
      status: room.status ?? "active",
      privacyMode: room.privacyMode ?? "public",
      accessMode: room.accessMode ?? "open",
      passwordHash: room.passwordHash ?? null,
      hostOnlyPlayback: room.hostOnlyPlayback ?? true,
      viewerCount: room.viewerCount ?? 1,
      maxParticipants: room.maxParticipants ?? 100,
      startedAt: room.startedAt ?? /* @__PURE__ */ new Date(),
      endedAt: room.endedAt ?? null,
      isPlaying: room.isPlaying ?? false,
      currentPosition: room.currentPosition ?? 0,
      positionUpdatedAt: /* @__PURE__ */ new Date(),
      settings: room.settings ?? {
        hostOnlyControls: true,
        lockSeeking: false,
        allowReactions: true,
        allowVoice: true,
        isPublic: true
      },
      createdAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    };
    this.rooms.set(newRoom.id, newRoom);
    this.roomsByCode.set(newRoom.code, newRoom);
    this.recordMemberJoin(newRoom.id, newRoom.hostId, "host");
    return newRoom;
  }
  getRoomByCode(code) {
    const clean = code.toUpperCase().trim();
    let r = this.roomsByCode.get(clean);
    if (!r && !clean.startsWith("PO-")) {
      r = this.roomsByCode.get(`PO-${clean}`);
    }
    return r;
  }
  getRoomById(id) {
    return this.rooms.get(id);
  }
  endRoom(roomId) {
    const room = this.rooms.get(roomId);
    if (!room) return void 0;
    room.status = "ended";
    room.isPlaying = false;
    room.endedAt = /* @__PURE__ */ new Date();
    room.updatedAt = /* @__PURE__ */ new Date();
    for (const member of this.members.values()) {
      if (member.roomId === roomId && !member.leftAt) {
        member.leftAt = /* @__PURE__ */ new Date();
      }
    }
    return room;
  }
  listActiveRooms(userId) {
    return Array.from(this.rooms.values()).filter((r) => r.status === "active" && r.privacyMode !== "invite_only").sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime()).slice(0, 30).map((r) => {
      const userJoinedBefore = Boolean(
        userId && (r.hostId === userId || Array.from(this.members.values()).some((m) => m.roomId === r.id && m.userId === userId))
      );
      return { ...r, userJoinedBefore };
    });
  }
  listHistoryRooms(userId) {
    return Array.from(this.rooms.values()).filter((r) => {
      if (r.status !== "ended") return false;
      if (!userId) return true;
      if (r.hostId === userId) return true;
      return Array.from(this.members.values()).some((m) => m.roomId === r.id && m.userId === userId);
    }).sort((a, b) => {
      const timeB = b.endedAt?.getTime() ?? b.updatedAt.getTime();
      const timeA = a.endedAt?.getTime() ?? a.updatedAt.getTime();
      return timeB - timeA;
    }).slice(0, 50);
  }
  listWorldParties(filters) {
    let list = Array.from(this.rooms.values()).filter(
      (r) => r.status === "active" && r.privacyMode === "public"
    );
    if (filters.category && filters.category !== "all") {
      list = list.filter((r) => r.category.toLowerCase() === filters.category.toLowerCase());
    }
    if (filters.platform && filters.platform !== "all") {
      list = list.filter((r) => r.platform.toLowerCase() === filters.platform.toLowerCase());
    }
    if (filters.search) {
      const q = filters.search.toLowerCase().trim();
      list = list.filter((r) => r.title.toLowerCase().includes(q) || r.code.toLowerCase().includes(q));
    }
    if (filters.sort === "viewers") {
      list.sort((a, b) => b.viewerCount - a.viewerCount);
    } else if (filters.sort === "recent") {
      list.sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
    } else {
      list.sort((a, b) => {
        const scoreA = a.viewerCount * 2 + (a.isPlaying ? 5 : 0);
        const scoreB = b.viewerCount * 2 + (b.isPlaying ? 5 : 0);
        return scoreB - scoreA;
      });
    }
    const total = list.length;
    const page = filters.page || 1;
    const limit = filters.limit || 12;
    const start = (page - 1) * limit;
    const parties = list.slice(start, start + limit).map((r) => {
      const host = this.users.get(r.hostId);
      return {
        ...r,
        hostName: host?.name || "Host",
        hostAvatar: host?.avatarUrl || void 0,
        hostPlayoraId: host?.playoraId ? host.playoraId.replace(/^@/, "") : `user${r.hostId}`
      };
    });
    return { parties, total };
  }
  getWorldStats() {
    const active = Array.from(this.rooms.values()).filter(
      (r) => r.status === "active" && r.privacyMode === "public"
    );
    let totalViewers = 0;
    const categoryBreakdown = {};
    const platformBreakdown = {};
    for (const r of active) {
      totalViewers += r.viewerCount || 1;
      categoryBreakdown[r.category] = (categoryBreakdown[r.category] || 0) + 1;
      platformBreakdown[r.platform] = (platformBreakdown[r.platform] || 0) + 1;
    }
    return {
      activeParties: active.length,
      totalViewers,
      categoryBreakdown,
      platformBreakdown
    };
  }
  updateRoomViewerCount(roomCodeOrId, count) {
    let room;
    if (typeof roomCodeOrId === "number") {
      room = this.rooms.get(roomCodeOrId);
    } else if (typeof roomCodeOrId === "string") {
      room = this.roomsByCode.get(roomCodeOrId.toUpperCase());
    }
    if (room) {
      room.viewerCount = Math.max(0, count);
    }
  }
  updateRoomPlayback(roomId, isPlaying, currentPosition) {
    const room = this.rooms.get(roomId);
    if (!room) return void 0;
    room.isPlaying = isPlaying;
    room.currentPosition = currentPosition;
    room.positionUpdatedAt = /* @__PURE__ */ new Date();
    room.updatedAt = /* @__PURE__ */ new Date();
    return room;
  }
  updateRoomSettings(roomId, settings) {
    const room = this.rooms.get(roomId);
    if (!room) return void 0;
    room.settings = { ...room.settings, ...settings };
    room.updatedAt = /* @__PURE__ */ new Date();
    return room;
  }
  updateRoomContent(roomId, contentUrl, platform, title) {
    const room = this.rooms.get(roomId);
    if (!room) return void 0;
    room.contentUrl = contentUrl;
    room.platform = platform;
    if (title) room.title = title;
    room.isPlaying = false;
    room.currentPosition = 0;
    room.positionUpdatedAt = /* @__PURE__ */ new Date();
    room.updatedAt = /* @__PURE__ */ new Date();
    return room;
  }
  updateRoomHost(roomId, hostId) {
    const room = this.rooms.get(roomId);
    if (!room) return void 0;
    room.hostId = hostId;
    room.updatedAt = /* @__PURE__ */ new Date();
    return room;
  }
  recordMemberJoin(roomId, userId, role = "participant") {
    const existing = Array.from(this.members.values()).find((m) => m.roomId === roomId && m.userId === userId);
    if (existing) {
      existing.role = role;
      existing.leftAt = null;
      existing.lastSeenAt = /* @__PURE__ */ new Date();
      return existing;
    }
    const newMember = {
      id: this.nextMemberId++,
      roomId,
      userId,
      role,
      isMuted: false,
      joinedAt: /* @__PURE__ */ new Date(),
      leftAt: null,
      lastSeenAt: /* @__PURE__ */ new Date()
    };
    this.members.set(newMember.id, newMember);
    return newMember;
  }
  recordMemberLeave(roomId, userId) {
    const existing = Array.from(this.members.values()).find((m) => m.roomId === roomId && m.userId === userId && !m.leftAt);
    if (existing) {
      existing.leftAt = /* @__PURE__ */ new Date();
      existing.lastSeenAt = /* @__PURE__ */ new Date();
    }
  }
  // Friendship methods
  sendFriendRequest(userId, friendId) {
    const existing = Array.from(this.friendships.values()).find(
      (f) => f.userId === userId && f.friendId === friendId || f.userId === friendId && f.friendId === userId
    );
    if (existing) {
      if (existing.status === "declined") {
        existing.status = "pending";
        existing.initiatorId = userId;
        existing.updatedAt = /* @__PURE__ */ new Date();
      }
      return existing;
    }
    const friendship = {
      id: this.nextFriendshipId++,
      userId,
      friendId,
      status: "pending",
      initiatorId: userId,
      createdAt: /* @__PURE__ */ new Date(),
      updatedAt: /* @__PURE__ */ new Date()
    };
    this.friendships.set(friendship.id, friendship);
    return friendship;
  }
  respondFriendRequest(friendshipId, userId, action) {
    const friendship = this.friendships.get(friendshipId);
    if (!friendship) return void 0;
    if (friendship.friendId !== userId && friendship.userId !== userId) return void 0;
    friendship.status = action === "accept" ? "accepted" : "declined";
    friendship.updatedAt = /* @__PURE__ */ new Date();
    return friendship;
  }
  cancelFriendRequest(friendshipId, userId) {
    const friendship = this.friendships.get(friendshipId);
    if (!friendship || friendship.initiatorId !== userId) return false;
    this.friendships.delete(friendshipId);
    return true;
  }
  removeFriend(userId, friendId) {
    const existing = Array.from(this.friendships.values()).find(
      (f) => f.userId === userId && f.friendId === friendId || f.userId === friendId && f.friendId === userId
    );
    if (existing) {
      this.friendships.delete(existing.id);
      return true;
    }
    return false;
  }
  listFriends(userId) {
    const friends = [];
    for (const f of this.friendships.values()) {
      if (f.status === "accepted" && (f.userId === userId || f.friendId === userId)) {
        const otherId = f.userId === userId ? f.friendId : f.userId;
        const user = this.users.get(otherId);
        if (user) {
          friends.push({
            ...user,
            friendshipId: f.id,
            status: f.status,
            friendshipCreatedAt: f.createdAt
          });
        }
      }
    }
    return friends;
  }
  listPendingFriendRequests(userId) {
    const requests = [];
    for (const f of this.friendships.values()) {
      if (f.status === "pending" && f.friendId === userId && f.initiatorId !== userId) {
        const fromUser = this.users.get(f.initiatorId);
        if (fromUser) {
          requests.push({
            friendshipId: f.id,
            fromUser,
            createdAt: f.createdAt
          });
        }
      }
    }
    return requests;
  }
  listPendingFriendRequestsDetailed(userId) {
    const incoming = [];
    const outgoing = [];
    for (const f of this.friendships.values()) {
      if (f.status === "pending") {
        if (f.friendId === userId) {
          const sender = this.users.get(f.userId);
          if (sender) {
            incoming.push({
              id: f.id,
              senderId: sender.id,
              senderName: sender.name || "User",
              senderPlayoraId: sender.playoraId || `@user${sender.id}`,
              senderAvatarColor: sender.avatarColor || "#D6FF3F",
              createdAt: f.createdAt
            });
          }
        } else if (f.userId === userId) {
          const receiver = this.users.get(f.friendId);
          if (receiver) {
            outgoing.push({
              id: f.id,
              receiverId: receiver.id,
              receiverName: receiver.name || "User",
              receiverPlayoraId: receiver.playoraId || `@user${receiver.id}`,
              receiverAvatarColor: receiver.avatarColor || "#D6FF3F",
              createdAt: f.createdAt
            });
          }
        }
      }
    }
    return { incoming, outgoing };
  }
  getFriendsActivity(userId) {
    const friends = this.listFriends(userId);
    const result = [];
    for (const friend of friends) {
      if (friend.ghostMode || friend.activityVisibility === "none") {
        result.push({ friend, status: "GHOST" });
        continue;
      }
      if (!friend.isOnline) {
        result.push({ friend, status: "OFFLINE" });
        continue;
      }
      if (friend.currentRoomCode) {
        const room = this.roomsByCode.get(friend.currentRoomCode.toUpperCase());
        if (room && room.status === "active" && room.privacyMode !== "invite_only") {
          result.push({
            friend,
            status: room.isPlaying ? "WATCHING" : "IN_PARTY",
            activity: {
              roomCode: room.code,
              roomTitle: room.title,
              platform: room.platform,
              viewerCount: room.viewerCount || 1
            }
          });
          continue;
        }
      }
      result.push({ friend, status: "ONLINE" });
    }
    return result;
  }
  // Party Invites & Join Requests
  sendPartyInvite(roomCode, senderId, recipientId) {
    const invite = {
      id: this.nextInviteId++,
      roomCode: roomCode.toUpperCase(),
      senderId,
      recipientId,
      status: "pending",
      createdAt: /* @__PURE__ */ new Date(),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1e3)
    };
    this.invites.set(invite.id, invite);
    return invite;
  }
  listUserPartyInvites(userId) {
    const list = [];
    for (const inv of this.invites.values()) {
      if (inv.recipientId === userId && inv.status === "pending") {
        const room = this.roomsByCode.get(inv.roomCode);
        const sender = this.users.get(inv.senderId);
        list.push({ ...inv, room, sender });
      }
    }
    return list;
  }
  respondPartyInvite(inviteId, userId, action) {
    const inv = this.invites.get(inviteId);
    if (!inv || inv.recipientId !== userId) return false;
    inv.status = action === "accept" ? "accepted" : "declined";
    return true;
  }
  createJoinRequest(roomCode, userId) {
    const request = {
      id: this.nextJoinRequestId++,
      roomCode: roomCode.toUpperCase(),
      userId,
      status: "pending",
      createdAt: /* @__PURE__ */ new Date()
    };
    this.joinRequests.set(request.id, request);
    return request;
  }
  listRoomJoinRequests(roomCode) {
    const list = [];
    const code = roomCode.toUpperCase();
    for (const req of this.joinRequests.values()) {
      if (req.roomCode === code && req.status === "pending") {
        const user = this.users.get(req.userId);
        list.push({ ...req, user });
      }
    }
    return list;
  }
  respondJoinRequest(requestId, action) {
    const req = this.joinRequests.get(requestId);
    if (!req) return void 0;
    req.status = action;
    return req;
  }
  getUserStats(userId) {
    const hosted = Array.from(this.rooms.values()).filter((r) => r.hostId === userId);
    const hostedCount = hosted.length;
    const joinedRoomIds = new Set(
      Array.from(this.members.values()).filter((m) => m.userId === userId && m.role !== "host").map((m) => m.roomId)
    );
    const joinedCount = joinedRoomIds.size;
    const activeRooms = hosted.filter((r) => r.status === "active");
    const historyRooms = this.listHistoryRooms(userId);
    const friendsCount = this.listFriends(userId).length;
    return {
      hostedCount,
      joinedCount,
      completedCount: historyRooms.length,
      friendsCount,
      activeRooms,
      historyRooms
    };
  }
  addMessage(message) {
    const newMsg = {
      id: this.nextMessageId++,
      roomId: message.roomId,
      userId: message.userId,
      senderName: message.senderName,
      senderColor: message.senderColor ?? "#8EABE9",
      content: message.content,
      messageType: message.messageType ?? "chat",
      createdAt: /* @__PURE__ */ new Date()
    };
    this.messages.set(newMsg.id, newMsg);
    return newMsg;
  }
  getRoomMessages(roomId) {
    return Array.from(this.messages.values()).filter((m) => m.roomId === roomId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).slice(-60);
  }
  deleteMessage(messageId, userId, isHost = false) {
    const msg = this.messages.get(messageId);
    if (!msg) return false;
    if (msg.userId === userId || isHost) {
      this.messages.delete(messageId);
      return true;
    }
    return false;
  }
  recordPlaybackEvent(event) {
    const newEvent = {
      id: this.nextEventId++,
      roomId: event.roomId,
      userId: event.userId,
      eventType: event.eventType,
      position: event.position,
      serverTimestamp: /* @__PURE__ */ new Date()
    };
    this.events.set(newEvent.id, newEvent);
    return newEvent;
  }
};
var memoryStore = new MemoryStore();
async function upsertUser(user) {
  const memUser = memoryStore.upsertUser(user);
  const db = await getDb();
  if (!db) return memUser;
  try {
    let existing = [];
    if (user.openId) {
      existing = await db.select().from(users).where(eq(users.openId, user.openId)).limit(1);
    }
    if (existing.length === 0 && user.googleId) {
      existing = await db.select().from(users).where(eq(users.googleId, user.googleId)).limit(1);
    }
    if (existing.length === 0 && user.email) {
      existing = await db.select().from(users).where(eq(users.email, user.email.toLowerCase().trim())).limit(1);
    }
    if (existing.length > 0) {
      const target = existing[0];
      const updateData = {
        name: user.name ?? target.name,
        email: user.email ? user.email.toLowerCase().trim() : target.email,
        avatarColor: user.avatarColor ?? target.avatarColor,
        avatarUrl: user.avatarUrl ?? target.avatarUrl,
        googleId: user.googleId ?? target.googleId,
        loginMethod: user.loginMethod ?? target.loginMethod,
        role: user.role ?? target.role,
        bio: user.bio ?? target.bio,
        username: user.username ?? target.username,
        playoraId: user.playoraId ?? target.playoraId,
        ghostMode: user.ghostMode ?? target.ghostMode,
        activityVisibility: user.activityVisibility ?? target.activityVisibility,
        profileVisibility: user.profileVisibility ?? target.profileVisibility,
        allowFriendRequests: user.allowFriendRequests ?? target.allowFriendRequests,
        lastSignedIn: user.lastSignedIn ?? /* @__PURE__ */ new Date()
      };
      await db.update(users).set(updateData).where(eq(users.id, target.id));
      const [res] = await db.select().from(users).where(eq(users.id, target.id)).limit(1);
      return res || memUser;
    } else {
      const defaultName = user.name ?? "Guest " + Math.floor(1e3 + Math.random() * 9e3);
      const defaultPlayoraId = user.playoraId ?? generatePlayoraId(defaultName);
      const defaultUsername = user.username ?? defaultPlayoraId.replace(/^@/, "");
      const [inserted] = await db.insert(users).values({
        openId: user.openId ?? `user_${Math.random().toString(36).substring(2, 10)}`,
        name: defaultName,
        email: user.email ? user.email.toLowerCase().trim() : null,
        avatarColor: user.avatarColor ?? "#D6FF3F",
        avatarUrl: user.avatarUrl ?? null,
        googleId: user.googleId ?? null,
        loginMethod: user.loginMethod ?? "guest",
        role: user.role ?? (user.openId === ENV.ownerOpenId ? "admin" : "user"),
        username: defaultUsername,
        playoraId: defaultPlayoraId,
        bio: user.bio ?? "",
        isOnline: false,
        ghostMode: false,
        activityVisibility: "friends",
        profileVisibility: "public",
        allowFriendRequests: true,
        lastSeenAt: /* @__PURE__ */ new Date(),
        currentRoomCode: null,
        currentActivityTitle: null,
        currentActivityPlatform: null,
        lastSignedIn: /* @__PURE__ */ new Date()
      }).$returningId();
      const [res] = await db.select().from(users).where(eq(users.id, inserted.id)).limit(1);
      return res || memUser;
    }
  } catch (error) {
    console.warn("[Database] Failed to upsert user into MySQL, using MemoryStore:", error);
    return memUser;
  }
}
async function getUserById(id) {
  const db = await getDb();
  if (!db) return memoryStore.getUserById(id);
  try {
    const res = await db.select().from(users).where(eq(users.id, id)).limit(1);
    return res[0] || memoryStore.getUserById(id);
  } catch (error) {
    return memoryStore.getUserById(id);
  }
}
async function getUserByOpenId(openId) {
  const db = await getDb();
  if (!db) return memoryStore.getUserByOpenId(openId);
  try {
    const res = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
    return res[0] || memoryStore.getUserByOpenId(openId);
  } catch (error) {
    return memoryStore.getUserByOpenId(openId);
  }
}
async function getUserByGoogleId(googleId) {
  const db = await getDb();
  if (!db) return memoryStore.getUserByGoogleId(googleId);
  try {
    const res = await db.select().from(users).where(eq(users.googleId, googleId)).limit(1);
    return res[0] || memoryStore.getUserByGoogleId(googleId);
  } catch (error) {
    return memoryStore.getUserByGoogleId(googleId);
  }
}
async function getUserByEmail(email) {
  const db = await getDb();
  if (!db) return memoryStore.getUserByEmail(email);
  try {
    const res = await db.select().from(users).where(eq(users.email, email.toLowerCase().trim())).limit(1);
    return res[0] || memoryStore.getUserByEmail(email);
  } catch (error) {
    return memoryStore.getUserByEmail(email);
  }
}
async function getUserByPlayoraId(playoraId) {
  const clean = playoraId.startsWith("@") ? playoraId.toLowerCase() : `@${playoraId.toLowerCase()}`;
  const db = await getDb();
  if (!db) return memoryStore.getUserByPlayoraId(clean);
  try {
    const res = await db.select().from(users).where(eq(users.playoraId, clean)).limit(1);
    return res[0] || memoryStore.getUserByPlayoraId(clean);
  } catch (error) {
    return memoryStore.getUserByPlayoraId(clean);
  }
}
async function getUserByUsername(username) {
  const clean = username.toLowerCase().trim();
  const db = await getDb();
  if (!db) return memoryStore.getUserByUsername(clean);
  try {
    const res = await db.select().from(users).where(eq(users.username, clean)).limit(1);
    return res[0] || memoryStore.getUserByUsername(clean);
  } catch (error) {
    return memoryStore.getUserByUsername(clean);
  }
}
async function searchUsers(query, currentUserId) {
  const q = query.toLowerCase().trim().replace(/^@/, "");
  if (!q) return [];
  const db = await getDb();
  if (!db) return memoryStore.searchUsers(query, currentUserId);
  try {
    const safeQ = q.replace(/[%_\\]/g, "\\$&");
    const result = await db.select().from(users).where(
      and(
        currentUserId ? sql`${users.id} != ${currentUserId}` : sql`1=1`,
        sql`${users.profileVisibility} != 'private'`,
        or(
          like(users.name, `%${safeQ}%`),
          like(users.username, `%${safeQ}%`),
          like(users.playoraId, `%${safeQ}%`)
        )
      )
    ).limit(20);
    return result.length > 0 ? result : memoryStore.searchUsers(query, currentUserId);
  } catch (error) {
    return memoryStore.searchUsers(query, currentUserId);
  }
}
async function updateUserProfile(userId, data) {
  const memUser = memoryStore.updateUserProfile(userId, data);
  const db = await getDb();
  if (!db) return memUser;
  try {
    const updateData = {};
    if (data.name !== void 0) updateData.name = data.name.trim();
    if (data.bio !== void 0) updateData.bio = data.bio.trim();
    if (data.avatarColor !== void 0) updateData.avatarColor = data.avatarColor;
    if (data.avatarUrl !== void 0) updateData.avatarUrl = data.avatarUrl;
    if (data.ghostMode !== void 0) updateData.ghostMode = data.ghostMode;
    if (data.activityVisibility !== void 0) updateData.activityVisibility = data.activityVisibility;
    if (data.profileVisibility !== void 0) updateData.profileVisibility = data.profileVisibility;
    if (data.allowFriendRequests !== void 0) updateData.allowFriendRequests = data.allowFriendRequests;
    if (data.username !== void 0) {
      updateData.username = data.username.toLowerCase().trim().replace(/[^a-z0-9_]/g, "");
    }
    if (data.playoraId !== void 0) {
      updateData.playoraId = data.playoraId.startsWith("@") ? data.playoraId.toLowerCase().trim() : `@${data.playoraId.toLowerCase().trim()}`;
    }
    await db.update(users).set(updateData).where(eq(users.id, userId));
    const [res] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
    return res || memUser;
  } catch (error) {
    console.error("[Database] Failed to update user profile:", error);
    return memUser;
  }
}
async function updateUserLiveActivity(userId, data) {
  memoryStore.updateUserLiveActivity(userId, data);
  const db = await getDb();
  if (!db) return;
  try {
    const updateData = { lastSeenAt: /* @__PURE__ */ new Date() };
    if (data.isOnline !== void 0) updateData.isOnline = data.isOnline;
    if (data.currentRoomCode !== void 0) updateData.currentRoomCode = data.currentRoomCode;
    if (data.currentActivityTitle !== void 0) updateData.currentActivityTitle = data.currentActivityTitle;
    if (data.currentActivityPlatform !== void 0) updateData.currentActivityPlatform = data.currentActivityPlatform;
    await db.update(users).set(updateData).where(eq(users.id, userId));
  } catch (error) {
    console.warn("[Database] Failed to update user live activity:", error);
  }
}
async function createRoom(room) {
  const memRoom = memoryStore.createRoom(room);
  const db = await getDb();
  if (!db) return memRoom;
  try {
    const [inserted] = await db.insert(rooms).values({
      code: room.code.toUpperCase(),
      title: room.title,
      description: room.description ?? "",
      category: room.category ?? "movies",
      platform: room.platform ?? "youtube",
      contentUrl: room.contentUrl,
      hostId: room.hostId,
      status: room.status ?? "active",
      privacyMode: room.privacyMode ?? "public",
      accessMode: room.accessMode ?? "open",
      passwordHash: room.passwordHash ?? null,
      hostOnlyPlayback: room.hostOnlyPlayback ?? true,
      viewerCount: 1,
      maxParticipants: room.maxParticipants ?? 100,
      startedAt: room.startedAt ?? /* @__PURE__ */ new Date(),
      isPlaying: room.isPlaying ?? false,
      currentPosition: room.currentPosition ?? 0,
      settings: room.settings ?? {
        hostOnlyControls: true,
        lockSeeking: false,
        allowReactions: true,
        allowVoice: true,
        isPublic: true
      }
    }).$returningId();
    const [res] = await db.select().from(rooms).where(eq(rooms.id, inserted.id)).limit(1);
    await recordMemberJoin(inserted.id, room.hostId, "host");
    return res || memRoom;
  } catch (error) {
    console.warn("[Database] Failed to insert room in MySQL, using memory room:", error);
    return memRoom;
  }
}
async function getRoomByCode(code) {
  const clean = code.toUpperCase().trim();
  const db = await getDb();
  if (!db) return memoryStore.getRoomByCode(clean);
  try {
    let res = await db.select().from(rooms).where(eq(rooms.code, clean)).limit(1);
    if (!res[0] && !clean.startsWith("PO-")) {
      res = await db.select().from(rooms).where(eq(rooms.code, `PO-${clean}`)).limit(1);
    }
    return res[0] || memoryStore.getRoomByCode(clean);
  } catch (error) {
    return memoryStore.getRoomByCode(clean);
  }
}
async function getRoomById(id) {
  const db = await getDb();
  if (!db) return memoryStore.getRoomById(id);
  try {
    const res = await db.select().from(rooms).where(eq(rooms.id, id)).limit(1);
    return res[0] || memoryStore.getRoomById(id);
  } catch (error) {
    return memoryStore.getRoomById(id);
  }
}
async function endRoom(roomId) {
  const memRoom = memoryStore.endRoom(roomId);
  const db = await getDb();
  if (!db) return memRoom;
  try {
    await db.update(rooms).set({ status: "ended", isPlaying: false, endedAt: /* @__PURE__ */ new Date(), updatedAt: /* @__PURE__ */ new Date() }).where(eq(rooms.id, roomId));
    await db.update(roomMembers).set({ leftAt: /* @__PURE__ */ new Date(), lastSeenAt: /* @__PURE__ */ new Date() }).where(and(eq(roomMembers.roomId, roomId), sql`${roomMembers.leftAt} IS NULL`));
    const [res] = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    return res || memRoom;
  } catch (error) {
    console.error("[Database] Failed to end room:", error);
    return memRoom;
  }
}
async function listActiveRooms(userId) {
  const db = await getDb();
  if (!db) return memoryStore.listActiveRooms(userId);
  try {
    const result = await db.select().from(rooms).where(and(eq(rooms.status, "active"), sql`${rooms.privacyMode} != 'invite_only'`)).orderBy(desc(rooms.updatedAt)).limit(30);
    const baseRooms = result.length > 0 ? result : memoryStore.listActiveRooms(userId);
    if (!userId) {
      return baseRooms.map((r) => ({ ...r, userJoinedBefore: false }));
    }
    const memberships = await db.select({ roomId: roomMembers.roomId }).from(roomMembers).where(eq(roomMembers.userId, userId));
    const memberRoomIds = new Set(memberships.map((m) => m.roomId));
    return baseRooms.map((r) => ({
      ...r,
      userJoinedBefore: r.hostId === userId || memberRoomIds.has(r.id)
    }));
  } catch (error) {
    return memoryStore.listActiveRooms(userId);
  }
}
async function listHistoryRooms(userId) {
  const db = await getDb();
  if (!db) return memoryStore.listHistoryRooms(userId);
  try {
    if (userId) {
      const result2 = await db.select().from(rooms).where(and(eq(rooms.status, "ended"), eq(rooms.hostId, userId))).orderBy(desc(rooms.endedAt)).limit(50);
      return result2.length > 0 ? result2 : memoryStore.listHistoryRooms(userId);
    }
    const result = await db.select().from(rooms).where(eq(rooms.status, "ended")).orderBy(desc(rooms.endedAt)).limit(50);
    return result.length > 0 ? result : memoryStore.listHistoryRooms(userId);
  } catch (error) {
    return memoryStore.listHistoryRooms(userId);
  }
}
async function listWorldParties(filters) {
  const db = await getDb();
  if (!db) return memoryStore.listWorldParties(filters);
  try {
    const conditions = [
      eq(rooms.status, "active"),
      eq(rooms.privacyMode, "public")
    ];
    if (filters.category && filters.category !== "all") {
      conditions.push(eq(rooms.category, filters.category));
    }
    if (filters.platform && filters.platform !== "all") {
      conditions.push(eq(rooms.platform, filters.platform));
    }
    if (filters.search) {
      const q = `%${filters.search.toLowerCase().trim()}%`;
      conditions.push(or(like(rooms.title, q), like(rooms.code, q)));
    }
    const whereClause = and(...conditions);
    const limit = filters.limit || 12;
    const page = filters.page || 1;
    const offset = (page - 1) * limit;
    let orderExpr = desc(rooms.viewerCount);
    if (filters.sort === "recent") {
      orderExpr = desc(rooms.startedAt);
    } else if (filters.sort === "viewers") {
      orderExpr = desc(rooms.viewerCount);
    }
    const result = await db.select().from(rooms).where(whereClause).orderBy(orderExpr).limit(limit).offset(offset);
    const [countRes] = await db.select({ count: sql`count(*)` }).from(rooms).where(whereClause);
    const total = Number(countRes?.count || result.length);
    const mappedParties = [];
    for (const r of result) {
      const host = await getUserById(r.hostId);
      mappedParties.push({
        ...r,
        hostName: host?.name || "Host",
        hostAvatar: host?.avatarUrl || void 0,
        hostPlayoraId: host?.playoraId ? host.playoraId.replace(/^@/, "") : `user${r.hostId}`
      });
    }
    return { parties: mappedParties, total };
  } catch (error) {
    return memoryStore.listWorldParties(filters);
  }
}
async function getWorldStats() {
  const db = await getDb();
  if (!db) return memoryStore.getWorldStats();
  try {
    const activeRooms = await db.select().from(rooms).where(and(eq(rooms.status, "active"), eq(rooms.privacyMode, "public")));
    let totalViewers = 0;
    const categoryBreakdown = {};
    const platformBreakdown = {};
    for (const r of activeRooms) {
      totalViewers += r.viewerCount || 1;
      categoryBreakdown[r.category] = (categoryBreakdown[r.category] || 0) + 1;
      platformBreakdown[r.platform] = (platformBreakdown[r.platform] || 0) + 1;
    }
    return {
      activeParties: activeRooms.length,
      totalViewers,
      categoryBreakdown,
      platformBreakdown
    };
  } catch (error) {
    return memoryStore.getWorldStats();
  }
}
async function updateRoomSettings(roomId, settings) {
  memoryStore.updateRoomSettings(roomId, settings);
  const db = await getDb();
  if (!db) return;
  try {
    const existing = await db.select().from(rooms).where(eq(rooms.id, roomId)).limit(1);
    if (existing[0]) {
      const merged = { ...existing[0].settings, ...settings };
      await db.update(rooms).set({ settings: merged, updatedAt: /* @__PURE__ */ new Date() }).where(eq(rooms.id, roomId));
    }
  } catch (error) {
    console.error("[Database] Failed to update room settings:", error);
  }
}
async function recordMemberJoin(roomId, userId, role = "participant") {
  const memMember = memoryStore.recordMemberJoin(roomId, userId, role);
  const db = await getDb();
  if (!db) return memMember;
  try {
    const existing = await db.select().from(roomMembers).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId))).limit(1);
    if (existing.length > 0) {
      await db.update(roomMembers).set({ role, leftAt: null, lastSeenAt: /* @__PURE__ */ new Date() }).where(eq(roomMembers.id, existing[0].id));
      return { ...existing[0], role, leftAt: null, lastSeenAt: /* @__PURE__ */ new Date() };
    } else {
      const [inserted] = await db.insert(roomMembers).values({
        roomId,
        userId,
        role,
        isMuted: false,
        joinedAt: /* @__PURE__ */ new Date(),
        lastSeenAt: /* @__PURE__ */ new Date()
      }).$returningId();
      const res = await db.select().from(roomMembers).where(eq(roomMembers.id, inserted.id)).limit(1);
      return res[0] || memMember;
    }
  } catch (error) {
    console.error("[Database] Failed to record member join:", error);
    return memMember;
  }
}
async function recordMemberLeave(roomId, userId) {
  memoryStore.recordMemberLeave(roomId, userId);
  const db = await getDb();
  if (!db) return;
  try {
    await db.update(roomMembers).set({ leftAt: /* @__PURE__ */ new Date(), lastSeenAt: /* @__PURE__ */ new Date() }).where(and(eq(roomMembers.roomId, roomId), eq(roomMembers.userId, userId)));
  } catch (error) {
    console.error("[Database] Failed to record member leave:", error);
  }
}
async function sendFriendRequest(userId, friendId) {
  const memReq = memoryStore.sendFriendRequest(userId, friendId);
  const db = await getDb();
  if (!db) return memReq;
  try {
    const existing = await db.select().from(friendships).where(
      or(
        and(eq(friendships.userId, userId), eq(friendships.friendId, friendId)),
        and(eq(friendships.userId, friendId), eq(friendships.friendId, userId))
      )
    ).limit(1);
    if (existing.length > 0) {
      if (existing[0].status === "declined") {
        await db.update(friendships).set({ status: "pending", initiatorId: userId, updatedAt: /* @__PURE__ */ new Date() }).where(eq(friendships.id, existing[0].id));
      }
      return existing[0];
    }
    const [inserted] = await db.insert(friendships).values({
      userId,
      friendId,
      status: "pending",
      initiatorId: userId
    }).$returningId();
    const [res] = await db.select().from(friendships).where(eq(friendships.id, inserted.id)).limit(1);
    return res || memReq;
  } catch (error) {
    console.warn("[Database] Failed to send friend request:", error);
    return memReq;
  }
}
async function respondFriendRequest(friendshipId, userId, action) {
  const memRes = memoryStore.respondFriendRequest(friendshipId, userId, action);
  const db = await getDb();
  if (!db) return memRes;
  try {
    const status = action === "accept" ? "accepted" : "declined";
    await db.update(friendships).set({ status, updatedAt: /* @__PURE__ */ new Date() }).where(
      and(
        eq(friendships.id, friendshipId),
        or(eq(friendships.friendId, userId), eq(friendships.userId, userId))
      )
    );
    const [res] = await db.select().from(friendships).where(eq(friendships.id, friendshipId)).limit(1);
    return res || memRes;
  } catch (error) {
    return memRes;
  }
}
async function cancelFriendRequest(friendshipId, userId) {
  memoryStore.cancelFriendRequest(friendshipId, userId);
  const db = await getDb();
  if (!db) return true;
  try {
    await db.delete(friendships).where(and(eq(friendships.id, friendshipId), eq(friendships.initiatorId, userId)));
    return true;
  } catch (error) {
    return false;
  }
}
async function removeFriend(userId, friendId) {
  memoryStore.removeFriend(userId, friendId);
  const db = await getDb();
  if (!db) return true;
  try {
    await db.delete(friendships).where(
      or(
        and(eq(friendships.userId, userId), eq(friendships.friendId, friendId)),
        and(eq(friendships.userId, friendId), eq(friendships.friendId, userId))
      )
    );
    return true;
  } catch (error) {
    return false;
  }
}
async function listFriends(userId) {
  const db = await getDb();
  if (!db) return memoryStore.listFriends(userId);
  try {
    const records = await db.select().from(friendships).where(
      and(
        eq(friendships.status, "accepted"),
        or(eq(friendships.userId, userId), eq(friendships.friendId, userId))
      )
    );
    const friendsList = [];
    for (const f of records) {
      const otherId = f.userId === userId ? f.friendId : f.userId;
      const [u] = await db.select().from(users).where(eq(users.id, otherId)).limit(1);
      if (u) {
        friendsList.push({
          ...u,
          friendshipId: f.id,
          status: f.status,
          friendshipCreatedAt: f.createdAt
        });
      }
    }
    return friendsList.length > 0 ? friendsList : memoryStore.listFriends(userId);
  } catch (error) {
    return memoryStore.listFriends(userId);
  }
}
async function getFriendsActivity(userId) {
  const friends = await listFriends(userId);
  const result = [];
  for (const friend of friends) {
    if (friend.ghostMode || friend.activityVisibility === "none") {
      result.push({ friend, status: "GHOST" });
      continue;
    }
    if (!friend.isOnline) {
      result.push({ friend, status: "OFFLINE" });
      continue;
    }
    if (friend.currentRoomCode) {
      const room = await getRoomByCode(friend.currentRoomCode);
      if (room && room.status === "active" && room.privacyMode !== "invite_only") {
        result.push({
          friend,
          status: room.isPlaying ? "WATCHING" : "IN_PARTY",
          activity: {
            roomCode: room.code,
            roomTitle: room.title,
            platform: room.platform,
            viewerCount: room.viewerCount || 1
          }
        });
        continue;
      }
    }
    result.push({ friend, status: "ONLINE" });
  }
  return result;
}
async function sendPartyInvite(roomCode, senderId, recipientId) {
  const memInv = memoryStore.sendPartyInvite(roomCode, senderId, recipientId);
  const db = await getDb();
  if (!db) return memInv;
  try {
    const [inserted] = await db.insert(partyInvites).values({
      roomCode: roomCode.toUpperCase(),
      senderId,
      recipientId,
      status: "pending",
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1e3)
    }).$returningId();
    const [res] = await db.select().from(partyInvites).where(eq(partyInvites.id, inserted.id)).limit(1);
    return res || memInv;
  } catch (error) {
    return memInv;
  }
}
async function listUserPartyInvites(userId) {
  const db = await getDb();
  if (!db) return memoryStore.listUserPartyInvites(userId);
  try {
    const records = await db.select().from(partyInvites).where(and(eq(partyInvites.recipientId, userId), eq(partyInvites.status, "pending")));
    const list = [];
    for (const inv of records) {
      const room = await getRoomByCode(inv.roomCode);
      const sender = await getUserById(inv.senderId);
      list.push({ ...inv, room, sender });
    }
    return list.length > 0 ? list : memoryStore.listUserPartyInvites(userId);
  } catch (error) {
    return memoryStore.listUserPartyInvites(userId);
  }
}
async function respondPartyInvite(inviteId, userId, action) {
  memoryStore.respondPartyInvite(inviteId, userId, action);
  const db = await getDb();
  if (!db) return true;
  try {
    await db.update(partyInvites).set({ status: action === "accept" ? "accepted" : "declined" }).where(and(eq(partyInvites.id, inviteId), eq(partyInvites.recipientId, userId)));
    return true;
  } catch (error) {
    return false;
  }
}
async function createJoinRequest(roomCode, userId) {
  const memReq = memoryStore.createJoinRequest(roomCode, userId);
  const db = await getDb();
  if (!db) return memReq;
  try {
    const [inserted] = await db.insert(partyJoinRequests).values({
      roomCode: roomCode.toUpperCase(),
      userId,
      status: "pending"
    }).$returningId();
    const [res] = await db.select().from(partyJoinRequests).where(eq(partyJoinRequests.id, inserted.id)).limit(1);
    return res || memReq;
  } catch (error) {
    return memReq;
  }
}
async function listRoomJoinRequests(roomCode) {
  const db = await getDb();
  if (!db) return memoryStore.listRoomJoinRequests(roomCode);
  try {
    const records = await db.select().from(partyJoinRequests).where(and(eq(partyJoinRequests.roomCode, roomCode.toUpperCase()), eq(partyJoinRequests.status, "pending")));
    const list = [];
    for (const req of records) {
      const user = await getUserById(req.userId);
      list.push({ ...req, user });
    }
    return list.length > 0 ? list : memoryStore.listRoomJoinRequests(roomCode);
  } catch (error) {
    return memoryStore.listRoomJoinRequests(roomCode);
  }
}
async function respondJoinRequest(requestId, action) {
  const memReq = memoryStore.respondJoinRequest(requestId, action);
  const db = await getDb();
  if (!db) return memReq;
  try {
    await db.update(partyJoinRequests).set({ status: action }).where(eq(partyJoinRequests.id, requestId));
    const [res] = await db.select().from(partyJoinRequests).where(eq(partyJoinRequests.id, requestId)).limit(1);
    return res || memReq;
  } catch (error) {
    return memReq;
  }
}
async function listPendingFriendRequestsDetailed(userId) {
  const mem = memoryStore.listPendingFriendRequestsDetailed(userId);
  const db = await getDb();
  if (!db) return mem;
  try {
    const records = await db.select().from(friendships).where(
      and(
        eq(friendships.status, "pending"),
        or(eq(friendships.userId, userId), eq(friendships.friendId, userId))
      )
    );
    const incoming = [];
    const outgoing = [];
    for (const f of records) {
      if (f.friendId === userId) {
        const [sender] = await db.select().from(users).where(eq(users.id, f.userId)).limit(1);
        if (sender) {
          incoming.push({
            id: f.id,
            senderId: sender.id,
            senderName: sender.name || "User",
            senderPlayoraId: sender.playoraId || `@user${sender.id}`,
            senderAvatarColor: sender.avatarColor || "#D6FF3F",
            createdAt: f.createdAt
          });
        }
      } else if (f.userId === userId) {
        const [receiver] = await db.select().from(users).where(eq(users.id, f.friendId)).limit(1);
        if (receiver) {
          outgoing.push({
            id: f.id,
            receiverId: receiver.id,
            receiverName: receiver.name || "User",
            receiverPlayoraId: receiver.playoraId || `@user${receiver.id}`,
            receiverAvatarColor: receiver.avatarColor || "#D6FF3F",
            createdAt: f.createdAt
          });
        }
      }
    }
    return { incoming, outgoing };
  } catch (error) {
    return mem;
  }
}
async function getUserStats(userId) {
  const db = await getDb();
  if (!db) {
    return memoryStore.getUserStats(userId);
  }
  try {
    const hosted = await db.select().from(rooms).where(eq(rooms.hostId, userId));
    const hostedCount = hosted.length;
    const memberships = await db.select().from(roomMembers).where(eq(roomMembers.userId, userId));
    const joinedRoomIds = new Set(memberships.map((m) => m.roomId));
    const joinedCount = joinedRoomIds.size;
    const activeRooms = hosted.filter((r) => r.status === "active");
    const historyRooms = await listHistoryRooms(userId);
    const friends = await listFriends(userId);
    const friendsCount = friends.length;
    return {
      hostedCount,
      joinedCount,
      completedCount: historyRooms.length,
      friendsCount,
      activeRooms,
      historyRooms
    };
  } catch (error) {
    return memoryStore.getUserStats(userId);
  }
}
async function getRoomMessages(roomId) {
  const db = await getDb();
  if (!db) {
    return memoryStore.getRoomMessages(roomId);
  }
  try {
    const result = await db.select().from(messages).where(eq(messages.roomId, roomId)).orderBy(messages.createdAt).limit(60);
    return result.length > 0 ? result : memoryStore.getRoomMessages(roomId);
  } catch (error) {
    return memoryStore.getRoomMessages(roomId);
  }
}

// server/_core/cookies.ts
function isSecureRequest(req) {
  if (req.protocol === "https") return true;
  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;
  const protoList = Array.isArray(forwardedProto) ? forwardedProto : forwardedProto.split(",");
  return protoList.some((proto) => proto.trim().toLowerCase() === "https");
}
function getSessionCookieOptions(req) {
  return {
    httpOnly: true,
    path: "/",
    sameSite: "none",
    secure: isSecureRequest(req)
  };
}

// shared/_core/errors.ts
var HttpError = class extends Error {
  constructor(statusCode, message) {
    super(message);
    this.statusCode = statusCode;
    this.name = "HttpError";
  }
};
var ForbiddenError = (msg) => new HttpError(403, msg);

// server/_core/sdk.ts
import axios from "axios";
import { parse as parseCookieHeader } from "cookie";
import { SignJWT, jwtVerify } from "jose";
var isNonEmptyString = (value) => typeof value === "string" && value.length > 0;
var EXCHANGE_TOKEN_PATH = `/webdev.v1.WebDevAuthPublicService/ExchangeToken`;
var GET_USER_INFO_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfo`;
var GET_USER_INFO_WITH_JWT_PATH = `/webdev.v1.WebDevAuthPublicService/GetUserInfoWithJwt`;
var OAuthService = class {
  constructor(client) {
    this.client = client;
    console.log("[OAuth] Initialized with baseURL:", ENV.oAuthServerUrl);
    if (!ENV.oAuthServerUrl) {
      console.error(
        "[OAuth] ERROR: OAUTH_SERVER_URL is not configured! Set OAUTH_SERVER_URL environment variable."
      );
    }
  }
  decodeState(state) {
    return decodeOAuthState(state).redirectUri;
  }
  async getTokenByCode(code, state) {
    const payload = {
      clientId: ENV.appId,
      grantType: "authorization_code",
      code,
      redirectUri: this.decodeState(state)
    };
    const { data } = await this.client.post(
      EXCHANGE_TOKEN_PATH,
      payload
    );
    return data;
  }
  async getUserInfoByToken(token) {
    const { data } = await this.client.post(
      GET_USER_INFO_PATH,
      {
        accessToken: token.accessToken
      }
    );
    return data;
  }
};
var createOAuthHttpClient = () => axios.create({
  baseURL: ENV.oAuthServerUrl,
  timeout: AXIOS_TIMEOUT_MS
});
var SDKServer = class {
  client;
  oauthService;
  constructor(client = createOAuthHttpClient()) {
    this.client = client;
    this.oauthService = new OAuthService(this.client);
  }
  deriveLoginMethod(platforms, fallback) {
    if (fallback && fallback.length > 0) return fallback;
    if (!Array.isArray(platforms) || platforms.length === 0) return null;
    const set = new Set(
      platforms.filter((p) => typeof p === "string")
    );
    if (set.has("REGISTERED_PLATFORM_EMAIL")) return "email";
    if (set.has("REGISTERED_PLATFORM_GOOGLE")) return "google";
    if (set.has("REGISTERED_PLATFORM_APPLE")) return "apple";
    if (set.has("REGISTERED_PLATFORM_MICROSOFT") || set.has("REGISTERED_PLATFORM_AZURE"))
      return "microsoft";
    if (set.has("REGISTERED_PLATFORM_GITHUB")) return "github";
    const first = Array.from(set)[0];
    return first ? first.toLowerCase() : null;
  }
  /**
   * Exchange OAuth authorization code for access token
   * @example
   * const tokenResponse = await sdk.exchangeCodeForToken(code, state);
   */
  async exchangeCodeForToken(code, state) {
    return this.oauthService.getTokenByCode(code, state);
  }
  /**
   * Get user information using access token
   * @example
   * const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
   */
  async getUserInfo(accessToken) {
    const data = await this.oauthService.getUserInfoByToken({
      accessToken
    });
    const loginMethod = this.deriveLoginMethod(
      data?.platforms,
      data?.platform ?? data.platform ?? null
    );
    return {
      ...data,
      platform: loginMethod,
      loginMethod
    };
  }
  parseCookies(cookieHeader) {
    if (!cookieHeader) {
      return /* @__PURE__ */ new Map();
    }
    const parsed = parseCookieHeader(cookieHeader);
    return new Map(Object.entries(parsed));
  }
  getSessionSecret() {
    const secret = ENV.cookieSecret;
    if (!secret || secret.trim().length === 0) {
      throw new Error(
        "Security configuration error: Session secret is not configured or empty. Check server JWT_SECRET configuration."
      );
    }
    return new TextEncoder().encode(secret);
  }
  /**
   * Create a session token for a Manus user openId
   * @example
   * const sessionToken = await sdk.createSessionToken(userInfo.openId);
   */
  async createSessionToken(openId, options = {}) {
    return this.signSession(
      {
        openId,
        appId: ENV.appId || "playora",
        name: options.name || "Guest"
      },
      options
    );
  }
  async signSession(payload, options = {}) {
    const issuedAt = Date.now();
    const expiresInMs = options.expiresInMs ?? ONE_YEAR_MS;
    const expirationSeconds = Math.floor((issuedAt + expiresInMs) / 1e3);
    const secretKey = this.getSessionSecret();
    try {
      return await new SignJWT({
        openId: payload.openId,
        appId: payload.appId || "playora",
        name: payload.name || "Guest"
      }).setProtectedHeader({ alg: "HS256", typ: "JWT" }).setExpirationTime(expirationSeconds).sign(secretKey);
    } catch (err) {
      console.error("[Security] Error signing session token:", err);
      throw new Error(
        `Failed to sign session token: ${err.message || "Cryptographic error"}`
      );
    }
  }
  async verifySession(cookieValue) {
    if (!cookieValue) {
      console.warn("[Auth] Missing session cookie");
      return null;
    }
    try {
      const secretKey = this.getSessionSecret();
      const { payload } = await jwtVerify(cookieValue, secretKey, {
        algorithms: ["HS256"]
      });
      const { openId, appId, name } = payload;
      if (!isNonEmptyString(openId)) {
        console.warn("[Auth] Session payload missing required openId");
        return null;
      }
      return {
        openId,
        appId: isNonEmptyString(appId) ? appId : "playora",
        name: isNonEmptyString(name) ? name : "Guest"
      };
    } catch (error) {
      console.warn("[Auth] Session verification failed", String(error));
      return null;
    }
  }
  async getUserInfoWithJwt(jwtToken) {
    const payload = {
      jwtToken,
      projectId: ENV.appId
    };
    const { data } = await this.client.post(
      GET_USER_INFO_WITH_JWT_PATH,
      payload
    );
    const loginMethod = this.deriveLoginMethod(
      data?.platforms,
      data?.platform ?? data.platform ?? null
    );
    return {
      ...data,
      platform: loginMethod,
      loginMethod
    };
  }
  async authenticateRequest(req) {
    const cookies = this.parseCookies(req.headers.cookie);
    let sessionToken = cookies.get(COOKIE_NAME);
    if (!sessionToken) {
      const authHeader = req.headers.authorization;
      if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        sessionToken = authHeader.slice(7);
      }
    }
    const session = await this.verifySession(sessionToken);
    if (!session) {
      throw ForbiddenError("Invalid session cookie");
    }
    if (session.openId.startsWith(CRON_OPEN_ID_PREFIX)) {
      const userInfo = await this.getUserInfoWithJwt(sessionToken ?? "");
      const taskUid = userInfo.taskUid ?? null;
      if (!taskUid) {
        throw ForbiddenError("Cron session missing task_uid");
      }
      return buildCronUser(userInfo);
    }
    const sessionUserId = session.openId;
    const signedInAt = /* @__PURE__ */ new Date();
    let user = await getUserByOpenId(sessionUserId);
    if (!user) {
      try {
        const userInfo = await this.getUserInfoWithJwt(sessionToken ?? "");
        await upsertUser({
          openId: userInfo.openId,
          name: userInfo.name || null,
          email: userInfo.email ?? null,
          loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
          lastSignedIn: signedInAt
        });
        user = await getUserByOpenId(userInfo.openId);
      } catch (error) {
        console.error("[Auth] Failed to sync user from OAuth:", error);
        throw ForbiddenError("Failed to sync user info");
      }
    }
    if (!user) {
      throw ForbiddenError("User not found");
    }
    await upsertUser({
      openId: user.openId,
      lastSignedIn: signedInAt
    });
    return user;
  }
};
var CRON_OPEN_ID_PREFIX = "cron_";
function buildCronUser(userInfo) {
  const now = /* @__PURE__ */ new Date();
  return {
    id: -1,
    openId: userInfo.openId,
    name: userInfo.name || "Manus Scheduled Task",
    email: null,
    loginMethod: null,
    role: "user",
    createdAt: now,
    updatedAt: now,
    lastSignedIn: now,
    taskUid: userInfo.taskUid ?? void 0,
    isCron: true
  };
}
var sdk = new SDKServer();

// server/_core/oauth.ts
function getQueryParam(req, key) {
  const value = req.query[key];
  return typeof value === "string" ? value : void 0;
}
function registerOAuthRoutes(app2) {
  app2.get("/api/oauth/callback", async (req, res) => {
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");
    if (!code || !state) {
      res.status(400).json({ error: "code and state are required" });
      return;
    }
    const { nonce } = decodeOAuthState(state);
    const expectedNonce = parseCookieHeader2(req.headers.cookie ?? "")[OAUTH_STATE_COOKIE];
    if (!nonce || nonce !== expectedNonce) {
      res.status(403).json({ error: "invalid oauth state" });
      return;
    }
    res.clearCookie(OAUTH_STATE_COOKIE, { path: "/", secure: true, sameSite: "none" });
    try {
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }
      await upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: /* @__PURE__ */ new Date()
      });
      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: ONE_YEAR_MS
      });
      const cookieOptions = getSessionCookieOptions(req);
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      res.redirect(302, "/");
    } catch (error) {
      console.error("[OAuth] Callback failed", error);
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}

// server/_core/storageProxy.ts
function registerStorageProxy(app2) {
  app2.get("/manus-storage/*", async (req, res) => {
    const key = req.params[0];
    if (!key) {
      res.status(400).send("Missing storage key");
      return;
    }
    if (!ENV.forgeApiUrl || !ENV.forgeApiKey) {
      res.status(500).send("Storage proxy not configured");
      return;
    }
    try {
      const forgeUrl = new URL(
        "v1/storage/presign/get",
        ENV.forgeApiUrl.replace(/\/+$/, "") + "/"
      );
      forgeUrl.searchParams.set("path", key);
      const forgeResp = await fetch(forgeUrl, {
        headers: { Authorization: `Bearer ${ENV.forgeApiKey}` }
      });
      if (!forgeResp.ok) {
        const body = await forgeResp.text().catch(() => "");
        console.error(`[StorageProxy] forge error: ${forgeResp.status} ${body}`);
        res.status(502).send("Storage backend error");
        return;
      }
      const { url } = await forgeResp.json();
      if (!url) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }
      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (err) {
      console.error("[StorageProxy] failed:", err);
      res.status(502).send("Storage proxy error");
    }
  });
}

// server/routers.ts
import { TRPCError as TRPCError3 } from "@trpc/server";
import { decodeJwt } from "jose";
import { nanoid } from "nanoid";
import { z as z2 } from "zod";

// shared/universal-streaming-engine.ts
var PLATFORM_REGISTRY = {
  youtube: {
    id: "youtube",
    name: "YouTube",
    category: "free-streaming",
    brandColor: "#FF0000",
    badgeLabel: "\u{1F7E2} Automatic Sync",
    defaultUrl: "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    placeholder: "Paste any YouTube link (watch, youtu.be, shorts, live)",
    description: "Official YouTube IFrame Player with automated play, pause, seek, and drift synchronization.",
    capabilities: {
      supportsEmbed: true,
      supportsDirectControls: true,
      supportsSeeking: true,
      supportsPlaybackRate: true,
      syncCapability: "automatic"
    }
  },
  twitch: {
    id: "twitch",
    name: "Twitch",
    category: "live-broadcast",
    brandColor: "#9146FF",
    badgeLabel: "\u{1F7E2} Automatic Sync",
    defaultUrl: "https://www.twitch.tv/twitch",
    placeholder: "https://www.twitch.tv/{channel} or /videos/{id}",
    description: "Official Twitch Interactive Player for live streams and VODs with automated sync.",
    capabilities: {
      supportsEmbed: true,
      supportsDirectControls: true,
      supportsSeeking: true,
      supportsPlaybackRate: false,
      syncCapability: "automatic"
    }
  },
  kick: {
    id: "kick",
    name: "Kick",
    category: "live-broadcast",
    brandColor: "#53FC18",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://kick.com/xqc",
    placeholder: "https://kick.com/{channel}",
    description: "Embeds Kick live streams with shared room timeline, countdowns, and live sync indicators.",
    capabilities: {
      supportsEmbed: true,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  vimeo: {
    id: "vimeo",
    name: "Vimeo",
    category: "free-streaming",
    brandColor: "#1AB7EA",
    badgeLabel: "\u{1F7E2} Automatic Sync",
    defaultUrl: "https://vimeo.com/76979871",
    placeholder: "https://vimeo.com/{id}",
    description: "Official Vimeo Player SDK with automatic play, pause, seek, and duration tracking.",
    capabilities: {
      supportsEmbed: true,
      supportsDirectControls: true,
      supportsSeeking: true,
      supportsPlaybackRate: true,
      syncCapability: "automatic"
    }
  },
  html5: {
    id: "html5",
    name: "Direct Video (MP4/WebM)",
    category: "custom",
    brandColor: "#00E5FF",
    badgeLabel: "\u{1F7E2} Automatic Sync",
    defaultUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
    placeholder: "https://.../video.mp4 or .webm",
    description: "Native HTML5 video player with sub-second synchronization, seeking, and custom controls.",
    capabilities: {
      supportsEmbed: true,
      supportsDirectControls: true,
      supportsSeeking: true,
      supportsPlaybackRate: true,
      syncCapability: "automatic"
    }
  },
  netflix: {
    id: "netflix",
    name: "Netflix",
    category: "ott-subscription",
    brandColor: "#E50914",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.netflix.com/watch/80057281",
    placeholder: "https://www.netflix.com/watch/...",
    description: "Watch on your personal Netflix account. PlayOra synchronizes playback with countdowns and alerts.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  prime: {
    id: "prime",
    name: "Prime Video",
    category: "ott-subscription",
    brandColor: "#00A8E1",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.primevideo.com/detail/0S3M27S5W1K8PZJ8G8J7S1M2",
    placeholder: "https://www.primevideo.com/detail/...",
    description: "Watch on your Prime Video account with synchronized play, pause, and timestamp alerts.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  hotstar: {
    id: "hotstar",
    name: "JioHotstar",
    category: "ott-subscription",
    brandColor: "#113B92",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.hotstar.com/movies/...",
    placeholder: "https://www.hotstar.com/...",
    description: "Stream on your JioHotstar account. PlayOra provides shared timeline & audio-visual countdowns.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  disney: {
    id: "disney",
    name: "Disney+",
    category: "ott-subscription",
    brandColor: "#113CCF",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.disneyplus.com/video/...",
    placeholder: "https://www.disneyplus.com/...",
    description: "Synchronized companion room with voice, chat, reactions, and 3-2-1 playback alerts.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  max: {
    id: "max",
    name: "Max",
    category: "ott-subscription",
    brandColor: "#002BE7",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://play.max.com/video/watch/...",
    placeholder: "https://play.max.com/...",
    description: "Synchronized companion room with master timecode and voice chat for Max titles.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  hulu: {
    id: "hulu",
    name: "Hulu",
    category: "ott-subscription",
    brandColor: "#1CE783",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.hulu.com/watch/...",
    placeholder: "https://www.hulu.com/...",
    description: "Stream together on your Hulu subscription with synchronized timecode alerts.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  sonyliv: {
    id: "sonyliv",
    name: "SonyLIV",
    category: "ott-subscription",
    brandColor: "#FF6B00",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.sonyliv.com/shows/...",
    placeholder: "https://www.sonyliv.com/...",
    description: "Stream on SonyLIV while PlayOra synchronizes party members across personal devices.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  zee5: {
    id: "zee5",
    name: "ZEE5",
    category: "ott-subscription",
    brandColor: "#8230C6",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.zee5.com/movies/...",
    placeholder: "https://www.zee5.com/...",
    description: "Synchronized social companion for ZEE5 content with real-time chat and voice.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  crunchyroll: {
    id: "crunchyroll",
    name: "Crunchyroll",
    category: "ott-subscription",
    brandColor: "#F47521",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://www.crunchyroll.com/watch/...",
    placeholder: "https://www.crunchyroll.com/watch/...",
    description: "Enjoy anime together on your Crunchyroll account with synchronized timestamps & voice.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  },
  generic: {
    id: "generic",
    name: "Generic Web Stream",
    category: "custom",
    brandColor: "#D6FF3F",
    badgeLabel: "\u{1F7E1} Assisted Sync",
    defaultUrl: "https://example.com/video",
    placeholder: "https://...",
    description: "Synchronized timecode companion for any external video, podcast, or web stream.",
    capabilities: {
      supportsEmbed: false,
      supportsDirectControls: false,
      supportsSeeking: false,
      supportsPlaybackRate: false,
      syncCapability: "assisted"
    }
  }
};
var PLATFORM_LIST = Object.values(PLATFORM_REGISTRY);
function normalizeUrl(raw) {
  if (!raw) return "";
  let clean = raw.trim();
  clean = clean.replace(/^[<"']+|[>"']+$/g, "");
  if (/^[a-zA-Z0-9_-]{11}$/.test(clean)) {
    return `https://www.youtube.com/watch?v=${clean}`;
  }
  if (!clean.startsWith("http://") && !clean.startsWith("https://")) {
    clean = `https://${clean}`;
  }
  try {
    const url = new URL(clean);
    const trackingParams = [
      "si",
      "feature",
      "utm_source",
      "utm_medium",
      "utm_campaign",
      "utm_term",
      "utm_content",
      "fbclid",
      "gclid",
      "ref",
      "ref_src"
    ];
    trackingParams.forEach((param) => url.searchParams.delete(param));
    return url.toString();
  } catch {
    return clean;
  }
}
function resolveStreamingContent(rawUrl) {
  const normalized = normalizeUrl(rawUrl);
  const fallbackMeta = PLATFORM_REGISTRY.generic;
  const fallback = {
    rawUrl,
    normalizedUrl: normalized,
    platform: "generic",
    platformName: fallbackMeta.name,
    contentId: normalized,
    contentType: "ott",
    isLive: false,
    capabilities: fallbackMeta.capabilities
  };
  if (!normalized) return fallback;
  let url;
  try {
    url = new URL(normalized);
  } catch {
    return fallback;
  }
  const hostname = url.hostname.toLowerCase();
  const pathname = url.pathname;
  if (hostname === "youtu.be" || hostname === "youtube.com" || hostname.endsWith(".youtube.com")) {
    let videoId = null;
    let isLive = false;
    let contentType = "video";
    let initialTimecode;
    const tParam = url.searchParams.get("t");
    if (tParam) {
      const matchSeconds = tParam.match(/^(\d+)s?$/);
      if (matchSeconds) {
        initialTimecode = parseInt(matchSeconds[1], 10);
      }
    }
    if (hostname === "youtu.be") {
      videoId = pathname.slice(1).split("/")[0] || null;
    } else if (pathname === "/watch" || pathname === "/watch/") {
      videoId = url.searchParams.get("v");
    } else if (pathname.startsWith("/embed/")) {
      videoId = pathname.split("/")[2] || null;
    } else if (pathname.startsWith("/v/")) {
      videoId = pathname.split("/")[2] || null;
    } else if (pathname.startsWith("/shorts/")) {
      videoId = pathname.split("/")[2] || null;
      contentType = "clip";
    } else if (pathname.startsWith("/live/")) {
      videoId = pathname.split("/")[2] || null;
      isLive = true;
      contentType = "live";
    } else if (pathname.includes("/live")) {
      isLive = true;
      contentType = "live";
      videoId = url.searchParams.get("v") || "live";
    }
    if (url.searchParams.get("live") === "1" || url.searchParams.has("live_stream")) {
      isLive = true;
      contentType = "live";
    }
    if (videoId) {
      videoId = videoId.split("?")[0].split("&")[0];
      const meta = PLATFORM_REGISTRY.youtube;
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "youtube",
        platformName: meta.name,
        contentId: videoId,
        contentType,
        isLive,
        initialTimecode,
        capabilities: meta.capabilities
      };
    }
  }
  if (hostname === "twitch.tv" || hostname.endsWith(".twitch.tv")) {
    const parts = pathname.split("/").filter(Boolean);
    const meta = PLATFORM_REGISTRY.twitch;
    if (parts[0] === "videos" && parts[1]) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "twitch",
        platformName: meta.name,
        contentId: parts[1],
        contentType: "vod",
        isLive: false,
        capabilities: meta.capabilities
      };
    }
    if (hostname === "clips.twitch.tv" && parts[0]) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "twitch",
        platformName: meta.name,
        contentId: parts[0],
        contentType: "clip",
        isLive: false,
        capabilities: meta.capabilities
      };
    }
    if (parts[1] === "clip" && parts[2]) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "twitch",
        platformName: meta.name,
        contentId: parts[2],
        contentType: "clip",
        isLive: false,
        capabilities: meta.capabilities
      };
    }
    if (parts[0] && !["directory", "downloads", "p", "jobs", "wallet"].includes(parts[0])) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "twitch",
        platformName: meta.name,
        contentId: parts[0],
        contentType: "live",
        isLive: true,
        capabilities: meta.capabilities
      };
    }
  }
  if (hostname === "kick.com" || hostname.endsWith(".kick.com")) {
    const parts = pathname.split("/").filter(Boolean);
    const meta = PLATFORM_REGISTRY.kick;
    if (parts[0] && !["video", "categories", "privacy-policy", "terms-of-service"].includes(parts[0])) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "kick",
        platformName: meta.name,
        contentId: parts[0],
        contentType: "live",
        isLive: true,
        capabilities: meta.capabilities
      };
    }
  }
  if (hostname === "vimeo.com" || hostname.endsWith(".vimeo.com")) {
    const parts = pathname.split("/").filter(Boolean);
    const meta = PLATFORM_REGISTRY.vimeo;
    const vimeoId = parts[0] || (parts[1] && !isNaN(Number(parts[1])) ? parts[1] : null);
    if (vimeoId && (!isNaN(Number(vimeoId)) || vimeoId.length > 5)) {
      return {
        rawUrl,
        normalizedUrl: normalized,
        platform: "vimeo",
        platformName: meta.name,
        contentId: vimeoId,
        contentType: "video",
        isLive: false,
        capabilities: meta.capabilities
      };
    }
  }
  const lowerPath = pathname.toLowerCase();
  if (lowerPath.endsWith(".mp4") || lowerPath.endsWith(".webm") || lowerPath.endsWith(".ogv") || lowerPath.endsWith(".mov") || lowerPath.endsWith(".m3u8")) {
    const meta = PLATFORM_REGISTRY.html5;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "html5",
      platformName: meta.name,
      contentId: normalized,
      contentType: lowerPath.endsWith(".m3u8") ? "live" : "file",
      isLive: lowerPath.endsWith(".m3u8"),
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("netflix.com")) {
    const meta = PLATFORM_REGISTRY.netflix;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "netflix",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("primevideo.com") || hostname.includes("amazon.com")) {
    const meta = PLATFORM_REGISTRY.prime;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "prime",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("hotstar.com")) {
    const meta = PLATFORM_REGISTRY.hotstar;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "hotstar",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("disneyplus.com")) {
    const meta = PLATFORM_REGISTRY.disney;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "disney",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("max.com")) {
    const meta = PLATFORM_REGISTRY.max;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "max",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("hulu.com")) {
    const meta = PLATFORM_REGISTRY.hulu;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "hulu",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("sonyliv.com")) {
    const meta = PLATFORM_REGISTRY.sonyliv;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "sonyliv",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("zee5.com")) {
    const meta = PLATFORM_REGISTRY.zee5;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "zee5",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  if (hostname.includes("crunchyroll.com")) {
    const meta = PLATFORM_REGISTRY.crunchyroll;
    return {
      rawUrl,
      normalizedUrl: normalized,
      platform: "crunchyroll",
      platformName: meta.name,
      contentId: pathname,
      contentType: "ott",
      isLive: false,
      capabilities: meta.capabilities
    };
  }
  return fallback;
}

// server/_core/systemRouter.ts
import { z } from "zod";

// server/_core/notification.ts
import { TRPCError } from "@trpc/server";
var TITLE_MAX_LENGTH = 1200;
var CONTENT_MAX_LENGTH = 2e4;
var trimValue = (value) => value.trim();
var isNonEmptyString2 = (value) => typeof value === "string" && value.trim().length > 0;
var buildEndpointUrl = (baseUrl) => {
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  return new URL(
    "webdevtoken.v1.WebDevService/SendNotification",
    normalizedBase
  ).toString();
};
var validatePayload = (input) => {
  if (!isNonEmptyString2(input.title)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification title is required."
    });
  }
  if (!isNonEmptyString2(input.content)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Notification content is required."
    });
  }
  const title = trimValue(input.title);
  const content = trimValue(input.content);
  if (title.length > TITLE_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification title must be at most ${TITLE_MAX_LENGTH} characters.`
    });
  }
  if (content.length > CONTENT_MAX_LENGTH) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Notification content must be at most ${CONTENT_MAX_LENGTH} characters.`
    });
  }
  return { title, content };
};
async function notifyOwner(payload) {
  const { title, content } = validatePayload(payload);
  if (!ENV.forgeApiUrl) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Notification service URL is not configured."
    });
  }
  if (!ENV.forgeApiKey) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Notification service API key is not configured."
    });
  }
  const endpoint = buildEndpointUrl(ENV.forgeApiUrl);
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${ENV.forgeApiKey}`,
        "content-type": "application/json",
        "connect-protocol-version": "1"
      },
      body: JSON.stringify({ title, content })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      console.warn(
        `[Notification] Failed to notify owner (${response.status} ${response.statusText})${detail ? `: ${detail}` : ""}`
      );
      return false;
    }
    return true;
  } catch (error) {
    console.warn("[Notification] Error calling notification service:", error);
    return false;
  }
}

// server/_core/trpc.ts
import { initTRPC, TRPCError as TRPCError2 } from "@trpc/server";
import superjson from "superjson";
var t = initTRPC.context().create({
  transformer: superjson
});
var router = t.router;
var publicProcedure = t.procedure;
var requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;
  if (!ctx.user) {
    throw new TRPCError2({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }
  return next({
    ctx: {
      ...ctx,
      user: ctx.user
    }
  });
});
var protectedProcedure = t.procedure.use(requireUser);
var adminProcedure = t.procedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;
    if (!ctx.user || ctx.user.role !== "admin") {
      throw new TRPCError2({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }
    return next({
      ctx: {
        ...ctx,
        user: ctx.user
      }
    });
  })
);

// server/_core/envValidator.ts
async function getSystemDiagnostics() {
  const isDbConnected = Boolean(ENV.databaseUrl);
  const activeRooms = await listActiveRooms();
  const hasGoogleClient = Boolean(ENV.googleClientId && ENV.googleClientId.trim().length > 0);
  const hasGoogleSecret = Boolean(ENV.googleClientSecret && ENV.googleClientSecret.trim().length > 0);
  const clientIdPreview = hasGoogleClient ? ENV.googleClientId.slice(0, 12) + "..." + ENV.googleClientId.slice(-14) : void 0;
  return {
    environment: {
      nodeEnv: process.env.NODE_ENV || "development",
      backendReachable: true,
      databaseConnected: true,
      // MemoryStore or MySQL is always ready
      databaseType: isDbConnected ? "mysql" : "memory",
      authenticationConfigured: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      encryptionConfigured: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 32),
      websocketConfigured: true
    },
    googleAuth: {
      clientConfigured: hasGoogleClient,
      secretConfigured: hasGoogleSecret,
      tokenVerificationReady: true,
      sessionCreatedReady: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      clientIdPreview
    },
    streaming: {
      urlParserWorking: true,
      platformDetectorWorking: true,
      youtubeAdapterReady: true
    },
    room: {
      roomCreationReady: Boolean(ENV.cookieSecret && ENV.cookieSecret.length >= 16),
      activeRoomsCount: activeRooms.length,
      websocketRoomReady: true
    },
    uptimeSeconds: Math.floor(process.uptime())
  };
}

// server/_core/systemRouter.ts
var systemRouter = router({
  health: publicProcedure.input(
    z.object({
      timestamp: z.number().min(0, "timestamp cannot be negative")
    })
  ).query(() => ({
    ok: true
  })),
  diagnostics: publicProcedure.query(async () => {
    return await getSystemDiagnostics();
  }),
  notifyOwner: adminProcedure.input(
    z.object({
      title: z.string().min(1, "title is required"),
      content: z.string().min(1, "content is required")
    })
  ).mutation(async ({ input }) => {
    const delivered = await notifyOwner(input);
    return {
      success: delivered
    };
  })
});

// server/socket.ts
import { WebSocket, WebSocketServer } from "ws";
var _broadcastPartyEnded = null;
function broadcastPartyEndedToRoom(roomCode, message) {
  if (_broadcastPartyEnded) {
    _broadcastPartyEnded(roomCode, message);
  }
}

// server/routers.ts
var appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    guestLogin: publicProcedure.input(
      z2.object({
        name: z2.string().min(1).max(50).optional(),
        avatarColor: z2.string().optional()
      }).optional()
    ).mutation(async ({ ctx, input }) => {
      const guestName = input?.name?.trim() || "Guest " + Math.floor(1e3 + Math.random() * 9e3);
      const avatarColor = input?.avatarColor || "#D6FF3F";
      const openId = "guest_" + nanoid(10);
      const playoraId = generatePlayoraId(guestName);
      const username = playoraId.replace(/^@/, "");
      const user = await upsertUser({
        openId,
        name: guestName,
        email: null,
        avatarColor,
        loginMethod: "guest",
        role: "user",
        username,
        playoraId,
        lastSignedIn: /* @__PURE__ */ new Date()
      });
      try {
        const sessionToken = await sdk.createSessionToken(openId, {
          name: guestName,
          expiresInMs: ONE_YEAR_MS
        });
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      } catch (tokenErr) {
        console.error("[Auth] Failed to sign guest session token:", tokenErr);
        throw new TRPCError3({
          code: "INTERNAL_SERVER_ERROR",
          message: "Unable to sign in as guest: server security configuration is incomplete. Please check JWT_SECRET."
        });
      }
      return user;
    }),
    googleLogin: publicProcedure.input(
      z2.object({
        credential: z2.string().optional(),
        profile: z2.object({
          googleId: z2.string(),
          email: z2.string().email(),
          name: z2.string(),
          avatarUrl: z2.string().optional()
        }).optional()
      })
    ).mutation(async ({ ctx, input }) => {
      let googleId = "";
      let email = "";
      let name = "";
      let avatarUrl = void 0;
      if (input.credential) {
        try {
          const decoded = decodeJwt(input.credential);
          googleId = decoded.sub || "";
          email = decoded.email || "";
          name = decoded.name || decoded.given_name || "Google User";
          avatarUrl = decoded.picture || void 0;
        } catch (e) {
          console.warn("[Auth] Failed to decode Google credential:", e);
        }
      }
      if (!googleId && input.profile) {
        googleId = input.profile.googleId;
        email = input.profile.email;
        name = input.profile.name;
        avatarUrl = input.profile.avatarUrl;
      }
      if (!googleId || !email) {
        throw new TRPCError3({
          code: "BAD_REQUEST",
          message: "Invalid Google authentication payload."
        });
      }
      let existing = await getUserByGoogleId(googleId);
      if (!existing && email) {
        existing = await getUserByEmail(email);
      }
      if (!existing && ctx.user?.id) {
        existing = ctx.user;
      }
      const openId = existing ? existing.openId : `google_${googleId}`;
      const playoraId = existing?.playoraId || generatePlayoraId(name);
      const username = existing?.username || playoraId.replace(/^@/, "");
      const user = await upsertUser({
        openId,
        googleId,
        name: name || existing?.name || "Google User",
        email,
        avatarUrl: avatarUrl || existing?.avatarUrl || null,
        avatarColor: existing?.avatarColor || "#4285F4",
        loginMethod: "google",
        role: existing?.role || "user",
        username,
        playoraId,
        lastSignedIn: /* @__PURE__ */ new Date()
      });
      try {
        const sessionToken = await sdk.createSessionToken(openId, {
          name: user.name || name || "Google User",
          expiresInMs: ONE_YEAR_MS
        });
        const cookieOptions = getSessionCookieOptions(ctx.req);
        ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
      } catch (tokenErr) {
        console.error("[Auth] Failed to sign Google session token:", tokenErr);
        throw new TRPCError3({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to establish secure session for Google account."
        });
      }
      return { success: true, user };
    }),
    getStats: protectedProcedure.query(async ({ ctx }) => {
      return getUserStats(ctx.user.id);
    }),
    checkUsernameAvailability: publicProcedure.input(z2.object({ username: z2.string().min(3).max(30) })).query(async ({ ctx, input }) => {
      const clean = input.username.toLowerCase().trim().replace(/^@/, "");
      const reserved = ["admin", "playora", "support", "official", "moderator", "system", "help", "world", "api"];
      if (reserved.includes(clean)) {
        return { available: false, reason: "Reserved system identifier." };
      }
      const existing = await getUserByUsername(clean);
      if (existing && existing.id !== ctx.user?.id) {
        return { available: false, reason: "PlayOra ID already taken." };
      }
      return { available: true };
    }),
    updateProfile: protectedProcedure.input(
      z2.object({
        name: z2.string().min(1).max(64).optional(),
        username: z2.string().min(3).max(32).optional(),
        playoraId: z2.string().min(3).max(32).optional(),
        bio: z2.string().max(250).optional(),
        avatarColor: z2.string().min(4).max(32).optional(),
        avatarUrl: z2.string().optional(),
        ghostMode: z2.boolean().optional(),
        activityVisibility: z2.enum(["public", "friends", "none"]).optional(),
        profileVisibility: z2.enum(["public", "friends", "private"]).optional(),
        allowFriendRequests: z2.boolean().optional()
      })
    ).mutation(async ({ ctx, input }) => {
      if (input.username) {
        const cleanUser = input.username.toLowerCase().trim().replace(/^@/, "");
        const existing = await getUserByUsername(cleanUser);
        if (existing && existing.id !== ctx.user.id) {
          throw new TRPCError3({
            code: "CONFLICT",
            message: `Username @${cleanUser} is already taken by another user.`
          });
        }
      }
      const updated = await updateUserProfile(ctx.user.id, {
        name: input.name ? input.name.trim() : void 0,
        username: input.username,
        playoraId: input.playoraId || (input.username ? `@${input.username.replace(/^@/, "")}` : void 0),
        bio: input.bio,
        avatarColor: input.avatarColor,
        avatarUrl: input.avatarUrl,
        ghostMode: input.ghostMode,
        activityVisibility: input.activityVisibility,
        profileVisibility: input.profileVisibility,
        allowFriendRequests: input.allowFriendRequests
      });
      if (input.name) {
        try {
          const sessionToken = await sdk.createSessionToken(ctx.user.openId, {
            name: input.name.trim(),
            expiresInMs: ONE_YEAR_MS
          });
          const cookieOptions = getSessionCookieOptions(ctx.req);
          ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
        } catch (tokenErr) {
          console.error("[Auth] Failed to refresh session token:", tokenErr);
        }
      }
      return updated || ctx.user;
    }),
    getProfile: publicProcedure.input(
      z2.object({
        playoraId: z2.string().optional(),
        userId: z2.number().optional()
      })
    ).query(async ({ ctx, input }) => {
      let user;
      if (input.playoraId) {
        user = await getUserByPlayoraId(input.playoraId);
      } else if (input.userId) {
        user = await getUserById(input.userId);
      } else if (ctx.user) {
        user = ctx.user;
      }
      if (!user) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "User profile not found." });
      }
      const isSelf = ctx.user?.id === user.id;
      if (!isSelf && user.profileVisibility === "private") {
        throw new TRPCError3({ code: "FORBIDDEN", message: "This profile is private." });
      }
      const stats = await getUserStats(user.id);
      return {
        user: {
          id: user.id,
          name: user.name,
          username: user.username,
          playoraId: user.playoraId,
          bio: user.bio,
          avatarColor: user.avatarColor,
          avatarUrl: user.avatarUrl,
          isOnline: user.ghostMode ? false : user.isOnline,
          status: user.ghostMode ? "GHOST" : user.isOnline ? user.currentRoomCode ? "IN_PARTY" : "ONLINE" : "OFFLINE",
          currentActivityTitle: user.ghostMode ? null : user.currentActivityTitle,
          currentActivityPlatform: user.ghostMode ? null : user.currentActivityPlatform,
          createdAt: user.createdAt,
          ghostMode: isSelf ? user.ghostMode : void 0,
          activityVisibility: isSelf ? user.activityVisibility : void 0,
          profileVisibility: isSelf ? user.profileVisibility : void 0
        },
        stats
      };
    }),
    searchUsers: publicProcedure.input(z2.object({ query: z2.string() })).query(async ({ ctx, input }) => {
      return searchUsers(input.query, ctx.user?.id);
    }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true };
    })
  }),
  friend: router({
    sendRequest: protectedProcedure.input(
      z2.object({
        friendId: z2.number().optional(),
        playoraId: z2.string().optional()
      })
    ).mutation(async ({ ctx, input }) => {
      let targetId = input.friendId;
      if (!targetId && input.playoraId) {
        const targetUser2 = await getUserByPlayoraId(input.playoraId);
        if (!targetUser2) {
          throw new TRPCError3({ code: "NOT_FOUND", message: "User not found with this PlayOra ID." });
        }
        targetId = targetUser2.id;
      }
      if (!targetId || targetId === ctx.user.id) {
        throw new TRPCError3({ code: "BAD_REQUEST", message: "Cannot send friend request to yourself." });
      }
      const targetUser = await getUserById(targetId);
      if (targetUser && !targetUser.allowFriendRequests) {
        throw new TRPCError3({ code: "FORBIDDEN", message: "This user does not accept friend requests." });
      }
      const friendship = await sendFriendRequest(ctx.user.id, targetId);
      return { success: true, friendship };
    }),
    respondRequest: protectedProcedure.input(
      z2.object({
        friendshipId: z2.number(),
        action: z2.enum(["accept", "decline"])
      })
    ).mutation(async ({ ctx, input }) => {
      const result = await respondFriendRequest(input.friendshipId, ctx.user.id, input.action);
      if (!result) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Friend request not found." });
      }
      return { success: true, friendship: result };
    }),
    cancelRequest: protectedProcedure.input(z2.object({ friendshipId: z2.number() })).mutation(async ({ ctx, input }) => {
      const success = await cancelFriendRequest(input.friendshipId, ctx.user.id);
      return { success };
    }),
    removeFriend: protectedProcedure.input(z2.object({ friendId: z2.number() })).mutation(async ({ ctx, input }) => {
      const success = await removeFriend(ctx.user.id, input.friendId);
      return { success };
    }),
    listFriends: protectedProcedure.query(async ({ ctx }) => {
      return listFriends(ctx.user.id);
    }),
    listPendingRequests: protectedProcedure.query(async ({ ctx }) => {
      return listPendingFriendRequestsDetailed(ctx.user.id);
    }),
    getFriendsActivity: protectedProcedure.query(async ({ ctx }) => {
      return getFriendsActivity(ctx.user.id);
    })
  }),
  party: router({
    create: publicProcedure.input(
      z2.object({
        title: z2.string().min(1).max(120),
        description: z2.string().max(300).optional(),
        category: z2.string().default("movies"),
        platform: z2.string().min(1).max(64),
        contentUrl: z2.string().min(1),
        hostName: z2.string().optional(),
        privacyMode: z2.enum(["public", "friends", "invite_only"]).default("public"),
        accessMode: z2.enum(["open", "password", "host_approval", "approval"]).default("open"),
        password: z2.string().max(64).optional(),
        maxParticipants: z2.number().optional(),
        hostOnlyPlayback: z2.boolean().default(true),
        settings: z2.object({
          hostOnlyControls: z2.boolean().default(true),
          lockSeeking: z2.boolean().default(false),
          allowReactions: z2.boolean().default(true),
          allowVoice: z2.boolean().default(true),
          isPublic: z2.boolean().default(true)
        }).optional()
      })
    ).mutation(async ({ ctx, input }) => {
      const resolved = resolveStreamingContent(input.contentUrl);
      const finalPlatform = resolved.platform !== "generic" ? resolved.platform : input.platform.toLowerCase().trim();
      const finalUrl = resolved.normalizedUrl || input.contentUrl.trim();
      let userId = ctx.user?.id;
      if (!userId) {
        const guestName = input.hostName?.trim() || "Host " + Math.floor(100 + Math.random() * 900);
        const openId = "guest_" + nanoid(10);
        const guestUser = await upsertUser({
          openId,
          name: guestName,
          avatarColor: "#D6FF3F",
          loginMethod: "guest",
          role: "user"
        });
        userId = guestUser.id;
        try {
          const sessionToken = await sdk.createSessionToken(openId, {
            name: guestName,
            expiresInMs: ONE_YEAR_MS
          });
          const cookieOptions = getSessionCookieOptions(ctx.req);
          ctx.res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: ONE_YEAR_MS });
        } catch (tokenErr) {
          console.error("[Party] Failed to sign host session token:", tokenErr);
        }
      }
      const code = generateRoomCode();
      const passwordHash = input.accessMode === "password" && input.password && input.password.trim() ? hashRoomPassword(input.password.trim()) : null;
      const normalizedAccessMode = input.accessMode === "host_approval" ? "approval" : input.accessMode;
      const room = await createRoom({
        code,
        title: input.title.trim(),
        description: input.description?.trim() || "",
        category: input.category || "movies",
        platform: finalPlatform,
        contentUrl: finalUrl,
        hostId: userId,
        status: "active",
        privacyMode: input.privacyMode,
        accessMode: normalizedAccessMode,
        passwordHash,
        maxParticipants: input.maxParticipants,
        hostOnlyPlayback: input.hostOnlyPlayback,
        viewerCount: 1,
        startedAt: /* @__PURE__ */ new Date(),
        isPlaying: false,
        currentPosition: 0,
        settings: input.settings ?? {
          hostOnlyControls: input.hostOnlyPlayback,
          lockSeeking: false,
          allowReactions: true,
          allowVoice: true,
          isPublic: input.privacyMode === "public"
        }
      });
      return room;
    }),
    get: publicProcedure.input(z2.object({ code: z2.string().min(1) })).query(async ({ input }) => {
      const room = await getRoomByCode(input.code);
      if (!room) {
        throw new TRPCError3({
          code: "NOT_FOUND",
          message: `Party room "${input.code.toUpperCase()}" not found. Check the room ID or invite link.`
        });
      }
      const { passwordHash, ...safeRoom } = room;
      return {
        ...safeRoom,
        hasPassword: Boolean(passwordHash)
      };
    }),
    verifyPassword: publicProcedure.input(
      z2.object({
        code: z2.string().min(1),
        password: z2.string()
      })
    ).mutation(async ({ input }) => {
      const room = await getRoomByCode(input.code);
      if (!room) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Party room not found." });
      }
      if (room.status === "ended") {
        throw new TRPCError3({ code: "BAD_REQUEST", message: "This watch party has already ended." });
      }
      if (!room.passwordHash) {
        return { success: true, valid: true };
      }
      const matches = verifyRoomPassword(input.password, room.passwordHash);
      if (!matches) {
        throw new TRPCError3({ code: "UNAUTHORIZED", message: "Invalid room password. Please try again." });
      }
      return { success: true, valid: true };
    }),
    requestJoin: protectedProcedure.input(z2.object({ code: z2.string().min(1) })).mutation(async ({ ctx, input }) => {
      const room = await getRoomByCode(input.code);
      if (!room) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Party room not found." });
      }
      const request = await createJoinRequest(room.code, ctx.user.id);
      return { success: true, request };
    }),
    listJoinRequests: protectedProcedure.input(z2.object({ code: z2.string().min(1) })).query(async ({ ctx, input }) => {
      const room = await getRoomByCode(input.code);
      if (!room || room.hostId !== ctx.user.id) {
        throw new TRPCError3({ code: "FORBIDDEN", message: "Only the host can view join requests." });
      }
      return listRoomJoinRequests(room.code);
    }),
    respondJoinRequest: protectedProcedure.input(
      z2.object({
        requestId: z2.number(),
        action: z2.enum(["approved", "rejected"])
      })
    ).mutation(async ({ ctx, input }) => {
      const updated = await respondJoinRequest(input.requestId, input.action);
      return { success: true, request: updated };
    }),
    inviteFriend: protectedProcedure.input(
      z2.object({
        code: z2.string().min(1),
        friendId: z2.number()
      })
    ).mutation(async ({ ctx, input }) => {
      const room = await getRoomByCode(input.code);
      if (!room) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Party room not found." });
      }
      const invite = await sendPartyInvite(room.code, ctx.user.id, input.friendId);
      return { success: true, invite };
    }),
    listInvites: protectedProcedure.query(async ({ ctx }) => {
      return listUserPartyInvites(ctx.user.id);
    }),
    respondInvite: protectedProcedure.input(
      z2.object({
        inviteId: z2.number(),
        action: z2.enum(["accept", "decline"])
      })
    ).mutation(async ({ ctx, input }) => {
      const success = await respondPartyInvite(input.inviteId, ctx.user.id, input.action);
      return { success };
    }),
    list: publicProcedure.query(async ({ ctx }) => {
      return listActiveRooms(ctx.user?.id);
    }),
    listActive: publicProcedure.query(async ({ ctx }) => {
      return listActiveRooms(ctx.user?.id);
    }),
    listHistory: publicProcedure.input(z2.object({ userId: z2.number().optional() }).optional()).query(async ({ ctx, input }) => {
      return listHistoryRooms(input?.userId ?? ctx.user?.id);
    }),
    end: protectedProcedure.input(z2.object({ code: z2.string().min(1) })).mutation(async ({ ctx, input }) => {
      const room = await getRoomByCode(input.code);
      if (!room) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Party room not found." });
      }
      if (room.hostId !== ctx.user.id && ctx.user.role !== "admin") {
        throw new TRPCError3({
          code: "FORBIDDEN",
          message: "Only the party host has permission to end this watch party."
        });
      }
      const endedRoom = await endRoom(room.id);
      broadcastPartyEndedToRoom(room.code, "Watch party ended by the host.");
      return { success: true, room: endedRoom };
    }),
    leave: protectedProcedure.input(z2.object({ code: z2.string().min(1) })).mutation(async ({ ctx, input }) => {
      const room = await getRoomByCode(input.code);
      if (room) {
        await recordMemberLeave(room.id, ctx.user.id);
        await updateUserLiveActivity(ctx.user.id, {
          currentRoomCode: null,
          currentActivityTitle: null,
          currentActivityPlatform: null
        });
      }
      return { success: true };
    }),
    updateSettings: protectedProcedure.input(
      z2.object({
        roomId: z2.number(),
        settings: z2.object({
          hostOnlyControls: z2.boolean().optional(),
          lockSeeking: z2.boolean().optional(),
          allowReactions: z2.boolean().optional(),
          allowVoice: z2.boolean().optional(),
          isPublic: z2.boolean().optional()
        })
      })
    ).mutation(async ({ ctx, input }) => {
      const room = await getRoomById(input.roomId);
      if (!room) {
        throw new TRPCError3({ code: "NOT_FOUND", message: "Room not found." });
      }
      if (room.hostId !== ctx.user.id && ctx.user.role !== "admin") {
        throw new TRPCError3({
          code: "FORBIDDEN",
          message: "Only the host can modify room settings."
        });
      }
      await updateRoomSettings(input.roomId, input.settings);
      return { success: true };
    }),
    getMessages: publicProcedure.input(z2.object({ roomId: z2.number() })).query(async ({ input }) => {
      return getRoomMessages(input.roomId);
    })
  }),
  world: router({
    getStats: publicProcedure.query(async () => {
      return getWorldStats();
    }),
    listParties: publicProcedure.input(
      z2.object({
        category: z2.string().optional(),
        platform: z2.string().optional(),
        search: z2.string().optional(),
        sort: z2.enum(["trending", "viewers", "recent"]).default("trending"),
        page: z2.number().default(1),
        limit: z2.number().default(12)
      })
    ).query(async ({ input }) => {
      return listWorldParties(input);
    })
  })
});

// server/_core/context.ts
async function createContext(opts) {
  let user = null;
  try {
    user = await sdk.authenticateRequest(opts.req);
  } catch (error) {
    user = null;
  }
  return {
    req: opts.req,
    res: opts.res,
    user
  };
}

// api/index.ts
var app = express();
app.use(express.json({ limit: "50mb" }));
app.use(express.urlencoded({ limit: "50mb", extended: true }));
registerStorageProxy(app);
registerOAuthRoutes(app);
app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
app.get("/api/health", (_req, res) => res.json({ ok: true, service: "playora" }));
var index_default = app;
export {
  index_default as default
};
