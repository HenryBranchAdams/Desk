import { useGT } from "gt-react";
import {
  HistoryIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  CircleSlashIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
} from "lucide-react";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import { cn } from "~/lib/utils";
import type { WorkTask } from "./workRollup";
import type { Work } from "./WorkContext";
import { competingWrite, questionPreview, reviewOutcome } from "./workActivity";
import { truncate } from "@t3tools/shared/String";
import { markdownPlainText } from "../chat/timelineMinimapItems";

export const sections = ["attention", "working", "done"] as const;
export const icons = {
  attention: CircleHelpIcon,
  working: CircleDashedIcon,
  done: HistoryIcon,
  declined: CircleSlashIcon,
};
export const tones = {
  attention: "text-warning-foreground",
  working: "text-info-foreground",
  done: "text-muted-foreground",
  declined: "text-warning-foreground",
};

export function latestActivity(work: Work, thread: WorkTask["thread"]) {
  if (thread.environmentId !== work.reviewState.environmentId) return;
  return work.reviewState.activity
    .get(thread.id)
    ?.find((item) => item.runId === thread.latestRun?.runId);
}

function declinedAction(work: Work, thread: WorkTask["thread"], detail?: ThreadStructure) {
  const run = thread.latestRun;
  return (
    latestActivity(work, thread)?.declined ||
    (!!run &&
      !!detail?.runtimeRequests.some(
        (request) =>
          (request.decision === "decline" || request.decision === "cancel") &&
          detail.nodes.some((node) => node.id === request.nodeId && node.runId === run.runId),
      ))
  );
}

export function taskResult(
  work: Work,
  thread: WorkTask["thread"],
  detail?: ThreadStructure,
  limit?: number,
) {
  const run = latestActivity(work, thread);
  const files = run
    ? (work.reviewState.byThread[thread.id]?.filter((file) => file.run.runId === run.runId) ?? [])
    : [];
  const warning = declinedAction(work, thread, detail)
    ? "declined"
    : run?.status === "completed"
      ? reviewOutcome(run, files)
      : null;
  const recorded = files.filter((file) => file.state === "recorded");
  const output = recorded[0];
  const excerpt =
    !warning && run?.replyExcerpt && !run.changes.length
      ? resultExcerpt(run.replyExcerpt, limit)
      : null;
  const sources = !warning && !output ? files.filter((file) => file.state === "source") : [];
  return {
    warning,
    recorded,
    output,
    excerpt,
    sources,
    unlinked: !!excerpt && !sources.some((file) => !file.fromRequest),
  } as const;
}

/** Keep the outcome with a task link even when the user supplies a custom note. */
export function returnOutcome(work: Work, thread: WorkTask["thread"], detail?: ThreadStructure) {
  const status = thread.latestRun?.status;
  if (status === "interrupted" || status === "cancelled") return "stopped";
  if (status === "failed") return "failed";
  const result = taskResult(work, thread, detail);
  if (result.warning) return result.warning;
  if (result.unlinked) return "unlinked";
  const run = latestActivity(work, thread);
  return !run || run.referencesTruncated ? "unconfirmed" : null;
}

export function taskAppearance(
  work: Work,
  thread: WorkTask["thread"],
  status: NonNullable<WorkTask["status"]>,
  detail?: ThreadStructure,
) {
  const result =
    status.section === "done"
      ? taskResult(work, thread, detail)
      : {
          warning:
            status.reason === "approval" &&
            work.reviewState.byThread[thread.id]?.some((file) => competingWrite(file, thread))
              ? ("conflict" as const)
              : null,
          output: null,
          excerpt: null,
          sources: [],
          unlinked: false,
        };
  const Icon =
    result.warning === "declined"
      ? CircleSlashIcon
      : status.reason === "approval"
        ? ShieldQuestionIcon
        : result.warning ||
            status.reason === "failed" ||
            status.reason === "limited" ||
            status.reason === "auth"
          ? TriangleAlertIcon
          : icons[status.section];
  const question =
    work.live &&
    status.reason === "input" &&
    thread.environmentId === work.reviewState.environmentId
      ? questionPreview(
          thread.source.pendingRuntimeRequest,
          work.reviewState.activity.get(thread.id),
        )
      : undefined;
  return {
    Icon,
    ...result,
    question: question ? resultExcerpt(question) : null,
    tone: result.warning ? "text-warning-foreground" : tones[status.section],
  };
}

export function useLabels() {
  const gt = useGT();
  return {
    attention: gt`Needs you`,
    working: gt`Working`,
    done: gt`Finished`,
    reply: gt`Agent reply`,
    unlinked: gt`No file links in the agent’s reply`,
    finished: gt`Run finished`,
    declined: gt`Action declined`,
    missing: gt`File unavailable`,
    conflict: gt`Overlapping writes`,
    writeFailed: gt`File change failed`,
    changed: gt`Evidence changed`,
    unconfirmed: gt`Unverified`,
    unverifiedResult: gt`Work couldn’t verify the result. Check the request and activity.`,
    approval: gt`Permission needed`,
    input: gt`Question for you`,
    request: gt`Guest request`,
    auth: gt`Sign in again`,
    plan: gt`Review plan`,
    limited: gt`Usage limit reached`,
    failed: gt`Run failed`,
    stopped: gt`Run stopped`,
    waiting: gt`Waiting`,
    reconnecting: gt`Reconnecting`,
    connecting: gt`Connecting`,
    offline: gt`Offline`,
  };
}

function resultExcerpt(excerpt: string, length = 160) {
  // Line clamping does not shorten the accessible name. A link cut by the parse
  // limit can also leave a partial URL in the plain text. Keep just its label.
  const text = markdownPlainText(excerpt).replace(/\[([^[\]]*)\]\([^)]*$/u, "$1…");
  const short = truncate(text, length);
  return short === text ? short || null : short.replace(/\s+\S{1,20}\.\.\.$/u, "…");
}

export function TaskDetail({
  work,
  task,
  time,
  mixed = false,
}: {
  work: Work;
  task: WorkTask;
  time?: React.ReactNode;
  mixed?: boolean;
}) {
  const labels = useLabels();
  const status = task.status;
  if (!status) return null;
  const done = status.section === "done";
  const { warning, output, excerpt, question } = taskAppearance(work, task.thread, status);
  const result = !warning && (question ?? output?.path ?? excerpt);
  if (result) {
    return (
      <span
        className={cn(
          "mt-1 line-clamp-2 text-xs leading-4.5 wrap-anywhere text-muted-foreground",
          question && "text-warning-foreground",
        )}
      >
        {time ? (
          <>
            {time}
            <span aria-hidden> · </span>
          </>
        ) : null}
        {excerpt ? <q>{excerpt}</q> : result}
      </span>
    );
  }
  const reason = warning
    ? labels[warning]
    : done && mixed
      ? labels.finished
      : status.section === status.reason
        ? null
        : labels[status.reason];
  if (!reason && !time) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-4.5 text-muted-foreground">
      {reason ? (
        <span
          className={cn((warning || status.section === "attention") && "text-warning-foreground")}
        >
          {reason}
        </span>
      ) : null}
      {time && reason ? <span aria-hidden>·</span> : null}
      {time}
    </span>
  );
}

// Done groups finished runs. A known refusal is a different outcome in a count.
export function TaskCounts({
  work,
  tasks,
  secondary = false,
}: {
  work: Work;
  tasks: WorkTask[];
  secondary?: boolean;
}) {
  const gt = useGT();
  const counts = { attention: 0, working: 0, done: 0, declined: 0 };
  let first: keyof typeof counts | undefined;
  for (const { thread, status } of tasks) {
    if (!status) continue;
    const kind =
      status.section === "done" && declinedAction(work, thread) ? "declined" : status.section;
    if (first === undefined) first = kind;
    counts[kind]++;
  }
  return ([...sections, "declined"] as const).map((section) => {
    const count = counts[section];
    // The lead task is always visible. Don't repeat a single outcome in its header.
    if (!count || (secondary ? section === first && count === 1 : section === "attention"))
      return null;
    const Icon = icons[section];
    const tone = tones[section];
    return (
      <span key={section} className={cn("flex items-center gap-1.5", secondary && tone)}>
        <Icon className={cn("size-3.5 shrink-0", tone)} />
        {section === "working"
          ? gt`${{ count }} working`
          : section === "done"
            ? gt`${{ count }} finished`
            : section === "declined"
              ? gt`${{ count }} declined`
              : gt`${{ count }} tasks need you`}
      </span>
    );
  });
}
