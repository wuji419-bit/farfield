import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AuthService } from "../src/auth.js";

const ENV_KEYS = [
  "FARFIELD_AUTH_PIN",
  "FARFIELD_SESSION_TTL_SECONDS",
  "FARFIELD_REMOTE_DEBUG_ENABLED",
  "FARFIELD_AUTH_COOKIE_NAME"
] as const;

function clearAuthEnv(): void {
  for (const key of ENV_KEYS) {
    delete process.env[key];
  }
}

function cookieHeaderFromSetCookie(setCookie: string, cookieName: string): string {
  const [firstSegment] = setCookie.split(";");
  const [name, rawValue] = firstSegment.split("=");
  if (name !== cookieName) {
    throw new Error("Unexpected cookie name");
  }
  return `${name}=${rawValue}`;
}

describe("AuthService", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
    clearAuthEnv();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  it("requires FARFIELD_AUTH_PIN for non-loopback host", () => {
    expect(() => new AuthService("0.0.0.0")).toThrowError(
      /FARFIELD_AUTH_PIN is required/
    );
  });

  it("allows loopback host without auth pin", () => {
    const service = new AuthService("127.0.0.1");
    expect(service.getConfig().requiresAuth).toBe(false);
    expect(service.requireSession(undefined).ok).toBe(true);
  });

  it("creates and validates a session on successful login", () => {
    process.env["FARFIELD_AUTH_PIN"] = "1234";
    const service = new AuthService("0.0.0.0");

    const login = service.login("1234", "100.64.0.5");
    expect(login.ok).toBe(true);
    expect(login.setCookie).toBeTruthy();

    const cookieName = service.getConfig().cookieName;
    const cookieHeader = cookieHeaderFromSetCookie(login.setCookie ?? "", cookieName);
    const requirement = service.requireSession(cookieHeader);
    expect(requirement.ok).toBe(true);
    expect(requirement.expiresAt).toBeTruthy();
  });

  it("returns AUTH_EXPIRED for expired session", () => {
    process.env["FARFIELD_AUTH_PIN"] = "1234";
    process.env["FARFIELD_SESSION_TTL_SECONDS"] = "1";
    const nowSpy = vi.spyOn(Date, "now");

    nowSpy.mockReturnValue(1_000);
    const service = new AuthService("0.0.0.0");
    const login = service.login("1234", "100.64.0.7");

    const cookieName = service.getConfig().cookieName;
    const cookieHeader = cookieHeaderFromSetCookie(login.setCookie ?? "", cookieName);

    nowSpy.mockReturnValue(3_000);
    const requirement = service.requireSession(cookieHeader);
    expect(requirement.ok).toBe(false);
    expect(requirement.code).toBe("AUTH_EXPIRED");
  });

  it("rate limits repeated invalid login attempts", () => {
    process.env["FARFIELD_AUTH_PIN"] = "1234";
    const service = new AuthService("0.0.0.0");

    for (let attemptIndex = 0; attemptIndex < 8; attemptIndex += 1) {
      service.login("9999", "100.64.0.8");
    }

    const blockedAttempt = service.login("9999", "100.64.0.8");
    expect(blockedAttempt.ok).toBe(false);
    expect(blockedAttempt.error).toMatch(/Too many failed attempts/);
  });

  it("invalidates session on logout", () => {
    process.env["FARFIELD_AUTH_PIN"] = "1234";
    const service = new AuthService("0.0.0.0");
    const login = service.login("1234", "100.64.0.9");

    const cookieName = service.getConfig().cookieName;
    const cookieHeader = cookieHeaderFromSetCookie(login.setCookie ?? "", cookieName);
    const beforeLogout = service.requireSession(cookieHeader);
    expect(beforeLogout.ok).toBe(true);

    service.logout(cookieHeader);
    const afterLogout = service.requireSession(cookieHeader);
    expect(afterLogout.ok).toBe(false);
    expect(afterLogout.code).toBe("AUTH_INVALID");
  });
});
