import { useTranslation } from "react-i18next";

import { ExternalLink } from "lucide-react";

import type { AgentPetManifest } from "@/lib/canvas/agent-appearance";
import { cn } from "@/lib/utils";

/** 只接受 http(s) 链接，避免 pet.json 里写入 javascript: 等可执行地址。 */
function safeLink(value?: string) {
    const raw = (value || "").trim();
    if (!raw) return "";
    try {
        const url = new URL(raw);
        return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
    } catch {
        return "";
    }
}

export function petLicenseIsNonCommercial(license?: string) {
    return /(^|[^a-z])(nc|non[- ]?commercial)([^a-z]|$)|非商业|非営利|비상업/i.test(license || "");
}

/** CC BY 类素材要求的可见署名：作者、许可与来源。 */
export function PetCredit({ manifest, className }: { manifest: AgentPetManifest | null; className?: string }) {
    const { t } = useTranslation();
    if (!manifest) return null;
    const author = (manifest.author || "").trim();
    const license = (manifest.license || "").trim();
    const authorURL = safeLink(manifest.authorUrl);
    const licenseURL = safeLink(manifest.licenseUrl);
    const sourceURL = safeLink(manifest.sourceUrl);
    if (!author && !license && !sourceURL) return null;
    return (
        <p className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground/60", className)}>
            {author ? (
                <span>
                    {t("personalAvatar.creditAuthor")}：
                    {authorURL ? (
                        <a href={authorURL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                            {author}
                        </a>
                    ) : (
                        author
                    )}
                </span>
            ) : null}
            {license ? (
                <span>
                    · {t("personalAvatar.creditLicense")}：
                    {licenseURL ? (
                        <a href={licenseURL} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
                            {license}
                        </a>
                    ) : (
                        license
                    )}
                </span>
            ) : null}
            {petLicenseIsNonCommercial(license) ? <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[11px] leading-none text-amber-700 dark:text-amber-300">{t("personalAvatar.creditNonCommercial")}</span> : null}
            {sourceURL ? (
                <a href={sourceURL} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 underline underline-offset-2">
                    {t("personalAvatar.creditSource")}
                    <ExternalLink className="size-3" aria-hidden="true" />
                </a>
            ) : null}
        </p>
    );
}
