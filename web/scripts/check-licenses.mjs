#!/usr/bin/env bun
/**
 * 检查 web/node_modules 中已安装包的许可证，拦截会影响商用的强 copyleft。
 *
 *   bun scripts/check-licenses.mjs          # 检查全部已安装包，有未通过项时退出码 1
 *   bun scripts/check-licenses.mjs --list   # 额外列出通过检查的包
 *
 * 判定分四档：
 *   1. 宽松许可（MIT / ISC / Apache-2.0 / BSD / OFL / CC0 / Unlicense 等）通过，只需保留版权与许可声明。
 *   2. 弱 copyleft（MPL-2.0 / EPL-2.0）与需要署名的 CC-BY-4.0 通过，但单独列出，提醒按各自条款保留声明。
 *   3. 强 copyleft（GPL / AGPL / LGPL / SSPL / BUSL 等）默认失败。
 *   4. 无法识别的许可（缺字段、非 SPDX 写法、找不到许可文件）默认失败。
 *
 * 第 3、4 档确实要保留时，在 PACKAGE_EXCEPTIONS 里登记包名、许可、理由和处理要求，
 * 让例外只对具体包生效，并随代码一起评审。新增依赖如果只是想“先让 CI 过去”，
 * 应当替换依赖而不是加例外。
 */
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("../", import.meta.url));
const MODULES_DIR = join(WEB_DIR, "node_modules");
const LICENSE_FILE = /^(licen[cs]e|copying|copyright|unlicen[cs]e)(\.[a-z]+)?$/i;

/** 静态分发时只需保留声明的宽松许可。 */
const PERMISSIVE = new Set(["0bsd", "afl-3.0", "apache-2.0", "artistic-2.0", "bsd", "bsd-2-clause", "bsd-3-clause", "blueoak-1.0.0", "bsl-1.0", "cc0-1.0", "isc", "mit", "mit-0", "ofl-1.1", "python-2.0", "unlicense", "wtfpl", "zlib"]);

/** 弱 copyleft 与署名许可：可以随产品分发，但需要保留声明或公开被修改文件的源码。 */
const WEAK_COPYLEFT = new Set(["mpl-2.0", "epl-2.0", "cc-by-4.0", "cc-by-3.0", "cc-by-sa-4.0"]);

/** 强 copyleft 与限制商用的许可：默认失败。 */
const RESTRICTED_PREFIXES = ["agpl", "busl", "cc-by-nc", "commons-clause", "cpal", "elastic", "eupl", "gpl", "lgpl", "odbl", "osl", "rpl", "sspl"];

/**
 * 已登记的例外。matches 支持包名与 `@scope/*` 前缀；只对列出的包生效。
 * 这里的每一项都是一次明确的取舍，不要因为 CI 变红就把新包追加进来。
 */
const PACKAGE_EXCEPTIONS = [
    {
        matches: ["@ffmpeg/core"],
        license: "GPL-2.0-or-later",
        reason: "画布视频合成与短剧剪辑在浏览器内用 ffmpeg.wasm 编码，@ffmpeg/core 含 libx264，必然是 GPL 构建，没有可替代的 MIT 版本。",
        requirement: "仓库以 MIT 公开，源码获取途径即本仓库与 ffmpeg.org；对外分发整体按 GPL 履行义务。要做闭源或私有化交付，必须先换成 LGPL 构建的 core 或改由后端 ffmpeg 处理。",
    },
    {
        matches: ["tldraw", "@tldraw/*"],
        license: "tldraw license (source-available)",
        reason: "tldraw 的许可禁止在生产环境使用，商用需单独购买授权；绘图引擎默认是 Excalidraw，未配置 license key 时 tldraw 整体禁用。",
        requirement: "没有付费授权前不要设置 VITE_TLDRAW_LICENSE_KEY 或后台的 tldrawLicenseKey 字段。",
    },
    {
        matches: ["@splinetool/runtime"],
        license: "未声明（按 Spline 服务条款）",
        reason: "由 @lobehub/ui 的 peer 依赖带入，web/src 没有引用，不进构建产物；没有独立的开源许可声明。",
        requirement: "不要把 Spline 运行时接进业务代码；真要用先确认 Spline 的商业条款。",
    },
    {
        matches: ["@giscus/react"],
        license: "MIT",
        reason: "包内没有许可文件且 package.json 未写 license，上游 giscus/giscus-component 以 MIT 发布。",
        requirement: "升级到补上 license 字段的版本后删除本条。",
    },
];

/** 许可文件里的特征文本 → SPDX 标识。顺序敏感：先判 GPL 家族，再判宽松许可。 */
const LICENSE_SIGNATURES = [
    [/gnu affero general public license/i, "AGPL-3.0-only"],
    [/gnu lesser general public license/i, "LGPL-3.0-only"],
    [/gnu library general public license/i, "LGPL-2.1-only"],
    [/gnu general public license/i, "GPL-3.0-only"],
    [/server side public license/i, "SSPL-1.0"],
    [/business source license/i, "BUSL-1.1"],
    [/sil open font license/i, "OFL-1.1"],
    [/mozilla public license/i, "MPL-2.0"],
    [/eclipse public license/i, "EPL-2.0"],
    [/blue oak model license/i, "BlueOak-1.0.0"],
    [/apache license/i, "Apache-2.0"],
    [/boost software license/i, "BSL-1.0"],
    [/the unlicense/i, "Unlicense"],
    [/creative commons attribution[- ]noncommercial/i, "CC-BY-NC-4.0"],
    [/creative commons attribution/i, "CC-BY-4.0"],
    [/cc0 1\.0 universal/i, "CC0-1.0"],
    [/permission is hereby granted, free of charge/i, "MIT"],
    [/permission to use, copy, modify, and\/or distribute/i, "ISC"],
    [/redistribution and use in source and binary forms/i, "BSD"],
    [/python software foundation license/i, "Python-2.0"],
];

const options = new Set(process.argv.slice(2));
if (options.has("-h") || options.has("--help")) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0]);
    process.exit(0);
}
const unknownOption = [...options].find((option) => option !== "--list");
if (unknownOption) {
    console.error(`未知参数：${unknownOption}`);
    process.exit(2);
}

if (!existsSync(MODULES_DIR)) {
    console.error(`找不到 ${relative(process.cwd(), MODULES_DIR)}：先在 web/ 运行 bun install。`);
    process.exit(2);
}

/** 遍历 node_modules（含嵌套与 @scope），按 name@version 去重。 */
function collectPackages() {
    const packages = new Map();
    const visited = new Set();
    const walk = (dir, depth) => {
        if (depth > 8) return;
        let real = dir;
        try {
            real = realpathSync(dir);
        } catch {
            return;
        }
        if (visited.has(real)) return;
        visited.add(real);
        let entries;
        try {
            entries = readdirSync(dir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) {
            if (entry.name.startsWith(".")) continue;
            const full = join(dir, entry.name);
            if (entry.name.startsWith("@")) {
                walkScope(full);
                continue;
            }
            addPackage(full, entry);
        }
    };
    const walkScope = (scopeDir) => {
        let entries;
        try {
            entries = readdirSync(scopeDir, { withFileTypes: true });
        } catch {
            return;
        }
        for (const entry of entries) addPackage(join(scopeDir, entry.name), entry);
    };
    const addPackage = (dir, entry, depth = 0) => {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) return;
        const manifestPath = join(dir, "package.json");
        if (existsSync(manifestPath)) {
            try {
                const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
                if (manifest.name && manifest.version) {
                    const key = `${manifest.name}@${manifest.version}`;
                    if (!packages.has(key)) packages.set(key, { name: manifest.name, version: manifest.version, dir, license: declaredLicense(manifest) });
                }
            } catch {
                // 损坏的 package.json 由 bun install 负责，这里跳过。
            }
        }
        const nested = join(dir, "node_modules");
        if (existsSync(nested)) walk(nested, depth + 1);
    };
    walk(MODULES_DIR, 0);
    return packages;
}

/** 读出 package.json 的 license / licenses 字段，统一成 SPDX 表达式文本。 */
function declaredLicense(manifest) {
    const value = manifest.license ?? manifest.licenses;
    if (Array.isArray(value)) {
        const parts = value.map((item) => (typeof item === "string" ? item : item?.type)).filter(Boolean);
        return parts.length > 1 ? parts.map((part) => `(${part})`).join(" OR ") : (parts[0] ?? "");
    }
    if (value && typeof value === "object") return typeof value.type === "string" ? value.type : "";
    return typeof value === "string" ? value.trim() : "";
}

/** 没有可用的 license 字段时，按包内许可文件的特征文本推断。 */
function sniffLicense(dir) {
    let entries;
    try {
        entries = readdirSync(dir, { withFileTypes: true });
    } catch {
        return "";
    }
    for (const entry of entries) {
        if (!entry.isFile() || !LICENSE_FILE.test(entry.name)) continue;
        let text = "";
        try {
            text = readFileSync(join(dir, entry.name), "utf8").slice(0, 8192);
        } catch {
            continue;
        }
        for (const [pattern, id] of LICENSE_SIGNATURES) if (pattern.test(text)) return id;
    }
    return "";
}

/** 极简 SPDX 表达式解析：支持括号、AND、OR、WITH 和 `+` 后缀。 */
function parseExpression(text) {
    const tokens = text.match(/[A-Za-z0-9.+:-]+|[()]/g) ?? [];
    let index = 0;
    const parseOr = () => {
        let node = parseAnd();
        while (tokens[index]?.toUpperCase() === "OR") {
            index++;
            node = { type: "or", left: node, right: parseAnd() };
        }
        return node;
    };
    const parseAnd = () => {
        let node = parseAtom();
        while (tokens[index]?.toUpperCase() === "AND") {
            index++;
            node = { type: "and", left: node, right: parseAtom() };
        }
        return node;
    };
    const parseAtom = () => {
        const token = tokens[index++];
        if (token === "(") {
            const node = parseOr();
            if (tokens[index] === ")") index++;
            return node;
        }
        if (!token) return { type: "unknown", id: text };
        if (tokens[index]?.toUpperCase() === "WITH") {
            index++;
            index++;
            return { type: "license", id: token };
        }
        return { type: "license", id: token };
    };
    const node = parseOr();
    if (index !== tokens.length) return { type: "unknown", id: text };
    return node;
}

const LICENSE_ID = /^(?:[A-Za-z0-9][A-Za-z0-9.-]*\+?)$/;

/** 把单个 SPDX 标识分档。 */
function classify(id) {
    const normalized = id.toLowerCase();
    if (normalized === "unknown") return "unknown";
    if (!LICENSE_ID.test(id) || normalized.startsWith("see license")) return "unknown";
    if (PERMISSIVE.has(normalized)) return "permissive";
    if (WEAK_COPYLEFT.has(normalized)) return "weak";
    if (RESTRICTED_PREFIXES.some((prefix) => normalized.startsWith(prefix))) return "restricted";
    return "unknown";
}

/** 表达式求值：OR 只要一支可用就可用，AND 需要全部可用。 */
function evaluate(node) {
    if (node.type === "unknown") return { ok: false, verdict: "unknown", ids: [node.id] };
    if (node.type === "license") {
        const verdict = classify(node.id);
        return { ok: verdict !== "restricted" && verdict !== "unknown", verdict, ids: [node.id] };
    }
    const left = evaluate(node.left);
    const right = evaluate(node.right);
    if (node.type === "or") {
        if (left.ok && right.ok) {
            const best = left.verdict === "permissive" ? left : right;
            return { ok: true, verdict: best.verdict, ids: best.ids };
        }
        return left.ok ? left : right.ok ? right : { ok: false, verdict: worse(left.verdict, right.verdict), ids: [...left.ids, ...right.ids] };
    }
    return { ok: left.ok && right.ok, verdict: left.ok && right.ok ? worse(left.verdict, right.verdict) : worse(left.verdict, right.verdict), ids: [...left.ids, ...right.ids] };
}

const VERDICT_ORDER = { permissive: 0, weak: 1, unknown: 2, restricted: 3 };
const worse = (left, right) => (VERDICT_ORDER[left] >= VERDICT_ORDER[right] ? left : right);

function matchesException(name, exception) {
    return exception.matches.some((pattern) => (pattern.endsWith("/*") ? name.startsWith(pattern.slice(0, -1)) : pattern === name));
}

function matchException(name) {
    return PACKAGE_EXCEPTIONS.find((exception) => matchesException(name, exception));
}

const packages = collectPackages();
const passed = [];
const weak = [];
const excepted = [];
const failed = [];

for (const pkg of packages.values()) {
    const declared = pkg.license || sniffLicense(pkg.dir);
    const exception = matchException(pkg.name);
    if (exception) {
        excepted.push({ ...pkg, declared: declared || "(未声明)", exception });
        continue;
    }
    if (!declared) {
        failed.push({ ...pkg, declared: "(未声明)", verdict: "unknown", detail: "package.json 没有 license 字段，包内也没有可识别的许可文件" });
        continue;
    }
    const result = evaluate(parseExpression(declared));
    if (!result.ok) {
        failed.push({ ...pkg, declared, verdict: result.verdict, detail: result.verdict === "restricted" ? `强 copyleft：${result.ids.join(", ")}` : `无法识别的许可：${result.ids.join(", ")}` });
    } else if (result.verdict === "weak") {
        weak.push({ ...pkg, declared });
    } else {
        passed.push({ ...pkg, declared });
    }
}

const list = (rows) => rows.map((row) => `  ${row.name}@${row.version}  ${row.declared}`).join("\n");

console.log(`前端依赖许可证检查：web/node_modules 共 ${packages.size} 个包`);
console.log(`  宽松许可通过：${passed.length}`);
console.log(`  弱 copyleft / 需署名（随产品分发前保留声明）：${weak.length}${weak.length ? `\n${list(weak)}` : ""}`);
console.log(`  已登记例外：${excepted.length}`);
for (const exception of PACKAGE_EXCEPTIONS) {
    const matched = excepted.filter((row) => row.exception === exception);
    if (!matched.length) continue;
    console.log(`  ${exception.license}（${matched.length} 个包）`);
    console.log(`    ${matched.map((row) => `${row.name}@${row.version}`).join(", ")}`);
    console.log(`    理由：${exception.reason}`);
    console.log(`    要求：${exception.requirement}`);
}

if (options.has("--list")) console.log(`\n通过检查的包：\n${list(passed)}`);

const stale = PACKAGE_EXCEPTIONS.filter((exception) => ![...packages.values()].some((pkg) => matchesException(pkg.name, exception)));
if (stale.length) console.log(`\n提示：以下例外已不再对应任何已安装的包，可以删除：\n${stale.map((exception) => `  ${exception.matches.join(", ")}`).join("\n")}`);

if (!failed.length) {
    console.log("\n未发现影响商用的许可证问题。");
    process.exit(0);
}

console.error(`\n未通过 ${failed.length} 个包：`);
for (const row of failed) console.error(`  ${row.name}@${row.version}  ${row.declared}  ${row.detail}\n    位置：${relative(WEB_DIR, row.dir)}`);
console.error("\n处理方式：替换依赖，或在本脚本 PACKAGE_EXCEPTIONS 中登记包名、理由和分发要求后重新评审。");
process.exit(1);
