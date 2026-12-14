import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import { filterVisibleThreadListThreads } from "@t3tools/client-runtime/state/thread-list";
import { effectiveSnoozed, hasQueuedTurnStart } from "@t3tools/client-runtime/state/thread-settled";
import { resolveThreadListStatus } from "@t3tools/client-runtime/state/thread-status";
import {
  FILESYSTEM_METADATA_BATCH_LIMIT,
  FILESYSTEM_METADATA_PATH_MAX_LENGTH,
  type ScopedThreadRef,
  type ThreadId,
} from "@t3tools/contracts";
import { threadTitleTextFromPrompt } from "@t3tools/client-runtime/operations";
import { truncate } from "@t3tools/shared/String";
import { backgroundWorkHoldsCompletion } from "@t3tools/shared/orchestrationV2PendingBackgroundWork";
import {
  fileBasename,
  isHostPath,
  isAbsolutePath,
  isNetworkPath,
  isSameOrInsideProjectPath,
  isWindowsAbsolutePath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import {
  extractMarkdownLinkHrefs,
  resolveMarkdownFileLink,
  resolveMarkdownFileLinkTarget,
} from "@t3tools/shared/markdownLinks";
import * as DateTime from "effect/DateTime";
import type { RightPanelSurface } from "~/rightPanelStore";
import { fileBreadcrumbParent } from "../files/filePath";
import { folderKey, workDraftKey, type Folder } from "./workDraft";

export { folderKey, workDraftKey, type Folder };

const dotSegment = /(?:^|[/\\])\.{1,2}(?:[/\\]|$)/;

export type Section = "attention" | "working" | "done";
export const projectFolder = (project: EnvironmentProject): Folder => ({
  environmentId: project.environmentId,
  path: project.workspaceRoot,
});
export const projectRef = (project: EnvironmentProject) =>
  scopeProjectRef(project.environmentId, project.id);
export const taskRef = (thread: EnvironmentThreadShell) =>
  scopeThreadRef(thread.environmentId, thread.id);
/** A draft opened from Code or a direct URL may have no matching history entry. */
export function recoverWorkDraft(key: string, project: EnvironmentProject) {
  if (!key.startsWith('["work",')) return null;
  try {
    const parts: unknown = JSON.parse(key);
    if (!Array.isArray(parts) || typeof parts[3] !== "string") return null;
    const [, view, , , file]: unknown[] = parts;
    const folder: string = parts[3];
    const scope: unknown = JSON.parse(folder);
    if (!Array.isArray(scope) || typeof scope[1] !== "string") return null;
    const home = { environmentId: project.environmentId, path: scope[1] };
    // Round-trip with the real owner. A renamed project, different host or path escape
    // must never acquire a briefing just because the draft is still on the device.
    if (!contains(projectFolder(project), home)) return null;
    if (view === "home" || view === "delegate") {
      if (view === "delegate" && folder !== folderKey(projectFolder(project))) return null;
      return key === workDraftKey(project, home, view) ? ({ view, home } as const) : null;
    }
    if (
      view !== "review" ||
      typeof file !== "string" ||
      !file ||
      isHostPath(file) ||
      dotSegment.test(file)
    )
      return null;
    const parent = fileBreadcrumbParent(file);
    const path = parent
      ? resolveWorkspaceFilePath(parent, project.workspaceRoot)
      : project.workspaceRoot;
    return folder === folderKey({ ...home, path }) &&
      key === workDraftKey(project, home, view, file)
      ? ({ view: "review", home, file } as const)
      : null;
  } catch {
    return null;
  }
}

export function contains(folder: Folder, target: Folder) {
  return (
    folder.environmentId === target.environmentId &&
    !dotSegment.test(target.path) &&
    isSameOrInsideProjectPath(folder.path, target.path) &&
    workspaceRelativeFilePath(target.path, folder.path) !== null
  );
}

export function owningProject(projects: readonly EnvironmentProject[], folder: Folder) {
  const matches = projects
    .filter((project) => contains(projectFolder(project), folder))
    .sort((a, b) => b.workspaceRoot.length - a.workspaceRoot.length);
  const first = matches[0];
  return !first ||
    (matches[1] && folderKey(projectFolder(first)) === folderKey(projectFolder(matches[1])))
    ? null
    : first;
}

export function workspaceRootFor(
  projects: readonly EnvironmentProject[],
  project: EnvironmentProject,
) {
  const folder = projectFolder(project);
  return (
    projects
      .filter((candidate) => contains(projectFolder(candidate), folder))
      .sort((a, b) => a.workspaceRoot.length - b.workspaceRoot.length)[0] ?? project
  );
}

export const instructionsFile = "Instructions.md";

/** Walk the one authorized path, never siblings or the user's home directory above it. */
export function instructionPaths(ceiling: string, root: string) {
  const paths: string[] = [];
  const scopes: string[] = [];
  if (
    [ceiling, root].some(
      (path) =>
        !isAbsolutePath(path) ||
        isNetworkPath(path) ||
        /[/\\]{2}|(?:^|[/\\])\.\.?(?:[/\\]|$)|[\0-\x1f]/.test(path),
    )
  )
    return { paths, scopes, limited: true };
  const route = workspaceRelativeFilePath(root, ceiling);
  if (!route || (route !== "." && !workpaperPath(route, ceiling)))
    return { paths, scopes, limited: true };
  const folders = route === "." ? [] : route.split("/");
  if (folders.some((part) => !part || part.trim() !== part || part.toLowerCase() === ".git"))
    return { paths, scopes, limited: true };
  // Leave room for the root and the closest folders in a single metadata request.
  const names = [instructionsFile, "AGENTS.md", "CLAUDE.md"];
  const levels = Math.floor(FILESYSTEM_METADATA_BATCH_LIMIT / names.length);
  let limited = folders.length >= levels;
  for (let depth = 0; depth <= folders.length; depth++) {
    if (depth && depth <= folders.length - levels + 1) continue;
    const folder = depth
      ? resolveWorkspaceFilePath(folders.slice(0, depth).join("/"), ceiling)
      : ceiling;
    scopes.push(folder);
    for (const name of names) {
      const file = resolveWorkspaceFilePath(name, folder);
      if (file.length <= FILESYSTEM_METADATA_PATH_MAX_LENGTH) paths.push(file);
      else limited = true;
    }
  }
  return { paths, scopes, limited };
}

/** Include only as much of the actual path as needed to distinguish like-named projects. */
export function projectLabel(projects: readonly EnvironmentProject[], target: EnvironmentProject) {
  const duplicates = projects.filter(
    (p) =>
      p.environmentId === target.environmentId && p.id !== target.id && p.title === target.title,
  );
  if (!duplicates.length) return target.title;
  return distinctLocation(
    target.workspaceRoot,
    duplicates.map((p) => p.workspaceRoot),
    2,
  );
}

function distinctLocation(path: string, peers: string[], minimum: number) {
  const parts = (name: string) =>
    name.split(isWindowsAbsolutePath(name) ? /[/\\]/ : "/").filter(Boolean);
  const own = parts(path);
  const others = peers.map(parts);
  for (let length = minimum; length < own.length; length++) {
    const tail = own.slice(-length).join("/");
    if (others.every((other) => other.slice(-length).join("/") !== tail)) return tail;
  }
  return path;
}

/** File tabs mix absolute paths and paths relative to this task's checkout.
 * A filename alone can't distinguish identical statements in different periods. */
export function fileTabFolders(surfaces: readonly RightPanelSurface[], root?: string) {
  if (!root || surfaces.length < 2) return;
  const groups = new Map<string, Map<string, string>>();
  for (const file of surfaces) {
    if (file.kind !== "file" || file.attachment) continue;
    const path = resolveWorkspaceFilePath(file.relativePath, root);
    const name = fileBasename(path);
    const key = name.normalize("NFC").toLowerCase();
    const group = groups.get(key) ?? new Map<string, string>();
    group.set(file.id, path.slice(0, -name.length));
    groups.set(key, group);
  }
  const folders = new Map<string, string>();
  for (const group of groups.values()) {
    if (group.size < 2) continue;
    for (const [id, path] of group) {
      const peers = Array.from(group.values()).filter((other) => other !== path);
      folders.set(id, distinctLocation(path, peers, 1).normalize("NFC"));
    }
  }
  return folders.size ? folders : undefined;
}

export function parentFolder(projects: readonly EnvironmentProject[], project: EnvironmentProject) {
  const folder = projectFolder(project);
  const parent = owningProject(
    projects.filter((p) => p.id !== project.id),
    folder,
  );
  return parent ? projectFolder(parent) : folder;
}

/** Keep a narrower selection, but don't carry an entire portfolio into a task's sidebar. */
export function threadScope(
  projects: readonly EnvironmentProject[],
  home: Folder,
  project: EnvironmentProject,
) {
  const parent = parentFolder(projects, project);
  return contains(parent, home) && contains(home, projectFolder(project)) ? home : parent;
}

export function matchesThread(thread: EnvironmentThreadShell, ref?: ScopedThreadRef | null) {
  return ref?.environmentId === thread.environmentId && ref.threadId === thread.id;
}

/** A tab can also hold a host path. Keep references inside the draft's own checkout. */
export function workpaperPath(file: string, root: string) {
  if (!file || dotSegment.test(file) || /[\r\n]/.test(file)) return null;
  const path = workspaceRelativeFilePath(resolveWorkspaceFilePath(file, root), root);
  return path && path !== "." && path === path.trim() && !isHostPath(path) ? path : null;
}

/** An open tab outside the requested folder is not part of a briefing.
 * Only explicitly selected procedures can come from above it. */
export function briefingSource(path: string, root: string, folder: string) {
  const file = workpaperPath(path, root);
  return file && workpaperPath(resolveWorkspaceFilePath(file, root), folder) ? file : null;
}

/** Expand only an exact native placeholder copied from the initial prompt. The underlying
 * title (including a manual rename) is never changed. Don't page in history for a heading. */
export function taskHeading(title: string, initial: string | undefined) {
  if (!initial || !title.endsWith("...")) return title;
  const text = threadTitleTextFromPrompt(initial.slice(0, 4096));
  if (text === title || truncate(text) !== title) return title;
  const line = threadTitleTextFromPrompt(initial.split("\n", 1)[0]?.slice(0, 512) ?? "");
  const first = new Intl.Segmenter(undefined, { granularity: "sentence" })
    .segment(line)
    .containing(0);
  return first && first.segment.trim().length >= 18 ? first.segment.trim() : title;
}

/** Only infer a reader target from an actual link inside this checkout. */
export function linkedFiles(text: string, cwd: string) {
  const paths = new Set<string>();
  for (const href of extractMarkdownLinkHrefs(text)) {
    const absolute = resolveMarkdownFileLinkTarget(href, cwd);
    if (!absolute) continue;
    const path = workpaperPath(absolute, cwd);
    if (path) paths.add(path);
  }
  return [...paths];
}

/** Inspect only direct, local Markdown links in the visible document. Never follow
 * another document or contact a URL. The same paths are offered, unchecked, at handoff. */
export function paperLinks(text: string, absolute: string, scope: string) {
  const file = workpaperPath(absolute, scope);
  if (!file || isNetworkPath(scope)) return { paths: [], limited: false };
  const parent = fileBreadcrumbParent(file);
  const base = parent ? resolveWorkspaceFilePath(parent, scope) : scope;
  const files = new Set<string>();
  const max = 65536;
  let limited = text.length > max;
  for (const href of extractMarkdownLinkHrefs(text.slice(0, max))) {
    const link = resolveMarkdownFileLink(href, scope, base);
    if (!link || isHostPath(link.sourcePath) || isNetworkPath(link.sourcePath)) continue;
    const path = link.position.path;
    if (
      path === absolute ||
      path.length > 4096 ||
      /[\0-\x1f]/.test(path) ||
      !workpaperPath(path, scope)
    )
      continue;
    files.add(path);
    if (files.size > 16) {
      limited = true;
      break;
    }
  }
  return { paths: Array.from(files).slice(0, 16), limited };
}

function classify(thread: EnvironmentThreadShell, now: string) {
  const status = resolveThreadListStatus(thread);
  const request = thread.source.pendingRuntimeRequest;
  if (effectiveSnoozed(thread, { now })) return null;
  if (
    status === "approval" ||
    status === "input" ||
    status === "request" ||
    request?.kind === "auth_refresh"
  ) {
    return {
      section: "attention",
      reason: status === "approval" || status === "input" || status === "request" ? status : "auth",
      when: request
        ? DateTime.formatIso(request.createdAt)
        : (thread.pendingUserInputAt ?? thread.updatedAt),
      priority: 0,
    } as const;
  }
  if (thread.hasActionableProposedPlan) {
    return { section: "attention", reason: "plan", when: thread.updatedAt, priority: 0 } as const;
  }
  if (thread.settledOverride === "settled") return null;
  if (
    status === "limited" ||
    status === "failed" ||
    (thread.latestRun?.status === "failed" && status === "ready")
  ) {
    return {
      section: "attention",
      reason: status === "limited" ? "limited" : "failed",
      when: thread.latestRun?.completedAt ?? thread.updatedAt,
      priority: 1,
    } as const;
  }
  // A streaming chunk moves updatedAt. The run's start keeps its row under the pointer.
  const activeSince =
    thread.latestRun && !thread.latestRun.completedAt
      ? (thread.latestRun.startedAt ?? thread.latestRun.requestedAt ?? thread.updatedAt)
      : thread.updatedAt;
  if (status === "connecting" || status === "reconnecting" || status === "offline") {
    // Native connection status follows active runs. Losing a host creates no new decisions.
    return { section: "working", reason: status, when: activeSince, priority: 2 } as const;
  }
  const waiting =
    backgroundWorkHoldsCompletion(thread.pendingBackgroundTasks) ||
    (thread.runningSubagentCount ?? 0) > 0 ||
    thread.runtime?.status === "waiting" ||
    thread.blockedOnThreadWait === true;
  if (
    status === "preparing" ||
    status === "working" ||
    waiting ||
    hasQueuedTurnStart(thread, { now })
  ) {
    return {
      section: "working",
      reason: waiting ? "waiting" : "working",
      when: activeSince,
      priority: 2,
    } as const;
  }
  if (
    thread.latestRun?.status === "completed" &&
    thread.latestRun.completedAt !== null &&
    thread.runtime?.status !== "idle"
  ) {
    return {
      section: "done",
      reason: "done",
      when: thread.latestRun.completedAt,
      priority: 3,
    } as const;
  }
  return null;
}

export interface WorkTask {
  readonly thread: EnvironmentThreadShell;
  readonly status: ReturnType<typeof classify>;
}
export interface Workstream {
  readonly project: EnvironmentProject;
  readonly tasks: WorkTask[];
}

function compareTasks(a: WorkTask, b: WorkTask) {
  const rank = (a.status?.priority ?? 4) - (b.status?.priority ?? 4);
  if (rank !== 0) return rank;
  const byTime = (a.status?.when ?? a.thread.updatedAt).localeCompare(
    b.status?.when ?? b.thread.updatedAt,
  );
  return a.status?.section === "attention" ? byTime : -byTime;
}

/** Give requests and doubtful evidence first claim on a small, visible set of links.
 * Share the remaining space between outcomes and active runs. */
export function briefingTasks(
  rows: readonly Workstream[],
  review?: ReadonlySet<ThreadId>,
  unread?: ReadonlySet<ThreadId>,
) {
  const limit = 8;
  const rank = ({ status, thread }: WorkTask) =>
    status?.section === "attention"
      ? status.priority
      : review?.has(thread.id)
        ? 2
        : unread?.has(thread.id) && status?.section === "done"
          ? 3
          : 4;
  const order = (a: WorkTask, b: WorkTask) => rank(a) - rank(b) || compareTasks(a, b);
  const candidates = rows
    .flatMap(({ project, tasks }) =>
      (review || unread ? tasks.toSorted(order) : tasks)
        .slice(0, 3)
        .map((task) => ({ ...task, project })),
    )
    .sort(order);
  const urgent: typeof candidates = [];
  const finished: typeof candidates = [];
  const active: typeof candidates = [];
  for (const item of candidates) {
    if (item.status?.section === "attention" || review?.has(item.thread.id)) urgent.push(item);
    else if (item.status?.section === "done") finished.push(item);
    else active.push(item);
  }
  const slots = Math.max(0, limit - urgent.length);
  const size = Math.max(slots - active.length, Math.ceil(slots / 2));
  return [...urgent, ...finished.slice(0, size), ...active].slice(0, limit);
}

/** A briefing is a snapshot. Only surface subsequent events with their own timestamp.
 * Renames, reads and thread updates are not evidence of a new request or run. */
export function sinceBriefing(rows: readonly Workstream[], completedAt: string) {
  const after = Date.parse(completedAt);
  return rows
    .flatMap(({ project, tasks }) =>
      tasks.flatMap(({ thread, status }) => {
        if (!status) return [];
        const run = thread.latestRun;
        const request = thread.source.pendingRuntimeRequest;
        // Older hosts may substitute the last thread edit for a missing completion time.
        const completed = thread.source.latestRunCompletedAt;
        let time = Number.NaN;
        if (status.section === "done" || status.reason === "failed") {
          if (completed) time = DateTime.toEpochMillis(completed);
        } else if (status.section === "working") {
          if (run?.startedAt) time = Date.parse(run.startedAt);
        } else if (request) {
          time = DateTime.toEpochMillis(request.createdAt);
        } else if (status.reason === "input" && thread.pendingUserInputAt) {
          time = Date.parse(thread.pendingUserInputAt);
        }
        return time > after ? [{ project, thread, status, time }] : [];
      }),
    )
    .sort((a, b) => b.time - a.time)
    .slice(0, 2);
}

/** Join by physical project id before any folder filtering. A nested project has one owner. */
export function workstreams(
  projects: readonly EnvironmentProject[],
  threads: readonly EnvironmentThreadShell[],
  delegatedUnderParent: ReadonlySet<string>,
  now: string,
) {
  const groups = new Map<string, Workstream>();
  for (const project of projects) {
    if (project.archivedAt == null)
      groups.set(scopedProjectKey(projectRef(project)), { project, tasks: [] });
  }
  const seen = new Set<string>();
  for (const thread of filterVisibleThreadListThreads(threads, { delegatedUnderParent })) {
    const key = scopedThreadKey(taskRef(thread));
    if (thread.deletedAt !== null || seen.has(key)) continue;
    seen.add(key);
    const group = groups.get(
      scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
    );
    group?.tasks.push({ thread, status: classify(thread, now) });
  }
  const streams = [...groups.values()].filter((group) => group.tasks.length > 0);
  for (const group of streams) group.tasks.sort(compareTasks);
  return streams;
}

export function rollup(
  streams: readonly Workstream[],
  scope: Folder,
  coordinator?: ScopedThreadRef | null,
) {
  const rows: Workstream[] = [];
  const counts = { attention: 0, working: 0, done: 0 };
  let ownRequest: WorkTask | null = null;
  for (const { project, tasks } of streams) {
    if (!contains(scope, projectFolder(project))) continue;
    const visible: WorkTask[] = [];
    for (const task of tasks) {
      if (!task.status) continue;
      if (matchesThread(task.thread, coordinator)) {
        if (task.status.section === "attention") ownRequest = task;
        continue;
      }
      counts[task.status.section]++;
      visible.push(task);
    }
    if (visible.length) rows.push({ project, tasks: visible });
  }
  rows.sort((a, b) => compareTasks(a.tasks[0]!, b.tasks[0]!));
  return { rows, counts, ownRequest, total: counts.attention + counts.working + counts.done };
}
