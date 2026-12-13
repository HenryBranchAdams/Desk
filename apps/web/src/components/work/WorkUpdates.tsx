import { T } from "gt-react";
import { ArrowUpRightIcon } from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { cn } from "~/lib/utils";
import type { Work } from "./WorkContext";
import { useLabels, taskAppearance, taskResult, TaskCounts } from "./WorkTask";
import { briefingTasks, sinceBriefing } from "./workRollup";
import type { Task } from "./workActivity";

/** Keep later events out of the agent's words, even as tasks finish behind the scenes. */
export function BriefingUpdates({ work }: { work: Work }) {
  const run = work.thread?.latestRun;
  if (
    !work.live ||
    !work.overview ||
    run?.status !== "completed" ||
    !run.completedAt ||
    !work.thread
  )
    return null;
  const updates = sinceBriefing(work.overview.rows, run.completedAt);
  if (!updates.length) return null;
  return (
    <div className="chat-content-lane px-1 @xl/work:pt-3">
      <Updates work={work} tasks={updates} title={<T>Since this briefing</T>} />
    </div>
  );
}

function Updates({
  work,
  tasks,
  title,
}: {
  work: Work;
  tasks: readonly Task[];
  title: React.ReactNode;
}) {
  const labels = useLabels();
  return (
    <>
      <h2 className="border-t pt-2 text-xs font-semibold text-muted-foreground @xl/work:pt-4">
        {title}
      </h2>
      <ul className="mt-1">
        {tasks.map(({ project, thread, status }) => {
          if (!status) return null;
          const { warning, Icon, tone, output, excerpt, question } = taskAppearance(
            work,
            thread,
            status,
          );
          const result = output ? fileDisplayName(output.path) : (question ?? excerpt);
          const state = warning
            ? labels[warning]
            : excerpt
              ? labels.reply
              : status.section === "done" && !result
                ? labels.finished
                : labels[status.reason];
          return (
            <li key={thread.id}>
              <button
                type="button"
                className="group -mx-2 flex w-[calc(100%+1rem)] items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @xl/work:gap-4 @xl/work:py-2"
                aria-description={output?.absolute ?? project.workspaceRoot}
                onClick={() => work.focus(thread, output?.path)}
              >
                <span className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2 gap-y-0.5 text-(length:--work-label) leading-5 @xl/work:grid-cols-[minmax(0,1fr)_minmax(0,3fr)] @xl/work:gap-x-4">
                  <span
                    className={cn(
                      "flex items-center gap-1.5 font-medium @max-xl/work:max-w-[47cqi]",
                      tone,
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" />
                    <span className="truncate">{state}</span>
                  </span>
                  <span className="flex min-w-0 items-baseline gap-2 text-muted-foreground">
                    <span className="truncate font-medium @max-xl/work:sr-only @xl/work:max-w-2/5">
                      {work.projectLabel(project)}
                    </span>
                    <span aria-hidden>·</span>
                    <span className={cn("truncate", !result && "text-foreground")}>
                      {thread.title}
                    </span>
                  </span>
                  {result ? (
                    <span className="col-span-2 line-clamp-2 text-sm leading-5 text-pretty wrap-anywhere @xl/work:col-span-1 @xl/work:col-start-2">
                      {excerpt ? <q>{excerpt}</q> : result}
                    </span>
                  ) : null}
                </span>
                <ArrowUpRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)" />
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function WorkQueue({ work }: { work: Work }) {
  const labels = useLabels();
  if (!work.overview) return null;
  const { counts, rows } = work.overview;
  const latest =
    !work.thread && !counts.attention
      ? work.reviewState.tasks.filter((task) => task.status?.section === "done").slice(0, 2)
      : [];
  const only = work.overview.total === 1 && !work.overview.ownRequest && latest[0];
  const result = only ? taskResult(work, only.thread, undefined, 360) : null;
  if (only && result?.excerpt) {
    return (
      <div className="mt-4">
        <h2 className="mb-2 flex items-baseline gap-2 text-(length:--work-label) text-muted-foreground">
          <span className="shrink-0 font-medium">
            <T>Agent reply</T>
          </span>
          <span aria-hidden>·</span>
          <button
            type="button"
            className="flex min-w-0 items-center gap-1.5 rounded-sm hover:text-(--work-ink) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            aria-description={only.project.workspaceRoot}
            onClick={() => work.focus(only.thread)}
          >
            <span className="truncate">{only.thread.title}</span>
            <ArrowUpRightIcon className="size-3.5 shrink-0" />
          </button>
        </h2>
        <blockquote className="line-clamp-8 max-w-prose text-(length:--work-text) leading-6 text-pretty wrap-anywhere select-text">
          {result.excerpt}
        </blockquote>
        {result.unlinked ? (
          <p className="mt-2 text-(length:--work-label) text-muted-foreground">{labels.unlinked}</p>
        ) : null}
      </div>
    );
  }
  const remaining = briefingTasks(rows)
    .slice(1)
    .filter((task) => task.status?.section === "attention")
    .slice(0, 2);
  return (
    <>
      {remaining.length ? (
        <ul className="mt-4 mb-5 divide-y border-y *:flex *:flex-col">
          {remaining.map(({ project, thread }) => (
            <li key={thread.id}>
              <button
                type="button"
                onClick={() => work.focus(thread)}
                className="group -mx-2 flex items-center gap-4 rounded-md px-2 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1 @md:flex-row @md:items-baseline @md:gap-4">
                  <span className="truncate text-(length:--work-label) font-medium text-muted-foreground @md:w-1/4">
                    {work.projectLabel(project)}
                  </span>
                  <span className="line-clamp-2 min-w-0 flex-1 text-(length:--work-text) font-medium tracking-(--work-tracking) wrap-anywhere">
                    {thread.title}
                  </span>
                </span>
                <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {latest.length ? (
        <div className="mt-5">
          <Updates work={work} tasks={latest} title={<T>Recent results</T>} />
        </div>
      ) : null}
      {counts.working || counts.done ? (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-(length:--work-label) text-muted-foreground tabular-nums">
          <TaskCounts work={work} tasks={rows.flatMap((row) => row.tasks)} />
        </p>
      ) : null}
    </>
  );
}
