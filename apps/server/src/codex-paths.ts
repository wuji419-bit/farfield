import fs from "node:fs";
import path from "node:path";

interface ResolveCodexExecutablePathOptions {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  arch?: NodeJS.Architecture;
  pathExists?: (candidate: string) => boolean;
}

const WINDOWS_PACKAGE_BY_ARCH = {
  x64: "@openai/codex-win32-x64",
  arm64: "@openai/codex-win32-arm64"
} as const;

const WINDOWS_TARGET_BY_ARCH = {
  x64: "x86_64-pc-windows-msvc",
  arm64: "aarch64-pc-windows-msvc"
} as const;

function normalizeOptionalString(value: string | undefined): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function firstExistingPath(
  candidates: Array<string | null | undefined>,
  pathExists: (candidate: string) => boolean
): string | null {
  for (const candidate of candidates) {
    if (candidate && pathExists(candidate)) {
      return candidate;
    }
  }

  return null;
}

function normalizeWindowsShimCandidate(
  executablePath: string,
  pathExists: (candidate: string) => boolean
): string {
  const lowerCasePath = executablePath.toLowerCase();
  if (lowerCasePath.endsWith(".cmd") || lowerCasePath.endsWith(".bat")) {
    return executablePath;
  }

  if (path.extname(executablePath).length > 0) {
    return executablePath;
  }

  const shimPath = `${executablePath}.cmd`;
  if (pathExists(shimPath)) {
    return shimPath;
  }

  if (!executablePath.includes("\\") && !executablePath.includes("/") && lowerCasePath === "codex") {
    return "codex.cmd";
  }

  return executablePath;
}

export function resolveWindowsNativeCodexExecutablePath(
  executablePath: string,
  arch: NodeJS.Architecture = process.arch,
  pathExists: (candidate: string) => boolean = fs.existsSync
): string | null {
  const normalizedPath = normalizeWindowsShimCandidate(executablePath, pathExists);
  const packageName = WINDOWS_PACKAGE_BY_ARCH[arch as keyof typeof WINDOWS_PACKAGE_BY_ARCH];
  const targetTriple = WINDOWS_TARGET_BY_ARCH[arch as keyof typeof WINDOWS_TARGET_BY_ARCH];

  if (!packageName || !targetTriple) {
    return null;
  }

  const nativeBinaryPath = path.join(
    path.dirname(normalizedPath),
    "node_modules",
    "@openai",
    "codex",
    "node_modules",
    packageName,
    "vendor",
    targetTriple,
    "codex",
    "codex.exe"
  );

  return pathExists(nativeBinaryPath) ? nativeBinaryPath : null;
}

function normalizeWindowsExecutablePath(
  executablePath: string,
  arch: NodeJS.Architecture,
  pathExists: (candidate: string) => boolean
): string {
  return (
    resolveWindowsNativeCodexExecutablePath(executablePath, arch, pathExists) ??
    normalizeWindowsShimCandidate(executablePath, pathExists)
  );
}

export function resolveCodexExecutablePath(
  options: ResolveCodexExecutablePathOptions = {}
): string {
  const env = options.env ?? process.env;
  const platform = options.platform ?? process.platform;
  const arch = options.arch ?? process.arch;
  const pathExists = options.pathExists ?? fs.existsSync;
  const configuredPath = normalizeOptionalString(env["CODEX_CLI_PATH"]);

  if (configuredPath) {
    if (platform === "win32") {
      return normalizeWindowsExecutablePath(configuredPath, arch, pathExists);
    }
    return configuredPath;
  }

  if (platform === "darwin") {
    const homeDirectory = normalizeOptionalString(env["HOME"]) ?? normalizeOptionalString(env["USERPROFILE"]);
    return (
      firstExistingPath(
        [
          "/Applications/Codex.app/Contents/Resources/codex",
          "/Applications/Codex.app/Contents/Resources/bin/codex",
          homeDirectory
            ? path.join(homeDirectory, "Applications", "Codex.app", "Contents", "Resources", "codex")
            : null,
          homeDirectory
            ? path.join(homeDirectory, "Applications", "Codex.app", "Contents", "Resources", "bin", "codex")
            : null
        ],
        pathExists
      ) ?? "codex"
    );
  }

  if (platform === "win32") {
    const localAppData = normalizeOptionalString(env["LOCALAPPDATA"]);
    const userProfile = normalizeOptionalString(env["USERPROFILE"]);
    const candidatePath =
      firstExistingPath(
        [
          localAppData ? path.join(localAppData, "OpenAI", "Codex", "bin", "codex.cmd") : null,
          localAppData ? path.join(localAppData, "OpenAI", "Codex", "bin", "codex") : null,
          userProfile ? path.join(userProfile, ".local", "bin", "codex.cmd") : null,
          userProfile ? path.join(userProfile, ".local", "bin", "codex") : null
        ],
        pathExists
      ) ?? "codex.cmd";

    return normalizeWindowsExecutablePath(candidatePath, arch, pathExists);
  }

  return "codex";
}
