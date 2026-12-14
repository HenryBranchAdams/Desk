import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import { fileDisplayName, fileBasename, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { useEffect, useId, useRef } from "react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useRightPanelStore, selectThreadRightPanelState } from "~/rightPanelStore";
import { useThreadProjection, useThreadStatus } from "~/state/entities";
import {
  sections,
  icons,
  tones,
  useLabels,
  taskAppearance,
  TaskDetail,
  TaskCounts,
} from "./WorkTask";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { RightPanelSheet } from "../RightPanelSheet";
import { Button } from "../ui/button";
import { useSidebarVisibility } from "../ui/sidebar";
import type { Work } from "./WorkContext";
import { fileBreadcrumbParent } from "../files/filePath";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useFileLabel } from "./WorkReviewControls";
import { needsReview } from "./workActivity";
import { FileGlyph, FolderContents, navigateRows } from "./WorkFiles";
import {
  folderKey,
  linkedFiles,
  projectFolder,
  type Workstream,
  type WorkTask,
} from "./workRollup";

function Updated({ when }: { when: string }) {
  const messages = useMessages();
  return (
    <time
      dateTime={when}
      className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums"
    >
      {formatRelativeTimeLabel(when, undefined, messages)}
    </time>
  );
}

function TaskRow({
  work,
  project,
  task,
  mixed = false,
  direct = false,
}: {
  work: Work;
  project: Workstream["project"];
  task: WorkTask;
  mixed?: boolean;
  direct?: boolean;
}) {
  const labels = useLabels();
  const label = work.projectLabel(project);
  const { status, thread } = task;
  if (!status) return null;
  const { Icon, tone, warning } = taskAppearance(work, thread, status);
  return (
    <li className={direct ? "py-1.5" : undefined}>
      <button
        type="button"
        data-work-row
        aria-description={
          !warning && status.reason !== status.section
            ? project.workspaceRoot
            : labels[status.reason] + " · " + project.workspaceRoot
        }
        onClick={() => work.focus(thread)}
        className="flex w-full items-start gap-2 rounded-md px-3 py-1.5 text-left hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="sr-only">{label} </span>
        <Icon aria-hidden className={cn("mt-0.5 size-3.5 shrink-0", tone)} />
        <span className="min-w-0 flex-1">
          <span
            className={cn(
              "line-clamp-2 text-(length:--work-label) leading-5 text-pretty wrap-anywhere text-foreground/90",
              direct && "font-medium",
            )}
          >
            {thread.title}
          </span>
          <TaskDetail work={work} task={task} time={<Updated when={status.when} />} mixed={mixed} />
        </span>
      </button>
    </li>
  );
}

function Row({ work, row }: { work: Work; row: Workstream }) {
  const gt = useGT();
  const describedBy = useId();
  const { project, tasks } = row;
  const key = JSON.stringify([work.home?.environmentId, work.home?.path, project.id]);
  const open = work.expanded.get(key) ?? false;
  const [first, ...rest] = tasks;
  if (!first?.status) return null;
  const label = work.projectLabel(project);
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
            <Updated when={first.status.when} />
          </span>
          <span className="mt-1 line-clamp-2 text-(length:--work-label) leading-5 wrap-anywhere text-foreground/85">
            {first.thread.title}
          </span>
          <TaskDetail work={work} task={first} />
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
          <TaskCounts work={work} tasks={tasks} secondary />
        </span>
        <ChevronRightIcon
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform",
            open && "rotate-90",
          )}
        />
      </button>
      <ul>
        {(open ? tasks : [first]).map((task) => (
          <TaskRow
            key={task.thread.id}
            work={work}
            project={project}
            task={task}
            mixed={task.status?.section !== first.status?.section}
          />
        ))}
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
  // A single folder already names its workstream. Group its tasks by status instead
  // of hiding every request but one under a second disclosure for that folder.
  const single = rows.length === 1 ? rows[0] : null;
  const direct =
    single && folderKey(projectFolder(single.project)) === folderKey(home) ? single : null;
  const entries = direct ? direct.tasks.map((task) => ({ project: direct.project, task })) : rows;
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
          <TaskDetail work={work} task={ownRequest} />
        </button>
      ) : null}
      {sections.map((section) => {
        const matches = entries.filter(
          (row) => ("task" in row ? row.task : row.tasks[0])?.status?.section === section,
        );
        const Icon = icons[section];
        if (!matches.length) return null;
        const key = JSON.stringify([folderKey(home), "collapse", section]);
        const closed = work.expanded.get(key);
        return (
          <section key={section} className="mb-4" data-work-group>
            <h3 className="sticky top-0 z-1 bg-(--work-rail)">
              <button
                type="button"
                className="relative flex h-9 w-full items-center gap-2 rounded-md px-3 text-(length:--work-label) font-semibold hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring after:absolute after:inset-x-3 after:bottom-0 after:border-b after:border-border"
                data-work-row
                data-workspace-focus-default={
                  (!ownRequest && matches[0] === entries[0]) || undefined
                }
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
                  {direct ? (
                    matches.length === 1 ? (
                      gt`1 task`
                    ) : (
                      gt`${{ count: matches.length }} tasks`
                    )
                  ) : (
                    <>
                      {matches.length}
                      <span> {matches.length === 1 ? <T>workstream</T> : <T>workstreams</T>}</span>
                    </>
                  )}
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
                {matches.map((row) =>
                  "task" in row ? (
                    <TaskRow
                      key={row.task.thread.id}
                      work={work}
                      project={row.project}
                      task={row.task}
                      direct
                    />
                  ) : (
                    <Row key={row.project.id} work={work} row={row} />
                  ),
                )}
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
  const label = useFileLabel(work.reviewState.checking);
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
  // A parent procedure can be part of the request without being evidence of a read.
  // Never open those automatically. Keep the sourced reply and the supplied context apart.
  const records = thread
    ? (work.reviewState.byThread[thread.id] ?? []).filter(
        (entry) => entry.run.runId === thread.latestRun?.runId && !entry.change,
      )
    : [];
  for (const entry of records) linked.add(entry.path);
  const groups = [
    { id: "cited", heading: <T>From agent replies</T>, paths: new Set<string>() },
    { id: "input", heading: <T>From request</T>, paths: new Set<string>() },
    { id: "linked", heading: <T>Linked in the conversation</T>, paths: new Set<string>() },
  ] as const;
  for (const path of linked) {
    const record = records.find((item) => item.path === path);
    const group = record ? (record.fromRequest ? 1 : 0) : 2;
    groups[group].paths.add(path);
  }
  const first = groups.find((group) => group.paths.size);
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
        {groups.map((group) =>
          group.paths.size ? (
            <div key={group.id} className="mb-4 border-b pb-3">
              <h3 className="mb-2 px-2 text-xs font-semibold text-muted-foreground">
                {group.heading}
              </h3>
              {[...group.paths].map((path, index) => {
                const record = records.find((entry) => entry.path === path);
                const parent =
                  work.workspaceRoot &&
                  record &&
                  !workspaceRelativeFilePath(record.absolute, fileRoot)
                    ? [
                        fileBasename(work.workspaceRoot),
                        fileBreadcrumbParent(
                          workspaceRelativeFilePath(record.absolute, work.workspaceRoot) ?? "",
                        ),
                      ]
                        .filter(Boolean)
                        .join("/")
                    : fileBreadcrumbParent(path);
                return (
                  <button
                    key={path}
                    data-workspace-focus-default={(index === 0 && group === first) || undefined}
                    data-work-row
                    type="button"
                    onClick={() => work.openEvidence(path)}
                    aria-description={record?.absolute ?? path}
                    className="group flex w-full items-center gap-2.5 rounded-md p-2 text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <FileGlyph path={path} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium wrap-anywhere group-hover:text-(--work-ink)">
                        {fileDisplayName(path)}
                      </span>
                      {parent ? (
                        <span className="block text-xs leading-5 wrap-anywhere text-muted-foreground">
                          {parent.replaceAll("/", " / ")}
                        </span>
                      ) : null}
                      {record && needsReview(record) ? (
                        <span className="block text-xs leading-5 text-warning-foreground">
                          {label(record)}
                        </span>
                      ) : null}
                    </span>
                    <ArrowUpRightIcon className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                );
              })}
            </div>
          ) : null,
        )}
        <FolderContents
          work={work}
          linked={linked}
          root={{ environmentId: project.environmentId, path: fileRoot }}
        />
      </div>
    </WorkPanelFrame>
  );
}

function visibleCount(count: number, partial: boolean) {
  if (!partial) return count;
  return count ? count + "+" : "?";
}

export function WorkPanel({ work, sheet }: { work: Work; sheet: boolean }) {
  const gt = useGT();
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
  const { decisions, files, limited, checking, unavailable } = work.reviewState;
  const outputs = files.filter((file) => file.state === "recorded").length;
  const partial = gt`Only part of this folder could be checked.`;
  const incomplete = work.partial || limited;
  const availability = checking
    ? gt`Checking files…`
    : unavailable
      ? gt`File checks are unavailable on this connection.`
      : incomplete
        ? partial
        : undefined;
  return (
    <WorkPanelFrame work={work} sheet={sheet}>
      <div className="flex flex-wrap items-center justify-between border-b bg-(--work-rail) px-4 py-1.5">
        <Button
          variant="ghost"
          size="sm"
          aria-description={work.partial ? partial : undefined}
          onClick={() => work.openReport("decisions")}
        >
          <T>Decision queue</T>
          <span className="text-xs text-warning-foreground tabular-nums">
            {visibleCount(decisions.length, !!work.partial)}
          </span>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          aria-description={availability}
          onClick={() => work.openReport("files")}
        >
          <T>Deliverables</T>
          <span className="text-xs text-muted-foreground tabular-nums">
            {checking ? "…" : unavailable ? "?" : visibleCount(outputs, incomplete)}
          </span>
        </Button>
      </div>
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
