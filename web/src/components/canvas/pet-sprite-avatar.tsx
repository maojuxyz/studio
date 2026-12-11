import { useEffect, useRef, useState } from "react";

import { LoaderCircle } from "lucide-react";

import { PET_SPRITE_COLUMNS, isAgentPetManifest, petRowForState, type AgentAvatarState, type AgentPetManifest } from "@/lib/canvas/agent-appearance";

const DEFAULT_FRAME_MS = 120;
const DEFAULT_SPRITESHEET = "spritesheet.webp";

type PetPackage = { manifest: AgentPetManifest; image: HTMLImageElement; columns: number; rows: number };

/**
 * 用 8 列精灵图播放 Codex 宠物包（pet.json + spritesheet.webp）。
 * 精灵图按行表示动作、按列表示帧；不依赖 WebGL。
 */
export function PetSpriteAvatar({
    baseURL,
    state,
    width,
    height,
    reducedMotion = false,
    onReady,
    onError,
    onManifest,
}: {
    baseURL: string;
    state: AgentAvatarState;
    width: number;
    height: number;
    reducedMotion?: boolean;
    onReady?: () => void;
    onError?: (message: string) => void;
    onManifest?: (manifest: AgentPetManifest) => void;
}) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const packageRef = useRef<PetPackage | null>(null);
    const stateRef = useRef(state);
    const reducedRef = useRef(reducedMotion);
    const onReadyRef = useRef(onReady);
    const onErrorRef = useRef(onError);
    const onManifestRef = useRef(onManifest);
    const [loading, setLoading] = useState(true);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    stateRef.current = state;
    reducedRef.current = reducedMotion;
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
    onManifestRef.current = onManifest;

    useEffect(() => {
        if (!baseURL) {
            setLoading(false);
            setFailed(true);
            onErrorRef.current?.("宠物形象未配置");
            return;
        }
        const controller = new AbortController();
        let disposed = false;
        let frameTimer = 0;
        setLoading(true);
        setFailed(false);
        void (async () => {
            try {
                const response = await fetch(`${baseURL}pet.json`, { credentials: "same-origin", signal: controller.signal, cache: "no-cache" });
                if (!response.ok) throw new Error(`pet.json HTTP ${response.status}`);
                const manifest: unknown = await response.json();
                if (!isAgentPetManifest(manifest)) throw new Error("pet.json 格式无效");
                const image = await loadImage(`${baseURL}${manifest.spritesheetPath || DEFAULT_SPRITESHEET}`, controller.signal);
                if (disposed) return;
                const rows = manifest.spriteVersionNumber === 2 ? 11 : 9;
                if (image.naturalWidth % PET_SPRITE_COLUMNS !== 0 || image.naturalHeight % rows !== 0) throw new Error("精灵图尺寸与宠物版本不匹配");
                packageRef.current = { manifest, image, columns: PET_SPRITE_COLUMNS, rows };
                setLoading(false);
                onManifestRef.current?.(manifest);
                onReadyRef.current?.();
            } catch (cause) {
                if (disposed || controller.signal.aborted) return;
                setLoading(false);
                setFailed(true);
                onErrorRef.current?.(cause instanceof Error ? cause.message : String(cause));
            }
        })();

        const draw = () => {
            if (disposed) return;
            const canvas = canvasRef.current;
            const pack = packageRef.current;
            if (!canvas || !pack) return;
            const cellWidth = pack.image.naturalWidth / pack.columns;
            const cellHeight = pack.image.naturalHeight / pack.rows;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const pixelWidth = Math.max(1, Math.round(width * dpr));
            const pixelHeight = Math.max(1, Math.round(height * dpr));
            if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
                canvas.width = pixelWidth;
                canvas.height = pixelHeight;
            }
            const context = canvas.getContext("2d");
            if (!context) return;
            context.clearRect(0, 0, pixelWidth, pixelHeight);
            const frameMs = pack.manifest.frameMs || DEFAULT_FRAME_MS;
            const column = reducedRef.current ? 0 : Math.floor(performance.now() / frameMs) % pack.columns;
            const row = petRowForState(pack.manifest, stateRef.current);
            context.drawImage(pack.image, column * cellWidth, row * cellHeight, cellWidth, cellHeight, 0, 0, pixelWidth, pixelHeight);
        };
        const tick = () => {
            if (disposed) return;
            draw();
            frameTimer = window.setTimeout(tick, reducedRef.current ? 240 : 1000 / 30);
        };
        tick();

        return () => {
            disposed = true;
            controller.abort();
            window.clearTimeout(frameTimer);
            packageRef.current = null;
        };
        // 回调走 ref，避免父组件每次渲染都重建加载流程；只有包地址或尺寸变化才重新加载。
    }, [baseURL, width, height, attempt]);

    return (
        <span aria-busy={loading} style={{ display: "grid", placeItems: "center", width, height, pointerEvents: "none", position: "relative" }}>
            <canvas ref={canvasRef} aria-hidden="true" style={{ gridArea: "1 / 1", width, height, visibility: !loading && !failed ? "visible" : "hidden", pointerEvents: "none", userSelect: "none" }} />
            {loading ? (
                <span role="status" style={{ gridArea: "1 / 1" }}>
                    <LoaderCircle className={reducedMotion ? "size-6" : "size-6 motion-safe:animate-spin"} aria-hidden="true" />
                    <span className="sr-only">正在加载宠物形象</span>
                </span>
            ) : null}
            {failed ? (
                <button type="button" style={{ gridArea: "1 / 1", pointerEvents: "auto" }} className="text-xs underline opacity-70" onClick={() => setAttempt((value) => value + 1)}>
                    形象加载失败，点击重试
                </button>
            ) : null}
        </span>
    );
}

function loadImage(url: string, signal: AbortSignal) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        const abort = () => {
            image.src = "";
            reject(new DOMException("aborted", "AbortError"));
        };
        if (signal.aborted) {
            abort();
            return;
        }
        signal.addEventListener("abort", abort, { once: true });
        image.onload = () => {
            signal.removeEventListener("abort", abort);
            resolve(image);
        };
        image.onerror = () => {
            signal.removeEventListener("abort", abort);
            reject(new Error("精灵图加载失败"));
        };
        image.decoding = "async";
        image.src = url;
    });
}
