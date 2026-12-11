# 上游同步

MaoJu Studio 是[影策](https://github.com/ddcat-ai/open-ai-canvas)（`upstream`）的 fork，沿用其 MIT 许可与大部分实现。本文只规定怎么把上游改动合进来；产品使用与部署见 [README.md](README.md)。

## 分支

| 分支     | 用途                                                  |
| -------- | ----------------------------------------------------- |
| `master` | 默认分支、发布线：只从 `dev` 快进合并，不直接改       |
| `dev`    | 日常开发与上游同步的落地分支                          |
| `main`   | 上游镜像位：只做 `upstream/main` 的快进，不在上面开发 |
| `sync/*` | 单次同步的临时分支，合完即删                          |

三个长期分支都只做快进合并，所以不会出现互相 merge 的交叉提交；要看真实历史去 `dev`。`master` 与 `dev` 平时同指一个提交，只有发版到合并之间的窗口存在差异。

## 原则

1. 只 merge，不 rebase、不 squash 上游历史，`git log` 要能对上上游提交。
2. 本地提交保持小而聚焦，一次只改一个关注点；品牌改动不掺进功能改动，反之亦然。
3. 上游的接口、数据结构、部署配置变化直接跟，不为旧字段加兼容层（与 [AGENTS.md](AGENTS.md) 一致）。
4. 安全修复可以 `git cherry-pick -x <sha>` 单点摘取，其余一律整分支合并。

## 节奏

- 每月一次常规同步；上游发安全公告、或我们要发版前，额外同步一次。
- 上游正在大重构时（单次同步动到上百个文件）等它落定再合，不把半成品并进来。

## 流程

```bash
git fetch upstream --prune
git switch main && git merge --ff-only upstream/main && git push origin main
git config rerere.enabled true
git config rerere.autoupdate true
git switch -c sync/upstream-$(date +%Y%m) dev
git merge main
# 解决冲突，见下节
bun scripts/verify-before-push.mjs
git switch dev && git merge --ff-only sync/upstream-$(date +%Y%m) && git branch -d sync/upstream-$(date +%Y%m)
```

首次建立 `master`：`git switch -c master dev && git push -u origin master`，然后在 GitHub 仓库设置里把默认分支改成 `master`。

## 冲突处理

品牌文件是我们有意分叉的，冲突时取本地，合完再扫一遍上游有没有夹带新文案：

- `README.md`、`LICENSE`、`NOTICE`
- `web/index.html`、`web/public/logo.png` 等站点图标
- `web/src/stores/use-appearance-store.ts`
- `backend/internal/app/appearance.go`、`appearance_canvas.go`、`handler/site_index.go`
- `web/scripts/inspiration-credits.txt`、`web/inspiration-content.lock.json`、`web/bootstrap/inspiration-content-v1.zip`

功能代码冲突按上游语义合并，再把品牌常量补回去：品牌只存在于上面这几个文件，补回成本很低。`docs/`、`backend/builtin`、`plugin-packages`、`CHANGELOG.md` 保持上游原文，没有本地改动，基本不会冲突。`web/src/lib/plugins/builtin/` 里的作者署名属于上游原文，不要改。

## 内容包

灵感内容包是自有版本：剔除了没有再分发许可的 haohaoxue，并按 `seedance`、`youmind` 两个来源重新打包。上游若升级 `inspiration-content.lock.json` 或替换 bootstrap ZIP，不要直接照搬，按下面重做一次：

```bash
cd web
WORK=../.local/tmp/inspiration-repack/material
# 沿用现有内容包（推荐，离线、结果可复现），再按需删来源、改 manifest
bun scripts/inspiration-content.mjs prepare --offline --out "$WORK"
# 需要从上游重新抓取时，两个来源各跑一次，产物仍写到同一个工作目录
bun scripts/import-inspirations.mjs --out "$WORK" --only seedance
bun scripts/import-inspirations.mjs --out "$WORK" --only youmind
bun scripts/inspiration-content.mjs pack --input "$WORK" \
  --out ../.local/tmp/inspiration-repack/out/inspiration-content-v1.zip \
  --write-lock inspiration-content.lock.json \
  --version <YYYY.MM.DD> --repository maojuxyz/studio
cp ../.local/tmp/inspiration-repack/out/inspiration-content-v1.zip bootstrap/
```

`pack` 会在输出目录旁边多写一个 `.sha256`，别把它带进仓库；锁文件的 `baseline` 字段是内容血缘说明，重打包后手动保留。

## 合并后检查

- `git log --oneline dev..upstream/main` 为空，且 `git log --oneline upstream/main..dev` 只剩我们的提交。
- `bun scripts/verify-before-push.mjs` 通过。
- 品牌回归：`rg "影策|yingce-inspirations" web/src/pages web/src/components web/index.html README.md backend/internal/app | rg -v "_test"` 没有输出（插件作者署名除外）。
- `cd web && bun scripts/inspiration-content.mjs prepare --offline --package /tmp/inspiration-content-v1.zip` 通过，说明锁文件与 bootstrap ZIP 一致。
- 浏览器过一遍首页、灵感大厅、对话、后台设置四个入口的文案与图标。

## 发布

```bash
git switch master && git merge --ff-only dev && git push origin master
git tag -a v<VERSION> -m "MaoJu Studio v<VERSION>" && git push origin v<VERSION>
```

构建与部署都取 `master` 的提交，并打同名 tag；`main` 不参与发布。
