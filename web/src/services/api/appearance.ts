import { http } from "@/services/api/request";
import type { SkinDefinition } from "@/lib/skin-themes";
import type { AgentAvatarBundleManifest, AgentPetManifest, CanvasAppearance } from "@/lib/canvas/agent-appearance";
import { apiBaseURL } from "@/services/api/request";
import type { UpdateAnnouncement } from "@/lib/update-announcement";

export type PublicAppearance = {
    updates?: UpdateAnnouncement;
    canvas?: CanvasAppearance;
    schemaVersion: number;
    brandName: string;
    brandSlug: string;
    authHeroTitle: string;
    authHeroDescription: string;
    logoUrl: string;
    darkLogoUrl: string;
    logoFrameEnabled: boolean;
    authVideoUrl: string;
    authVideoPosterUrl: string;
    authVideoAutoplay: boolean;
    skinId: string;
    activeSkin: SkinDefinition;
    seoTitle: string;
    seoDescription: string;
    seoKeywords: string;
    footerCopyright: string;
    icpFilingEnabled: boolean;
    icpFilingNumber: string;
    redeemPurchaseUrl: string;
    logoConfigured: boolean;
    darkLogoConfigured: boolean;
    authVideoConfigured: boolean;
    authVideoPosterConfigured: boolean;
    configured: boolean;
    revision: string;
    updatedAt?: string;
};

export type AdminAppearance = {
    updates?: UpdateAnnouncement;
    canvas?: CanvasAppearance;
    schemaVersion: number;
    brandName: string;
    brandSlug: string;
    authHeroTitle: string;
    authHeroDescription: string;
    logoResourceId: string;
    darkLogoResourceId: string;
    logoFrameEnabled: boolean;
    authVideoResourceId: string;
    authVideoPosterResourceId: string;
    authVideoAutoplay: boolean;
    skinId: string;
    skinThemes: SkinDefinition[];
    seoTitle: string;
    seoDescription: string;
    seoKeywords: string;
    footerCopyright: string;
    icpFilingEnabled: boolean;
    icpFilingNumber: string;
    redeemPurchaseUrl: string;
    public: PublicAppearance;
    configured: boolean;
    updatedBy?: string;
    createdAt?: string;
    updatedAt?: string;
};

export type AppearanceAssetSlot = "logo" | "logo-dark" | "video" | "poster";
export type AppearanceAssetUploadSlot = AppearanceAssetSlot;

export type AppearanceResource = {
    id: string;
    kind: string;
    status: string;
    mimeType: string;
    size: number;
};

export type AgentAvatarBundleImport = {
    resourceId: string;
    manifest: AgentAvatarBundleManifest;
};

export async function getPublicAppearance(signal?: AbortSignal) {
    const result = await http.get<{ appearance: PublicAppearance }>("/public/appearance", { signal });
    return result.appearance;
}

export async function getAdminAppearance(signal?: AbortSignal) {
    const result = await http.get<{ setting: AdminAppearance }>("/admin/settings/appearance", { signal });
    return result.setting;
}

export async function updateAdminAppearance(
    input: Pick<
        AdminAppearance,
        | "brandName"
        | "canvas"
        | "updates"
        | "brandSlug"
        | "authHeroTitle"
        | "authHeroDescription"
        | "logoResourceId"
        | "darkLogoResourceId"
        | "logoFrameEnabled"
        | "authVideoResourceId"
        | "authVideoPosterResourceId"
        | "authVideoAutoplay"
        | "skinId"
        | "skinThemes"
        | "seoTitle"
        | "seoDescription"
        | "seoKeywords"
        | "footerCopyright"
        | "icpFilingEnabled"
        | "icpFilingNumber"
        | "redeemPurchaseUrl"
    >,
) {
    const result = await http.patch<{ setting: AdminAppearance }>("/admin/settings/appearance", input);
    return result.setting;
}

export async function resetAdminAppearance() {
    const result = await http.delete<{ setting: AdminAppearance }>("/admin/settings/appearance");
    return result.setting;
}

export async function uploadAppearanceAsset(slot: AppearanceAssetUploadSlot | "update-image" | "update-video", file: File) {
    const body = new FormData();
    body.append("file", file);
    const result = await http.post<{ resource: AppearanceResource }>(`/admin/settings/appearance/assets/${slot}`, body);
    return result.resource;
}

export function appearanceAssetURL(slot: AppearanceAssetUploadSlot, revision = "") {
    const query = revision ? `?v=${encodeURIComponent(revision)}` : "";
    return `${apiBaseURL.replace(/\/$/, "")}/public/appearance/assets/${encodeURIComponent(slot)}${query}`;
}

export function updateAnnouncementPreviewURL(resourceId: string) {
    return `${apiBaseURL.replace(/\/$/, "")}/admin/settings/appearance/updates/${encodeURIComponent(resourceId)}`;
}

export async function uploadPetPackage(file: File, scope: "admin" | "personal" = "admin") {
    const body = new FormData();
    body.append("file", file);
    const result = await http.post<{ pet: { resourceId: string; manifest: AgentPetManifest } }>(`${appearanceEndpoint(scope)}/pets`, body);
    return result.pet;
}

export async function uploadAgentAvatarBundle(file: File, scope: "admin" | "personal" = "admin") {
    const body = new FormData();
    body.append("file", file);
    const result = await http.post<{ bundle: AgentAvatarBundleImport }>(`${appearanceEndpoint(scope)}/avatar-bundles`, body);
    return result.bundle;
}

type AppearanceAssetScope = "public" | "admin" | "personal";

function appearanceEndpoint(scope: AppearanceAssetScope) {
    return scope === "personal" ? "/appearance" : `/${scope === "admin" ? "admin/settings" : "public"}/appearance`;
}

export function agentAvatarBundleFileURL(resourceId: string, file: string, scope: AppearanceAssetScope = "public", revision = "") {
    const query = scope === "public" && revision ? `?v=${encodeURIComponent(revision)}` : "";
    return `${apiBaseURL.replace(/\/$/, "")}${appearanceEndpoint(scope)}/avatar/${encodeURIComponent(resourceId)}/${encodeURIComponent(file)}${query}`;
}

/**
 * 宠物包目录。内置包（`builtin:<slug>`）从静态目录读取，上传包走 appearance 资源接口。
 * 返回值带结尾斜杠，调用方直接拼接 `pet.json` 和精灵图文件名。
 */
export function petPackageBaseURL(resourceId: string, scope: AppearanceAssetScope = "public") {
    if (!resourceId) return "";
    if (resourceId.startsWith("builtin:")) {
        const slug = resourceId.slice("builtin:".length);
        if (!/^[a-z0-9-]{1,64}$/.test(slug)) return "";
        const base = (import.meta.env?.BASE_URL as string | undefined) || "/";
        return `${base}avatars/pets/${slug}/`;
    }
    return `${apiBaseURL.replace(/\/$/, "")}${appearanceEndpoint(scope)}/pets/${encodeURIComponent(resourceId)}/`;
}
