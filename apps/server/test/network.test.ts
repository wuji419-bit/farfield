import { IncomingMessage } from "node:http";
import net from "node:net";
import { describe, expect, it } from "vitest";
import {
  getRequestNetworkInfo,
  isLoopbackAddress,
  isLoopbackHost
} from "../src/network.js";

function createRequestWithAddress(address: string | null): IncomingMessage {
  const socket = new net.Socket();
  Object.defineProperty(socket, "remoteAddress", {
    value: address
  });
  return new IncomingMessage(socket);
}

describe("network helpers", () => {
  it("detects loopback hosts", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
  });

  it("detects loopback addresses", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("127.12.4.9")).toBe(true);
    expect(isLoopbackAddress("::1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("100.64.0.2")).toBe(false);
  });

  it("classifies request origin", () => {
    const localReq = createRequestWithAddress("::ffff:127.0.0.1");
    const local = getRequestNetworkInfo(localReq);
    expect(local.isRemote).toBe(false);

    const remoteReq = createRequestWithAddress("100.74.0.9");
    const remote = getRequestNetworkInfo(remoteReq);
    expect(remote.isRemote).toBe(true);
  });
});
