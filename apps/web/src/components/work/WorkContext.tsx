import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { AuthOrchestrationOperateScope, type ScopedThreadRef } from "@t3tools/contracts";
import {
  fileBasename,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { Navigate, useRouterState, useRouter } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useComposerDraftStore, type DraftId } from "~/composerDraftStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { useShownThreadRouteTarget } from "~/hooks/useShownThreadRouteTarget";
import { useRightPanelSheetLayout } from "~/hooks/useRightPanelSheetLayout";
import { selectSelectedRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import {
  readProjects,
  useDelegatedUnderParent,
  useProjects,
  useQuietThreadShell,
  useQuietThreadShells,
} from "~/state/entities";
import { useEnvironmentIdentities, usePrimaryEnvironmentId } from "~/state/environments";
import { isElectron } from "~/env";
import { useGT } from "gt-react";
import { readUnloadedThreadCount } from "~/state/olderSettledShelf";
import { useEnvironmentScopeDenied } from "~/state/session";
import { useEnvironmentShellStatus } from "~/state/shell";
import { buildThreadRouteParams } from "~/threadRoutes";
import { getAppModalReturnWork } from "../sidebar/mainAppLocation";
import { useSnoozeWakeClock } from "../Sidebar.logic";
import { useSidebarMobile } from "../ui/sidebar";
import {
  contains,
  folderKey,
  matchesThread,
  owningProject,
  parentFolder,
  projectFolder,
  projectRef,
  recoverWorkDraft,
  rollup,
  taskRef,
  projectLabel,
  workDraftKey,
  workstreams,
  type Folder,
} from "./workRollup";

interface WorkLocation {
  readonly view: "home" | "task" | "review" | "delegate";
  readonly home: Folder;
  readonly file?: string;
  readonly briefing?: Conversation;
  readonly assigned?: ScopedThreadRef;
}

declare module "@tanstack/react-router" {
  interface HistoryState {
    work?: WorkLocation;
  }
}

interface Conversation {
  readonly assigned?: ScopedThreadRef;
  readonly ref: ScopedThreadRef;
  readonly draftId: DraftId | null;
}

const isAvailable = (project: EnvironmentProject) =>
  project.archivedAt == null && !project.isScratch;
const currentOwner = (folder: Folder) => owningProject(readProjects().filter(isAvailable), folder);

function useWorkNavigation(enabled: boolean) {
  const router = useRouter();

  const { setOpenMobile } = useSidebarMobile();
  const newThread = useNewThreadHandler();
  const { shownTarget, modalOpen } = useShownThreadRouteTarget();
  // While loading, matches still refer to the previous page. Once committed, use the new
  // history entry immediately, including the first render after draft promotion.
  const routed = useRouterState({
    select: (state) =>
      (state.isLoading && state.resolvedLocation ? state.resolvedLocation : state.location).state
        .work,
  });
  const historyEntry = modalOpen ? getAppModalReturnWork() : routed;
  const draftId = enabled && shownTarget?.kind === "draft" ? shownTarget.draftId : null;
  const draft = useComposerDraftStore((store) => draftId && store.getDraftSession(draftId));
  const redirect = useComposerDraftStore(
    (store) => draftId && store.getPromotedDraftRedirect(draftId),
  );
  const serverRef = enabled && shownTarget?.kind === "server" ? shownTarget.threadRef : redirect;
  const activeRef = draft ? scopeThreadRef(draft.environmentId, draft.threadId) : serverRef;
  const thread = useQuietThreadShell(serverRef);
  const loadedProjects = useProjects();
  const projects = enabled ? loadedProjects.filter(isAvailable) : [];
  const active = thread ?? draft;
  const project =
    active &&
    projects.find(
      (candidate) =>
        candidate.environmentId === active.environmentId && candidate.id === active.projectId,
    );
  const location: WorkLocation | undefined =
    historyEntry ??
    (draft && project
      ? (recoverWorkDraft(draft.logicalProjectKey, project) ?? undefined)
      : undefined);
  const threads = useQuietThreadShells(false, enabled);
  const underParent = useDelegatedUnderParent();
  const now = useNowMinute();
  const wake = useSnoozeWakeClock(threads);
  const streams = workstreams(
    projects,
    threads,
    underParent,
    new Date(Math.max(Date.parse(now), wake)).toISOString(),
  );
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const narrow = useRightPanelSheetLayout();
  const [openSheet, setOpenSheet] = useState<string | null>(null);
  const [activity, setActivity] = useState(false);
  const [filesRevision, setFilesRevision] = useState(0);
  const memory = useRef(new Map<string, Conversation>());
  const scroll = useRef(new Map<string, number>());
  const home =
    project &&
    (location?.home.environmentId === project.environmentId &&
    owningProject(projects, location.home)
      ? location.home
      : draft
        ? projectFolder(project)
        : parentFolder(projects, project));
  const status = useEnvironmentShellStatus(home?.environmentId ?? null);
  const readOnly = useEnvironmentScopeDenied(
    project?.environmentId ?? null,
    AuthOrchestrationOperateScope,
  );
  const view =
    thread && (location?.view === "review" || (location?.view === "delegate" && !location.briefing))
      ? "task"
      : (location?.view ?? (draft && !draft.worktreePath && !draft.group ? "home" : "task"));
  const coordinator = !home || view === "home" || view === "delegate";
  const briefing =
    view === "home" && activeRef
      ? { ref: activeRef, draftId, ...(location?.assigned ? { assigned: location.assigned } : {}) }
      : location?.briefing;
  const overview = home ? rollup(streams, home, briefing?.ref) : null;

  const request =
    thread?.source.pendingRuntimeRequest?.id ??
    thread?.pendingSubagentRequest ??
    (thread?.hasPendingApprovals ||
    thread?.hasPendingUserInput ||
    thread?.hasActionableProposedPlan ||
    thread?.pendingGuestMessageCount
      ? "pending"
      : null);
  const sheetKey = JSON.stringify([activeRef?.environmentId, activeRef?.threadId, request]);
  const threadId = thread?.id;
  const environmentId = thread?.environmentId;
  const foldedPanel = useRef<{ key: string; revision: number } | null>(null);
  const setSheet = (open: boolean) => {
    // Evidence can restore the file we folded for a request. An explicit close
    // or a tool tab should still lead to the file picker.
    if (
      open &&
      !coordinator &&
      activeRef &&
      foldedPanel.current?.key === scopedThreadKey(activeRef)
    ) {
      const panel = useRightPanelStore.getState();
      if (
        foldedPanel.current.revision === panel.getUserActionRevision(activeRef) &&
        selectSelectedRightPanelSurface(panel.byThreadKey, activeRef)?.kind === "file"
      ) {
        foldedPanel.current = null;
        panel.show(activeRef);
        return;
      }
    }
    setOpenSheet(open ? sheetKey : null);
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep real requests above the sheet and restore the reader on widening unless someone changed it.
  useEffect(() => {
    if (!environmentId || !threadId) return;
    const ref = scopeThreadRef(environmentId, threadId);
    const key = scopedThreadKey(ref);
    const panel = useRightPanelStore.getState();
    const shown = panel.byThreadKey[key];
    if (!narrow && foldedPanel.current?.key === key) {
      if (
        shown?.surfaces.length &&
        foldedPanel.current.revision === panel.getUserActionRevision(ref)
      )
        panel.show(ref);
      foldedPanel.current = null;
    }
    if (!request) return;
    if (narrow) setOpenMobile(false);
    if (shown?.maximized) panel.setMaximized(ref, false);
    if (shown?.isOpen && narrow) {
      panel.close(ref);
      foldedPanel.current = { key, revision: panel.getUserActionRevision(ref) };
    }
  }, [request, environmentId, threadId, narrow, setOpenMobile]);

  const remember = () => {
    if (home && briefing) {
      memory.current.set(folderKey(home), briefing);
    }
    setOpenMobile(false);
    setSheet(false);
  };

  const toggle = (key: string, open: boolean) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (open) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const navigationState = (work: WorkLocation) => ({
    work:
      work.view !== "home" && briefing?.ref.environmentId === work.home.environmentId
        ? { ...work, briefing }
        : work,
  });

  const show = (target: Conversation, work: WorkLocation, replace = false) => {
    const state = navigationState(work);
    if (target.draftId && useComposerDraftStore.getState().getDraftSession(target.draftId)) {
      return router.navigate({
        to: "/draft/$draftId",
        params: { draftId: target.draftId },
        state,
        replace,
      });
    }
    return router.navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(target.ref),
      state,
      replace,
    });
  };

  const start = async (folder: Folder, work: WorkLocation, prompt?: string, replace = false) => {
    const owner = currentOwner(folder);
    if (!owner) return null;
    const ref = projectRef(owner);
    const draftKey = workDraftKey(owner, folder, work.view, work.file);
    const stored = useComposerDraftStore.getState().getDraftSessionByLogicalProjectKey(draftKey);
    if (
      stored &&
      !stored.promotedTo &&
      stored.environmentId === owner.environmentId &&
      stored.projectId === owner.id
    ) {
      const target = {
        ref: scopeThreadRef(stored.environmentId, stored.threadId),
        draftId: stored.draftId,
      };
      await show(target, work, replace);
      return target;
    }
    const opened = await newThread(ref, {
      envMode: "local",
      startFromOrigin: false,
      draftKey,
      navigationState: navigationState(work),
      replace,
      ...(prompt ? { prompt } : {}),
    });
    return (
      opened && {
        ref: scopeThreadRef(owner.environmentId, opened.threadId),
        draftId: opened.draftId,
      }
    );
  };

  const coordinate = async (folder: Folder, replace = false) => {
    const owner = currentOwner(folder);
    if (!owner) return null;
    remember();
    const work = { view: "home", home: folder } as const;
    const key = folderKey(folder);
    if (replace) toggle(key, true);
    const saved =
      location?.briefing && folderKey(location.home) === key
        ? location.briefing
        : memory.current.get(key);
    if (saved) {
      const session =
        saved.draftId && useComposerDraftStore.getState().getDraftSession(saved.draftId);
      const existing =
        session || threads.find((t) => matchesThread(t, saved.ref) && t.archivedAt === null);
      if (
        existing &&
        (!session ||
          !session.logicalProjectKey.startsWith('["work",') ||
          session.logicalProjectKey === workDraftKey(owner, folder, "home")) &&
        existing.projectId === owner.id &&
        existing.environmentId === owner.environmentId
      ) {
        await show(saved, saved.assigned ? { ...work, assigned: saved.assigned } : work, replace);
        return saved;
      }
    }
    const relative = workspaceRelativeFilePath(folder.path, owner.workspaceRoot);
    const target = await start(
      folder,
      work,
      relative && relative !== "." ? `${serializeComposerFileLink(relative)} ` : undefined,
      replace,
    );
    if (target) memory.current.set(key, target);
    return target;
  };

  const returnFolder = (destination: EnvironmentProject) =>
    home?.environmentId === destination.environmentId ? home : parentFolder(projects, destination);

  const focus = (next: EnvironmentThreadShell, file?: string) => {
    const owner = projects.find(
      (p) => p.environmentId === next.environmentId && p.id === next.projectId,
    );
    if (!owner) return false;
    remember();
    const ref = taskRef(next);
    if (file) useRightPanelStore.getState().openFile(ref, file);
    void show({ ref, draftId: null }, { view: "task", home: returnFolder(owner) });
    return true;
  };

  const resume = (next: EnvironmentThreadShell) => {
    if (
      !home ||
      !project ||
      folderKey(home) !== folderKey(projectFolder(project)) ||
      next.projectId !== project.id ||
      next.environmentId !== project.environmentId
    )
      return;
    remember();
    void show({ ref: taskRef(next), draftId: null }, { view: "home", home });
  };
  const delegate = (destination: EnvironmentProject) => {
    const folder = projectFolder(destination);
    if (
      readOnly ||
      status !== "live" ||
      !home ||
      !contains(home, folder) ||
      owningProject(projects, folder) !== destination
    )
      return;
    remember();
    void start(folder, { view: "delegate", home });
  };

  const selectFolder = (folder: Folder) => {
    const direct = streams.find((s) => folderKey(projectFolder(s.project)) === folderKey(folder));
    const known = memory.current.get(folderKey(folder));
    const primary = direct?.tasks.find(
      ({ thread, status }) =>
        status && !matchesThread(thread, known?.ref) && !matchesThread(thread, briefing?.ref),
    );
    if (
      primary &&
      !(primary.thread.pinnedAt && primary.status?.section === "done" && !known) &&
      !projects.some((p) => p !== direct?.project && contains(folder, projectFolder(p)))
    ) {
      focus(primary.thread);
    } else {
      toggle(folderKey(folder), true);
      void coordinate(folder);
    }
  };

  const review = async (folder: Folder, name: string) => {
    const owner = currentOwner(folder);
    if (!owner) return;
    const path = workspaceRelativeFilePath(
      resolveWorkspaceFilePath(name, folder.path),
      owner.workspaceRoot,
    );
    if (!path || path === ".") return;
    // A task sharing this directory does not establish which file it used.
    remember();
    const target = await start(
      folder,
      { view: "review", home: returnFolder(owner), file: path },
      `${serializeComposerFileLink(path)} `,
    );
    if (target) useRightPanelStore.getState().openFile(target.ref, path);
  };

  const openEvidence = (path: string) => {
    if (!activeRef) return;
    setOpenMobile(false);
    setSheet(false);
    useRightPanelStore.getState().openFile(activeRef, path);
  };

  const restoreScroll = (key: string) => (node: HTMLElement | null) => {
    if (!node) return;
    node.scrollTop = scroll.current.get(key) ?? 0;
    const save = () => scroll.current.set(key, node.scrollTop);
    node.addEventListener("scroll", save);
    return () => node.removeEventListener("scroll", save);
  };

  if (!enabled) return null;

  return {
    activeRef,
    draftId,
    thread,
    project,
    projects,
    streams,
    home,
    view,
    coordinator,
    overview,
    location,
    projectLabel: (target: EnvironmentProject) => projectLabel(projects, target),
    scopeName:
      home && project && folderKey(projectFolder(project)) === folderKey(home)
        ? projectLabel(projects, project)
        : home && fileBasename(home.path),
    live: status === "live",
    readOnly,
    partial:
      home &&
      coordinator &&
      readUnloadedThreadCount(
        projects.filter((p) => contains(home, projectFolder(p))),
        threads,
      ) > 0,
    selectFolder,
    coordinate,
    focus,
    review,
    resume,
    delegate,
    openEvidence,
    filesRevision,
    refreshFiles: () => setFilesRevision((revision) => revision + 1),
    briefing,
    assigned: threads.find((thread) => matchesThread(thread, location?.assigned)),
    expanded,
    toggle,
    restoreScroll,
    sheet: openSheet === sheetKey,
    setSheet,
    activity,
    setActivity,
    pending: request !== null,
    file: location?.file,
    fileRoot: active?.worktreePath ?? project?.workspaceRoot,
  };
}

type WorkNavigation = ReturnType<typeof useWorkNavigation>;
const WorkContext = createContext<WorkNavigation>(null);

export function WorkProvider({ children }: { children: ReactNode }) {
  const enabled = useClientSettings((s) => s.interfaceMode === "work");
  const navigation = useWorkNavigation(enabled);
  return <WorkContext value={navigation}>{children}</WorkContext>;
}

export function useWorkEnvironments() {
  const gt = useGT();
  const identities = useEnvironmentIdentities();
  const primary = usePrimaryEnvironmentId();
  return identities.map(({ environmentId, label }) => {
    const others = identities.filter(
      (other) => other.environmentId !== environmentId && other.label === label,
    );
    if (!others.length) return { environmentId, label };
    if (isElectron && environmentId === primary) return { environmentId, label: gt`This device` };
    return {
      environmentId,
      label:
        isElectron && others.every((other) => other.environmentId === primary)
          ? label
          : label + " · " + environmentId.slice(0, 8),
    };
  });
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

export type Work = NonNullable<WorkNavigation>;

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
