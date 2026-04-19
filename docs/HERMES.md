# Hermes Integration

Farfield can act as the local compatibility layer between Codex desktop and external agents such as Hermes. The intended shape is:

1. Farfield owns the Codex IPC + app-server connection.
2. Hermes talks to Farfield over local HTTP on `127.0.0.1:4311`.
3. Hermes stays unmodified and only needs a way to call Farfield from the checked-out repo.

Thanks to Drew Cotten and the Farfield contributors for open-sourcing the project under the MIT license.

## Quick Start

Install dependencies once:

```bash
pnpm install
```

Start the backend bridge:

```bash
pnpm --filter @farfield/server dev
```

The server script now builds `@farfield/protocol` and `@farfield/api` first, so the single-package command is enough for local agent automation.

Backend URL:

- `http://127.0.0.1:4311`

## What Hermes Needs

Hermes only needs access to this repository directory and one way to call the local Farfield HTTP API. A simple terminal-based bridge is enough.

Important environment variables:

- `CODEX_CLI_PATH`: optional explicit path to the Codex executable
- `CODEX_IPC_SOCKET`: optional explicit Codex IPC socket path
- `HOST`: optional bind host, defaults to `127.0.0.1`
- `PORT`: optional bind port, defaults to `4311`

## API Surface for Agent Control

Useful endpoints for external agents:

- `GET /api/health`
- `GET /api/threads`
- `GET /api/threads/:id`
- `GET /api/threads/:id/live-state`
- `GET /api/threads/:id/stream-events`
- `GET /api/models`
- `GET /api/collaboration-modes`
- `POST /api/threads`
- `POST /api/threads/:id/messages`
- `POST /api/threads/:id/collaboration-mode`
- `POST /api/threads/:id/user-input`
- `POST /api/threads/:id/interrupt`

## Platform Notes

### Windows

- Farfield prefers the installed Codex package under `%LOCALAPPDATA%\\OpenAI\\Codex\\bin`.
- If the detected executable is a Windows command shim such as `codex.cmd`, Farfield resolves the packaged native binary when possible.
- If your Codex install lives somewhere else, set `CODEX_CLI_PATH`.

### macOS

- Farfield checks `/Applications/Codex.app/Contents/Resources/codex`.
- It also checks `~/Applications/Codex.app/Contents/Resources/codex` and the `Resources/bin/codex` variant.
- If your install is elsewhere, set `CODEX_CLI_PATH`.

## Suggested Hermes Pattern

Keep Hermes thin:

1. Start Farfield from this repo.
2. Call the HTTP endpoints above from Hermes.
3. Let Farfield keep ownership of Codex-specific process and IPC logic.
