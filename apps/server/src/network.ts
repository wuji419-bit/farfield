import { type IncomingMessage } from "node:http";
import net from "node:net";

const IPV4_MAPPED_IPV6_PREFIX = "::ffff:";

function stripZoneIndex(address: string): string {
  const percentIndex = address.indexOf("%");
  if (percentIndex === -1) {
    return address;
  }
  return address.slice(0, percentIndex);
}

function normalizeAddress(address: string): string {
  const trimmed = address.trim();
  if (!trimmed) {
    return "";
  }
  return stripZoneIndex(trimmed).toLowerCase();
}

function normalizeHost(host: string): string {
  const trimmed = host.trim().toLowerCase();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function isLoopbackIpv4(address: string): boolean {
  if (net.isIP(address) !== 4) {
    return false;
  }
  return address.startsWith("127.");
}

function isLoopbackIpv6(address: string): boolean {
  if (net.isIP(address) !== 6) {
    return false;
  }
  return address === "::1";
}

function unwrapIpv4MappedIpv6(address: string): string {
  if (!address.startsWith(IPV4_MAPPED_IPV6_PREFIX)) {
    return address;
  }
  const candidate = address.slice(IPV4_MAPPED_IPV6_PREFIX.length);
  return net.isIP(candidate) === 4 ? candidate : address;
}

export function isLoopbackAddress(address: string): boolean {
  const normalized = normalizeAddress(address);
  if (!normalized) {
    return false;
  }

  if (isLoopbackIpv4(normalized) || isLoopbackIpv6(normalized)) {
    return true;
  }

  const unwrapped = unwrapIpv4MappedIpv6(normalized);
  if (unwrapped !== normalized) {
    return isLoopbackIpv4(unwrapped);
  }

  return false;
}

export function isLoopbackHost(host: string): boolean {
  const normalized = normalizeHost(host);
  if (!normalized) {
    return false;
  }

  if (normalized === "localhost") {
    return true;
  }

  return isLoopbackAddress(normalized);
}

export interface RequestNetworkInfo {
  remoteAddress: string | null;
  isRemote: boolean;
}

export function getRequestNetworkInfo(req: IncomingMessage): RequestNetworkInfo {
  const address = req.socket.remoteAddress ?? null;
  if (!address) {
    return {
      remoteAddress: null,
      isRemote: true
    };
  }

  return {
    remoteAddress: address,
    isRemote: !isLoopbackAddress(address)
  };
}
