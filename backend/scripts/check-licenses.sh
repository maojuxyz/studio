#!/usr/bin/env bash
# 检查 backend 第三方依赖的许可证，拦截会妨碍商用的强 copyleft。
#
#   bash backend/scripts/check-licenses.sh
#
# 只检查第三方包：本仓库自身的包由根 LICENSE 覆盖，go-licenses 不会越过 module 根向上查找，
# 直接对 ./... 运行会把所有 yingce/backend 包报成“找不到许可”。
#
# 判定沿用 go-licenses 的默认档位：permissive / notice 通过，
# forbidden / restricted / reciprocal / unknown 失败——GPL、AGPL、LGPL、SSPL 都在拦截范围内。
# 新增依赖如果触发失败，优先替换依赖；确实要保留时在本脚本里登记例外并写明理由。
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."

if ! command -v go-licenses >/dev/null 2>&1; then
    echo "缺少 go-licenses：go install github.com/google/go-licenses@v1.6.0" >&2
    exit 2
fi

# -f 只输出属于某个 module 的包，标准库与 GOROOT 内 vendored 包没有 module，直接跳过；
# 再排除本仓库自身。grep 没匹配到时返回 1，用 || true 兜住，go list 失败仍会中止脚本。
packages="$(go list -deps -f '{{if .Module}}{{.ImportPath}}{{end}}' ./... | { grep -v '^$' | grep -v '^yingce/backend' || true; })"
if [ -z "$packages" ]; then
    echo "没有解析到任何第三方依赖，检查 go list 的输出" >&2
    exit 1
fi

# modernc.org/fileutil 的 BSD-3-Clause 措辞与 go-licenses 的模板不一致，无法自动归类；
# 已人工核对其 LICENSE 为 BSD-3-Clause，这里只跳过这一个包。
# shellcheck disable=SC2086 # 包路径不含空格，按空白展开为多个参数。
go-licenses check $packages --ignore=modernc.org/fileutil
