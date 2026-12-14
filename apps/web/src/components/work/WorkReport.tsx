import { T, useGT, useMessages } from "gt-react";
import type { EnvironmentId } from "@t3tools/contracts";
import { useEnvironmentShellStatus } from "~/state/shell";
import { useWorkActivity } from "./useWorkActivity";
import { useWorkEnvironments } from "./useWorkEnvironments";
import { useRef, useState } from "react";
import { ArrowUpRightIcon, ChevronRightIcon, RotateCwIcon, XIcon } from "lucide-react";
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
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Button } from "../ui/button";
import { CollapsibleSectionHeader } from "../ui/collapsible-section-header";
import {
  Dialog,
  DialogTitle,
  DialogDescription,
  DialogPopup,
  DialogHeader,
  DialogPanel,
  DialogFooter,
} from "../ui/dialog";
import { contains, matchesThread, projectFolder } from "./workRollup";
import {
  byLocation,
  fileGroups,
  needsReview,
  newActivity,
  type AssessedFile,
  type Task,
} from "./workActivity";
import type { Work } from "./WorkContext";
import { FileGlyph } from "./WorkFiles";
import { taskAppearance, useLabels } from "./WorkTask";
import { openTask, useFileLabel } from "./WorkReviewControls";

type View = "updates" | "files" | "decisions";
export type Report = View | { environmentId: EnvironmentId; view: View };
const rowClass =
  "group flex w-full scroll-mt-10 items-center gap-3 rounded-md px-2 py-2.5 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";
function Section({
  title,
  count,
  toggle,
  fold,
  children,
}: {
  title: string;
  count: number;
  toggle?: React.ReactNode;
  fold?: boolean | undefined;
  children: React.ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!count) return null;
  const tally = (
    <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums"> {count}</span>
  );
  return (
    <section className="mb-4 last:mb-1">
      <h3 className="sticky top-0 z-1 border-b bg-background">
        {fold ? (
          <div className="-mx-2 py-1 pointer-coarse:[&_button]:min-h-10">
            <CollapsibleSectionHeader
              expanded={expanded}
              tone="emphasized"
              accessory={tally}
              onClick={() => setExpanded(!expanded)}
            >
              <span className="text-sm font-semibold text-foreground">{title}</span>
            </CollapsibleSectionHeader>
          </div>
        ) : (
          <span className="flex items-baseline justify-between gap-2 py-2 text-sm font-semibold">
            {title}
            {tally}
            {toggle}
          </span>
        )}
      </h3>
      {!fold || expanded ? <ul className="-mx-2 divide-y divide-border/60">{children}</ul> : null}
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
  const fileLabel = useFileLabel(work.reviewState.checking);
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
        const { Icon, warning, tone, output, excerpt, question, sources, unlinked } =
          taskAppearance(work, thread, status);
        const links = output ? [output] : sources.slice(0, 2);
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
                      {warning
                        ? labels[warning]
                        : output
                          ? fileLabel(output)
                          : excerpt
                            ? labels.reply
                            : labels[status.reason]}
                    </span>
                  </span>
                  <time dateTime={time} className="shrink-0 tabular-nums">
                    {formatRelativeTimeLabel(time, undefined, messages)}
                  </time>
                </span>
                <span className="mt-0.5 block font-medium wrap-anywhere">{thread.title}</span>
                {question || excerpt ? (
                  <span className="mt-1 line-clamp-2 text-(length:--work-label) wrap-anywhere text-muted-foreground">
                    {question ?? <q>{excerpt}</q>}
                  </span>
                ) : null}
                {unlinked ? (
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {labels.unlinked}
                  </span>
                ) : null}
              </span>
              <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground group-hover:text-(--work-ink)" />
            </button>
            {links.length ? (
              <div className="ms-9 mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1 pe-3">
                {links.map((file) => {
                  const parent = fileBreadcrumbParent(file.path);
                  return (
                    <SharedTooltipTrigger
                      key={file.absolute}
                      label={file.absolute}
                      render={
                        <button
                          type="button"
                          className="flex min-h-6 max-w-full items-center gap-1.5 rounded-sm pointer-coarse:min-h-9 text-(length:--work-label) text-(--work-ink) hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                          aria-description={fileLabel(file) + " · " + file.absolute}
                          onClick={() => openTask(work, task, file.path)}
                        />
                      }
                    >
                      <FileGlyph path={file.path} />
                      {parent ? (
                        <span className="max-w-[40%] truncate text-muted-foreground">
                          {fileDisplayName(parent)} /
                        </span>
                      ) : null}
                      <span className="truncate">{fileDisplayName(file.path)}</span>
                    </SharedTooltipTrigger>
                  );
                })}
              </div>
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
  fold,
}: {
  work: Work;
  files: readonly AssessedFile[];
  title: string;
  fold?: boolean;
}) {
  const label = useFileLabel(work.reviewState.checking);
  const format = useClientSettings((s) => s.timestampFormat);
  const gt = useGT();
  const groups = fileGroups(files);
  return (
    <Section title={title} count={groups.length} fold={fold}>
      {groups.map((group) => {
        const file = group[0];
        const { task, path, absolute, modifiedAt, state } = file;
        const shared = group.some((entry) => entry.task.project.id !== task.project.id);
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
                time &&
                (entry.change
                  ? gt`Run finished ${{ time }}`
                  : entry.fromRequest
                    ? gt`Requested ${{ time }}`
                    : gt`Reply ${{ time }}`);
              return (
                <button
                  type="button"
                  key={thread.id}
                  className={cn(
                    rowClass,
                    multiple && "py-1.5 [&>svg:first-child]:mt-0.5 [&>svg:first-child]:self-start",
                    index > 0 && "pl-9",
                  )}
                  aria-description={entry.absolute}
                  onClick={() => openTask(work, entry.task, openFile ? entry.path : undefined)}
                >
                  {index === 0 ? <FileGlyph path={path} /> : null}
                  <span className="min-w-0 flex-1">
                    {index === 0 ? (
                      <>
                        <FileHeading file={file} label={label(file, group)} />
                        {multiple ? (
                          <span className="mt-0.5 mb-2 block text-xs text-muted-foreground tabular-nums wrap-anywhere">
                            {shared ? modified : [project, modified].filter(Boolean).join(" · ")}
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
                        {shared
                          ? work.projectLabel(entry.task.project) + " · "
                          : multiple
                            ? null
                            : project + " · "}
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
      <Files
        work={work}
        title={gt`Referenced files`}
        files={byLocation(sources)}
        fold={!query && !!(recorded.length || pending.length)}
      />
    </>
  );
}

// Let the existing report read the selected host's activity without changing
// the folder, draft or evidence available to any conversation.
export function AllProjectsReport({
  work,
  environmentId,
  view,
}: {
  work: Work;
  environmentId: EnvironmentId;
  view: View;
}) {
  const gt = useGT();
  const live = useEnvironmentShellStatus(environmentId) === "live";
  const reviewState = useWorkActivity({ ...work, live }, environmentId);
  const host = useWorkEnvironments().find((env) => env.environmentId === environmentId);
  const scopeName = [gt`All projects`, host?.label].filter(Boolean).join(" · ");
  return (
    <WorkReport
      work={{ ...work, reviewState, live, scopeName, partial: work.partialOn(environmentId) }}
      initial={view}
      all
    />
  );
}

export function WorkReport({ work, initial, all }: { work: Work; initial: View; all?: boolean }) {
  const [view, setView] = useState(initial);
  const gt = useGT();
  const { checking, refresh, limited, unavailable } = work.reviewState;
  const files = view === "files";
  const [filter, setFilter] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const queue = view === "decisions";
  const home = work.home;
  const canBroaden =
    !all &&
    home &&
    work.projects.some(
      (p) => p.environmentId === home.environmentId && !contains(home, projectFolder(p)),
    );
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) work.openReport(null);
      }}
    >
      <DialogPopup data-work-panel="" initialFocus={title} className="sm:max-w-xl">
        <DialogHeader>
          <div className="mr-8 flex items-center gap-1 text-xs font-medium text-muted-foreground">
            {canBroaden ? (
              <>
                <button
                  type="button"
                  className="-my-1 -ml-1 max-w-3/5 shrink-0 truncate rounded p-1 text-(--work-ink) hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => work.openReport({ environmentId: home.environmentId, view })}
                >
                  <T>All projects</T>
                </button>
                <ChevronRightIcon className="size-3 shrink-0" />
              </>
            ) : null}
            <span className="truncate">{work.scopeName}</span>
          </div>
          <DialogTitle ref={title} tabIndex={-1}>
            {files ? <T>Deliverables</T> : queue ? <T>Decision queue</T> : <T>Catch me up</T>}
          </DialogTitle>
          {files && (filter || work.reviewState.files.length > 8) ? (
            <InputGroup className="mt-1">
              <InputGroupInput
                ref={search}
                role="searchbox"
                inputMode="search"
                autoCapitalize="none"
                spellCheck={false}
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
        <DialogPanel key={view} scrollFade={false}>
          <DialogDescription>
            {files ? (
              <T>
                Desk checks file times against the last three runs of each task. Saving a file and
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
                {all ? (
                  <T>Only some tasks and files could be checked.</T>
                ) : (
                  <T>Only part of this folder could be checked.</T>
                )}
              </p>
            ) : null}
          </div>
          {files ? (
            <Deliverables work={work} filter={filter} />
          ) : (
            <CatchUp work={work} queue={queue} />
          )}
        </DialogPanel>
        <DialogFooter className="flex-row flex-wrap items-center justify-end pointer-coarse:[&_button]:min-h-10">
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
              title.current?.focus();
              setView(view === "updates" ? "files" : "updates");
            }}
          >
            {view === "updates" ? <T>Deliverables</T> : <T>Catch me up</T>}
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
