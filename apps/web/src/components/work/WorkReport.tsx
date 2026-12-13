import { T, useGT, useMessages } from "gt-react";
import { useRef, useState } from "react";
import { ArrowUpRightIcon, RotateCwIcon, XIcon } from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { useQuietThreadShells } from "~/state/entities";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import {
  formatDayAwareTimestamp,
  resolveHour12,
  formatFullTimestamp,
  formatRelativeTimeLabel,
} from "~/timestampFormat";
import { fileBreadcrumbParent } from "../files/filePath";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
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
import { newActivity, type AssessedFile, type Task } from "./workActivity";
import type { Work } from "./WorkContext";
import { FileGlyph } from "./WorkFiles";
import { taskAppearance, useLabels } from "./WorkTask";
import { byLocation, fileGroups, needsReview, openTask, useFileLabel } from "./WorkReviewControls";

export type Report = "updates" | "files" | "decisions";
const rowClass =
  "group flex w-full scroll-mt-10 items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
function Section({
  title,
  count,
  toggle,
  children,
}: {
  title: string;
  count: number;
  toggle?: React.ReactNode;
  children: React.ReactNode;
}) {
  if (!count) return null;
  return (
    <section className="mb-4 last:mb-1">
      <h3 className="sticky top-0 z-1 flex items-baseline justify-between gap-2 border-b bg-popover py-2 text-sm font-semibold">
        {title}
        <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
          {count}
        </span>
        {toggle}
      </h3>
      <ul className="-mx-2 divide-y divide-border/60">{children}</ul>
    </section>
  );
}

function Tasks({
  work,
  tasks,
  title,
  preview = false,
}: {
  work: Work;
  tasks: readonly Task[];
  title: string;
  preview?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const collapsible = preview && tasks.length > 4;
  const visible = collapsible && !expanded ? tasks.slice(0, 2) : tasks;
  const labels = useLabels();
  const messages = useMessages();
  return (
    <Section
      title={title}
      count={tasks.length}
      toggle={
        collapsible ? (
          <Button
            size="xs"
            variant="ghost"
            aria-description={title}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? <T>Show fewer</T> : <T>Show all</T>}
          </Button>
        ) : null
      }
    >
      {visible.map((task) => {
        const { project, thread, status } = task;
        if (!status) return null;
        const time = status.when;
        const { Icon, warning, tone, output, excerpt } = taskAppearance(work, thread, status);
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
                    <span className={warning || status.section === "attention" ? tone : undefined}>
                      {labels[warning ?? status.reason]}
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

function FileHeading({ file, label }: { file: AssessedFile; label: string }) {
  const parent = fileBreadcrumbParent(file.path);
  return (
    <span className="flex flex-wrap items-baseline justify-between gap-x-2">
      <span className="min-w-0 font-medium wrap-anywhere">
        {parent ? (
          <span className="text-muted-foreground">
            {parent.normalize("NFC")} / <wbr />
          </span>
        ) : null}
        {fileDisplayName(file.path)}
      </span>
      <span
        className={cn(
          "text-xs text-muted-foreground",
          (needsReview(file) || file.state === "declined" || file.state === "failed") &&
            "font-medium text-warning-foreground",
          file.state === "recorded" && "text-(--work-ink)",
        )}
      >
        {label}
      </span>
    </span>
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
  const label = useFileLabel(work.reviewState.checking);
  const format = useClientSettings((s) => s.timestampFormat);
  const gt = useGT();
  const groups = fileGroups(files);
  return (
    <Section title={title} count={groups.length}>
      {groups.map((group) => {
        const file = group[0];
        const { task, path, absolute, modifiedAt, state } = file;
        const openFile = state === "recorded" || state === "source" || state === "changed";
        const multiple = group.length > 1;
        const date = modifiedAt === undefined ? null : new Date(modifiedAt).toISOString();
        // A saved edit and the recommendation can fall in the same displayed minute.
        const precise =
          state === "changed" &&
          modifiedAt !== undefined &&
          group.some(({ observedAt }) => observedAt !== null && modifiedAt - observedAt < 60_000);
        const timestamp = (iso: string) => {
          if (!precise) return formatDayAwareTimestamp(iso, format);
          const value = new Date(iso);
          return value.toDateString() === new Date().toDateString()
            ? value.toLocaleTimeString(undefined, { hour12: resolveHour12(format) })
            : formatFullTimestamp(iso, format);
        };
        const project = work.projectLabel(task.project);
        const modified =
          date && (openFile || state === "unconfirmed")
            ? gt`Modified ${{ time: timestamp(date) }}`
            : null;
        return (
          <li
            key={JSON.stringify([task.thread.id, absolute, !!file.change])}
            className={multiple ? "py-1.5" : undefined}
          >
            {group.map((entry, index) => {
              const { thread } = entry.task;
              const time =
                entry.observedAt === null || state !== "changed"
                  ? null
                  : timestamp(new Date(entry.observedAt).toISOString());
              const origin =
                time && (entry.change ? gt`Run finished ${{ time }}` : gt`Reply ${{ time }}`);
              return (
                <button
                  type="button"
                  key={thread.id}
                  className={cn(
                    rowClass,
                    multiple && "py-1.5 [&>svg:first-child]:mt-0.5 [&>svg:first-child]:self-start",
                    index > 0 && "pl-9",
                  )}
                  aria-description={absolute}
                  onClick={() => openTask(work, entry.task, openFile ? entry.path : undefined)}
                >
                  {index === 0 ? <FileGlyph path={path} /> : null}
                  <span className="min-w-0 flex-1">
                    {index === 0 ? (
                      <>
                        <FileHeading file={file} label={label(file)} />
                        {multiple ? (
                          <span className="mt-0.5 mb-1 block text-xs text-muted-foreground tabular-nums wrap-anywhere">
                            {project}
                            {modified ? (
                              <span className="inline-block">{" · " + modified}</span>
                            ) : null}
                          </span>
                        ) : null}
                      </>
                    ) : null}
                    <span
                      className={cn(
                        "flex flex-wrap items-baseline justify-between gap-x-3 text-(length:--work-label) wrap-anywhere",
                        !multiple && "mt-0.5 text-muted-foreground",
                      )}
                    >
                      <span className="line-clamp-2">
                        {multiple ? null : project + " · "}
                        {matchesThread(thread, work.briefing?.ref) ? (
                          <T>Coordinator</T>
                        ) : (
                          thread.title
                        )}
                      </span>
                      {multiple && origin ? (
                        <span className="text-xs text-muted-foreground tabular-nums max-sm:basis-full">
                          {origin}
                        </span>
                      ) : null}
                    </span>
                    {!multiple && modified ? (
                      <span className="mt-1 block text-xs text-muted-foreground tabular-nums">
                        {[modified, origin].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </span>
                  <ArrowUpRightIcon
                    className={cn(
                      "size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)",
                      multiple && index === 0 && "self-end mb-0.5",
                    )}
                  />
                </button>
              );
            })}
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
  const unseen = newActivity(other, live);
  const failed = tasks.filter(
    (task) => task.status?.section === "attention" && task.status.priority !== 0,
  );
  const done = unseen.filter((task) => task.status?.section === "done");
  const running = unseen.filter((task) => task.status?.section === "working");
  const stale = byLocation(files.filter(needsReview), true);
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
      <Tasks preview work={work} tasks={done} title={gt`Finished since your visit`} />
      <Tasks preview work={work} tasks={running} title={gt`Started working`} />
      {!stale.length && !decisions.length && !failed.length && !done.length && !running.length ? (
        <p className="py-4 text-sm">
          <T>No new updates in the visible tasks.</T>
        </p>
      ) : null}
      {other.some((task) => task.thread.lastVisitedAt === undefined) ? (
        <p className="text-sm text-muted-foreground">
          <T>Visit history is unavailable for some tasks.</T>
        </p>
      ) : null}
    </>
  );
}
function Deliverables({ work, filter }: { work: Work; filter: string }) {
  const gt = useGT();
  const { files: all, checking } = work.reviewState;
  const query = filter.trim().normalize("NFC").toLocaleLowerCase();
  const terms = query.split(/\s+/);
  const files = query
    ? all.filter(({ task, path }) => {
        const text = [path, task.thread.title, work.projectLabel(task.project)]
          .join(" ")
          .normalize("NFC")
          .toLocaleLowerCase();
        return terms.every((term) => text.includes(term));
      })
    : all;
  if (query && !files.length && !checking)
    return (
      <p role="status" className="py-4 text-sm">
        <T>No matching files.</T>
      </p>
    );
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
        files={byLocation(files.filter(needsReview), true)}
      />
      <Files work={work} title={gt`Recorded changes`} files={recorded} />
      {!recorded.length && !checking && !query ? (
        <p className="mb-3 py-3 text-sm">
          <T>No recent file changes could be verified.</T>
        </p>
      ) : null}
      <Files work={work} title={gt`Other file activity`} files={pending} />
      {!query && sources.length && (recorded.length || pending.length) ? (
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
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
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
          {files && (filter || work.reviewState.files.length > 8) ? (
            <InputGroup className="mt-1">
              <InputGroupInput
                ref={search}
                type="search"
                value={filter}
                aria-label={gt`Find a file, task or project`}
                placeholder={gt`Find a file, task or project`}
                onChange={(event) => setFilter(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape" && filter && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    event.stopPropagation();
                    setFilter("");
                  }
                }}
              />
              {filter ? (
                <InputGroupAddon align="inline-end">
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Clear search`}
                    onClick={() => {
                      setFilter("");
                      search.current?.focus();
                    }}
                  >
                    <XIcon />
                  </Button>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
          ) : null}
        </DialogHeader>
        <DialogPanel>
          <div role="status" className="space-y-1 text-xs text-muted-foreground empty:hidden">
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
            {work.partial || (!queue && limited) ? (
              <p>
                <T>Only part of this folder could be checked.</T>
              </p>
            ) : null}
          </div>
          {files ? (
            <Deliverables work={work} filter={filter} />
          ) : (
            <CatchUp work={work} queue={queue} />
          )}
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
            onClick={() => {
              setFilter("");
              work.openReport(view === "updates" ? "files" : "updates");
            }}
          >
            {view === "updates" ? <T>Deliverables</T> : <T>Catch me up</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
