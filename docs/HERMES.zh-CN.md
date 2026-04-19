# Hermes 接入说明

Farfield 可以作为 Codex desktop 和 Hermes 这类外部 agent 之间的本机兼容层。推荐结构是：

1. Farfield 自己负责连接 Codex 的 IPC 和 app-server。
2. Hermes 只通过本机 HTTP 访问 Farfield，默认地址是 `127.0.0.1:4311`。
3. 不要求修改 Hermes 内核；Hermes 只需要能访问这个仓库目录并调用本机接口。

感谢 Drew Cotten 和 Farfield 贡献者以 MIT 协议开源这个项目。

## 快速开始

先安装依赖：

```bash
pnpm install
```

启动后端桥接：

```bash
pnpm --filter @farfield/server dev
```

现在这个命令会先构建 `@farfield/protocol` 和 `@farfield/api`，所以只跑 server 也可以直接给本地 agent 使用。

后端地址：

- `http://127.0.0.1:4311`

## Hermes 需要知道什么

Hermes 只需要拿到这个仓库目录，并且有一种方式去调用本机 Farfield HTTP API。最简单的方式就是通过终端或者一个很薄的 CLI 包装层来调接口。

重要环境变量：

- `CODEX_CLI_PATH`：可选，显式指定 Codex 可执行文件路径
- `CODEX_IPC_SOCKET`：可选，显式指定 Codex IPC socket
- `HOST`：可选，监听地址，默认 `127.0.0.1`
- `PORT`：可选，监听端口，默认 `4311`

## 给 Agent 用的主要接口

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

## 平台注意事项

### Windows

- Farfield 会优先检查 `%LOCALAPPDATA%\\OpenAI\\Codex\\bin` 下面的安装位置。
- 如果识别到的是 `codex.cmd` 这类 Windows shim，Farfield 会尽量解析到打包出来的原生二进制。
- 如果你的 Codex 装在别的地方，直接设置 `CODEX_CLI_PATH`。

### macOS

- Farfield 会检查 `/Applications/Codex.app/Contents/Resources/codex`。
- 也会检查 `~/Applications/Codex.app/Contents/Resources/codex` 以及 `Resources/bin/codex` 这个变体。
- 如果你的安装路径不同，直接设置 `CODEX_CLI_PATH`。

## 推荐的 Hermes 方式

让 Hermes 保持简单：

1. 从这个仓库启动 Farfield。
2. Hermes 通过 HTTP 调上面的接口。
3. Codex 相关的进程和 IPC 细节都交给 Farfield 管。
