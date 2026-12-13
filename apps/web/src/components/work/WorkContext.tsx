import { createContext, lazy, Suspense, useContext, useState, type ReactNode } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Navigate } from "@tanstack/react-router";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useClientSettings } from "~/hooks/useSettings";
import { buildThreadRouteParams } from "~/threadRoutes";
import { Spinner } from "../ui/spinner";
import type { Work } from "./WorkMode";

export type { Work };
const WorkContext = createContext<Work | null>(null);
const WorkMode = lazy(() => import("./WorkMode"));

export function WorkProvider({ children }: { children: ReactNode }) {
  const enabled = useClientSettings((s) => s.interfaceMode === "work");
  // Reserve the child position across switches. Only a cold Work launch waits for the module.
  const [work, publish] = useState<Work | null | undefined>(enabled ? undefined : null);
  if (!enabled && work !== null) publish(null);
  return (
    <WorkContext value={enabled && work ? work : null}>
      {enabled ? (
        <Suspense fallback={null}>
          <WorkMode publish={publish} />
        </Suspense>
      ) : null}
      {work === undefined ? (
        <div className="grid size-full place-items-center">
          <Spinner size="lg" tone="muted" />
        </div>
      ) : (
        children
      )}
    </WorkContext>
  );
}

export function WorkSidebar() {
  const work = useWork();
  return work ? <work.ui.Sidebar work={work} /> : null;
}

export function useWork() {
  return useContext(WorkContext);
}

/** Embedded conversations and retained chats must keep their native controls. */
export function useThreadWork(ref: ScopedThreadRef | null) {
  const work = useWork();
  return work?.home &&
    ref &&
    work.activeRef?.environmentId === ref.environmentId &&
    work.activeRef.threadId === ref.threadId
    ? work
    : null;
}

/** Only a native draft promotion can complete a handoff. A route change alone is not a launch. */
export function PromotedThreadRedirect({ target }: { target: ScopedThreadRef }) {
  const work = useWork()?.location;
  const briefing = work?.view === "delegate" ? work.briefing : null;
  const draftId = briefing?.draftId;
  const draft = useComposerDraftStore((store) => draftId && store.getDraftSession(draftId));
  if (
    work &&
    briefing &&
    target.environmentId === work.home.environmentId &&
    briefing.ref.environmentId === target.environmentId
  ) {
    const state = { work: { view: "home", home: work.home, assigned: target } as const };
    return draftId && draft && draft.threadId === briefing.ref.threadId ? (
      <Navigate to="/draft/$draftId" params={{ draftId }} state={state} replace />
    ) : (
      <Navigate
        to="/$environmentId/$threadId"
        params={buildThreadRouteParams(briefing.ref)}
        state={state}
        replace
      />
    );
  }
  return (
    <Navigate
      to="/$environmentId/$threadId"
      params={buildThreadRouteParams(target)}
      state={work ? { work } : {}}
      replace
    />
  );
}
