import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, RotateCwIcon } from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { useQuietThreadShells } from "~/state/entities";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { formatDayAwareTimestamp, formatRelativeTimeLabel } from "~/timestampFormat";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogPopup,
  DialogHeader,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { matchesThread } from "./workRollup";
import { hasNewActivity, type AssessedFile, type Task } from "./workActivity";
import type { Work } from "./WorkContext";
import { FileGlyph } from "./WorkSidebar";
import { taskAppearance, useLabels, resultExcerpt } from "./WorkTask";
import { byLocation, needsReview, openTask, useFileLabels } from "./WorkReviewControls";

export type Report = "updates" | "files" | "decisions";
const rowClass =
  "group flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
function Section({
  title,
  count,
  children,
}: {
  title: string;
  count: number;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <section className="mb-4 last:mb-1">
      <h3 className="sticky top-0 z-1 flex items-baseline justify-between gap-2 border-b bg-popover py-2 text-sm font-semibold">
        {title}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">{count}</span>
      </h3>
      <ul className="-mx-2 divide-y divide-border/60">{children}</ul>
    </section>
  );
}

function Tasks({ work, tasks, title }: { work: Work; tasks: readonly Task[]; title: string }) {
  const labels = useLabels();
  const messages = useMessages();
  return (
    <Section title={title} count={tasks.length}>
      {tasks.map((task) => {
        const { project, thread, status } = task;
        if (!status) return null;
        const time =
          status.section === "working" ? (thread.latestRun?.startedAt ?? status.when) : status.when;
        const { Icon, declined, tone } = taskAppearance(work, thread, status);
        const output = work.reviewState.files.find(
          (file) =>
            file.state === "recorded" &&
            file.task.thread.id === thread.id &&
            file.run.runId === thread.latestRun?.runId,
        );
        const excerpt =
          status.section === "done" && !declined && !output ? resultExcerpt(thread) : null;
        return (
          <li key={thread.id}>
            <button
              type="button"
              className={rowClass}
              aria-description={project.workspaceRoot}
              onClick={() => openTask(work, task)}
            >
              <Icon className={cn("mt-0.5 size-4 shrink-0 self-start", tone)} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
                  <span className="min-w-0 truncate">
                    {work.projectLabel(project)} ·{" "}
                    <span className={declined || status.section === "attention" ? tone : undefined}>
                      {declined ? <T>Action declined</T> : labels[status.reason]}
                    </span>
                  </span>
                  <time dateTime={time} className="shrink-0 tabular-nums">
                    {formatRelativeTimeLabel(time, undefined, messages)}
                  </time>
                </span>
                <span className="mt-0.5 block font-medium wrap-anywhere">{thread.title}</span>
                {excerpt ? (
                  <span className="mt-1 line-clamp-2 text-(length:--work-label) wrap-anywhere text-muted-foreground">
                    {excerpt}
                  </span>
                ) : null}
              </span>
              <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)" />
            </button>
            {output ? (
              <button
                type="button"
                className="mb-2 ml-9 flex max-w-[85%] items-center gap-1.5 rounded-sm text-(length:--work-label) text-(--work-ink) hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() => openTask(work, task, output.path)}
              >
                <FileGlyph path={output.path} />
                <span className="truncate">{fileDisplayName(output.path)}</span>
              </button>
            ) : null}
          </li>
        );
      })}
    </Section>
  );
}

function Files({
  work,
  files,
  title,
}: {
  work: Work;
  files: readonly AssessedFile[];
  title: string;
}) {
  const labels = useFileLabels();
  const format = useClientSettings((s) => s.timestampFormat);
  const gt = useGT();
  return (
    <Section title={title} count={files.length}>
      {files.map((file) => {
        const { task, path, absolute, modifiedAt, state, observedAt } = file;
        const openFile = state === "recorded" || state === "source" || state === "changed";
        const date = modifiedAt === undefined ? null : new Date(modifiedAt).toISOString();
        return (
          <li
            key={JSON.stringify([task.thread.id, absolute, !!file.change])}
            className="flex items-start gap-1"
          >
            <button
              type="button"
              className={rowClass}
              aria-description={absolute}
              onClick={() => openTask(work, task, openFile ? path : undefined)}
            >
              <FileGlyph path={path} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <span className="font-medium wrap-anywhere">{fileDisplayName(path)}</span>
                  <span
                    className={cn(
                      "text-xs text-muted-foreground",
                      (needsReview(file) || file.state === "declined" || file.state === "failed") &&
                        "font-medium text-warning-foreground",
                      file.state === "recorded" && "text-(--work-ink)",
                    )}
                  >
                    {labels[state]}
                  </span>
                </span>
                <span className="mt-0.5 block truncate text-(length:--work-label) text-muted-foreground">
                  {work.projectLabel(task.project)} ·{" "}
                  {matchesThread(task.thread, work.briefing?.ref) ? (
                    <T>Coordinator</T>
                  ) : (
                    task.thread.title
                  )}
                </span>
                {date && (openFile || state === "unconfirmed") ? (
                  <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                    {gt`Modified ${{ time: formatDayAwareTimestamp(date, format) }}`}
                    {observedAt !== null && state === "changed"
                      ? " · " +
                        gt`Reply ${{ time: formatDayAwareTimestamp(new Date(observedAt).toISOString(), format) }}`
                      : null}
                  </span>
                ) : null}
              </span>
              <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)" />
            </button>
          </li>
        );
      })}
    </Section>
  );
}

function CatchUp({ work, queue }: { work: Work; queue: boolean }) {
  const gt = useGT();
  const { tasks, decisions, files } = work.reviewState;
  const other = tasks.filter(
    (task) => !matchesThread(task.thread, work.briefing?.ref) && task.status?.priority !== 0,
  );
  // Quiet shells intentionally lag visit marks to keep the rest of the app still while reading.
  // Only this open report needs the live per-task watermarks.
  const live = useQuietThreadShells(!queue);
  const visits = new Map(
    live
      .filter((thread) => thread.environmentId === work.home?.environmentId)
      .map((thread) => [thread.id, thread]),
  );
  const unseen = other.filter((task) =>
    hasNewActivity({ ...task, thread: visits.get(task.thread.id) ?? task.thread }),
  );
  const failed = other.filter((task) => task.status?.section === "attention");
  const done = unseen.filter((task) => task.status?.section === "done");
  const running = unseen.filter((task) => task.status?.section === "working");
  const stale = byLocation(files.filter(needsReview));
  if (queue)
    return decisions.length ? (
      <Tasks work={work} tasks={decisions} title={gt`Pending requests`} />
    ) : (
      <p className="py-4 text-sm">
        <T>No pending requests in view.</T>
      </p>
    );
  return (
    <>
      <Files work={work} title={gt`Check before acting`} files={stale} />
      <Tasks work={work} tasks={decisions} title={gt`Decisions waiting`} />
      <Tasks work={work} tasks={failed} title={gt`Needs attention`} />
      <Tasks work={work} tasks={done} title={gt`Finished since your visit`} />
      <Tasks work={work} tasks={running} title={gt`Started working`} />
      {!stale.length && !decisions.length && !failed.length && !done.length && !running.length ? (
        <p className="py-4 text-sm">
          <T>No new updates in the visible tasks.</T>
        </p>
      ) : null}
      {other.some((task) => visits.get(task.thread.id)?.lastVisitedAt === undefined) ? (
        <p className="text-sm text-muted-foreground">
          <T>Visit history is unavailable for some tasks.</T>
        </p>
      ) : null}
    </>
  );
}
function Deliverables({ work }: { work: Work }) {
  const gt = useGT();
  const { files, checking } = work.reviewState;
  const recorded = files.filter((file) => file.state === "recorded");
  const pending = files.filter(
    (file) => file.change && file.state !== "recorded" && !needsReview(file),
  );
  const sources = files.filter(
    (file) =>
      !file.change &&
      !needsReview(file) &&
      !recorded.some((output) => output.absolute === file.absolute),
  );
  return (
    <>
      <Files
        work={work}
        title={gt`Check before acting`}
        files={byLocation(files.filter(needsReview))}
      />
      <Files work={work} title={gt`Recorded changes`} files={recorded} />
      {!recorded.length && !checking ? (
        <p className="mb-3 py-3 text-sm">
          <T>No recent file changes could be verified.</T>
        </p>
      ) : null}
      <Files work={work} title={gt`Other file activity`} files={pending} />
      {sources.length && (recorded.length || pending.length) ? (
        <details className="border-t">
          <summary className="cursor-pointer py-2 text-sm font-medium text-muted-foreground">
            <T>Referenced files</T> · {byLocation(sources).length}
          </summary>
          <Files work={work} title={gt`Sources`} files={byLocation(sources)} />
        </details>
      ) : (
        <Files work={work} title={gt`Referenced files`} files={byLocation(sources)} />
      )}
    </>
  );
}

export function WorkReport({ work, view }: { work: Work; view: Report }) {
  const gt = useGT();
  const { checking, refresh, limited, unavailable } = work.reviewState;
  const files = view === "files";
  const queue = view === "decisions";
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) work.openReport(null);
      }}
    >
      <DialogPopup className="sm:max-w-xl">
        <DialogHeader>
          <div className="mr-8 truncate text-xs font-medium text-muted-foreground">
            {work.scopeName}
          </div>
          <DialogTitle>
            {files ? <T>Deliverables</T> : queue ? <T>Decision queue</T> : <T>Catch me up</T>}
          </DialogTitle>
          <DialogDescription>
            {files ? (
              <T>
                Work checks file times against the last three runs of each task. Saving a file and
                sending it are separate actions.
              </T>
            ) : queue ? (
              <T>Open a request to review it. Nothing is approved here.</T>
            ) : (
              <T>
                Pending requests and new activity since you last opened each task. Reading this
                leaves tasks unread.
              </T>
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <div role="status" className="space-y-1 text-xs text-muted-foreground">
            {!work.live ? (
              <p className="text-warning-foreground">
                <T>Last known updates</T>
              </p>
            ) : checking ? (
              <p>
                <T>Checking files…</T>
              </p>
            ) : unavailable ? (
              <p className="text-warning-foreground">
                <T>File checks are unavailable on this connection.</T>
              </p>
            ) : null}
            {work.partial || limited ? (
              <p>
                <T>Only part of this folder could be checked.</T>
              </p>
            ) : null}
          </div>
          {files ? <Deliverables work={work} /> : <CatchUp work={work} queue={queue} />}
        </DialogPanel>
        <DialogFooter>
          <Button
            variant="ghost-muted"
            size="sm"
            aria-label={gt`Check again`}
            disabled={!work.live || checking}
            onClick={refresh}
          >
            <RotateCwIcon />
            <T>Check again</T>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => work.openReport(view === "updates" ? "files" : "updates")}
          >
            {view === "updates" ? <T>Deliverables</T> : <T>Catch me up</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
