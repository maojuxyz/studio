import { useEffect, useRef, useState } from "react";
import { Alert, App, Button, Form, Input, InputNumber, Radio, Select } from "antd";
import { Upload } from "lucide-react";
import { useReducedMotion } from "motion/react";
import { PetCredit } from "@/components/canvas/pet-credit";
import { PetSpriteAvatar } from "@/components/canvas/pet-sprite-avatar";
import { AgentOrb } from "@/components/ui/agent-orb";
import {
    AGENT_AVATAR_STATES,
    BUILTIN_PET_RESOURCE_ID,
    DEFAULT_AGENT_AVATAR_CLIP_STATES,
    agentAvatarClipForState,
    agentCopy,
    isAgentAvatarBundleManifest,
    suggestedAgentAvatarClipStates,
    type AgentAvatarBundleManifest,
    type AgentAvatarState,
    type AgentPetManifest,
    type CanvasAppearance,
} from "@/lib/canvas/agent-appearance";
import { agentAvatarBundleFileURL, petPackageBaseURL, uploadAgentAvatarBundle, uploadPetPackage } from "@/services/api/appearance";
import { AgentAvatarVideo } from "@/components/canvas/agent-avatar-video";

export function CanvasAppearanceEditor({ value, onChange, disabled, onUploading }: { value: CanvasAppearance; onChange: (value: CanvasAppearance) => void; disabled: boolean; onUploading: (value: boolean) => void }) {
    const { message } = App.useApp();
    const reducedMotion = useReducedMotion() ?? false;
    const bundleInput = useRef<HTMLInputElement>(null);
    const petInput = useRef<HTMLInputElement>(null);
    const [uploading, setUploading] = useState(false);
    const [petUploading, setPetUploading] = useState(false);
    const [petManifest, setPetManifest] = useState<AgentPetManifest | null>(null);
    const [attempt, setAttempt] = useState(0);
    const [bundleManifest, setBundleManifest] = useState<AgentAvatarBundleManifest | null>(null);
    const [bundleLoading, setBundleLoading] = useState(false);
    const [bundleError, setBundleError] = useState("");
    const [selectedAvatarState, setSelectedAvatarState] = useState<AgentAvatarState>("idle");
    const bundleID = value.avatarBundleResourceId;
    const bundleManifestURL = bundleID ? agentAvatarBundleFileURL(bundleID, "avatar.json", "admin") : "/doll/avatar.json";
    const previewClip = bundleManifest ? agentAvatarClipForState(value, selectedAvatarState, bundleManifest) : "";
    const previewFile = bundleManifest?.clips[previewClip] || "";
    const previewBundleURL = previewFile ? (bundleID ? agentAvatarBundleFileURL(bundleID, previewFile, "admin") : `/doll/${encodeURIComponent(previewFile)}`) : "";
    const change = (patch: Partial<CanvasAppearance>) => onChange({ ...value, ...patch });
    useEffect(() => {
        if (value.avatarType !== "bundle") return;
        const controller = new AbortController();
        setBundleLoading(true);
        setBundleError("");
        setBundleManifest(null);
        void (async () => {
            try {
                const response = await fetch(bundleManifestURL, { credentials: "include", cache: "no-store", signal: controller.signal });
                if (!response.ok) throw new Error(`读取动画包失败（HTTP ${response.status}）`);
                const manifest: unknown = await response.json();
                if (!isAgentAvatarBundleManifest(manifest)) throw new Error("avatar.json 格式无效");
                setBundleManifest(manifest);
            } catch (cause) {
                if (!controller.signal.aborted) setBundleError(cause instanceof Error ? cause.message : "无法读取 Agent 动画包");
            } finally {
                if (!controller.signal.aborted) setBundleLoading(false);
            }
        })();
        return () => controller.abort();
    }, [value.avatarType, bundleManifestURL, attempt]);
    async function uploadPet(file?: File) {
        if (!file) return;
        if (!file.name.toLowerCase().endsWith(".zip") || file.size <= 0 || file.size > 32 * 1024 * 1024) {
            message.error("请选择不超过 32 MiB 的宠物包 ZIP");
            return;
        }
        setPetUploading(true);
        onUploading(true);
        try {
            const pet = await uploadPetPackage(file);
            setPetManifest(pet.manifest);
            change({ avatarType: "pet", petResourceId: pet.resourceId });
            message.success("宠物包已导入，请预览并点击页面顶部保存");
        } catch (cause) {
            message.error(cause instanceof Error ? cause.message : "宠物包导入失败");
        } finally {
            setPetUploading(false);
            onUploading(false);
        }
    }

    async function uploadBundle(file?: File) {
        if (!file) return;
        if (!file.name.toLowerCase().endsWith(".zip") || file.size > 128 * 1024 * 1024) {
            message.error("请选择不超过 128 MiB 的 Agent 动画 ZIP");
            return;
        }
        setUploading(true);
        onUploading(true);
        setBundleError("");
        try {
            const bundle = await uploadAgentAvatarBundle(file);
            setBundleManifest(bundle.manifest);
            change({
                avatarType: "bundle",
                avatarBundleResourceId: bundle.resourceId,
                avatarClipStates: suggestedAgentAvatarClipStates(bundle.manifest),
            });
            setSelectedAvatarState("idle");
            message.success("动画包已导入，请检查状态映射并点击页面顶部保存");
        } catch (cause) {
            message.error(cause instanceof Error ? cause.message : "Agent 动画包导入失败");
        } finally {
            setUploading(false);
            onUploading(false);
        }
    }
    return (
        <div className="grid gap-6 lg:grid-cols-2">
            <div>
                <h3 className="mb-3 font-semibold">Agent 身份与文案</h3>
                <p className="mb-4 text-sm text-foreground/60">独立于站点品牌。助手名称同步用于界面文案和对话中的自我介绍；文案可使用 {"{agentName}"} 引用名称，不修改工具权限。</p>
                <Form layout="vertical" disabled={disabled || uploading}>
                    {(
                        [
                            ["agentName", "助手名称", 24],
                            ["launcherLabel", "悬浮入口文字（可留空）", 24],
                            ["panelTitle", "对话面板标题", 40],
                            ["welcomeTitle", "欢迎标题", 100],
                            ["welcomeDescription", "欢迎说明", 200],
                            ["inputPlaceholder", "输入框提示", 160],
                        ] as const
                    ).map(([key, label, max]) => (
                        <Form.Item key={key} label={label}>
                            <Input value={value[key]} maxLength={max} showCount onChange={(event) => change({ [key]: event.target.value })} />
                        </Form.Item>
                    ))}
                </Form>
            </div>
            <div className="grid content-start gap-4">
                <h3 className="font-semibold">Agent 形象</h3>
                <Radio.Group
                    value={value.avatarType}
                    disabled={disabled || uploading}
                    options={[
                        { label: "默认动态球", value: "orb" },
                        { label: "状态动画包", value: "bundle" },
                        { label: "宠物精灵图", value: "pet" },
                    ]}
                    onChange={(event) => {
                        const type = event.target.value;
                        if (type === "bundle") change({ avatarType: type, avatarClipStates: value.avatarClipStates || DEFAULT_AGENT_AVATAR_CLIP_STATES });
                        else if (type === "pet") change({ avatarType: type, petResourceId: value.petResourceId || BUILTIN_PET_RESOURCE_ID });
                        else change({ avatarType: type });
                    }}
                />
                {value.avatarType === "pet" ? (
                    <div className="grid gap-3">
                        <p className="text-sm text-foreground/60">
                            使用 8 列 × 9/11 行的宠物精灵图（pet.json + spritesheet.webp），与 Codex 宠物包格式一致。可导入宠物包 ZIP；导入的第三方宠物若声明非商业许可（如 CC BY-NC 4.0），会在预览下方显示许可与来源。
                        </p>
                        <input
                            ref={petInput}
                            type="file"
                            accept=".zip,application/zip"
                            className="hidden"
                            onChange={(event) => {
                                void uploadPet(event.target.files?.[0]);
                                event.currentTarget.value = "";
                            }}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button icon={<Upload className="size-4" />} loading={petUploading} disabled={disabled || petUploading} onClick={() => petInput.current?.click()}>
                                导入宠物包 ZIP（最大 32 MiB）
                            </Button>
                            {value.petResourceId && value.petResourceId !== BUILTIN_PET_RESOURCE_ID ? (
                                <Button
                                    disabled={disabled || petUploading}
                                    onClick={() => {
                                        setPetManifest(null);
                                        change({ avatarType: "pet", petResourceId: BUILTIN_PET_RESOURCE_ID });
                                    }}
                                >
                                    恢复内置宠物
                                </Button>
                            ) : null}
                        </div>
                        <label className="flex items-center gap-3 text-sm">
                            预览状态
                            <Select aria-label="宠物预览状态" className="min-w-[140px]" value={selectedAvatarState} options={AGENT_AVATAR_STATES.map(({ id, label }) => ({ value: id, label }))} onChange={setSelectedAvatarState} />
                        </label>
                        <PetCredit manifest={petManifest} />
                    </div>
                ) : null}
                {value.avatarType === "bundle" ? (
                    <div className="grid gap-3">
                        <input
                            ref={bundleInput}
                            type="file"
                            accept=".zip,application/zip"
                            className="hidden"
                            onChange={(event) => {
                                void uploadBundle(event.target.files?.[0]);
                                event.currentTarget.value = "";
                            }}
                        />
                        <div className="flex flex-wrap gap-2">
                            <Button icon={<Upload className="size-4" />} disabled={disabled || uploading} loading={uploading} onClick={() => bundleInput.current?.click()}>
                                导入状态动画包 ZIP（最大 128 MiB）
                            </Button>
                            {value.avatarBundleResourceId ? (
                                <Button
                                    disabled={disabled || uploading}
                                    onClick={() => {
                                        change({
                                            avatarType: "bundle",
                                            avatarBundleResourceId: "",
                                            avatarClipStates: DEFAULT_AGENT_AVATAR_CLIP_STATES,
                                        });
                                        setBundleError("");
                                    }}
                                >
                                    恢复内置动画包
                                </Button>
                            ) : null}
                        </div>
                        <div className="grid gap-3 border-t border-border pt-3">
                            <Radio.Group
                                className="flex flex-wrap"
                                optionType="button"
                                value={selectedAvatarState}
                                disabled={disabled || uploading}
                                options={AGENT_AVATAR_STATES.map((item) => ({ label: item.label, value: item.id }))}
                                onChange={(event) => setSelectedAvatarState(event.target.value)}
                            />
                            <label className="grid gap-1 text-sm">
                                {AGENT_AVATAR_STATES.find((item) => item.id === selectedAvatarState)?.label}动画
                                <Select
                                    aria-label="当前状态动画"
                                    value={previewClip || undefined}
                                    disabled={disabled || uploading || !bundleManifest}
                                    loading={bundleLoading}
                                    options={Object.entries(bundleManifest?.clips ?? {}).map(([clip, file]) => ({ label: `${clip} · ${file}`, value: clip }))}
                                    onChange={(clip) =>
                                        change({
                                            avatarType: "bundle",
                                            avatarClipStates: { ...value.avatarClipStates, [selectedAvatarState]: clip },
                                        })
                                    }
                                />
                            </label>
                        </div>
                        {bundleManifest ? (
                            <p className="text-xs text-foreground/60">
                                {Object.keys(bundleManifest.clips).length} 个动画 · {bundleManifest.width} × {bundleManifest.height}
                            </p>
                        ) : null}
                        {bundleError ? (
                            <Alert
                                type="warning"
                                showIcon
                                title="动画包预览失败"
                                description={bundleError}
                                action={
                                    <Button size="small" onClick={() => setAttempt((current) => current + 1)}>
                                        重试
                                    </Button>
                                }
                            />
                        ) : null}
                    </div>
                ) : null}

                <label className="flex items-center gap-3 text-sm">
                    形象高度
                    <InputNumber aria-label="形象高度" min={120} max={360} value={value.avatarHeight} disabled={disabled || uploading} onChange={(height) => height !== null && change({ avatarHeight: height })} />
                    px
                </label>
                <div className="grid justify-items-center gap-3 rounded-xl border border-border bg-background p-5" aria-label="Agent 形象预览">
                    {value.avatarType === "pet" && value.petResourceId ? (
                        <PetSpriteAvatar
                            baseURL={petPackageBaseURL(value.petResourceId, "admin")}
                            state={selectedAvatarState}
                            width={Math.round(value.avatarHeight * (192 / 208))}
                            height={value.avatarHeight}
                            reducedMotion={reducedMotion}
                            onManifest={setPetManifest}
                        />
                    ) : value.avatarType === "bundle" && previewBundleURL && bundleManifest ? (
                        <div
                            className="relative mx-auto overflow-hidden"
                            style={{
                                width: Math.round(bundleManifest.width * Math.min(1, 220 / Math.max(bundleManifest.width, bundleManifest.height))),
                                height: Math.round(bundleManifest.height * Math.min(1, 220 / Math.max(bundleManifest.width, bundleManifest.height))),
                            }}
                        >
                            <AgentAvatarVideo src={previewBundleURL} loop={!["completed", "failed"].includes(selectedAvatarState)} />
                        </div>
                    ) : (
                        <AgentOrb size={60} color="#7164f6" />
                    )}
                    <strong>{agentCopy(value.welcomeTitle, value.agentName)}</strong>
                    <p className="text-sm text-foreground/60">{agentCopy(value.welcomeDescription, value.agentName)}</p>
                </div>
            </div>
        </div>
    );
}
