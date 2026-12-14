import { scopeThreadRef, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import {
  AuthOrchestrationOperateScope,
  type ScopedThreadRef,
  type ThreadContextRecord,
  type ThreadGroup,
} from "@t3tools/contracts";
import {
  fileBasename,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { useRouterState, useRouter } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  composerDraftHasUserContent,
  useComposerDraftStore,
  type ComposerThreadDraftState,
  type DraftId,
} from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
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
import { readUnloadedThreadCount } from "~/state/olderSettledShelf";
import { useEnvironmentScopeDenied } from "~/state/session";
import { useEnvironmentShellStatus } from "~/state/shell";
import { buildThreadRouteParams } from "~/threadRoutes";
import { getAppModalReturnWork } from "../sidebar/mainAppLocation";
import { onlyWorkReference } from "./workDraft";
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
  fileTabFolders,
  workDraftKey,
  workstreams,
  workspaceRootFor,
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

function requestFor(thread: EnvironmentThreadShell | null) {
  return (
    thread?.source.pendingRuntimeRequest?.id ??
    thread?.pendingSubagentRequest ??
    (thread?.hasPendingApprovals ||
    thread?.hasPendingUserInput ||
    thread?.hasActionableProposedPlan ||
    thread?.pendingGuestMessageCount
      ? "pending"
      : null)
  );
}

export function useWorkNavigation() {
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
  const draftId = shownTarget?.kind === "draft" ? shownTarget.draftId : null;
  const draft = useComposerDraftStore((store) => draftId && store.getDraftSession(draftId));
  const redirect = useComposerDraftStore(
    (store) => draftId && store.getPromotedDraftRedirect(draftId),
  );
  const serverRef = shownTarget?.kind === "server" ? shownTarget.threadRef : redirect;
  const activeRef = draft ? scopeThreadRef(draft.environmentId, draft.threadId) : serverRef;
  const thread = useQuietThreadShell(serverRef);
  const loadedProjects = useProjects();
  const projects = loadedProjects.filter(isAvailable);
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
  const threads = useQuietThreadShells();
  const underParent = useDelegatedUnderParent();
  const now = useNowMinute();
  const wake = useSnoozeWakeClock(threads);
  const streams = workstreams(
    projects,
    threads,
    underParent,
    new Date(Math.max(Date.parse(now), wake)).toISOString(),
  );
  const [expanded, setExpanded] = useState<ReadonlyMap<string, boolean>>(new Map());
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

  const request = requestFor(thread);
  const sheetKey = JSON.stringify([activeRef?.environmentId, activeRef?.threadId, request]);
  const openingEvidence = useRef<string | null>(null);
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

  // Decisions and returned drafts must be visible. Keep all reader tabs, and
  // remember the active one so Evidence can reopen it with a single tap.
  const revealConversation = useStableCallback((ref: ScopedThreadRef) => {
    const key = scopedThreadKey(ref);
    const panel = useRightPanelStore.getState();
    const shown = panel.byThreadKey[key];
    if (narrow) setOpenMobile(false);
    if (shown?.maximized) panel.setMaximized(ref, false);
    if (shown?.isOpen && narrow) {
      panel.close(ref);
      foldedPanel.current = { key, revision: panel.getUserActionRevision(ref) };
    }
  });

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
    // Opening a cited file for an existing question is deliberate. Fold for any
    // subsequent request, or when entering a task without choosing a file.
    const showEvidence = openingEvidence.current === sheetKey;
    openingEvidence.current = null;
    if (request && !showEvidence) revealConversation(ref);
  }, [request, sheetKey, environmentId, threadId, narrow, revealConversation]);

  const remember = () => {
    if (home && briefing) {
      memory.current.set(folderKey(home), briefing);
    }
    setOpenMobile(false);
    setSheet(false);
  };

  const toggle = (key: string, open: boolean) => {
    setExpanded((current) => new Map(current).set(key, open));
  };

  const navigationState = (work: WorkLocation) => ({
    work:
      work.view !== "home" && briefing && home && folderKey(home) === folderKey(work.home)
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

  const start = async (
    folder: Folder,
    work: WorkLocation,
    prompt?: string,
    replace = false,
    assignment?: { link?: ThreadContextRecord; group?: ThreadGroup },
  ) => {
    const owner = currentOwner(folder);
    if (!owner) return null;
    const ref = projectRef(owner);
    const draftKey = workDraftKey(owner, folder, work.view, work.file);
    const store = useComposerDraftStore.getState();
    const stored = store.getDraftSessionByLogicalProjectKey(draftKey, assignment?.group?.id);
    if (
      prompt &&
      assignment &&
      stored &&
      !stored.promotedTo &&
      composerDraftHasUserContent(store.getComposerDraft(stored.draftId))
    )
      return null;
    if (
      stored &&
      !(assignment && prompt) &&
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
      ...(assignment?.link ? { promptThread: assignment.link } : {}),
      ...(assignment?.group ? { group: assignment.group } : {}),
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
    home && contains(home, projectFolder(destination)) ? home : parentFolder(projects, destination);

  const focus = (next: EnvironmentThreadShell, file?: string) => {
    const owner = projects.find(
      (p) => p.environmentId === next.environmentId && p.id === next.projectId,
    );
    if (!owner) return false;
    remember();
    const ref = taskRef(next);
    if (file) {
      openingEvidence.current = JSON.stringify([ref.environmentId, ref.threadId, requestFor(next)]);
      useRightPanelStore.getState().openFile(ref, file);
    }
    void show({ ref, draftId: null }, { view: "task", home: returnFolder(owner) });
    return true;
  };

  // A user can choose an existing conversation on any client. Its own project
  // determines the briefing scope, even if we arrived from a parent folder.
  const canResume = (next: EnvironmentThreadShell) =>
    !!project &&
    !next.worktreePath &&
    next.source.lineage.relationshipToParent !== "subagent" &&
    next.projectId === project.id &&
    next.environmentId === project.environmentId &&
    owningProject(projects, projectFolder(project))?.id === project.id;

  const resume = (next: EnvironmentThreadShell) => {
    if (!project || !canResume(next)) return;
    remember();
    void show(
      { ref: taskRef(next), draftId: null },
      { view: "home", home: projectFolder(project) },
    );
  };
  const delegate = async (
    destination: EnvironmentProject,
    prompt?: string,
    link?: ThreadContextRecord,
    group?: ThreadGroup,
  ) => {
    const folder = projectFolder(destination);
    if (
      readOnly ||
      status !== "live" ||
      !home ||
      !contains(home, folder) ||
      owningProject(projects, folder) !== destination ||
      currentOwner(folder)?.id !== destination.id
    )
      return;
    remember();
    return start(folder, { view: "delegate", home }, prompt, false, {
      ...(link ? { link } : {}),
      ...(group ? { group } : {}),
    });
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

  return {
    activeRef,
    modalOpen,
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
    fileTabFolders,
    needsInstruction: (composer: ComposerThreadDraftState) =>
      !!draft && !!project && onlyWorkReference(draft.logicalProjectKey, composer, project),
    projectLabel: (target: EnvironmentProject) => projectLabel(projects, target),
    scopeName:
      home && project && folderKey(projectFolder(project)) === folderKey(home)
        ? projectLabel(projects, project)
        : home && fileBasename(home.path),
    live: status === "live",
    readOnly,
    partialOn: (id: EnvironmentProject["environmentId"]) =>
      readUnloadedThreadCount(
        projects.filter((p) => p.environmentId === id),
        threads,
      ) > 0,
    partial:
      home &&
      coordinator &&
      readUnloadedThreadCount(
        projects.filter((p) => contains(home, projectFolder(p))),
        threads,
      ) > 0,
    selectFolder,
    coordinate,
    startIn: (recent: EnvironmentProject) =>
      coordinate(projectFolder(workspaceRootFor(projects, recent)), true),
    focus,
    review,
    canResume,
    resume,
    resumeDraft: (id: DraftId) => {
      if (!useComposerDraftStore.getState().getDraftSession(id)) return;
      remember();
      // The native key carries this draft's own folder, independent of the open scope.
      void router.navigate({ to: "/draft/$draftId", params: { draftId: id }, state: {} });
    },
    delegate,
    revealConversation,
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
    // Bound cross-folder lookups to this host and workspace. A checkout is its own boundary.
    workspaceRoot:
      active?.worktreePath ??
      (project ? workspaceRootFor(projects, project).workspaceRoot : undefined),
  };
}
