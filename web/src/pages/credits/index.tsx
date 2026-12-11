import { useEffect, useState } from "react";

import { ArrowLeft, ExternalLink } from "lucide-react";
import { Link } from "react-router";

import { PetCredit } from "@/components/canvas/pet-credit";
import { isAgentPetManifest, type AgentPetManifest } from "@/lib/canvas/agent-appearance";
import { inspirationSources } from "@/lib/inspirations/catalog";
import { petPackageBaseURL } from "@/services/api/appearance";
import { useAppearanceStore } from "@/stores/use-appearance-store";

type CreditLink = { label: string; url: string };

function CreditSection({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
    return (
        <section className="grid gap-3 border-t border-border pt-6">
            <div>
                <h2 className="text-lg font-semibold">{title}</h2>
                {description ? <p className="mt-1 text-sm text-foreground/65">{description}</p> : null}
            </div>
            {children}
        </section>
    );
}

function LinkList({ links }: { links: CreditLink[] }) {
    return (
        <ul className="grid gap-2 text-sm">
            {links.map((link) => (
                <li key={`${link.label}-${link.url}`}>
                    <a href={link.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">
                        {link.label}
                        <ExternalLink className="size-3.5" aria-hidden="true" />
                    </a>
                </li>
            ))}
        </ul>
    );
}

export default function CreditsPage() {
    const canvas = useAppearanceStore((state) => state.appearance.canvas);
    const petResourceId = canvas?.avatarType === "pet" ? canvas.petResourceId || "" : "";
    const [pet, setPet] = useState<AgentPetManifest | null>(null);
    const [petError, setPetError] = useState("");

    useEffect(() => {
        setPet(null);
        setPetError("");
        if (!petResourceId) return;
        const controller = new AbortController();
        void (async () => {
            try {
                const base = petPackageBaseURL(petResourceId, "public");
                if (!base) throw new Error("资源不可用");
                const response = await fetch(`${base}pet.json`, { credentials: "same-origin", signal: controller.signal });
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const value: unknown = await response.json();
                if (!isAgentPetManifest(value)) throw new Error("格式无效");
                if (!controller.signal.aborted) setPet(value);
            } catch {
                if (!controller.signal.aborted) setPetError("当前助手形象的署名信息暂时无法读取。");
            }
        })();
        return () => controller.abort();
    }, [petResourceId]);

    const sources = Object.values(inspirationSources).filter((source) => source.notice);

    return (
        <div className="h-dvh overflow-y-auto overscroll-contain bg-background">
            <main className="mx-auto grid w-full max-w-3xl gap-8 px-5 py-10 pb-20 sm:px-8">
                <header className="grid gap-3">
                    <Link to="/" className="inline-flex w-fit items-center gap-1.5 text-sm text-foreground/65 underline underline-offset-2">
                        <ArrowLeft className="size-4" aria-hidden="true" />
                        返回创作台
                    </Link>
                    <div>
                        <h1 className="text-2xl font-semibold">素材署名</h1>
                        <p className="mt-2 text-sm leading-6 text-foreground/70">本站包含项目自有素材、第三方授权素材和社区贡献素材。以下按用途列出来源与许可；标注非商业的素材仅用于非商业场景。</p>
                    </div>
                </header>

                <CreditSection title="AI 助手形象" description="当前站点启用的助手形象。上传的宠物包会保留作者、许可和来源信息。">
                    {petResourceId ? (
                        pet ? (
                            <div className="grid gap-2 rounded-lg border border-border bg-surface-hover/40 p-4">
                                <p className="font-medium">{pet.displayName || pet.id}</p>
                                {pet.description ? <p className="text-sm text-foreground/65">{pet.description}</p> : null}
                                <PetCredit manifest={pet} />
                            </div>
                        ) : (
                            <p className="text-sm text-foreground/65">{petError || "正在读取署名信息…"}</p>
                        )
                    ) : (
                        <p className="text-sm text-foreground/65">当前站点使用内置动画形象（项目自有素材），未引用第三方宠物包。</p>
                    )}
                </CreditSection>

                <CreditSection title="创作灵感与提示词" description="外部提示词库按各自许可署名使用；封面为原案例或原提示词示例图，不代表本站生成结果。">
                    <div className="grid gap-4">
                        {sources.map((source) => (
                            <div key={source.name || source.label} className="grid gap-1.5 text-sm">
                                <p className="text-foreground/75">{source.notice}</p>
                                {source.repository ? (
                                    <a href={source.repository} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1 underline underline-offset-2">
                                        {source.name} · {source.license}
                                        <ExternalLink className="size-3.5" aria-hidden="true" />
                                    </a>
                                ) : null}
                            </div>
                        ))}
                    </div>
                </CreditSection>

                <CreditSection title="首页演示素材" description="首页欢迎页使用的 Blender 开放电影画面及制作素材。">
                    <LinkList links={[{ label: "查看完整的画面署名与修改说明", url: "/welcome/credits.html" }]} />
                </CreditSection>

                <CreditSection title="主题插图与字体" description="龙影水墨与云鹤仙观两套主题的插图和标题字体按各自条款随主题分发。">
                    <div className="grid gap-3 text-sm text-foreground/70">
                        <p>
                            两套主题的插图与裁切图由 <span className="font-medium text-foreground">Ryuu</span> 设计，允许免费使用、商业使用、修改和随主题分发，需保留 Ryuu 署名；插图只能随主题使用，不得拆分为独立素材商品转售。
                        </p>
                        <ul className="grid gap-1.5">
                            <li>Inter —— 界面正文，SIL Open Font License 1.1，The Inter Project Authors。</li>
                            <li>JetBrains Mono —— 代码与等宽文本，SIL Open Font License 1.1，The JetBrains Mono Project Authors。</li>
                            <li>Noto Serif SC —— 龙影水墨标题，SIL Open Font License 1.1，Google Inc.。</li>
                            <li>霞鹜文楷 —— 云鹤仙观标题，SIL Open Font License 1.1，LXGW。该字体保留字体名称，并允许为网页投放做子集化与 WOFF2 转换；本站只以网页字体提供，不分发可安装的桌面字体。</li>
                        </ul>
                    </div>
                    <LinkList
                        links={[
                            { label: "SIL Open Font License 1.1", url: "https://openfontlicense.org" },
                            { label: "霞鹜文楷（LXGW WenKai）", url: "https://github.com/lxgw/LxgwWenKai" },
                        ]}
                    />
                </CreditSection>

                <CreditSection title="项目与第三方组件" description="业务代码可审计、可构建；以下第三方组件遵循各自许可。">
                    <div className="grid gap-3 text-sm text-foreground/70">
                        <p>
                            项目代码以 MIT 许可发布，增量部分版权归 MaoJu，上游版权归 Open AI Canvas 贡献者；3D 世界引擎同样按 MIT 许可提供，详见仓库 <code>LICENSE</code> 与 <code>NOTICE</code>。
                        </p>
                        <p>绘图工具中的 tldraw 使用其 source-available 许可，生产使用需要有效的 license key；商用需另行购买授权。</p>
                        <p>
                            视频合成与短剧剪辑使用浏览器内的 FFmpeg（<code>@ffmpeg/core</code>，含 libx264），该构建以 GPL-2.0-or-later 分发；本项目源码在仓库公开，可据此获取对应源码。
                        </p>
                        <p>界面图标与多媒体库（如 Lucide、Three.js、MediaPipe 等）遵循各自的开源许可。</p>
                    </div>
                    <LinkList
                        links={[
                            { label: "MIT License", url: "https://opensource.org/license/mit" },
                            { label: "tldraw License", url: "https://tldraw.dev/community/license" },
                            { label: "FFmpeg", url: "https://ffmpeg.org" },
                            { label: "GPL-2.0-or-later", url: "https://opensource.org/license/gpl-2-0" },
                        ]}
                    />
                </CreditSection>
            </main>
        </div>
    );
}
