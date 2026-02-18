import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";

class MockEventSource {
  public onmessage: ((event: MessageEvent<string>) => void) | null = null;
  public onerror: ((event: Event) => void) | null = null;

  public constructor(_url: string) {}

  public close(): void {}
}

vi.stubGlobal("EventSource", MockEventSource);

interface MockSession {
  authenticated: boolean;
  requiresAuth: boolean;
  remoteRequest: boolean;
  debugAvailable: boolean;
  expiresAt: string | null;
}

interface MockState {
  session: MockSession;
  failThreadsWithAuthExpired: boolean;
  threads: Array<{
    id: string;
    preview: string;
    createdAt: number;
    updatedAt: number;
    modelProvider?: string;
    path?: string;
    cwd?: string;
    cliVersion?: string;
    source?: string;
    gitInfo?: null;
  }>;
}

function createFetchMock(state: MockState) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.includes("/api/auth/session")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          authenticated: state.session.authenticated,
          expiresAt: state.session.expiresAt,
          requiresAuth: state.session.requiresAuth,
          remoteRequest: state.session.remoteRequest,
          debugAvailable: state.session.debugAvailable,
          fullControlAvailable: true
        })
      } as Response;
    }

    if (url.includes("/api/auth/login")) {
      if (method !== "POST") {
        throw new Error("Unexpected method");
      }
      state.session.authenticated = true;
      state.session.expiresAt = "2030-01-01T00:00:00.000Z";
      return {
        ok: true,
        json: async () => ({
          ok: true,
          expiresAt: state.session.expiresAt
        })
      } as Response;
    }

    if (url.includes("/api/auth/logout")) {
      state.session.authenticated = false;
      state.session.expiresAt = null;
      return {
        ok: true,
        json: async () => ({
          ok: true
        })
      } as Response;
    }

    if (url.includes("/api/remote/status")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          tailscaleInstalled: true,
          tailscaleIps: ["100.64.0.2"],
          host: "0.0.0.0",
          port: 4311
        })
      } as Response;
    }

    if (url.includes("/api/health")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          state: {
            appReady: true,
            ipcConnected: true,
            ipcInitialized: true,
            lastError: null,
            historyCount: 0,
            threadOwnerCount: 0,
            host: "0.0.0.0",
            port: 4311,
            requiresAuth: state.session.requiresAuth
          }
        })
      } as Response;
    }

    if (url.includes("/api/threads") && !url.includes("/live-state")) {
      if (state.failThreadsWithAuthExpired) {
        return {
          ok: false,
          json: async () => ({
            ok: false,
            error: "Session expired",
            code: "AUTH_EXPIRED"
          })
        } as Response;
      }

      return {
        ok: true,
        json: async () => ({
          ok: true,
          data: state.threads,
          nextCursor: null,
          pages: 0,
          truncated: false
        })
      } as Response;
    }

    if (url.includes("/api/collaboration-modes")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          data: [
            {
              name: "Plan",
              mode: "plan",
              model: null,
              reasoning_effort: "medium",
              developer_instructions: "x"
            }
          ]
        })
      } as Response;
    }

    if (url.includes("/api/models")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          data: [
            {
              id: "gpt-5.3-codex",
              model: "gpt-5.3-codex",
              upgrade: null,
              displayName: "GPT-5.3 Codex",
              description: "Model",
              supportedReasoningEfforts: [
                {
                  reasoningEffort: "medium",
                  description: "Balanced"
                }
              ],
              defaultReasoningEffort: "medium",
              inputModalities: ["text"],
              supportsPersonality: true,
              isDefault: true,
              hidden: false
            }
          ],
          nextCursor: null
        })
      } as Response;
    }

    if (url.includes("/api/debug/trace/status")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          active: null,
          recent: []
        })
      } as Response;
    }

    if (url.includes("/api/debug/history")) {
      return {
        ok: true,
        json: async () => ({
          ok: true,
          history: []
        })
      } as Response;
    }

    return {
      ok: true,
      json: async () => ({
        ok: true,
        threadId: "t",
        ownerClientId: null,
        conversationState: null,
        events: []
      })
    } as Response;
  });
}

describe("App", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    const storage = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
      clear: vi.fn()
    };
    vi.stubGlobal("localStorage", storage);

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn()
      }))
    });

    Object.defineProperty(window, "scrollTo", {
      writable: true,
      value: vi.fn()
    });

    class MockResizeObserver {
      public observe(): void {}

      public disconnect(): void {}

      public unobserve(): void {}
    }

    vi.stubGlobal("ResizeObserver", MockResizeObserver);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows lock screen when unauthenticated", async () => {
    const state: MockState = {
      session: {
        authenticated: false,
        requiresAuth: true,
        remoteRequest: true,
        debugAvailable: false,
        expiresAt: null
      },
      failThreadsWithAuthExpired: false,
      threads: []
    };
    vi.stubGlobal("fetch", createFetchMock(state));

    render(<App />);
    expect(await screen.findByText("Farfield is locked")).toBeTruthy();
    expect(screen.getByPlaceholderText("Enter PIN")).toBeTruthy();
  });

  it("unlocks after successful PIN login", async () => {
    const state: MockState = {
      session: {
        authenticated: false,
        requiresAuth: true,
        remoteRequest: true,
        debugAvailable: false,
        expiresAt: null
      },
      failThreadsWithAuthExpired: false,
      threads: []
    };
    vi.stubGlobal("fetch", createFetchMock(state));

    render(<App />);
    const pinInput = await screen.findByPlaceholderText("Enter PIN");
    fireEvent.change(pinInput, { target: { value: "1234" } });
    fireEvent.click(screen.getByText("Unlock"));

    expect(await screen.findByText("No thread selected")).toBeTruthy();
  });

  it("does not request debug endpoints when debug is unavailable", async () => {
    const state: MockState = {
      session: {
        authenticated: true,
        requiresAuth: true,
        remoteRequest: true,
        debugAvailable: false,
        expiresAt: "2030-01-01T00:00:00.000Z"
      },
      failThreadsWithAuthExpired: false,
      threads: []
    };
    const fetchMock = createFetchMock(state);
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);
    expect(await screen.findByText("No thread selected")).toBeTruthy();

    const traceCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("/api/debug/trace/status")
    );
    const historyCalls = fetchMock.mock.calls.filter((call) =>
      String(call[0]).includes("/api/debug/history")
    );
    expect(traceCalls.length).toBe(0);
    expect(historyCalls.length).toBe(0);
  });

  it("returns to lock screen when auth expires", async () => {
    const state: MockState = {
      session: {
        authenticated: true,
        requiresAuth: true,
        remoteRequest: true,
        debugAvailable: false,
        expiresAt: "2030-01-01T00:00:00.000Z"
      },
      failThreadsWithAuthExpired: true,
      threads: []
    };
    vi.stubGlobal("fetch", createFetchMock(state));

    render(<App />);
    expect(await screen.findByText("Farfield is locked")).toBeTruthy();
  });

  it("replaces stale selected thread id with first available thread", async () => {
    const state: MockState = {
      session: {
        authenticated: true,
        requiresAuth: true,
        remoteRequest: true,
        debugAvailable: false,
        expiresAt: "2030-01-01T00:00:00.000Z"
      },
      failThreadsWithAuthExpired: false,
      threads: [
        {
          id: "thread-valid",
          preview: "valid thread",
          createdAt: 1,
          updatedAt: 2
        }
      ]
    };
    vi.stubGlobal("fetch", createFetchMock(state));
    window.history.replaceState(null, "", "/threads/thread-stale");

    render(<App />);

    await waitFor(() => {
      expect(window.location.pathname).toBe("/threads/thread-valid");
    });
  });
});
