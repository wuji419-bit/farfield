import { describe, expect, it } from "vitest";
import {
  AuthErrorBodySchema,
  AuthSessionResponseSchema,
  LoginBodySchema,
  parseBody,
  ReplayBodySchema,
  RemoteStatusResponseSchema,
  SendMessageBodySchema,
  SetModeBodySchema,
  SubmitUserInputBodySchema
} from "../src/http-schemas.js";

describe("server request schemas", () => {
  it("accepts valid send message body", () => {
    const parsed = parseBody(SendMessageBodySchema, {
      text: "hello",
      isSteering: false
    });

    expect(parsed.text).toBe("hello");
  });

  it("rejects unknown fields", () => {
    expect(() =>
      parseBody(SendMessageBodySchema, {
        text: "hello",
        extra: true
      })
    ).toThrowError(/Unrecognized key/);
  });

  it("validates set mode body", () => {
    const parsed = parseBody(SetModeBodySchema, {
      collaborationMode: {
        mode: "plan",
        settings: {
          model: "gpt-5.3-codex",
          reasoning_effort: "high",
          developer_instructions: "x"
        }
      }
    });

    expect(parsed.collaborationMode.mode).toBe("plan");
  });

  it("rejects invalid request id type", () => {
    expect(() =>
      parseBody(SubmitUserInputBodySchema, {
        requestId: "bad",
        response: {}
      })
    ).toThrowError(/Expected number/);
  });

  it("validates replay body", () => {
    const parsed = parseBody(ReplayBodySchema, {
      entryId: "abc",
      waitForResponse: true
    });

    expect(parsed.waitForResponse).toBe(true);
  });

  it("validates login body", () => {
    const parsed = parseBody(LoginBodySchema, {
      pin: "1234"
    });

    expect(parsed.pin).toBe("1234");
  });

  it("validates auth session response", () => {
    const parsed = parseBody(AuthSessionResponseSchema, {
      ok: true,
      authenticated: false,
      expiresAt: null,
      requiresAuth: true,
      remoteRequest: true,
      debugAvailable: false,
      fullControlAvailable: true
    });

    expect(parsed.requiresAuth).toBe(true);
  });

  it("validates remote status response", () => {
    const parsed = parseBody(RemoteStatusResponseSchema, {
      ok: true,
      tailscaleInstalled: true,
      tailscaleIps: ["100.64.0.2"],
      host: "0.0.0.0",
      port: 4311
    });

    expect(parsed.port).toBe(4311);
  });

  it("validates auth error shape", () => {
    const parsed = parseBody(AuthErrorBodySchema, {
      ok: false,
      error: "Authentication is required.",
      code: "AUTH_REQUIRED"
    });

    expect(parsed.code).toBe("AUTH_REQUIRED");
  });
});
