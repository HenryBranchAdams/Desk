import { T, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CircleCheckIcon,
  HistoryIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  CircleSlashIcon,
  ShieldQuestionIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import { splitsSurrogatePair } from "@t3tools/shared/assistantCitations";
import { truncate } from "@t3tools/shared/String";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { fileDisplayName } from "@t3tools/shared/path";
import { useEffect, useId, useRef } from "react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useRightPanelStore, selectThreadRightPanelState } from "~/rightPanelStore";
import { useQuietThreadProjection, useThreadProjection, useThreadStatus } from "~/state/entities";
import { hasDeclinedAction, readRecentReply } from "~/state/threads";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { RightPanelSheet } from "../RightPanelSheet";
import { Button } from "../ui/button";
import { useSidebarVisibility } from "../ui/sidebar";
import type { Work } from "./WorkContext";
import { fileBreadcrumbParent } from "../files/filePath";
import { SharedTooltipTrigger, useSharedTooltip, withSharedTooltip } from "../ui/shared-tooltip";
import { FileGlyph, FolderContents, navigateRows } from "./WorkSidebar";
import {
  briefingTasks,
  sinceBriefing,
  folderKey,
  projectFolder,
  linkedFiles,
  matchesThread,
  type Workstream,
  type WorkTask,
} from "./workRollup";

const sections = ["attention", "working", "done"] as const;
const icons = {
  attention: CircleHelpIcon,
  working: CircleDashedIcon,
  done: CircleCheckIcon,
  declined: CircleSlashIcon,
};
const tones = {
  attention: "text-warning-foreground",
  working: "text-info-foreground",
  done: "text-success-foreground",
  declined: "text-warning-foreground",
};

function taskAppearance(
  thread: WorkTask["thread"],
  status: NonNullable<WorkTask["status"]>,
  detail?: Parameters<typeof hasDeclinedAction>[1],
) {
  const declined = status.section === "done" && hasDeclinedAction(thread, detail);
  // A cold shell knows that the run ended, but may have neither a reply nor the decision.
  if (status.section === "done" && !declined && !readRecentReply(thread)) {
    return { Icon: HistoryIcon, tone: "text-muted-foreground", declined: false };
  }
  const Icon = declined
    ? CircleSlashIcon
    : status.reason === "approval"
      ? ShieldQuestionIcon
      : status.reason === "failed" || status.reason === "limited" || status.reason === "auth"
        ? TriangleAlertIcon
        : icons[status.section];
  return { Icon, declined, tone: declined ? "text-warning-foreground" : tones[status.section] };
}

function useLabels() {
  const gt = useGT();
  return {
    attention: gt`Needs you`,
    working: gt`Working`,
    done: gt`Done`,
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

function resultExcerpt(thread: WorkTask["thread"]) {
  const reply = readRecentReply(thread);
  if (!reply) return null;
  const excerpt = reply.slice(0, splitsSurrogatePair(reply, 480) ? 479 : 480);
  // Line clamping does not shorten the accessible name. A link cut by the parse
  // limit can also leave a partial URL in the plain text. Keep just its label.
  const text = markdownPlainText(excerpt).replace(/\[([^[\]]*)\]\([^)]*$/u, "$1…");
  const short = truncate(text, 160);
  return short === text ? short || null : short.replace(/\s+\S{1,20}\.\.\.$/u, "…");
}

function TaskDetail({
  task,
  time,
  mixed = false,
}: {
  task: WorkTask;
  time?: React.ReactNode;
  mixed?: boolean;
}) {
  const labels = useLabels();
  const status = task.status;
  if (!status) return null;
  const done = status.section === "done";
  const declined = done && hasDeclinedAction(task.thread);
  const result = done && !declined ? resultExcerpt(task.thread) : null;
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
function TaskCounts({ tasks, secondary = false }: { tasks: WorkTask[]; secondary?: boolean }) {
  const gt = useGT();
  const counts = { attention: 0, working: 0, done: 0, declined: 0 };
  let first: keyof typeof counts | undefined;
  let missingReply = false;
  for (const { thread, status } of tasks) {
    if (!status) continue;
    const kind =
      status.section === "done" && hasDeclinedAction(thread) ? "declined" : status.section;
    if (kind === "done" && !readRecentReply(thread)) missingReply = true;
    if (first === undefined) first = kind;
    counts[kind]++;
  }
  return ([...sections, "declined"] as const).map((section) => {
    const count = counts[section];
    // The lead task is always visible. Don't repeat a single outcome in its header.
    if (!count || (secondary ? section === first && count === 1 : section === "attention"))
      return null;
    const ended = section === "done" && missingReply;
    const Icon = ended ? HistoryIcon : icons[section];
    const tone = ended ? "text-muted-foreground" : tones[section];
    return (
      <span key={section} className={cn("flex items-center gap-1.5", secondary && tone)}>
        <Icon className={cn("size-3.5 shrink-0", tone)} />
        {section === "working"
          ? gt`${{ count }} working`
          : section === "done"
            ? ended
              ? gt`${{ count }} finished`
              : gt`${{ count }} done`
            : section === "declined"
              ? gt`${{ count }} declined`
              : gt`${{ count }} tasks need you`}
      </span>
    );
  });
}

function Row({ work, row }: { work: Work; row: Workstream }) {
  const gt = useGT();
  const messages = useMessages();
  const labels = useLabels();
  const describedBy = useId();
  const { project, tasks } = row;
  const key = JSON.stringify([work.home?.environmentId, work.home?.path, project.id]);
  const open = work.expanded.has(key);
  const [first, ...rest] = tasks;
  if (!first?.status) return null;
  const label = work.projectLabel(project);
  const { when } = first.status;
  const updated = (
    <time
      dateTime={when}
      className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums"
    >
      {formatRelativeTimeLabel(when, undefined, messages)}
    </time>
  );
  const name = (
    <SharedTooltipTrigger
      label={project.workspaceRoot}
      className="max-w-sm break-all"
      render={
        <span className="min-w-0 flex-1 truncate text-sm font-semibold tracking-(--work-tracking)" />
      }
    >
      {label}
    </SharedTooltipTrigger>
  );

  if (!rest.length) {
    return (
      <li className="py-1.5">
        <button
          data-work-row
          type="button"
          onClick={() => work.focus(first.thread)}
          className="block w-full rounded-md px-3 py-2 text-left hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={project.workspaceRoot}
        >
          <span className="flex items-baseline gap-3">
            {name}
            {updated}
          </span>
          <span className="mt-1 line-clamp-2 text-(length:--work-label) leading-5 wrap-anywhere text-foreground/85">
            {first.thread.title}
          </span>
          <TaskDetail task={first} />
        </button>
      </li>
    );
  }

  return (
    <li className="py-2" data-work-group>
      <button
        data-work-row
        type="button"
        aria-expanded={open}
        aria-label={gt`Tasks in ${{ label }}`}
        aria-describedby={describedBy}
        onClick={() => work.toggle(key, !open)}
        className="flex min-h-8 w-full items-center gap-1.5 rounded-md px-3 py-1 text-left hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {name}
        <span
          id={describedBy}
          className="flex max-w-1/2 flex-wrap justify-end gap-x-2 gap-y-1 text-xs font-medium"
        >
          <TaskCounts tasks={tasks} secondary />
        </span>
        <ChevronRightIcon
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform",
            open && "rotate-90",
          )}
        />
      </button>
      <ul>
        {(open ? tasks : [first]).map((task) => {
          const { status, thread } = task;
          if (!status) return null;
          const { Icon, tone, declined } = taskAppearance(thread, status);
          return (
            <li key={thread.id}>
              <button
                type="button"
                data-work-row
                aria-description={
                  declined || status.reason !== status.section
                    ? project.workspaceRoot
                    : labels[status.reason] + " · " + project.workspaceRoot
                }
                onClick={() => work.focus(thread)}
                className="flex w-full items-start gap-2 rounded-md px-3 py-1.5 text-left hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="sr-only">{label} </span>
                <Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", tone)} />
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-(length:--work-label) leading-5 text-pretty wrap-anywhere text-foreground/90">
                    {thread.title}
                  </span>
                  <TaskDetail
                    task={task}
                    time={task === first ? updated : null}
                    mixed={status.section !== first.status?.section}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </li>
  );
}

function Board({ work }: { work: Work }) {
  const gt = useGT();
  const labels = useLabels();
  const { home, overview } = work;
  if (!overview || !home) return null;
  const { rows, ownRequest } = overview;
  return (
    <div
      className="min-h-0 flex-1 scroll-pt-10 overflow-y-auto overscroll-contain bg-(--work-rail) px-3 pb-5 [&>:first-child]:mt-4"
      role="group"
      aria-label={gt`Updates`}
      onKeyDown={navigateRows}
      ref={work.restoreScroll(folderKey(home))}
    >
      {!work.live || work.partial ? (
        <div className="px-3 pb-2 text-xs font-medium text-warning-foreground" role="status">
          {!work.live ? (
            <p>
              <T>Last known</T>
            </p>
          ) : null}
          {work.partial ? (
            <p>
              <T>Older tasks are unavailable</T>
            </p>
          ) : null}
        </div>
      ) : null}
      {ownRequest ? (
        <button
          type="button"
          data-workspace-focus-default
          data-work-row
          className="mb-4 w-full rounded-md px-3 py-2 text-left text-sm hover:bg-muted"
          onClick={() => void work.coordinate(home)}
        >
          <T>Coordinator</T>
          <TaskDetail task={ownRequest} />
        </button>
      ) : null}
      {sections.map((section) => {
        const matches = rows.filter((row) => row.tasks[0]?.status?.section === section);
        const Icon = icons[section];
        if (!matches.length) return null;
        const key = JSON.stringify([folderKey(home), "collapse", section]);
        const closed = work.expanded.has(key);
        return (
          <section key={section} className="mb-4" data-work-group>
            <h3 className="sticky top-0 z-1 bg-(--work-rail)">
              <button
                type="button"
                className="relative flex h-9 w-full items-center gap-2 rounded-md px-3 text-(length:--work-label) font-semibold hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring after:absolute after:inset-x-3 after:bottom-0 after:border-b after:border-border"
                data-work-row
                data-workspace-focus-default={(!ownRequest && matches[0] === rows[0]) || undefined}
                aria-expanded={!closed}
                onClick={() => work.toggle(key, !closed)}
              >
                <Icon className={cn("size-4", tones[section])} />
                <span className={tones[section]}>{labels[section]}</span>
                <span
                  className={cn(
                    "truncate text-xs font-normal text-muted-foreground tabular-nums",
                    !closed && matches.length === 1 && "sr-only",
                  )}
                >
                  {matches.length}
                  <span> {matches.length === 1 ? <T>workstream</T> : <T>workstreams</T>}</span>
                </span>
                <ChevronDownIcon
                  className={cn(
                    "ml-auto size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform",
                    closed && "-rotate-90",
                  )}
                />
              </button>
            </h3>
            {closed ? null : (
              <ul className="divide-y divide-border/65">
                {matches.map((row) => (
                  <Row key={row.project.id} work={work} row={row} />
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {rows.length === 0 ? (
        <p className="px-3 text-sm text-muted-foreground">
          <T>No visible task updates in this folder.</T>
        </p>
      ) : null}
    </div>
  );
}

function Evidence({ work, sheet }: { work: Work; sheet: boolean }) {
  const filesVisible = useSidebarVisibility();
  const { project, fileRoot, thread, activeRef } = work;
  const ref = thread ? activeRef : null;
  // The native shell deliberately omits bodies. Only inspect the task already open in chat.
  const detail = useThreadProjection(ref);
  const status = useThreadStatus(ref);
  const chosen = useRef<string | null>(null);
  const prior = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, activeRef),
  );
  const messages = detail?.projection.messages;
  const latest = messages?.findLast(
    (message) => message.role !== "system" && message.runId === thread?.latestRun?.runId,
  );
  const direct = latest && fileRoot ? linkedFiles(latest.text, fileRoot) : [];
  const firstLink = direct.length === 1 && !latest?.streaming ? direct[0] : null;
  // A short reply can leave the useful sources one turn back. Keep earlier references
  // reachable, but never treat one as an instruction to open or change a tab.
  const linked = new Set(direct);
  if (fileRoot && messages) {
    for (const message of messages.slice(-8).reverse()) {
      if (message === latest || message.role === "system" || message.streaming) continue;
      for (const path of linkedFiles(message.text, fileRoot)) linked.add(path);
    }
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- on the initial synchronized visit, offer the task's one linked workpaper in T3's native file reader.
  useEffect(() => {
    if (!ref || status !== "live") return;
    const key = scopedThreadKey(ref);
    if (chosen.current === key) return;
    chosen.current = key;
    const panel = useRightPanelStore.getState();
    if (!sheet && firstLink && !panel.byThreadKey[key] && panel.getUserActionRevision(ref) === 0)
      panel.openFile(ref, firstLink);
  }, [ref, sheet, firstLink, status, chosen]);
  if (!project || !fileRoot) return null;
  // The sidebar already offers this folder. Only spend a second column on
  // different information, or on the picker when it is the sole way to browse.
  if (!sheet && filesVisible && !linked.size && !prior.surfaces.length) return null;
  return (
    <WorkPanelFrame work={work} sheet={sheet}>
      <div
        role="group"
        onKeyDown={navigateRows}
        className="min-h-0 flex-1 overflow-y-auto bg-(--work-rail) px-4 pt-4 pb-6"
      >
        {prior.surfaces.length && activeRef ? (
          <Button
            size="sm"
            className="mb-4"
            variant="outline"
            onClick={() => {
              work.setSheet(false);
              useRightPanelStore.getState().show(activeRef);
            }}
          >
            <T>Reopen tabs</T>
          </Button>
        ) : null}
        {linked.size > 0 ? (
          <div className="mb-4 border-b pb-3">
            <h3 className="mb-2 px-2 text-xs font-semibold text-muted-foreground">
              <T>Linked in the conversation</T>
            </h3>
            {[...linked].map((path) => (
              <button
                key={path}
                data-work-row
                type="button"
                onClick={() => work.openEvidence(path)}
                aria-description={path}
                className="group flex w-full items-center gap-2.5 rounded-md p-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <FileGlyph path={path} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium wrap-anywhere group-hover:text-(--work-ink)">
                    {fileDisplayName(path)}
                  </span>
                  {fileBreadcrumbParent(path) ? (
                    <span className="block text-xs leading-5 wrap-anywhere text-muted-foreground">
                      {fileBreadcrumbParent(path)?.replaceAll("/", " / ")}
                    </span>
                  ) : null}
                </span>
                <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" />
              </button>
            ))}
          </div>
        ) : null}
        <FolderContents
          work={work}
          linked={linked}
          root={{ environmentId: project.environmentId, path: fileRoot }}
        />
      </div>
    </WorkPanelFrame>
  );
}

export function WorkPanel({ work, sheet }: { work: Work; sheet: boolean }) {
  if (sheet && !work.sheet) return null;
  if (!work.coordinator) return <Evidence work={work} sheet={sheet} />;
  if (
    !sheet &&
    work.live &&
    !work.partial &&
    !work.thread &&
    !work.overview?.rows.length &&
    !work.overview?.ownRequest
  )
    return null;
  return (
    <WorkPanelFrame work={work} sheet={sheet}>
      <Board work={work} />
    </WorkPanelFrame>
  );
}

function WorkPanelFrame({
  work,
  sheet,
  children,
}: {
  work: Work;
  sheet: boolean;
  children: React.ReactNode;
}) {
  const gt = useGT();
  const label = work.coordinator ? gt`Updates` : gt`Evidence`;
  const overview = work.coordinator ? work.overview : null;
  const close = () => work.setSheet(false);
  const panel = (
    <PreviewPanelShell
      mode={sheet ? "sheet" : "inline"}
      workspaceArea
      workspaceLabel={label}
      widthStorageKey={work.coordinator ? "t3code:work:updates" : "t3code:work:evidence"}
      defaultWidth={work.coordinator ? 360 : 480}
    >
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-2 border-b bg-(--work-rail) px-6 wco:pr-(--workspace-native-controls-inset)">
        <h2 className="truncate text-sm font-semibold">{label}</h2>
        {overview ? (
          <span className="text-right text-xs text-muted-foreground tabular-nums" role="status">
            {overview.rows.length === 1
              ? gt`1 workstream`
              : gt`${{ count: overview.rows.length }} workstreams`}{" "}
            · {overview.total === 1 ? gt`1 task` : gt`${{ count: overview.total }} tasks`}
          </span>
        ) : null}
        {sheet ? (
          work.pending ? (
            <Button variant="outline" size="xs" onClick={close}>
              <T>Back to request</T>
            </Button>
          ) : (
            <Button size="icon-sm" variant="ghost" onClick={close} aria-label={gt`Close`}>
              <XIcon />
            </Button>
          )
        ) : null}
      </div>
      {children}
    </PreviewPanelShell>
  );
  return sheet ? (
    <RightPanelSheet open animationDurationMs={0} onClose={close}>
      {panel}
    </RightPanelSheet>
  ) : (
    panel
  );
}

export function WorkPostscript({ work }: { work: Work }) {
  const detail = useQuietThreadProjection(work.thread ? work.activeRef : null);
  if (work.thread && hasDeclinedAction(work.thread, detail?.projection)) {
    return (
      <div className="chat-content-lane px-1">
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm font-medium text-warning-foreground">
          <CircleSlashIcon className="size-4 shrink-0" />
          <T>Action declined</T>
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
  return work.view === "home" ? <BriefingUpdates work={work} /> : null;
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
    !work.thread ||
    !readRecentReply(work.thread)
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
          const { declined, Icon, tone } = taskAppearance(thread, status);
          const result = !declined && status.section === "done" ? resultExcerpt(thread) : null;
          return (
            <li key={thread.id}>
              <button
                type="button"
                className="group flex w-full items-baseline gap-2 rounded-md py-1 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring @xl/work:gap-4 @xl/work:py-2"
                aria-description={project.workspaceRoot}
                onClick={() => work.focus(thread)}
              >
                <span className="flex min-w-0 flex-1 items-start gap-2.5">
                  <span className="flex max-w-1/2 min-w-0 items-center gap-2.5 text-(length:--work-label) leading-5 font-medium">
                    <span className={cn("flex min-w-0 items-center gap-1.5", tone)}>
                      <Icon className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {declined ? (
                          <T>Action declined</T>
                        ) : status.section === "done" && !result ? (
                          labels.finished
                        ) : (
                          labels[status.reason]
                        )}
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
          <TaskCounts tasks={rows.flatMap((row) => row.tasks)} />
        </p>
      ) : null}
    </>
  );
}

export function WorkSummary({ work }: { work: Work }) {
  const gt = useGT();
  const labels = useLabels();
  const { overview, thread, coordinator } = work;
  const detail = useQuietThreadProjection(
    !coordinator && thread?.latestRun?.status === "completed" ? work.activeRef : null,
  );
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
    source && status ? taskAppearance(source.thread, status, detail?.projection) : null;
  // A declined request already has an outcome and activity control below the exchange.
  const Icon = appearance?.declined ? null : appearance?.Icon;
  const title = coordinator ? (decision?.thread.title ?? work.scopeName) : thread?.title;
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
                  ? labels.finished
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
