#!/usr/bin/env bash
# 影策 Studio 一键部署：本地构建前端、交叉编译后端，上传到服务器，注册 systemd 与 Nginx。
#
# 目标主机和域名由部署者提供，脚本不带任何默认服务器：
#   DEPLOY_HOST=root@1.2.3.4 DEPLOY_DOMAIN=example.com scripts/deploy-studio.sh
#   scripts/deploy-studio.sh --host root@1.2.3.4 --domain example.com
#   scripts/deploy-studio.sh --skip-web --skip-nginx   # 复用上一次导出的环境变量
#
# 首次部署导入本地数据前会先做一致性快照；数据库中已有管理员时默认关闭注册。

set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TMP_DIR="$REPO_ROOT/.local/tmp"
mkdir -p "$TMP_DIR"

# 主机与域名没有合理默认值：必须通过参数或环境变量传入，避免把某台服务器写进脚本。
HOST="${DEPLOY_HOST:-}"
DOMAIN="${DEPLOY_DOMAIN:-}"
PORT="${DEPLOY_PORT:-8090}"
NODE_BIN="${DEPLOY_NODE_BIN:-/www/server/nodejs/v24.22.3/bin/node}"
NODE_BIN_DIR="$(dirname "$NODE_BIN")"
ZIG="${DEPLOY_ZIG:-$(command -v zig || true)}"

SEED_DATA=""
SKIP_WEB=0
SKIP_BACKEND=0
SKIP_NGINX=0
CLOSE_REGISTRATION=0

log() { printf '\n\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m错误：%s\033[0m\n' "$*" >&2; exit 1; }

usage() {
    cat <<'EOF'
用法：scripts/deploy-studio.sh [选项]

  --host <user@host>     部署目标服务器的 SSH 地址（等价于 DEPLOY_HOST），必填
  --domain <域名>        站点域名，用于站点目录与 Nginx 校验（等价于 DEPLOY_DOMAIN），必填
  --seed-data <目录>     首次部署时导入本地数据目录（例如 .local/project-workbench-debug）；
                         远端已有数据库时自动跳过，不会覆盖线上数据。
  --skip-web             跳过前端构建与上传
  --skip-backend         跳过本地交叉编译与二进制上传（只重启服务）
  --skip-nginx           跳过 Nginx 站点片段安装与 reload
  --close-registration   把 .env 中的 CANVAS_REGISTRATION_ENABLED 改为 false 并重启
  -h, --help             显示帮助

至少需要目标服务器与域名，例如：
  DEPLOY_HOST=root@1.2.3.4 DEPLOY_DOMAIN=example.com scripts/deploy-studio.sh

可用环境变量：DEPLOY_HOST、DEPLOY_DOMAIN、DEPLOY_APP_DIR、DEPLOY_WEB_DIR、
DEPLOY_PORT、DEPLOY_NODE_BIN、DEPLOY_ZIG。目录默认按域名推导：
应用目录 /www/wwwroot/maoju-studio，站点目录 /www/wwwroot/<域名>。
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --host) HOST="${2:?--host 需要 SSH 地址，例如 root@1.2.3.4}"; shift 2 ;;
        --domain) DOMAIN="${2:?--domain 需要站点域名，例如 example.com}"; shift 2 ;;
        --seed-data) SEED_DATA="${2:?--seed-data 需要一个目录}"; shift 2 ;;
        --skip-web) SKIP_WEB=1; shift ;;
        --skip-backend) SKIP_BACKEND=1; shift ;;
        --skip-nginx) SKIP_NGINX=1; shift ;;
        --close-registration) CLOSE_REGISTRATION=1; shift ;;
        -h|--help) usage; exit 0 ;;
        *) die "未知参数：$1（--help 查看用法）" ;;
    esac
done

[[ -n "$HOST" ]] || die "缺少部署目标：用 --host root@<服务器IP> 或环境变量 DEPLOY_HOST 指定。"
[[ -n "$DOMAIN" ]] || die "缺少站点域名：用 --domain <域名> 或环境变量 DEPLOY_DOMAIN 指定。"
APP_DIR="${DEPLOY_APP_DIR:-/www/wwwroot/maoju-studio}"
WEB_DIR="${DEPLOY_WEB_DIR:-/www/wwwroot/$DOMAIN}"

remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "$@"; }
rsync_to() { rsync -az --delete "$@"; }

log "检查本地工具与服务器连通性"
for tool in bun rsync ssh sqlite3 file; do
    command -v "$tool" >/dev/null 2>&1 || die "缺少本地命令：$tool"
done
remote true || die "无法通过 SSH 连接 ${HOST}，请先配置免密登录"

log "准备服务器目录 $APP_DIR"
remote "mkdir -p '$APP_DIR/bin' '$APP_DIR/data' '$APP_DIR/logs' '$APP_DIR/tmp' '$APP_DIR/agent-runtime/pi' && chown -R www:www '$APP_DIR'"

# ---------- 前端 ----------
if [[ "$SKIP_WEB" == 0 ]]; then
    log "构建前端（web/）"
    ( cd "$REPO_ROOT/web" && bun install --frozen-lockfile && bun run build )

    log "上传前端静态产物到 $WEB_DIR"
    remote "test -d '$WEB_DIR'" || die "服务器上不存在站点目录 ${WEB_DIR}，请先在宝塔创建站点"
    rsync_to \
        --exclude '.well-known' --exclude '.user.ini' --exclude '.htaccess' \
        "$REPO_ROOT/web/dist/" "$HOST:$WEB_DIR/"
    # 宝塔会给 .user.ini 设置不可变属性，chown -R 会报 Operation not permitted 并中断部署。
    remote "find '$WEB_DIR' -mindepth 1 ! -name '.user.ini' -exec chown www:www {} +"
fi

# ---------- 后端 ----------
if [[ "$SKIP_BACKEND" == 0 ]]; then
    [[ -n "$ZIG" ]] || die "缺少 zig（brew install zig），无法交叉编译 linux/amd64；也可用 DEPLOY_ZIG 指定路径"
    command -v file >/dev/null 2>&1 || die "缺少 file 命令，无法校验二进制格式"

    log "本地交叉编译后端（linux/amd64，zig cc）"
    (
        cd "$REPO_ROOT/backend"
        GOCACHE="$REPO_ROOT/.local/cache/go-build" \
            GOMODCACHE="$REPO_ROOT/.local/cache/go-mod" \
            GOPROXY="https://goproxy.cn,direct" \
            ZIG_GLOBAL_CACHE_DIR="$REPO_ROOT/.local/cache/zig" \
            ZIG_LOCAL_CACHE_DIR="$REPO_ROOT/.local/cache/zig-local" \
            CGO_ENABLED=1 GOOS=linux GOARCH=amd64 \
            CC="$ZIG cc -target x86_64-linux-gnu" \
            go build -trimpath -ldflags "-s -w" \
            -o "$TMP_DIR/yingce-server-linux-amd64" ./cmd/server
    )
    file "$TMP_DIR/yingce-server-linux-amd64" | grep -q 'ELF 64-bit' \
        || die "产物不是 linux/amd64 ELF，请检查 zig 交叉编译配置"

    log "上传后端二进制"
    rsync -az "$TMP_DIR/yingce-server-linux-amd64" "$HOST:$APP_DIR/bin/server.new"
    remote "chown www:www '$APP_DIR/bin/server.new' && chmod 755 '$APP_DIR/bin/server.new' && mv '$APP_DIR/bin/server.new' '$APP_DIR/bin/server'"
    rm -f "$TMP_DIR/yingce-server-linux-amd64"

    log "同步 Agent 运行时"
    rsync_to --exclude 'node_modules' \
        "$REPO_ROOT/backend/agent-runtime/pi/" "$HOST:$APP_DIR/agent-runtime/pi/"

    if [[ -d "$REPO_ROOT/plugin-packages" ]] && remote "test ! -d '$APP_DIR/plugin-packages'"; then
        log "同步官方插件包"
        rsync -az "$REPO_ROOT/plugin-packages/" "$HOST:$APP_DIR/plugin-packages/"
    fi

    if remote "test ! -d '$APP_DIR/agent-runtime/pi/node_modules'"; then
        log "安装 Agent 运行时依赖（npm ci）"
        remote "cd '$APP_DIR/agent-runtime/pi' && '$NODE_BIN_DIR/npm' ci --omit=dev --registry=https://registry.npmmirror.com --no-audit --no-fund"
    fi
    remote "chown -R www:www '$APP_DIR/agent-runtime'"

    # 旧版脚本会在服务器上编译，遗留的源码与 Go 缓存会占满小磁盘，部署时一并清理。
    remote "rm -rf '$APP_DIR/src'"
fi

# ---------- 首次导入本地数据 ----------
if [[ -n "$SEED_DATA" ]]; then
    if remote "test -f '$APP_DIR/data/open_ai_canvas.db'"; then
        log "服务器已有数据库，跳过本地数据导入"
    else
        [[ -f "$SEED_DATA/open_ai_canvas.db" ]] || die "找不到 $SEED_DATA/open_ai_canvas.db"
        log "导入本地数据（数据库 + 素材）"
        SNAPSHOT_DIR="$REPO_ROOT/.local/tmp/deploy-data"
        mkdir -p "$SNAPSHOT_DIR"
        rm -f "$SNAPSHOT_DIR/open_ai_canvas.db"
        sqlite3 "$SEED_DATA/open_ai_canvas.db" ".backup '$SNAPSHOT_DIR/open_ai_canvas.db'"
        sqlite3 "$SNAPSHOT_DIR/open_ai_canvas.db" "pragma integrity_check;" | grep -qx ok \
            || die "本地数据库快照完整性检查失败"

        rsync -az \
            --exclude 'backups/' --exclude 'plugin-packages/' \
            --exclude '*.db-shm' --exclude '*.db-wal' \
            --exclude 'open_ai_canvas.db' \
            "$SEED_DATA/" "$HOST:$APP_DIR/data/"
        rsync -az "$SNAPSHOT_DIR/open_ai_canvas.db" "$HOST:$APP_DIR/data/open_ai_canvas.db"
        remote "chown -R www:www '$APP_DIR/data'"
    fi
fi

# ---------- 环境变量 ----------
if remote "test ! -f '$APP_DIR/.env'"; then
    log "生成初始 .env"
    cat > "$TMP_DIR/studio.env" <<EOF
CANVAS_BACKEND_ADDR=127.0.0.1:$PORT
CANVAS_BACKEND_DATA_DIR=$APP_DIR/data
CANVAS_WEB_INDEX_PATH=$WEB_DIR/index.html
CANVAS_PUBLIC_BASE_URL=https://$DOMAIN
CANVAS_CORS_ORIGINS=https://$DOMAIN
CANVAS_AUTO_MIGRATE=true
CANVAS_REGISTRATION_ENABLED=false
CANVAS_ALLOW_PRIVATE_UPSTREAMS=false
CANVAS_LOG_LEVEL=info
CANVAS_PI_RUNTIME_DIR=$APP_DIR/agent-runtime/pi
CANVAS_OFFICIAL_PLUGIN_DIR=$APP_DIR/plugin-packages
YINGCE_AGENT_TEMP_DIR=$APP_DIR/tmp
YINGCE_AGENT_MAX_SESSIONS=2
YINGCE_AGENT_SESSION_CAP=2
YINGCE_AGENT_NODE_MEMORY_MB=384
YINGCE_AGENT_MAX_QUEUE=32
YINGCE_AGENT_QUEUE_TIMEOUT_SECONDS=60
EOF
    rsync -az "$TMP_DIR/studio.env" "$HOST:$APP_DIR/.env"
    remote "chown www:www '$APP_DIR/.env' && chmod 600 '$APP_DIR/.env'"
fi

if [[ "$CLOSE_REGISTRATION" == 1 ]]; then
    log "关闭注册"
    remote "sed -i 's/^CANVAS_REGISTRATION_ENABLED=.*/CANVAS_REGISTRATION_ENABLED=false/' '$APP_DIR/.env'"
fi

# ---------- systemd ----------
log "安装 systemd 服务"
sed -e "s|__APP_DIR__|$APP_DIR|g" -e "s|__NODE_BIN_DIR__|$NODE_BIN_DIR|g" \
    "$REPO_ROOT/scripts/deploy/maoju-studio.service" > "$TMP_DIR/maoju-studio.service"
rsync -az "$TMP_DIR/maoju-studio.service" "$HOST:/etc/systemd/system/maoju-studio.service"
remote "systemctl daemon-reload && systemctl enable maoju-studio >/dev/null && systemctl restart maoju-studio"

# ---------- Nginx ----------
if [[ "$SKIP_NGINX" == 0 ]]; then
    log "安装 Nginx 站点片段"
    CONF_DIR="/www/server/panel/vhost/nginx/extension/$DOMAIN"
    sed -e "s|__PORT__|$PORT|g" "$REPO_ROOT/scripts/deploy/nginx-studio.conf" \
        > "$TMP_DIR/nginx-studio.conf"
    remote "mkdir -p '$CONF_DIR'"
    rsync -az "$TMP_DIR/nginx-studio.conf" "$HOST:$CONF_DIR/studio.conf"
    remote "nginx -t && nginx -s reload"
fi

# ---------- 健康检查 ----------
log "健康检查"
ok=0
for _ in $(seq 1 90); do
    if remote "curl -fsS 'http://127.0.0.1:$PORT/api/health/ready' >/dev/null 2>&1"; then ok=1; break; fi
    sleep 1
done
if [[ "$ok" != 1 ]]; then
    remote "systemctl --no-pager --full status maoju-studio | tail -30" || true
    remote "journalctl -u maoju-studio -n 60 --no-pager" || true
    die "后端未在 90 秒内就绪"
fi
remote "curl -fsS -o /dev/null -w '后端健康：HTTP %{http_code}\n' 'http://127.0.0.1:$PORT/api/health/live'"
# 用服务器本机的 443 + Host 头验证站点；从开发机直连域名可能被云厂商备案拦截，不能作为部署失败依据。
remote "curl -kfsS -o /dev/null -w '站点首页（本机 HTTPS）：HTTP %{http_code}\n' -H 'Host: $DOMAIN' https://127.0.0.1/" \
    || die "Nginx 站点不可用，请检查证书与站点配置"
if ! curl -fsS -o /dev/null --max-time 10 "https://$DOMAIN/"; then
    printf '\033[1;33m提示：从本机直连 https://%s 失败。若服务器在中国大陆，通常是域名未备案被云厂商拦截；\n' "$DOMAIN"
    printf '服务器本机验证已通过，请用已备案域名或完成备案后重试。\033[0m\n'
fi

log "部署完成"
cat <<EOF
站点：https://$DOMAIN
后端：${APP_DIR}（systemd: maoju-studio，监听 127.0.0.1:${PORT}）
前端：$WEB_DIR

首次导入本地数据后，沿用原账号登录；如忘记密码，可在服务器执行：
  sqlite3 $APP_DIR/data/open_ai_canvas.db "select username, role from users;"
需要临时开放注册时：
  sed -i 's/^CANVAS_REGISTRATION_ENABLED=.*/CANVAS_REGISTRATION_ENABLED=true/' $APP_DIR/.env
  systemctl restart maoju-studio
EOF
