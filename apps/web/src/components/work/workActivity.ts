import { groupBy } from "effect/Array";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { hasUnseenCompletion } from "@t3tools/client-runtime/state/thread-status";
import type {
  EnvironmentId,
  FilesystemEntryMetadata,
  OrchestrationV2RecentRun as Run,
  ThreadId,
} from "@t3tools/contracts";
import {
  isNetworkPath,
  normalizeProjectPathForComparison,
  resolveWorkspaceFilePath,
} from "@t3tools/shared/path";
import * as DateTime from "effect/DateTime";
import {
  contains,
  instructionPaths,
  matchesThread,
  projectFolder,
  workspaceRootFor,
  workpaperPath,
  type WorkTask,
} from "./workRollup";
import type { useWorkNavigation } from "./useWorkNavigation";

type Navigation = ReturnType<typeof useWorkNavigation>;
export type Task = WorkTask & { readonly project: EnvironmentProject };
export type Activity = ReadonlyMap<ThreadId, readonly Run[]>;
export type Stats = ReadonlyMap<string, FilesystemEntryMetadata | null>;

export function decisions(work: Navigation) {
  const { overview, projects, briefing } = work;
  const rows: Task[] = [];
  if (overview?.ownRequest?.status?.priority === 0) {
    const task = overview.ownRequest;
    const project = projects.find(
      (p) => p.environmentId === task.thread.environmentId && p.id === task.thread.projectId,
    );
    if (project && matchesThread(task.thread, briefing?.ref)) rows.push({ ...task, project });
  }
  for (const { project, tasks } of overview?.rows ?? []) {
    for (const task of tasks) {
      if (task.status?.priority === 0) rows.push({ ...task, project });
    }
  }
  return rows;
}

/** The timeline can update several times per second. Only watch changes to the request or run. */
export function taskRevision({ thread }: Task) {
  const run = thread.latestRun;
  return [
    thread.id,
    thread.projectId,
    thread.worktreePath,
    run?.runId,
    run?.status,
    run?.completedAt,
    thread.source.pendingRuntimeRequest?.id,
    thread.hasPendingApprovals,
    thread.hasPendingUserInput,
  ];
}

export function activityScope(
  { home, activeRef, streams }: Pick<Navigation, "home" | "activeRef" | "streams">,
  allProjectsOn?: EnvironmentId,
) {
  const selected: Task[] = [];
  for (const { project, tasks } of streams) {
    if (
      allProjectsOn
        ? project.environmentId !== allProjectsOn
        : !home || !contains(home, projectFolder(project))
    )
      continue;
    for (const task of tasks) {
      const run = task.thread.latestRun;
      // A question, plan or access request can predate the first run.
      if (
        task.status?.section === "attention" ||
        (run &&
          (task.status ||
            matchesThread(task.thread, activeRef) ||
            run.status === "cancelled" ||
            run.status === "interrupted"))
      )
        selected.push({ ...task, project });
    }
  }
  const rank = (task: Task) =>
    !allProjectsOn && matchesThread(task.thread, activeRef) ? -1 : (task.status?.priority ?? 4);
  // Use run time instead of updatedAt to keep a title edit or a streaming tick out of the query key.
  const started = ({ thread }: Task) =>
    thread.latestRun?.completedAt ??
    thread.latestRun?.startedAt ??
    thread.latestRun?.requestedAt ??
    "";
  return selected.sort(
    (a, b) =>
      rank(a) - rank(b) ||
      started(b).localeCompare(started(a)) ||
      a.thread.id.localeCompare(b.thread.id),
  );
}

/** The selected question can change between a metadata read and the next shell event. */
export function questionPreview(
  request: Task["thread"]["source"]["pendingRuntimeRequest"],
  runs: readonly Run[] | undefined,
) {
  if (request?.kind !== "user_input" || request.userOnly) return;
  return runs?.find((run) => run.pendingQuestion?.id === request.id)?.pendingQuestion?.text;
}

/** Visit marks intentionally bypass the quiet shells used for live navigation. */
export function newActivity(tasks: readonly Task[], shells: readonly Task["thread"][]) {
  const environment = tasks[0]?.thread.environmentId;
  const visits = new Map(
    shells
      .filter((thread) => thread.environmentId === environment)
      .map((thread) => [thread.id, thread]),
  );
  return tasks.filter((task) =>
    hasNewActivity({ ...task, thread: visits.get(task.thread.id) ?? task.thread }),
  );
}

export function hasNewActivity({ status, thread }: Task) {
  if (!status || thread.lastVisitedAt === undefined) return false;
  if (status.section === "done" || status.reason === "failed") {
    return (
      !!thread.source.latestRunCompletedAt &&
      (thread.lastVisitedAt === null || hasUnseenCompletion(thread))
    );
  }
  const request = thread.source.pendingRuntimeRequest;
  const at =
    status.section === "working"
      ? thread.latestRun?.startedAt
      : request
        ? DateTime.formatIso(request.createdAt)
        : thread.pendingUserInputAt;
  return !!at && (!thread.lastVisitedAt || Date.parse(at) > Date.parse(thread.lastVisitedAt));
}

type FileRecord = {
  readonly task: Task;
  readonly run: Run;
  readonly path: string;
  readonly absolute: string;
  readonly change: Run["changes"][number] | null;
  readonly observedAt: number | null;
  readonly fromRequest: boolean;
};

/** Markdown often spells the same file as `./file` and `file`. Only remove a
 * leading current-directory prefix, never resolve traversal or change roots. */
function relativeName(name: string) {
  if (!name.startsWith("./")) return name;
  const rest = name.slice(2);
  return /^(?:[/\\~]|[a-z]:)/i.test(rest) ? name : rest;
}

/** A file mention is evidence, never a write. Keep the most recent record of each kind per task. */
export function fileRecords(
  tasks: readonly Task[],
  activity: Activity,
  projects?: readonly EnvironmentProject[],
  group: "task" | "run" = "task",
) {
  const records: FileRecord[] = [];
  for (const task of tasks) {
    const { thread, project } = task;
    const root = thread.worktreePath ?? project.workspaceRoot;
    if (isNetworkPath(root)) continue;
    let inherited: string[] | undefined;
    const seen = new Map<string, number>();
    for (const run of activity.get(thread.id) ?? []) {
      if (run.status === "rolled_back") continue;
      // A later check of the same file can retire a warning in the folder report.
      // It cannot change what was available when an earlier reply was written.
      if (group === "run") seen.clear();
      function add(
        name: string,
        change: FileRecord["change"],
        observed = change ? run.completedAt : run.replyAt,
        fromRequest = false,
      ) {
        if (isNetworkPath(name) || /[\0-\x1f]/.test(name)) return;
        let path = workpaperPath(relativeName(name), root);
        // A procedure can live above the project. Only recognize the exact files
        // offered by this workspace, never a sibling project, a write or another checkout.
        if (!path && !change && !thread.worktreePath && projects) {
          inherited ??= instructionPaths(
            workspaceRootFor(projects, project).workspaceRoot,
            root,
          ).paths;
          if (inherited.includes(name)) path = name;
        }
        if (!path) return;
        const absolute = resolveWorkspaceFilePath(path, root);
        if (absolute.length > 4096 || isNetworkPath(absolute)) return;
        const key = (change ? "change" : "reference") + normalizeProjectPathForComparison(absolute);
        const prior = seen.get(key);
        // A follow-up can name the same source before it has a reply. It must not
        // hide a dated recommendation or erase its warning during an approval.
        if (prior !== undefined) {
          const saved = records[prior]!;
          // A later prompt alone cannot supersede an agent's dated recommendation.
          if (
            change ||
            !observed ||
            (saved.observedAt !== null && (!saved.fromRequest || fromRequest))
          )
            return;
        }
        const index = prior ?? records.length;
        seen.set(key, index);
        records[index] = {
          task,
          run,
          path,
          absolute,
          change,
          observedAt: observed ? DateTime.toEpochMillis(observed) : null,
          fromRequest,
        };
      }
      for (const ref of run.references) add(ref, null);
      for (const { path, citedAt } of run.earlierCitations ?? []) add(path, null, citedAt);
      for (const name of run.requestFiles ?? [])
        add(name, null, run.replyAt ? run.requestedAt : null, true);
      for (const change of run.changes) add(change.path, change);
    }
  }
  return records;
}

function end(run: Run) {
  return run.completedAt ? DateTime.toEpochMillis(run.completedAt) : Infinity;
}

function overlaps(record: FileRecord, other: FileRecord) {
  return (
    other.task.thread.id !== record.task.thread.id &&
    other.change &&
    !other.run.declined &&
    other.run.status !== "cancelled" &&
    other.run.status !== "interrupted" &&
    other.run.status !== "failed" &&
    DateTime.toEpochMillis(other.run.requestedAt) <= end(record.run) &&
    DateTime.toEpochMillis(record.run.requestedAt) <= end(other.run)
  );
}

function result(
  record: FileRecord,
  stat: FilesystemEntryMetadata | null | undefined,
  competing: boolean,
) {
  const { run, change, observedAt } = record;
  if (change) {
    if (run.declined) return "declined";
    if (run.status === "cancelled" || run.status === "interrupted") return "stopped";
    if (run.status === "failed" || change.status === "failed") return "failed";
    if (competing) return "conflict";
    if (!run.completedAt) return "pending";
    if (run.incomplete || run.status !== "completed" || change.status !== "completed")
      return "unconfirmed";
    if (/^(delete|remove|deleted|removed)$/i.test(change.operation ?? "")) return "removed";
  }
  if (stat === null || (stat && stat.kind !== "file")) return "missing";
  if (stat?.mtimeMs === undefined || observedAt === null) return "unconfirmed";
  if (stat.mtimeMs > observedAt) return "changed";
  if (!change) return "source";
  if (stat.mtimeMs < DateTime.toEpochMillis(run.requestedAt)) return "unconfirmed";
  return "recorded";
}

export function assessFiles(records: readonly FileRecord[], stats: Stats, checking = false) {
  const byPath = new Map<string, FileRecord[]>();
  for (const file of records) {
    const key = normalizeProjectPathForComparison(file.absolute);
    const list = byPath.get(key);
    if (list) list.push(file);
    else byPath.set(key, [file]);
  }
  return records
    .map((file) => {
      const stat = stats.get(file.absolute);
      const others = byPath.get(normalizeProjectPathForComparison(file.absolute));
      // Agents often link a proposed output before requesting permission to create it.
      // Report the write itself once. A citation in another task or run still counts.
      if (
        !file.change &&
        stat === null &&
        others?.some((other) => other.change && other.run === file.run && other.task === file.task)
      )
        return null;
      const competing = !!file.change && !!others?.some((other) => overlaps(file, other));
      const state = result(file, stat, competing);
      // Keep a known warning in place while rechecking the same scope. Never promote
      // an older observation to confirmation of an output or a current source.
      if (checking && (state === "source" || state === "recorded"))
        return { ...file, modifiedAt: undefined, state: "unconfirmed" as const };
      return { ...file, modifiedAt: stat?.mtimeMs, state } as const;
    })
    .filter((file) => file !== null);
}

export type AssessedFile = ReturnType<typeof assessFiles>[number];

export function needsReview(file: AssessedFile) {
  return file.state === "changed" || file.state === "conflict" || file.state === "missing";
}

export function byLocation(files: readonly AssessedFile[], perTask = false) {
  const entries = new Map<string, AssessedFile>();
  for (const file of files) {
    const path = normalizeProjectPathForComparison(file.absolute);
    const { environmentId, id } = file.task.thread;
    const key = JSON.stringify([environmentId, path, perTask ? id : null]);
    if (!entries.has(key) || file.state === "conflict") entries.set(key, file);
  }
  return [...entries.values()];
}

/** Keep every affected task reachable without repeating a shared warning for each one. */
export function fileGroups(files: readonly AssessedFile[]) {
  return Object.values(
    groupBy(files, (file) =>
      JSON.stringify([
        file.task.thread.environmentId,
        normalizeProjectPathForComparison(file.absolute),
        file.state,
        needsReview(file) ? null : [file.task.thread.id, !!file.change],
      ]),
    ),
  );
}

/** A warning for an approval must belong to the active run, never an earlier request. */
export function competingWrite(file: AssessedFile, thread: Task["thread"]) {
  return (
    file.state === "conflict" &&
    file.task.thread.id === thread.id &&
    file.task.thread.environmentId === thread.environmentId &&
    file.run.runId === thread.latestRun?.runId
  );
}

/** A task link can bring a failure back for review, even if there is no output. */
export function canReportRun(status: Run["status"] | undefined) {
  return (
    status === "completed" ||
    status === "failed" ||
    status === "cancelled" ||
    status === "interrupted"
  );
}

function referenceCount(run: Run) {
  return new Set(
    [
      ...run.references,
      ...(run.earlierCitations ?? []).map((item) => item.path),
      ...(run.requestFiles ?? []),
    ].map(relativeName),
  ).size;
}

/** Only the latest run can speak for the task. Never repeat a recommendation next to
 * evidence that invalidates it, or mistake the agent's prose for a successful write. */
export function reviewOutcome(run: Run, files: readonly AssessedFile[]) {
  if (run.declined) return "declined";
  if (run.changes.some((change) => change.status === "failed")) return "writeFailed";
  if (files.some((file) => file.state === "conflict")) return "conflict";
  if (files.some((file) => file.state === "missing")) return "missing";
  if (files.some((file) => file.state === "changed")) return "changed";
  if (
    run.incomplete ||
    // A valid local link can't vouch for other references outside this checkout.
    // Independently recorded writes still stand on their own.
    (run.changes.length > 0
      ? !files.some((file) => file.change)
      : files.length < referenceCount(run)) ||
    run.changes.some((change) => change.status !== "completed") ||
    files.some((file) => file.state === "unconfirmed")
  )
    return "unconfirmed";
  return null;
}
