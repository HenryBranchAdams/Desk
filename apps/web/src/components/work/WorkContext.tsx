import { createContext, useContext, useState, type ReactNode, type ComponentProps } from "react";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { Navigate } from "@tanstack/react-router";
import { useComposerDraftStore } from "~/composerDraftStore";
import { buildThreadRouteParams } from "~/threadRoutes";
import type { Work } from "./WorkMode";

export type { Work };
const WorkContext = createContext<Work | null>(null);

// The route owns Work's lifetime. Its sidebar and conversation share the publication.
export const WorkPublisher = createContext<((work: Work | null) => void) | null>(null);

export function WorkProvider({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const [work, publish] = useState<Work | null>(null);
  return (
    <WorkPublisher value={enabled ? publish : null}>
      <WorkContext value={enabled ? work : null}>{children}</WorkContext>
    </WorkPublisher>
  );
}

export function WorkSidebar() {
  const work = useWork();
  return work ? <work.ui.Sidebar work={work} /> : null;
}

/** The existing preview owns the document; Work only checks links in what is on screen. */
export function WorkDocumentLinks({
  threadRef,
  ...props
}: {
  threadRef: ScopedThreadRef;
  path: string;
  contents: string;
  revision: number;
}) {
  const work = useThreadWork(threadRef);
  return work ? <work.ui.PaperLinks work={work} {...props} /> : null;
}

export function WorkDocumentFailure(props: ComponentProps<Work["ui"]["PaperFailure"]>) {
  const work = useWork();
  return work ? <work.ui.PaperFailure {...props} /> : <p role="alert">{props.message}</p>;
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
