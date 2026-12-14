import { useQuietThreadProjection } from "~/state/entities";
import { documentSelection } from "./handoffDraft";
import { useRightPanelStore } from "~/rightPanelStore";
import { T, useGT } from "gt-react";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  HistoryIcon,
  ListChecksIcon,
  TriangleAlertIcon,
  ListPlusIcon,
  NotebookPenIcon,
  CornerUpLeftIcon,
} from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useWork, type Work } from "./WorkContext";
import { fileBreadcrumbParent } from "../files/filePath";
import { matchesThread, taskRef, type WorkTask } from "./workRollup";
import {
  byLocation,
  canReportRun,
  competingWrite,
  fileGroups,
  needsReview,
  type AssessedFile,
} from "./workActivity";

export function openTask(work: Work, task: WorkTask, path?: string) {
  work.openReport(null);
  const thread = task.thread;
  if (!path) work.revealConversation(taskRef(thread));
  if (matchesThread(thread, work.activeRef)) {
    if (path) work.openEvidence(path);
    else work.setSheet(false);
  } else if (work.home && matchesThread(thread, work.briefing?.ref)) {
    void work.coordinate(work.home).then((target) => {
      if (target && path) useRightPanelStore.getState().openFile(target.ref, path);
    });
  } else work.focus(thread, path);
}

export function RecordReview({
  work,
  path,
  compact = false,
}: {
  work: Work;
  path: string;
  compact?: boolean;
}) {
  const gt = useGT();
  if (!work.canWriteNotes || !work.live) return null;
  const label = gt`Record review`;
  const button = (
    <Button
      size={compact ? "icon-sm" : "sm"}
      variant="ghost"
      aria-label={label}
      aria-description={path}
      onMouseDown={(event) => {
        if (!event.currentTarget.ownerDocument.getSelection()?.isCollapsed) event.preventDefault();
      }}
      onClick={(event) =>
        work.openNote({
          kind: "review",
          document: path,
          ...documentSelection(work, event.currentTarget.ownerDocument, path),
        })
      }
    >
      <NotebookPenIcon />
      {compact ? null : (
        <>
          <span className="@max-[24rem]:hidden">{label}</span>
          <span className="@min-[24rem]:hidden">
            <T>Review</T>
          </span>
        </>
      )}
    </Button>
  );
  return compact ? <SharedTooltipTrigger label={label} render={button} /> : button;
}

export function Delegate({
  work,
  compact = false,
  document,
}: {
  work: Work;
  compact?: boolean;
  document?: string | undefined;
}) {
  const gt = useGT();
  if (work.readOnly || !work.live || !work.home || work.view === "delegate") return null;
  return (
    <Button
      size="sm"
      variant={compact || document || (!work.thread && work.overview?.total) ? "ghost" : "default"}
      aria-label={document ? gt`Delegate with this file` : gt`Delegate`}
      aria-description={document}
      title={document ? gt`Delegate with this file` + " · " + document : gt`Delegate`}
      onMouseDown={(event) => {
        if (document && !event.currentTarget.ownerDocument.getSelection()?.isCollapsed)
          event.preventDefault();
      }}
      onClick={(event) => {
        work.setHandoff(
          document
            ? (documentSelection(work, event.currentTarget.ownerDocument, document) ?? { document })
            : {},
        );
      }}
    >
      <ListPlusIcon />
      <span className={compact ? "hidden @2xl:inline" : document ? "max-sm:hidden" : undefined}>
        <T>Delegate</T>
      </span>
    </Button>
  );
}

export function ReturnResult({ work }: { work: Work }) {
  // Older hosts can still show the link when the first turn is loaded.
  const detail = useQuietThreadProjection(
    work.thread && !work.reviewState.activity.has(work.thread.id) ? work.activeRef : null,
  );
  if (
    !work.thread ||
    work.coordinator ||
    work.readOnly ||
    !work.live ||
    !canReportRun(work.thread.latestRun?.status)
  )
    return null;
  const initial = detail?.projection.runs.find((run) => run.ordinal === 1);
  const first =
    initial && detail?.projection.messages.find((message) => message.id === initial.userMessageId);
  const linked = first?.context?.records.filter((r) => r.kind === "thread" && "threadId" in r);
  const ref = work.reviewState.linkedFrom ?? (linked?.length === 1 ? linked[0] : null);
  const task =
    ref &&
    work.streams.flatMap((row) => row.tasks).find(({ thread }) => matchesThread(thread, ref));
  if (
    !ref ||
    !task ||
    ref.environmentId !== work.thread.environmentId ||
    ref.threadId === work.thread.id
  )
    return null;
  return (
    <Button
      variant="outline"
      size="sm"
      aria-description={task.thread.title}
      onClick={() => work.setHandoff({ returnTo: taskRef(task.thread) })}
    >
      <CornerUpLeftIcon />
      <T>Bring back for review</T>
    </Button>
  );
}

export function nextDecision(work: Work) {
  const { decisions } = work.reviewState;
  const current = decisions.findIndex(({ thread }) => matchesThread(thread, work.activeRef));
  const next = decisions[(current + 1) % decisions.length];
  return work.live && next && next !== decisions[current] ? next : null;
}

export function NextDecision({ work }: { work: Work }) {
  const gt = useGT();
  const { decisions } = work.reviewState;
  const next = nextDecision(work);
  if (!next) return null;
  const label = gt`Next decision`;
  return (
    <SharedTooltipTrigger
      label={next.thread.title}
      render={
        <Button
          size="sm"
          variant="ghost"
          aria-label={label}
          aria-description={next.thread.title}
          onClick={() => openTask(work, next)}
        />
      }
    >
      <ListChecksIcon />
      <span className="hidden @lg:inline">{label}</span>
      <span className="tabular-nums text-warning-foreground">
        {decisions.filter(({ thread }) => !matchesThread(thread, work.activeRef)).length}
      </span>
      <ArrowRightIcon className="hidden @lg:inline" />
    </SharedTooltipTrigger>
  );
}

export function CatchUp({ work, compact = false }: { work: Work; compact?: boolean }) {
  const gt = useGT();
  if (!work.overview?.total && !work.overview?.ownRequest) return null;
  return (
    <Button
      variant={
        compact || work.thread || (work.assigned && !work.overview?.counts.attention)
          ? "ghost"
          : "default"
      }
      size="sm"
      aria-label={gt`Catch me up`}
      title={gt`Catch me up`}
      onClick={() => work.openReport("updates")}
    >
      <HistoryIcon />
      <span className={compact ? "hidden @2xl:inline" : undefined}>
        <T>Catch me up</T>
      </span>
    </Button>
  );
}

export function useFileLabel(checking: boolean) {
  const gt = useGT();
  const labels = {
    changed: gt`Changed since the reply`,
    missing: gt`File unavailable`,
    unconfirmed: checking ? gt`Checking…` : gt`Unverified`,
    source: gt`Source`,
    pending: gt`Write requested`,
    recorded: gt`Change recorded`,
    stopped: gt`Run stopped`,
    conflict: gt`Overlapping writes`,
    declined: gt`Action declined`,
    failed: gt`Failed`,
    removed: gt`Removal reported`,
  };
  return ({ state, change, fromRequest }: AssessedFile, group?: readonly AssessedFile[]) => {
    if (
      state === "changed" &&
      group?.some((entry) => entry.fromRequest !== fromRequest || !!entry.change !== !!change)
    )
      return gt`Evidence changed`;
    if (fromRequest && state === "source") return gt`From request`;
    if (fromRequest && state === "changed") return gt`Changed since the request`;
    if (state === "changed" && change) return gt`Changed after the run`;
    if (state === "recorded") {
      if (/^(add|create)$/i.test(change?.operation ?? "")) return gt`File added`;
      if (/^(edit|modify|update)$/i.test(change?.operation ?? "")) return gt`File edited`;
    }
    return labels[state];
  };
}

// Only the approval row subscribes to live checks. A refresh must not invalidate the timeline.
export function FileChangeNotice() {
  const work = useWork();
  const gt = useGT();
  if (!work?.thread) return null;
  const { thread, reviewState } = work;
  const clash = reviewState.byThread[thread.id]?.find((file) => competingWrite(file, thread));
  if (clash)
    return (
      <div role="status" className="flex items-start gap-2 text-warning-foreground">
        <TriangleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
        <button
          type="button"
          className="min-w-0 rounded text-left font-medium wrap-anywhere hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={clash.absolute}
          onClick={() => work.openReport("files")}
        >
          {gt`Another task may also change ${{ file: clash.path }}. Review tasks`}
          <ArrowUpRightIcon className="ml-1 inline size-3.5" />
        </button>
      </div>
    );
  if (!reviewState.checking && !reviewState.unavailable && !reviewState.limited) return null;
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {reviewState.checking ? (
        <T>Checking files…</T>
      ) : reviewState.unavailable ? (
        <T>File checks are unavailable on this connection.</T>
      ) : (
        <T>Only part of this folder could be checked.</T>
      )}
    </p>
  );
}

export function EvidenceWarning({ work, compact = false }: { work: Work; compact?: boolean }) {
  const label = useFileLabel(work.reviewState.checking);
  const warnings = byLocation(
    work.reviewState.files.filter(
      (file) =>
        needsReview(file) &&
        (work.coordinator || matchesThread(file.task.thread, work.activeRef)) &&
        !(
          compact &&
          work.thread?.source.pendingRuntimeRequest?.kind === "file-change" &&
          competingWrite(file, work.thread)
        ),
    ),
    true,
  );
  const groups = fileGroups(warnings);
  const first = warnings[0];
  if (!first) return null;
  const parent = fileBreadcrumbParent(first.path);
  // Coordinator also sees older requests from other tasks. Their evidence can
  // still be stale after the current conversation has cited a fresh statement.
  const other = work.thread && !matchesThread(first.task.thread, work.activeRef);
  const earlier = work.thread && !other && first.run.runId !== work.thread.latestRun?.runId;
  const affected = groups[0]!;
  const description = [
    first.absolute,
    ...affected.slice(0, 3).map((file) => file.task.thread.title),
  ].join(" · ");
  return (
    <div
      className={
        compact
          ? "flex min-w-0 items-start gap-1.5 px-4 pt-3 text-(length:--work-label) text-warning-foreground work-short:pt-1.5 work-short:text-xs"
          : "mt-3 flex min-w-0 items-start gap-2 text-sm text-warning-foreground"
      }
      role="status"
    >
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
      <SharedTooltipTrigger
        label={description}
        render={
          <button
            type="button"
            className="min-w-0 rounded-sm text-left font-medium hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-description={description}
            onClick={() =>
              !other && !earlier && warnings.length === 1 && first.state === "changed"
                ? openTask(work, first.task, first.path)
                : work.openReport("files")
            }
          />
        }
      >
        {other || earlier ? (
          <span>
            {earlier ? (
              <T>Earlier work</T>
            ) : affected.length === 1 ? (
              <T>Another task</T>
            ) : (
              <T>Other tasks</T>
            )}
            {" · "}
          </span>
        ) : null}
        <span>{label(first, affected)} · </span>
        <span
          className={compact ? "inline-block max-w-[65%] truncate align-bottom" : "wrap-anywhere"}
        >
          {parent && !compact ? fileDisplayName(parent) + " / " : null}
          {fileDisplayName(first.path)}
        </span>
        {groups.length > 1 ? <span className="tabular-nums"> +{groups.length - 1}</span> : null}
        <ArrowUpRightIcon className="ml-1 inline size-3.5" />
      </SharedTooltipTrigger>
    </div>
  );
}
