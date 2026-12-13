import { T, useGT } from "gt-react";
import {
  HistoryIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  CircleSlashIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { hasDeclinedAction, readRecentReply } from "~/state/threads";
import { cn } from "~/lib/utils";
import type { WorkTask } from "./workRollup";
import type { Work } from "./WorkContext";
import { splitsSurrogatePair } from "@t3tools/shared/assistantCitations";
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

export function declinedAction(
  work: Work,
  thread: WorkTask["thread"],
  detail?: Parameters<typeof hasDeclinedAction>[1],
) {
  const record = work.reviewState.activity
    .get(thread.id)
    ?.find((run) => run.runId === thread.latestRun?.runId);
  return record?.declined || hasDeclinedAction(thread, detail);
}

export function taskAppearance(
  work: Work,
  thread: WorkTask["thread"],
  status: NonNullable<WorkTask["status"]>,
  detail?: Parameters<typeof hasDeclinedAction>[1],
) {
  const declined = status.section === "done" && declinedAction(work, thread, detail);
  const Icon = declined
    ? CircleSlashIcon
    : status.reason === "approval"
      ? ShieldQuestionIcon
      : status.reason === "failed" || status.reason === "limited" || status.reason === "auth"
        ? TriangleAlertIcon
        : icons[status.section];
  return { Icon, declined, tone: declined ? "text-warning-foreground" : tones[status.section] };
}

export function useLabels() {
  const gt = useGT();
  return {
    attention: gt`Needs you`,
    working: gt`Working`,
    done: gt`Finished`,
    finished: gt`Run finished`,
    approval: gt`Permission needed`,
    input: gt`Question for you`,
    request: gt`Guest request`,
    auth: gt`Sign in again`,
    plan: gt`Review plan`,
    limited: gt`Usage limit reached`,
    failed: gt`Run failed`,
    waiting: gt`Waiting`,
    reconnecting: gt`Reconnecting`,
    connecting: gt`Connecting`,
    offline: gt`Offline`,
  };
}

export function resultExcerpt(thread: WorkTask["thread"]) {
  const reply = readRecentReply(thread);
  if (!reply) return null;
  const excerpt = reply.slice(0, splitsSurrogatePair(reply, 480) ? 479 : 480);
  // Line clamping does not shorten the accessible name. A link cut by the parse
  // limit can also leave a partial URL in the plain text. Keep just its label.
  const text = markdownPlainText(excerpt).replace(/\[([^[\]]*)\]\([^)]*$/u, "$1…");
  const short = truncate(text, 160);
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
  const declined = done && declinedAction(work, task.thread);
  const output =
    done &&
    work.reviewState.files.find(
      (file) =>
        file.state === "recorded" &&
        file.task.thread.id === task.thread.id &&
        file.run.runId === task.thread.latestRun?.runId,
    );
  const result = output ? output.path : done && !declined ? resultExcerpt(task.thread) : null;
  if (result) {
    return (
      <span className="mt-1 line-clamp-2 text-xs leading-4.5 wrap-anywhere text-muted-foreground">
        {time ? (
          <>
            {time}
            <span aria-hidden> · </span>
          </>
        ) : null}
        {result}
      </span>
    );
  }
  const reason = declined ? (
    <T>Action declined</T>
  ) : done && mixed ? (
    labels.finished
  ) : status.section === status.reason ? null : (
    labels[status.reason]
  );
  if (!reason && !time) return null;
  return (
    <span className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-xs leading-4.5 text-muted-foreground">
      {reason ? (
        <span
          className={cn((declined || status.section === "attention") && "text-warning-foreground")}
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
