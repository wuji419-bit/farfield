import { describe, expect, it } from "vitest";
import { getAppServerSpawnSpec } from "../src/app-server-transport.js";

describe("getAppServerSpawnSpec", () => {
  it("uses the shell for Windows command shims", () => {
    const spec = getAppServerSpawnSpec("C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin\\codex.cmd", "win32");

    expect(spec).toEqual({
      command: "C:\\Users\\tester\\AppData\\Local\\OpenAI\\Codex\\bin\\codex.cmd",
      args: ["app-server"],
      shell: true
    });
  });

  it("spawns native binaries directly", () => {
    const spec = getAppServerSpawnSpec("/Applications/Codex.app/Contents/Resources/codex", "darwin");

    expect(spec).toEqual({
      command: "/Applications/Codex.app/Contents/Resources/codex",
      args: ["app-server"],
      shell: false
    });
  });
});
