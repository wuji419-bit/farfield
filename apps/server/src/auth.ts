import { randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isLoopbackHost } from "./network.js";

const DEFAULT_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
const DEFAULT_COOKIE_NAME = "farfield_session";
const DEFAULT_REMOTE_DEBUG_ENABLED = false;
const MAX_LOGIN_ATTEMPTS = 8;
const LOGIN_WINDOW_MS = 10 * 60 * 1000;
const LOGIN_BLOCK_MS = 15 * 60 * 1000;

const BooleanStringSchema = z
  .enum(["0", "1", "false", "true"])
  .transform((value) => value === "1" || value === "true");

const SessionTtlSchema = z.coerce
  .number()
  .int()
  .positive()
  .max(60 * 60 * 24 * 30);

const CookieNameSchema = z
  .string()
  .trim()
  .min(1)
  .regex(/^[A-Za-z0-9_.-]+$/);

const AuthEnvSchema = z
  .object({
    FARFIELD_AUTH_PIN: z.string().trim().optional(),
    FARFIELD_SESSION_TTL_SECONDS: SessionTtlSchema.default(DEFAULT_SESSION_TTL_SECONDS),
    FARFIELD_REMOTE_DEBUG_ENABLED: BooleanStringSchema.default(
      DEFAULT_REMOTE_DEBUG_ENABLED ? "1" : "0"
    ),
    FARFIELD_AUTH_COOKIE_NAME: CookieNameSchema.default(DEFAULT_COOKIE_NAME)
  })
  .strict();

export type AuthErrorCode = "AUTH_REQUIRED" | "AUTH_INVALID" | "AUTH_EXPIRED";

interface SessionRecord {
  sessionId: string;
  expiresAtMs: number;
}

interface LoginAttemptRecord {
  firstFailureAtMs: number;
  failureCount: number;
  blockedUntilMs: number;
}

export interface AuthConfig {
  requiresAuth: boolean;
  sessionTtlSeconds: number;
  remoteDebugEnabled: boolean;
  cookieName: string;
}

export interface AuthSessionState {
  authenticated: boolean;
  expiresAt: string | null;
  reason: "none" | "missing" | "invalid" | "expired";
}

export interface AuthRequirementResult {
  ok: boolean;
  code: AuthErrorCode | null;
  error: string | null;
  clearCookie: boolean;
  expiresAt: string | null;
}

export interface LoginResult {
  ok: boolean;
  code: AuthErrorCode | null;
  error: string | null;
  expiresAt: string | null;
  setCookie: string | null;
}

function readCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader) {
    return null;
  }

  const cookieParts = cookieHeader.split(";");
  for (const cookiePart of cookieParts) {
    const trimmed = cookiePart.trim();
    if (!trimmed) {
      continue;
    }
    const equalsIndex = trimmed.indexOf("=");
    if (equalsIndex <= 0) {
      continue;
    }
    const key = trimmed.slice(0, equalsIndex);
    if (key !== cookieName) {
      continue;
    }

    const rawValue = trimmed.slice(equalsIndex + 1);
    try {
      return decodeURIComponent(rawValue);
    } catch {
      return rawValue;
    }
  }

  return null;
}

function encodeCookieValue(value: string): string {
  return encodeURIComponent(value);
}

function formatSetCookie(cookieName: string, value: string, maxAgeSeconds: number): string {
  return `${cookieName}=${encodeCookieValue(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${String(maxAgeSeconds)}`;
}

function formatClearCookie(cookieName: string): string {
  return `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

function hashableBuffer(value: string): Buffer {
  return Buffer.from(value, "utf8");
}

function pinsMatch(expected: string, provided: string): boolean {
  const expectedBuffer = hashableBuffer(expected);
  const providedBuffer = hashableBuffer(provided);
  if (expectedBuffer.length !== providedBuffer.length) {
    return false;
  }
  return timingSafeEqual(expectedBuffer, providedBuffer);
}

function toIsoTime(timestampMs: number): string {
  return new Date(timestampMs).toISOString();
}

function nowMs(): number {
  return Date.now();
}

interface SessionLookupResult {
  status: AuthSessionState;
  record: SessionRecord | null;
}

export class AuthService {
  private readonly config: AuthConfig;
  private readonly pin: string | null;
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly loginAttempts = new Map<string, LoginAttemptRecord>();

  public constructor(host: string) {
    const parsed = AuthEnvSchema.parse({
      FARFIELD_AUTH_PIN: process.env["FARFIELD_AUTH_PIN"],
      FARFIELD_SESSION_TTL_SECONDS: process.env["FARFIELD_SESSION_TTL_SECONDS"],
      FARFIELD_REMOTE_DEBUG_ENABLED: process.env["FARFIELD_REMOTE_DEBUG_ENABLED"],
      FARFIELD_AUTH_COOKIE_NAME: process.env["FARFIELD_AUTH_COOKIE_NAME"]
    });

    const pin = parsed.FARFIELD_AUTH_PIN ?? null;
    const requiresAuth = pin !== null && pin.length > 0;

    if (!isLoopbackHost(host) && !requiresAuth) {
      throw new Error("FARFIELD_AUTH_PIN is required when HOST is not loopback");
    }

    this.config = {
      requiresAuth,
      sessionTtlSeconds: parsed.FARFIELD_SESSION_TTL_SECONDS,
      remoteDebugEnabled: parsed.FARFIELD_REMOTE_DEBUG_ENABLED,
      cookieName: parsed.FARFIELD_AUTH_COOKIE_NAME
    };
    this.pin = pin;
  }

  public getConfig(): AuthConfig {
    return this.config;
  }

  public getClearCookieHeader(): string {
    return formatClearCookie(this.config.cookieName);
  }

  public getSessionState(cookieHeader: string | undefined): AuthSessionState {
    if (!this.config.requiresAuth) {
      return {
        authenticated: true,
        expiresAt: null,
        reason: "none"
      };
    }

    const lookup = this.lookupSession(cookieHeader, nowMs());
    return lookup.status;
  }

  public requireSession(cookieHeader: string | undefined): AuthRequirementResult {
    if (!this.config.requiresAuth) {
      return {
        ok: true,
        code: null,
        error: null,
        clearCookie: false,
        expiresAt: null
      };
    }

    const lookup = this.lookupSession(cookieHeader, nowMs());
    if (lookup.status.authenticated) {
      return {
        ok: true,
        code: null,
        error: null,
        clearCookie: false,
        expiresAt: lookup.status.expiresAt
      };
    }

    if (lookup.status.reason === "expired") {
      return {
        ok: false,
        code: "AUTH_EXPIRED",
        error: "Session expired. Enter your PIN again.",
        clearCookie: true,
        expiresAt: null
      };
    }

    if (lookup.status.reason === "invalid") {
      return {
        ok: false,
        code: "AUTH_INVALID",
        error: "Session is invalid. Enter your PIN again.",
        clearCookie: true,
        expiresAt: null
      };
    }

    return {
      ok: false,
      code: "AUTH_REQUIRED",
      error: "Authentication is required.",
      clearCookie: false,
      expiresAt: null
    };
  }

  public login(pin: string, remoteAddress: string): LoginResult {
    if (!this.config.requiresAuth) {
      return {
        ok: true,
        code: null,
        error: null,
        expiresAt: null,
        setCookie: null
      };
    }

    const currentTime = nowMs();
    this.pruneExpired(currentTime);

    const remoteKey = remoteAddress.trim() || "unknown";
    const maybeAttempt = this.loginAttempts.get(remoteKey);
    if (maybeAttempt && maybeAttempt.blockedUntilMs > currentTime) {
      const waitSeconds = Math.ceil((maybeAttempt.blockedUntilMs - currentTime) / 1000);
      return {
        ok: false,
        code: "AUTH_INVALID",
        error: `Too many failed attempts. Try again in ${String(waitSeconds)} seconds.`,
        expiresAt: null,
        setCookie: null
      };
    }

    if (!this.pin || !pinsMatch(this.pin, pin)) {
      this.recordLoginFailure(remoteKey, currentTime);
      return {
        ok: false,
        code: "AUTH_INVALID",
        error: "PIN is incorrect.",
        expiresAt: null,
        setCookie: null
      };
    }

    this.loginAttempts.delete(remoteKey);

    const sessionId = randomUUID();
    const expiresAtMs = currentTime + this.config.sessionTtlSeconds * 1000;
    this.sessions.set(sessionId, {
      sessionId,
      expiresAtMs
    });

    return {
      ok: true,
      code: null,
      error: null,
      expiresAt: toIsoTime(expiresAtMs),
      setCookie: formatSetCookie(this.config.cookieName, sessionId, this.config.sessionTtlSeconds)
    };
  }

  public logout(cookieHeader: string | undefined): string {
    const sessionId = readCookieValue(cookieHeader, this.config.cookieName);
    if (sessionId) {
      this.sessions.delete(sessionId);
    }
    return this.getClearCookieHeader();
  }

  private pruneExpired(currentTime: number): void {
    for (const [sessionId, session] of this.sessions.entries()) {
      if (session.expiresAtMs <= currentTime) {
        this.sessions.delete(sessionId);
      }
    }

    for (const [address, attempt] of this.loginAttempts.entries()) {
      const staleWindow = attempt.blockedUntilMs <= currentTime && currentTime - attempt.firstFailureAtMs > LOGIN_WINDOW_MS;
      if (staleWindow) {
        this.loginAttempts.delete(address);
      }
    }
  }

  private lookupSession(cookieHeader: string | undefined, currentTime: number): SessionLookupResult {
    const sessionId = readCookieValue(cookieHeader, this.config.cookieName);
    if (!sessionId) {
      return {
        status: {
          authenticated: false,
          expiresAt: null,
          reason: "missing"
        },
        record: null
      };
    }

    const session = this.sessions.get(sessionId);
    if (!session) {
      return {
        status: {
          authenticated: false,
          expiresAt: null,
          reason: "invalid"
        },
        record: null
      };
    }

    if (session.expiresAtMs <= currentTime) {
      this.sessions.delete(sessionId);
      return {
        status: {
          authenticated: false,
          expiresAt: null,
          reason: "expired"
        },
        record: null
      };
    }

    const nextExpiresAtMs = currentTime + this.config.sessionTtlSeconds * 1000;
    const refreshedSession: SessionRecord = {
      sessionId: session.sessionId,
      expiresAtMs: nextExpiresAtMs
    };
    this.sessions.set(sessionId, refreshedSession);

    return {
      status: {
        authenticated: true,
        expiresAt: toIsoTime(nextExpiresAtMs),
        reason: "none"
      },
      record: refreshedSession
    };
  }

  private recordLoginFailure(remoteAddress: string, currentTime: number): void {
    const current = this.loginAttempts.get(remoteAddress);
    if (!current) {
      this.loginAttempts.set(remoteAddress, {
        firstFailureAtMs: currentTime,
        failureCount: 1,
        blockedUntilMs: 0
      });
      return;
    }

    const isOutsideWindow = currentTime - current.firstFailureAtMs > LOGIN_WINDOW_MS;
    const nextFailureCount = isOutsideWindow ? 1 : current.failureCount + 1;
    const nextFirstFailureAtMs = isOutsideWindow ? currentTime : current.firstFailureAtMs;
    const blockedUntilMs =
      nextFailureCount >= MAX_LOGIN_ATTEMPTS
        ? currentTime + LOGIN_BLOCK_MS
        : current.blockedUntilMs;

    this.loginAttempts.set(remoteAddress, {
      firstFailureAtMs: nextFirstFailureAtMs,
      failureCount: nextFailureCount,
      blockedUntilMs
    });
  }
}
