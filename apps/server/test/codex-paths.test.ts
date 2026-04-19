import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  resolveCodexExecutablePath,
  resolveWindowsNativeCodexExecutablePath
} from "../src/codex-paths.js";

describe("resolveCodexExecutablePath", () => {
  it("prefers the shared macOS app bundle path", () => {
    const result = resolveCodexExecutablePath({
      platform: "darwin",
      env: {},
      pathExists: (candidate) => candidate === "/Applications/Codex.app/Contents/Resources/codex"
    });

    expect(result).toBe("/Applications/Codex.app/Contents/Resources/codex");
  });

  it("falls back to a user Applications install on macOS", () => {
    const homeDirectory = "/Users/tester";
    const userBundlePath = path.join(
      homeDirectory,
      "Applications",
      "Codex.app",
      "Contents",
      "Resources",
      "bin",
      "codex"
    );

    const result = resolveCodexExecutablePath({
      platform: "darwin",
      env: { HOME: homeDirectory },
      pathExists: (candidate) => candidate === userBundlePath
    });

    expect(result).toBe(userBundlePath);
  });

  it("resolves a Windows npm shim to the native vendor binary", () => {
    const shimPath = "C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin\\codex.cmd";
    const nativeBinaryPath = path.join(
      "C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin",
      "node_modules",
      "@openai",
      "codex",
      "node_modules",
      "@openai/codex-win32-x64",
      "vendor",
      "x86_64-pc-windows-msvc",
      "codex",
      "codex.exe"
    );

    const result = resolveCodexExecutablePath({
      platform: "win32",
      arch: "x64",
      env: { CODEX_CLI_PATH: shimPath },
      pathExists: (candidate) => candidate === nativeBinaryPath
    });

    expect(result).toBe(nativeBinaryPath);
  });

  it("falls back to codex.cmd on Windows when no install path is detected", () => {
    const result = resolveCodexExecutablePath({
      platform: "win32",
      arch: "x64",
      env: {},
      pathExists: () => false
    });

    expect(result).toBe("codex.cmd");
  });
});

describe("resolveWindowsNativeCodexExecutablePath", () => {
  it("returns null for unsupported architectures", () => {
    const result = resolveWindowsNativeCodexExecutablePath(
      "C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin\\codex.cmd",
      "ia32",
      () => true
    );

    expect(result).toBeNull();
  });
});
