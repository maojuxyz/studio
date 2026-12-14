#!/usr/bin/env bash
# 影策本地开发一键启动（macOS / Linux），与 scripts/start-local.ps1 对应：
# 固定前端 3000、后端 8080，使用 .local/project-workbench-debug 作为开发数据目录，
# 把 Go 构建缓存放在仓库内的 .local/cache，避免污染全局缓存。
# 端口被占用时直接退出，不会关闭已有进程。
set -Eeuo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$REPO_ROOT/backend"
WEB_DIR="$REPO_ROOT/web"
# 默认使用仓库内 Git 忽略的开发数据目录；需要用独立副本并行验证时可用 LOCAL_DATA_DIR 覆盖。
DATA_DIR="${LOCAL_DATA_DIR:-$REPO_ROOT/.local/project-workbench-debug}"
GO_BUILD_CACHE="$REPO_ROOT/.local/cache/go-build"
GO_MODULE_CACHE="$REPO_ROOT/.local/cache/go-mod"
# 默认端口与服务固定，和 Windows 脚本一致；需要并行开第二套时可用环境变量覆盖。
BACKEND_PORT="${LOCAL_BACKEND_PORT:-8080}"
WEB_PORT="${LOCAL_WEB_PORT:-3000}"

RUN_BACKEND=1
RUN_WEB=1

usage() {
    cat <<'EOF'
用法：scripts/start-local.sh [选项]

  --skip-web       只启动后端（8080）
  --skip-backend   只启动前端（3000），复用已在运行的后端
  -h, --help       显示帮助

默认同时启动前后端，访问 http://localhost:3000；按 Ctrl+C 同时停止两个服务。
EOF
}

while [[ $# -gt 0 ]]; do
    case "$1" in
        --skip-web) RUN_WEB=0; shift ;;
        --skip-backend) RUN_BACKEND=0; shift ;;
        -h|--help) usage; exit 0 ;;
        *) echo "未知参数：$1（--help 查看用法）" >&2; exit 2 ;;
    esac
done

if [[ "$RUN_BACKEND" -eq 0 && "$RUN_WEB" -eq 0 ]]; then
    echo "不能同时跳过前后端。" >&2
    exit 2
fi

log() { printf '\033[1;34m==> %s\033[0m\n' "$*"; }
die() { printf '\033[1;31m错误：%s\033[0m\n' "$*" >&2; exit 1; }

if [[ "$RUN_BACKEND" -eq 1 ]]; then
    command -v go >/dev/null || die "未找到 go，请先安装 Go 1.25+。"
    command -v curl >/dev/null || die "未找到 curl，无法探测后端健康状态。"
fi
if [[ "$RUN_WEB" -eq 1 ]]; then
    command -v bun >/dev/null || die "未找到 bun，请先安装 Bun。"
fi

port_in_use() {
    local port="$1"
    if command -v nc >/dev/null 2>&1; then
        nc -z 127.0.0.1 "$port" >/dev/null 2>&1 && return 0
    fi
    # 没有 nc 时退回 bash 的 /dev/tcp：端口没人监听会立即失败。
    (exec 3<>"/dev/tcp/127.0.0.1/$port") >/dev/null 2>&1 && { exec 3>&-; return 0; }
    return 1
}

if [[ "$RUN_BACKEND" -eq 1 ]] && port_in_use "$BACKEND_PORT"; then
    die "端口 $BACKEND_PORT 已被占用，请先关闭占用进程后重试。"
fi
if [[ "$RUN_WEB" -eq 1 ]] && port_in_use "$WEB_PORT"; then
    die "端口 $WEB_PORT 已被占用，请先关闭占用进程后重试。"
fi

mkdir -p "$DATA_DIR" "$GO_BUILD_CACHE" "$GO_MODULE_CACHE"

if [[ "$RUN_WEB" -eq 1 && ! -x "$WEB_DIR/node_modules/.bin/vite" ]]; then
    log "web/node_modules 不存在，执行 bun install --frozen-lockfile"
    (cd "$WEB_DIR" && bun install --frozen-lockfile) || die "bun install 失败，无法启动前端。"
fi

backend_pid=""
web_pid=""

# go run / bun 各自还会拉起真正的子进程，只杀外层 PID 会留下监听端口的孙进程。
kill_tree() {
    local pid="${1:-}" signal="${2:-TERM}"
    [[ -z "$pid" ]] && return 0
    local child
    for child in $(pgrep -P "$pid" 2>/dev/null || true); do
        kill_tree "$child" "$signal"
    done
    kill "-$signal" "$pid" 2>/dev/null || true
}

# 按端口优雅停止：go run / bun 都会拉起真正的服务进程，父进程退出后它可能被重新挂到 launchd/systemd，
# 因此按监听端口找 PID 再发信号，比只依赖父子关系可靠。
stop_port() {
    local port="$1" deadline=$((SECONDS + 8)) pids pid
    pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
    [[ -z "$pids" ]] && return 0
    for pid in $pids; do kill -TERM "$pid" 2>/dev/null || true; done
    while (( SECONDS < deadline )); do
        pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
        [[ -z "$pids" ]] && return 0
        sleep 0.5
    done
    for pid in $pids; do kill -KILL "$pid" 2>/dev/null || true; done
}

cleanup() {
    trap - EXIT INT TERM
    kill_tree "$web_pid" TERM
    kill_tree "$backend_pid" TERM
    if [[ "$RUN_WEB" -eq 1 ]]; then stop_port "$WEB_PORT"; fi
    if [[ "$RUN_BACKEND" -eq 1 ]]; then stop_port "$BACKEND_PORT"; fi
    kill_tree "$web_pid" KILL
    kill_tree "$backend_pid" KILL
}
trap cleanup EXIT INT TERM

wait_for_backend() {
    local deadline=$((SECONDS + 180))
    while (( SECONDS < deadline )); do
        if curl -fsS "http://127.0.0.1:$BACKEND_PORT/api/health" >/dev/null 2>&1; then
            return 0
        fi
        if ! kill -0 "$backend_pid" 2>/dev/null; then
            return 1
        fi
        sleep 1
    done
    return 1
}

if [[ "$RUN_BACKEND" -eq 1 ]]; then
    log "启动后端：http://127.0.0.1:${BACKEND_PORT}（数据目录 ${DATA_DIR}）"
    cd "$BACKEND_DIR"
    CGO_ENABLED=1 \
    CANVAS_BACKEND_ADDR="127.0.0.1:$BACKEND_PORT" \
    CANVAS_BACKEND_DATA_DIR="$DATA_DIR" \
    GOCACHE="$GO_BUILD_CACHE" \
    GOMODCACHE="$GO_MODULE_CACHE" \
    go run ./cmd/server &
    backend_pid=$!
    cd "$REPO_ROOT"
fi

if [[ "$RUN_WEB" -eq 1 ]]; then
    if [[ "$RUN_BACKEND" -eq 1 ]]; then
        log "等待后端就绪（首次编译 SQLite 驱动可能需要一两分钟）"
        wait_for_backend || die "后端没有在 180 秒内就绪，上面是编译或启动日志。"
    fi
    log "启动前端：http://localhost:${WEB_PORT}（/api 代理到 127.0.0.1:${BACKEND_PORT}）"
    cd "$WEB_DIR"
    VITE_API_PROXY_TARGET="http://127.0.0.1:$BACKEND_PORT" bun run dev &
    web_pid=$!
    cd "$REPO_ROOT"
fi

echo
log "已启动。访问 http://localhost:${WEB_PORT}；按 Ctrl+C 停止全部服务。"
echo

# macOS 自带 bash 3.2 没有 wait -n，用轮询观察两个子进程，任一退出就收尾。
while true; do
    if [[ -n "$backend_pid" ]] && ! kill -0 "$backend_pid" 2>/dev/null; then
        echo "后端进程已退出。" >&2
        exit 1
    fi
    if [[ -n "$web_pid" ]] && ! kill -0 "$web_pid" 2>/dev/null; then
        echo "前端进程已退出。" >&2
        exit 1
    fi
    sleep 1
done
