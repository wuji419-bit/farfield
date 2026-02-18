import { describe, expect, it, vi } from "vitest";
import { AppServerClient } from "../src/app-server-client.js";
import type { AppServerTransport } from "../src/app-server-transport.js";

const ResumeThreadResponseFixture = {
  thread: {
    id: "thread-1",
    preview: "preview",
    createdAt: 1,
    updatedAt: 1
  },
  model: "gpt-5.3-codex",
  cwd: "/tmp/project",
  approvalPolicy: "on-request",
  sandbox: {
    type: "dangerFullAccess"
  },
  reasoningEffort: "high"
};

describe("AppServerClient.sendUserMessage", () => {
  it("sends the expected request payload", async () => {
    const transport: AppServerTransport = {
      request: vi
        .fn()
        .mockResolvedValueOnce(ResumeThreadResponseFixture)
        .mockResolvedValueOnce({}),
      close: vi.fn().mockResolvedValue(undefined)
    };

    const client = new AppServerClient(transport);
    await client.sendUserMessage("thread-1", "hello");

    expect(transport.request).toHaveBeenNthCalledWith(1, "thread/resume", {
      threadId: "thread-1"
    });
    expect(transport.request).toHaveBeenCalledWith("sendUserTurn", {
      conversationId: "thread-1",
      cwd: "/tmp/project",
      approvalPolicy: "on-request",
      sandboxPolicy: {
        type: "danger-full-access"
      },
      model: "gpt-5.3-codex",
      summary: "auto",
      effort: "high",
      items: [
        {
          type: "text",
          data: {
            text: "hello"
          }
        }
      ]
    });
  });

  it("fails fast when sendUserTurn response schema drifts", async () => {
    const transport: AppServerTransport = {
      request: vi
        .fn()
        .mockResolvedValueOnce(ResumeThreadResponseFixture)
        .mockResolvedValueOnce({ ok: true }),
      close: vi.fn().mockResolvedValue(undefined)
    };

    const client = new AppServerClient(transport);
    await expect(client.sendUserMessage("thread-1", "hello")).rejects.toThrow(
      /AppServerSendUserTurnResponse/
    );
  });

  it("fails fast when resume response schema drifts", async () => {
    const transport: AppServerTransport = {
      request: vi
        .fn()
        .mockResolvedValueOnce({})
        .mockResolvedValueOnce({}),
      close: vi.fn().mockResolvedValue(undefined)
    };

    const client = new AppServerClient(transport);
    await expect(client.sendUserMessage("thread-1", "hello")).rejects.toThrow(
      /AppServerResumeThreadResponse/
    );
    expect(transport.request).toHaveBeenCalledTimes(1);
  });

  it("fails fast when resume does not include sandbox", async () => {
    const transport: AppServerTransport = {
      request: vi
        .fn()
        .mockResolvedValueOnce({
          ...ResumeThreadResponseFixture,
          sandbox: undefined
        })
        .mockResolvedValueOnce({}),
      close: vi.fn().mockResolvedValue(undefined)
    };

    const client = new AppServerClient(transport);
    await expect(client.sendUserMessage("thread-1", "hello")).rejects.toThrow(
      /thread\/resume did not return required field: sandbox/
    );
    expect(transport.request).toHaveBeenCalledTimes(1);
  });
});
