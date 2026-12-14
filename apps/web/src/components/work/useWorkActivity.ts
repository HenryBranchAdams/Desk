import { groupBy } from "effect/Array";
import { useEffect, useState } from "react";
import type {
  EnvironmentId,
  OrchestrationV2ThreadLinkMetadata,
  ThreadId,
  ScopedThreadRef,
  OrchestrationV2RecentRun,
  FilesystemEntryMetadata,
} from "@t3tools/contracts";
import { FILESYSTEM_METADATA_BATCH_LIMIT as batchSize } from "@t3tools/contracts";
import { resolveWorkspaceFilePath } from "@t3tools/shared/path";
import type { RightPanelSurface } from "~/rightPanelStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { orchestrationEnvironment } from "~/state/orchestration";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { matchesThread, workspaceRootFor } from "./workRollup";
import type { useWorkNavigation } from "./useWorkNavigation";
import {
  activityScope,
  assessFiles,
  decisions,
  fileRecords,
  needsReview,
  taskRevision,
  type Activity,
  type Stats,
} from "./workActivity";

type Snapshot = {
  key: string;
  signal: AbortSignal;
  scope: string;
  activity: Activity;
  links: ReadonlyMap<ThreadId, ScopedThreadRef>;
  stats: Stats;
  unavailable: boolean;
};
const query = { reportFailure: false, refresh: true };

export function useWorkActivity(
  navigation: ReturnType<typeof useWorkNavigation>,
  allProjectsOn?: EnvironmentId,
) {
  const { home, activeRef, live, filesRevision } = navigation;
  const environmentId = allProjectsOn ?? home?.environmentId ?? null;
  const read = useAtomQueryRunner(orchestrationEnvironment.threadLinkMetadata, query);
  const stat = useAtomQueryRunner(filesystemEnvironment.getMetadata, query);
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const [snapshot, setSnapshot] = useState<Snapshot>();
  const [revision, setRevision] = useState(0);
  // A wider read exists only for the lifetime of the requested report.
  const ceiling = allProjectsOn
    ? navigation.projects
        .filter((p) => p.environmentId === allProjectsOn)
        .map((p) => p.workspaceRoot)
    : navigation.project
      ? workspaceRootFor(navigation.projects, navigation.project).workspaceRoot
      : undefined;
  const scope = JSON.stringify([
    environmentId,
    allProjectsOn ? null : home?.path,
    canReadFiles,
    ceiling,
  ]);
  const [reviewed, setReviewed] = useState<string>();
  const expanded = !!allProjectsOn || reviewed === scope;
  const tasks = activityScope(navigation, allProjectsOn);
  const selected = tasks.slice(0, expanded ? 96 : 48);
  const key =
    live && environmentId && selected.length
      ? JSON.stringify([
          scope,
          activeRef?.threadId,
          revision,
          filesRevision,
          selected.map((task) => [task.project.workspaceRoot, ...taskRevision(task)]),
        ])
      : null;

  const onFocus = useStableCallback(() => setRevision((current) => current + 1));
  const refresh = useStableCallback(() => {
    setReviewed(scope);
    onFocus();
  });
  const load = useStableCallback(async (key: string, signal: AbortSignal) => {
    if (!environmentId) return;
    const links = new Map<ThreadId, ScopedThreadRef>();
    const activity = new Map<ThreadId, readonly OrchestrationV2RecentRun[]>();
    const stats = new Map<string, FilesystemEntryMetadata | null>();
    let unavailable = false;
    for (let i = 0; i < selected.length; i += 16) {
      const batch = selected.slice(i, i + 16);
      const threadIds = batch.map(({ thread }) => thread.id);
      const result = await read(
        { environmentId, input: { threadIds, includeRecentActivity: true } },
        { signal },
      );
      if (signal.aborted) return;
      if (result._tag !== "Success") {
        unavailable = true;
        break;
      }
      const lookup: Readonly<Record<string, OrchestrationV2ThreadLinkMetadata>> = result.value;
      for (const { thread, project } of batch) {
        const metadata = lookup[thread.id];
        if (metadata?.projectId === project.id && metadata.recentRuns) {
          activity.set(thread.id, metadata.recentRuns);
          if (
            metadata.initialThreadLink?.environmentId === environmentId &&
            metadata.initialThreadLink.threadId !== thread.id
          )
            links.set(thread.id, metadata.initialThreadLink);
        } else {
          unavailable = true;
        }
      }
      if (unavailable && !activity.size) break;
    }
    const records = fileRecords(selected, activity, navigation.projects);
    if (records.length && canReadFiles) {
      const locations = [...new Set(records.map((file) => file.absolute))];
      const limit = Math.min(locations.length, batchSize * (expanded ? 3 : 1));
      for (let i = 0; i < limit; i += batchSize) {
        const paths = locations.slice(i, i + batchSize);
        const response = await stat(
          { environmentId, input: { paths, statOnly: true } },
          { signal },
        );
        if (signal.aborted) return;
        if (response._tag !== "Success") {
          unavailable = true;
          break;
        }
        response.value.entries.forEach((entry, index) => {
          const path = paths[index];
          if (path) stats.set(path, entry);
        });
      }
    }
    if (!signal.aborted) setSnapshot({ key, signal, scope, activity, stats, links, unavailable });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- cancel outstanding host reads on a scope, connection, permission or run change.
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void load(key, controller.signal);
    window.addEventListener("focus", onFocus);
    return () => {
      controller.abort();
      window.removeEventListener("focus", onFocus);
    };
  }, [key, load, onFocus]);

  const recent = snapshot?.scope === scope ? snapshot : null;
  // A reconnect or a quick trip to another folder can reuse the same key.
  // Its previous request was retired even if none of the threads changed.
  const current = recent?.key === key && !recent.signal.aborted ? recent : null;
  // Approval outcomes remain meaningful across a refresh. A file still needs a fresh stat
  // before we count it as a deliverable.
  const activity: Activity = recent?.activity ?? new Map();
  const files = assessFiles(
    fileRecords(selected, activity, navigation.projects),
    recent?.stats ?? new Map(),
    !current,
  );

  const active = selected.find((task) => matchesThread(task.thread, activeRef));
  const replyWarnings =
    active && recent
      ? assessFiles(
          fileRecords([active], activity, navigation.projects, "run"),
          recent.stats,
        ).filter((file) => !file.fromRequest && !file.change && needsReview(file))
      : [];

  function readerRevision(surface: RightPanelSurface | null | undefined, mutation: string | null) {
    if (!recent || surface?.kind !== "file" || surface.attachment || !navigation.fileRoot)
      return mutation;
    const location = resolveWorkspaceFilePath(surface.relativePath, navigation.fileRoot);
    const stat = recent.stats.get(location);
    if (stat === undefined || (stat !== null && stat.mtimeMs === undefined)) return mutation;
    return JSON.stringify([mutation, location, stat?.mtimeMs]);
  }
  return {
    files,
    replyWarnings,
    byThread: groupBy(files, (file) => file.task.thread.id),
    readerRevision,
    linkedFrom: activeRef && recent?.links.get(activeRef.threadId),
    linkedTasks: activeRef
      ? selected.filter(
          ({ thread }) => recent?.links.get(thread.id)?.threadId === activeRef.threadId,
        )
      : [],
    activity,
    tasks,
    refresh,
    environmentId,
    decisions: allProjectsOn
      ? tasks.filter((t) => t.status?.priority === 0)
      : decisions(navigation),
    checking: !!key && !current,
    unavailable: current?.unavailable || !live || !canReadFiles,
    limited:
      tasks.length > selected.length ||
      (!!current &&
        (files.some((file) => !current.stats.has(file.absolute)) ||
          Array.from(activity.values()).some((runs) =>
            runs.some(
              (run) => run.referencesTruncated || (run.incomplete && run.completedAt !== null),
            ),
          ))),
  };
}
