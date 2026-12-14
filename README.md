<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/logo-white.png">
    <img src="assets/brand/logo.png" width="120" alt="MaoJu Studio logo">
  </picture>
</p>

<h1 align="center">MaoJu Studio</h1>

<p align="center">不抽卡 · 全程智能 · 本地部署 · 互动剧</p>

<p align="center">
  <a href="https://maoju.xyz">官网</a> ·
  <a href="https://github.com/maojuxyz/studio">GitHub</a> ·
  <a href="docs/content/docs/overview/features.mdx">功能</a> ·
  <a href="#快速开始">本地启动</a> ·
  <a href="#部署">部署</a> ·
  <a href="SECURITY.md">安全策略</a>
</p>

MaoJu Studio（猫剧）是一个可本地部署的 AI 互动剧创作工作台。上传一本小说，流水线会完成改编、拆集、建角色、出分镜，再逐段生成视频并合成成片；需要自由发挥时，可以在无限画布上用节点组织图片、视频、文本和世界引擎场景，也可以让 Agent 直接在画布上动手。模型渠道、技能、插件、素材和计费都由部署方自行管理。

> **关于本项目**：MaoJu Studio 基于开源项目 [Open AI Canvas](https://github.com/ddcat-ai/open-ai-canvas)（MIT）二次开发，由 MaoJu 独立维护，与上游团队没有从属关系。上游版权声明与第三方许可原样保留，详见 [NOTICE](NOTICE) 和 [LICENSE](LICENSE)。

> 项目仍在快速开发，数据结构和外部接口可能调整。默认适合个人、本地或可信环境部署；未经安全配置，不要直接作为公网多人服务使用。

## 产品能力

### 短剧制作流水线

上传小说或粘贴正文，按集拆分剧本，提取角色、道具和场景，生成结构化分镜，再按剧情段逐段生成视频。第 2 段起自动以上一段最后一帧作为首帧，镜头之间保持连贯。每一步都可以人工接管：改写台词、锁定角色形象、单段重新生成。

### 无限画布与画布 Agent

节点、连线、框选、小地图、撤销重做、导入第三方画布和只读分享都已就绪。图片、视频、文本、音频和世界引擎节点可以互相引用，适合做角色设定、场景概念和镜头实验。Agent 结合素材、技能和画布上下文直接在画布上生成和修改，生成操作仍需经过审批和额度检查。

### 图片与视频工作台

按出品目标选模板（如商品白底图、广告英雄出场），上传参考素材，描述画面，确认参数后生成。进行中的任务和历史结果都在右侧。

### 技能、插件与素材

技能库把分镜方法、角色设计、广告导演思路等沉淀成可复用的技能，在对话里用 `@技能` 调用，也可以从 GitHub 安装社区技能。插件中心以插件形式接入模型协议，覆盖主流文本、图片、视频、音频供应商，另有支付协议和应用插件。素材库统一归档文本、图片、视频、音频和 3D 模型，删除前检查引用。

### 管理后台与任务系统

后台提供运行总览、用户与登录日志、模型渠道、系统公告、提示词模板、存储资源、积分运营、兑换码和支付充值。任务系统支持异步队列、进度与日志、取消和重试，登录后跨设备同步。

### 世界引擎（内测中）

在 3D 世界里搭场景、排机位、做动画：天气、布景、建筑、花木和角色直接摆进场景，在地面标记 A、B 点后，用一句话让 Agent 生成移动关键帧。镜头可在时间轴上编排推拉摇移、环绕、跟拍和希区柯克变焦，场景可导出白模和深度画面作为视频生成的参考。

### 更多能力

- **时间线剪辑**：片段编排、拆分、修剪、字幕转写和服务端成片导出，支持插件化编辑面板。
- **存储**：媒体可存放在后端数据目录、阿里云 OSS 或腾讯云 COS。
- **明暗主题**：工作台支持明暗主题切换，站点名称、Logo 和皮肤可在后台配置。
- **灵感大厅**：沿用现有安装或升级流程获得配套内容包，管理员也可以单独更新图库。[灵感内容更新](docs/content/docs/overview/inspiration-content.mdx)

完整功能以[功能清单](docs/content/docs/overview/features.mdx)为准。

## 仓库结构

| 目录 | 技术栈 | 责任 |
| --- | --- | --- |
| `web/` | Vite、React 19、TypeScript | 工作区 UI、画布交互、本地缓存和 API 调用 |
| `backend/` | Go、Gin、GORM、SQLite/PostgreSQL | 登录、权限、业务 API、任务队列、资源和模型中转 |
| `yingce-agent/` | Node.js | Agent 运行时；目录名为历史命名，随上游保留 |
| `docs/` | Markdown/MDX | 面向用户和开发者的专题文档 |
| `scripts/` | Shell、Bun | 本地启动、部署和推送前验证 |

`docker-compose.dev.yml` 是源码热更新开发编排，`docker-compose.local.yml` 用于本地构建运行。生产部署使用宿主机二进制 + systemd + Nginx，见[部署](#部署)。

## 快速开始

### 环境要求

- [Bun](https://bun.sh/)：前端依赖与构建
- [Go 1.25+](https://go.dev/)：后端
- Docker Compose：仅在使用容器开发时需要

### 宿主机启动

```bash
git clone https://github.com/maojuxyz/studio.git
cd studio

# 使用 Git 忽略的目录保存本地开发数据和缓存
mkdir -p .local/project-workbench-debug .local/cache/go-build .local/cache/go-mod

# 终端一：后端
cd backend
CGO_ENABLED=1 \
CANVAS_BACKEND_ADDR=127.0.0.1:8080 \
CANVAS_BACKEND_DATA_DIR=../.local/project-workbench-debug \
GOCACHE=../.local/cache/go-build \
GOMODCACHE=../.local/cache/go-mod \
go run ./cmd/server

# 终端二：前端
cd ../web
bun install --frozen-lockfile
bun run dev
```

打开 <http://localhost:3000>。首次使用时注册管理员账号，并在设置中配置模型渠道。前端默认将 `/api` 代理到 `http://127.0.0.1:8080`；如需修改代理目标，可设置 `VITE_API_PROXY_TARGET`。

> macOS 上必须设置 `CGO_ENABLED=1`。缺少它时 SQLite 驱动会编译成空实现，后端进程启动即退出。

也可以直接用一键脚本（在仓库根目录执行，端口被占用时脚本会先退出，不会关闭已有进程）。

macOS / Linux：

```bash
scripts/start-local.sh
```

Windows PowerShell：

```powershell
.\scripts\start-local.ps1
```

`scripts/start-local.sh` 支持 `--skip-web`（只重启后端）、`--skip-backend`（只起前端）和 `Ctrl+C` 同时停止前后端；细节见[本地开发文档](docs/content/docs/backend/local-development.mdx)。

### Docker 开发与本地构建

源码热更新：

```bash
LOCAL_UID=$(id -u) LOCAL_GID=$(id -g) \
  docker compose -f docker-compose.dev.yml up --build
```

本地构建并运行 release 镜像：

```bash
docker compose -f docker-compose.local.yml up -d --build
```

热更新开发默认前端端口为 `3000`、后端端口为 `8080`；端口冲突时可通过 `CANVAS_WEB_HOST_PORT` 和 `CANVAS_BACKEND_HOST_PORT` 覆盖。本地构建编排只暴露 web 的 `3000`，后端留在容器网络内。

更多本地开发说明（包括时间线字幕转写）见[本地开发文档](docs/content/docs/backend/local-development.mdx)。

## 部署

生产环境使用 `scripts/deploy-studio.sh`：在本机构建前端、交叉编译后端，上传到服务器，并注册 systemd 服务与 Nginx 站点片段。

```bash
# 目标服务器和域名必填，脚本不含任何默认服务器；也可以用 --host / --domain 传
export DEPLOY_HOST=root@1.2.3.4
export DEPLOY_DOMAIN=example.com

# 日常发布：构建前端 + 交叉编译后端 + 重启服务，不碰 Nginx 站点片段
scripts/deploy-studio.sh --skip-nginx

# 首次部署：额外导入本地数据目录（远端已有数据库时自动跳过）
scripts/deploy-studio.sh --seed-data .local/project-workbench-debug

# 只重启后端 / 只更新前端
scripts/deploy-studio.sh --skip-web --skip-nginx
scripts/deploy-studio.sh --skip-backend
```

脚本需要本机具备 `bun`、`zig`、`rsync`、`ssh`、`sqlite3` 和 `file`，服务器需要 Linux amd64、可免密登录的 SSH、Nginx 站点目录和 Node.js。`DEPLOY_HOST` 和 `DEPLOY_DOMAIN` 必填（缺失时脚本直接退出并提示），其余通过 `DEPLOY_PORT`、`DEPLOY_APP_DIR`、`DEPLOY_WEB_DIR`、`DEPLOY_NODE_BIN`、`DEPLOY_ZIG` 覆盖；默认目录按域名推导：应用 `/www/wwwroot/maoju-studio`、站点 `/www/wwwroot/<域名>`。

- 后端二进制在本机交叉编译，服务器只接收产物；不要直接在服务器上编译（Go 构建缓存可能写满磁盘）。
- `--seed-data` 导入前会先做 SQLite 一致性快照并校验完整性；服务器已有数据库时跳过导入，不会覆盖线上数据。
- 首次生成的 `.env` 默认关闭注册。需要临时开放时手动改 `CANVAS_REGISTRATION_ENABLED` 并重启；已有环境可用 `--close-registration` 关闭。
- Nginx 片段默认安装到宝塔面板的站点扩展目录，非宝塔环境需要调整 `scripts/deploy/nginx-studio.conf` 和安装路径。
- 上线后在后台完成 CORS、站点名称、Logo 和模型渠道配置，再开放用户注册。

## 架构概览

```text
浏览器（web/）
  ├─ React 工作区、画布、任务中心和素材库
  ├─ Zustand / localForage 本地状态与降级缓存
  └─ 登录态 API、资源请求和 SSE
          │
          ▼
后端（backend/）
  ├─ Gin handler -> service -> repository/model
  ├─ SQLite（本地）或 PostgreSQL + Redis（部署）
  ├─ 异步任务 worker、权限、资源存储和模型中转
  └─ provider / outbound -> 外部模型渠道
```

前端业务 API 统一经 `web/src/services/api/request.ts` 调用。生产环境由 Nginx 托管前端并代理后端，公网只需暴露 web 入口；SSE 仅在明确的流式路径关闭代理缓冲。

## 安全边界

- 首次管理员注册应在受控网络完成，公网部署保持 `CANVAS_REGISTRATION_ENABLED=false`。
- 设置准确的 `CANVAS_CORS_ORIGINS`，不要在公网使用 `*`；使用 HTTPS 并正确转发代理头。
- 后端默认拒绝本机、私网和链路本地模型地址。开发时只通过 `CANVAS_ALLOWED_PRIVATE_UPSTREAM_HOSTS` 精确放行可信主机，不要使用全量放行开关。
- 用户 API Key 不应出现在 URL、日志、错误上报或服务端长期明文存储中；只在可信部署和 HTTPS 链路中使用真实密钥。
- 后端 `8080` 应留在内网或 Compose 网络内，不要直接暴露到公网；限制 `.env`、数据库、上传目录、备份和 `.settings-key` 的权限。
- 媒体资源可使用后端数据目录、阿里云 OSS 或腾讯云 COS；删除素材前会检查业务引用。

安全问题请按 [`SECURITY.md`](SECURITY.md) 报告，不要在公开 Issue 中粘贴密钥、Cookie、数据库或生产日志。

## 文档与验证

### 文档导航

- [功能清单](docs/content/docs/overview/features.mdx)
- [本地开发](docs/content/docs/backend/local-development.mdx)
- [代码功能地图](docs/content/docs/backend/code-map.mdx)
- [数据库结构](docs/content/docs/backend/backend-database.mdx)
- [HTTP API 合同](docs/content/docs/backend/http-api.mdx)
- [插件系统](docs/content/docs/plugins/plugin-system.mdx)
- [画布操作与同步](docs/content/docs/backend/canvas-operations-sync.mdx) · [姿态库](docs/content/docs/canvas/pose-library.mdx)
- [更新日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [待测试清单](docs/content/docs/progress/pending-test.mdx)

### 验证命令

按改动范围运行最小验证：

```bash
# 前端
cd web && bun run lint && bun run build

# 后端
cd backend && go test ./...
```

当前仓库只保留 Markdown/MDX 文档源码，不包含文档站构建配置。

## 许可证与致谢

本项目采用 [MIT](LICENSE) 协议。

- 上游版权：Open AI Canvas，Copyright (c) 2026 ddcat and Open AI Canvas contributors。
- 本仓库的增量修改：Copyright (c) 2026 MaoJu。
- 世界引擎组件版权归上海造梦星辰数字科技有限公司所有，同样以 MIT 授权，条款保留在 [NOTICE](NOTICE)。
- 第三方组件、字体、图标和素材按各自附带的许可证使用，声明保留在 `NOTICE`、各目录下的 `LICENSE` 文件及对应包目录中。
- MIT 不授予商标权。上游名称与标识归其权利人所有；本项目的品牌、Logo 和站点文案由本项目维护。

感谢 [Open AI Canvas](https://github.com/ddcat-ai/open-ai-canvas) 及其[贡献者](https://github.com/ddcat-ai/open-ai-canvas#贡献者与团队)提供的基础实现和持续维护。灵感大厅内容包来自上游发布仓库，按其许可使用。
