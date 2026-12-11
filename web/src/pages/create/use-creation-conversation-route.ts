import { useEffect, useRef } from "react";
import { useLocation, useSearchParams } from "react-router";

import { clearCreationConversationNavigation, publishCreationConversationNavigation } from "@/services/creation-conversation-snapshot";

/** 侧栏和历史抽屉共用首页状态；URL 只携带对话身份，不携带消息。 */
export function useCreationConversationRoute({
    scope,
    ready,
    activeId,
    canSelect,
    ids,
    onSelect,
    onNew,
    onCurrent,
    viewing,
}: {
    scope: string;
    ready: boolean;
    activeId: string;
    canSelect: boolean;
    ids: readonly string[];
    onSelect: (id: string) => void;
    onNew: () => string;
    /** 点击的正是当前会话时，仍要打开全屏对话。 */
    onCurrent?: () => void;
    /** 是否正停留在全屏对话；主页只高亮侧栏「创作」。 */
    viewing: boolean;
}) {
    const [params, setParams] = useSearchParams();
    const { key } = useLocation();
    const requested = params.get("conversation");
    const handled = useRef("");
    const latest = useRef({ ids, onSelect, onNew, onCurrent });
    latest.current = { ids, onSelect, onNew, onCurrent };
    const selectRoute = (id: string) => {
        setParams(
            (current) => {
                const next = new URLSearchParams(current);
                if (id) next.set("conversation", id);
                else next.delete("conversation");
                return next;
            },
            { replace: true },
        );
    };

    useEffect(() => {
        publishCreationConversationNavigation(scope, ready && viewing ? activeId : "", ready && canSelect, ready && viewing);
    }, [scope, ready, activeId, canSelect, viewing]);
    useEffect(() => () => clearCreationConversationNavigation(scope), [scope]);

    useEffect(() => {
        if (!ready || !requested) return;
        const identity = `${scope}:${key}:${requested}`;
        if (handled.current === identity) return;
        handled.current = identity;
        if (requested === activeId) {
            if (canSelect) latest.current.onCurrent?.();
            return;
        }
        // 忙碌时拒绝本次切换，不把它排队到生成结束后偷偷执行。
        if (!canSelect || (requested !== "new" && !latest.current.ids.includes(requested))) {
            selectRoute(activeId);
            return;
        }
        if (requested === "new") {
            selectRoute(latest.current.onNew());
        } else {
            latest.current.onSelect(requested);
        }
    }, [scope, key, requested, ready, activeId, canSelect]);

    return selectRoute;
}
