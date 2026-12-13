import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, CircleSlashIcon, TriangleAlertIcon } from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { useQuietThreadProjection } from "~/state/entities";
import { useLabels, taskAppearance, TaskCounts, taskResult } from "./WorkTask";
import { ReturnResult } from "./WorkHandoff";
import { EvidenceWarning } from "./WorkReviewControls";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import type { Work } from "./WorkContext";
import { useSharedTooltip, withSharedTooltip } from "../ui/shared-tooltip";
import { FileGlyph } from "./WorkFiles";
import {
  briefingTasks,
  sinceBriefing,
  taskHeading,
  folderKey,
  projectFolder,
  matchesThread,
} from "./workRollup";

export function WorkPostscript({ work }: { work: Work }) {
  const detail = useQuietThreadProjection(work.thread ? work.activeRef : null);
  const labels = useLabels();
  const warning = work.thread && taskResult(work, work.thread, detail?.projection).warning;
  if (warning === "declined" || warning === "writeFailed") {
    const Icon = warning === "declined" ? CircleSlashIcon : TriangleAlertIcon;
    return (
      <div className="chat-content-lane px-1">
        <div
          aria-live="polite"
          className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm font-medium text-warning-foreground"
        >
          <Icon className="size-4 shrink-0" />
          {labels[warning]}
          <Button
            size="xs"
            variant="outline"
            aria-pressed={work.activity}
            onClick={() => work.setActivity(!work.activity)}
          >
            {work.activity ? <T>Hide activity</T> : <T>Show activity</T>}
          </Button>
        </div>
      </div>
    );
  }
  if (work.view === "home") {
    const reply = detail?.projection.messages.some(
      (message) =>
        message.runId === work.thread?.latestRun?.runId &&
        message.role === "assistant" &&
        !message.streaming,
    );
    return reply ? <BriefingUpdates work={work} /> : null;
  }
  const files =
    work.thread &&
    work.reviewState.files.filter(
      (file) =>
        file.state === "recorded" &&
        matchesThread(file.task.thread, work.activeRef) &&
        file.run.runId === work.thread?.latestRun?.runId,
    );
  return (
    <>
      {files?.length ? (
        <div className="chat-content-lane px-1">
          <div
            className="flex flex-wrap items-center gap-2 border-t pt-3 text-(length:--work-label) text-muted-foreground"
            aria-live="polite"
          >
            <T>Changed files</T>
            {files.slice(0, 2).map((file) => (
              <Button
                key={file.path}
                size="sm"
                variant="outline"
                aria-description={file.absolute}
                onClick={() => work.openEvidence(file.path)}
                className="max-w-full"
              >
                <FileGlyph path={file.path} />
                <span className="truncate">{fileDisplayName(file.path)}</span>
              </Button>
            ))}
            <Button size="xs" variant="ghost" onClick={() => work.openReport("files")}>
              <T>File activity</T>
            </Button>
          </div>
        </div>
      ) : null}
      <div className="chat-content-lane px-1 pt-3 empty:hidden">
        <ReturnResult work={work} />
      </div>
    </>
  );
}

/** Keep later events out of the agent's words, even as tasks finish behind the scenes. */
function BriefingUpdates({ work }: { work: Work }) {
  const labels = useLabels();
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
      <h3 className="border-t pt-2 text-xs font-semibold text-muted-foreground @xl/work:pt-4">
        <T>Since this briefing</T>
      </h3>
      <ul className="mt-1">
        {updates.map(({ project, thread, status }) => {
          const { warning, Icon, tone, output, excerpt } = taskAppearance(work, thread, status);
          const result = output ? fileDisplayName(output.path) : excerpt;
          return (
            <li key={thread.id}>
              <button
                type="button"
                className="group flex w-full items-baseline gap-2 rounded-md py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @xl/work:gap-4 @xl/work:py-2"
                aria-description={output?.absolute ?? project.workspaceRoot}
                onClick={() => work.focus(thread, output?.path)}
              >
                <span className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span className="flex max-w-1/2 min-w-0 items-center gap-2.5 text-(length:--work-label) leading-5 font-medium">
                    <span className={cn("flex min-w-0 items-center gap-1.5", tone)}>
                      <Icon className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {warning
                          ? labels[warning]
                          : status.section === "done" && !result
                            ? labels.finished
                            : labels[status.reason]}
                      </span>
                    </span>
                  </span>
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="flex min-w-0 items-baseline gap-2">
                      <span className="max-w-2/5 truncate text-(length:--work-label) font-medium text-muted-foreground @max-xl/work:sr-only">
                        {work.projectLabel(project)}
                      </span>
                      <span aria-hidden className="text-muted-foreground @max-xl/work:hidden">
                        ·
                      </span>
                      <span
                        className={cn(
                          "truncate",
                          result && "text-(length:--work-label) font-medium text-muted-foreground",
                        )}
                      >
                        {thread.title}
                      </span>
                    </span>
                    {result ? (
                      <span className="mt-0.5 line-clamp-2 leading-5 text-pretty wrap-anywhere">
                        {result}
                      </span>
                    ) : null}
                  </span>
                </span>
                <ArrowUpRightIcon className="mt-0.5 size-4 shrink-0 self-start text-muted-foreground group-hover:text-(--work-ink)" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Check on demand so a wholly visible name never covers the neighboring control. */
export function WorkFileHint({ path, children }: { path: string; children: React.ReactElement }) {
  const tooltip = useSharedTooltip({ render: () => path, contentKey: path });
  if (!tooltip) return children;
  const clipped = (anchor: HTMLElement) =>
    Array.from(anchor.querySelectorAll<HTMLElement>("[data-work-filename]")).some(
      (label) => label.scrollWidth > label.clientWidth || label.scrollHeight > label.clientHeight,
    );
  return withSharedTooltip(children, {
    ...tooltip,
    onPointerEnter: (event) => {
      if (clipped(event.currentTarget)) tooltip.onPointerEnter(event);
    },
    onFocus: (event) => {
      if (clipped(event.currentTarget)) tooltip.onFocus(event);
    },
  });
}

export function WorkHeadline({
  children,
  onOpen,
  fileLabel,
  description,
}: {
  children: React.ReactNode;
  onOpen?: (() => void) | undefined;
  fileLabel?: string;
  description?: string | undefined;
}) {
  const lines = fileLabel ? "line-clamp-5" : "line-clamp-3";
  const heading = (
    <h1 className="font-(family-name:--work-display) font-medium text-(length:--work-title) leading-(--work-leading) tracking-(--work-tight) text-balance wrap-anywhere">
      {onOpen ? (
        <button
          type="button"
          className="group block max-w-full rounded-sm text-left hover:text-(--work-ink) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          onClick={onOpen}
          aria-label={fileLabel}
          aria-description={description}
        >
          <span data-work-filename={fileLabel ? "" : undefined} className={lines}>
            {children}
            <span className="whitespace-nowrap">
              {"\u00a0"}
              <ArrowUpRightIcon
                className="inline size-[0.68em] -translate-y-[0.08em] text-(--work-ink) motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-1"
                strokeWidth={1.6}
              />
            </span>
          </span>
        </button>
      ) : (
        <span data-work-filename={fileLabel ? "" : undefined} className={lines}>
          {children}
        </span>
      )}
    </h1>
  );
  return fileLabel && description ? (
    <WorkFileHint path={description}>{heading}</WorkFileHint>
  ) : (
    heading
  );
}

function WorkQueue({ work }: { work: Work }) {
  if (!work.overview) return null;
  const { counts, rows } = work.overview;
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
      {counts.working || counts.done ? (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-(length:--work-label) text-muted-foreground tabular-nums">
          <TaskCounts work={work} tasks={rows.flatMap((row) => row.tasks)} />
        </p>
      ) : null}
    </>
  );
}

export function WorkSummary({ work }: { work: Work }) {
  const gt = useGT();
  const labels = useLabels();
  const { overview, thread, coordinator } = work;
  const detail = useQuietThreadProjection(!coordinator && thread ? work.activeRef : null);
  if (!overview) return null;
  const { counts, rows, ownRequest } = overview;
  const first = rows[0];
  const lead = first?.tasks[0];
  const decision =
    coordinator && lead?.status?.section === "attention" && !ownRequest ? lead : null;
  const source = coordinator
    ? (ownRequest ?? decision)
    : work.streams
        .find((entry) => entry.project === work.project)
        ?.tasks.find((entry) => matchesThread(entry.thread, work.activeRef));
  const status = source?.status;
  const appearance =
    source && status ? taskAppearance(work, source.thread, status, detail?.projection) : null;
  // A declined request already has an outcome and activity control below the exchange.
  const Icon =
    appearance?.warning === "declined" || appearance?.warning === "writeFailed"
      ? null
      : appearance?.Icon;
  const opening = thread?.title.endsWith("...")
    ? detail?.projection.runs.find((run) => run.ordinal === 1)
    : null;
  const prompt =
    opening && detail?.projection.messages.find((message) => message.id === opening.userMessageId);
  const title = coordinator
    ? (decision?.thread.title ?? work.scopeName)
    : thread && taskHeading(thread.title, prompt?.text);
  const total = counts.attention + (ownRequest ? 1 : 0);
  return (
    <div
      className={cn(
        "@container",
        thread && "chat-content-lane px-1 pb-3.5 @xl/work:pt-5 @xl/work:pb-7 @5xl/work:pt-10",
      )}
    >
      {!work.live || (status && Icon) ? (
        <div className="mb-2 flex items-center gap-2 text-(length:--work-label) font-medium text-muted-foreground">
          {!work.live ? (
            <span className="text-warning-foreground">
              <T>Last known updates</T>
            </span>
          ) : status && Icon && appearance ? (
            <span className={cn("flex shrink-0 items-center gap-1.5", appearance.tone)}>
              <Icon className="size-4" />
              {coordinator && total > 1
                ? gt`${{ count: total }} tasks need you`
                : status.section === "done"
                  ? labels[appearance.warning ?? "finished"]
                  : labels[coordinator ? status.section : status.reason]}
            </span>
          ) : null}
          {decision && first ? (
            <>
              <span aria-hidden>·</span>
              <span className="truncate">{work.projectLabel(first.project)}</span>
            </>
          ) : null}
        </div>
      ) : null}
      <WorkHeadline
        onOpen={decision ? () => work.focus(decision.thread) : undefined}
        description={decision?.status ? labels[decision.status.reason] : undefined}
      >
        {title}
      </WorkHeadline>
      {!thread ? <EvidenceWarning work={work} /> : null}
      {coordinator &&
      work.live &&
      !work.partial &&
      (!thread || (!decision && !ownRequest)) &&
      rows.length ? (
        <WorkQueue work={work} />
      ) : null}
      {thread && coordinator ? <div className="mt-7 hidden border-b @xl/work:block" /> : null}
      {!thread && !rows.length && work.live && !work.partial ? (
        <p className="mt-3 text-sm text-muted-foreground">
          {work.readOnly ||
          (work.home &&
            work.project &&
            folderKey(work.home) !== folderKey(projectFolder(work.project))) ? (
            <T>No visible task updates in this folder.</T>
          ) : (
            <T>Open a file, ask a question or delegate a task.</T>
          )}
        </p>
      ) : null}
    </div>
  );
}
