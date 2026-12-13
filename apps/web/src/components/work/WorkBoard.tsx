import { T, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckCheckIcon,
  ChevronRightIcon,
  CircleDashedIcon,
  CircleHelpIcon,
  FileTextIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useRightPanelStore, selectThreadRightPanelState } from "~/rightPanelStore";
import { useThreadProjection, useThreadStatus } from "~/state/entities";
import { readRecentReply } from "~/state/threads";
import { cn } from "~/lib/utils";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { PreviewPanelShell } from "../preview/PreviewPanelShell";
import { RightPanelSheet } from "../RightPanelSheet";
import { Button } from "../ui/button";
import type { Work } from "./WorkContext";
import { FolderContents } from "./WorkSidebar";
import { folderKey, linkedFiles, type Workstream, type WorkTask } from "./workRollup";

const sections = ["attention", "working", "done"] as const;
const icons = { attention: CircleHelpIcon, working: CircleDashedIcon, done: CheckCheckIcon };
const tones = {
  attention: "text-warning-foreground",
  working: "text-info-foreground",
  done: "text-success-foreground",
};

function useLabels() {
  const gt = useGT();
  return {
    attention: gt`Needs you`,
    working: gt`Working`,
    done: gt`Done`,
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

function TaskDetail({ task, primary = false }: { task: WorkTask; primary?: boolean }) {
  const labels = useLabels();
  const status = task.status;
  if (!status) return null;
  const reply = status.section === "done" ? readRecentReply(task.thread) : null;
  const excerpt = reply
    ?.slice(0, 480)
    .replace(/\[([^\]\n]+)\]\([^)\n]+\)/g, "$1")
    .replace(/\*\*|`/g, "")
    .trim();
  if (primary && !excerpt && status.section === status.reason) return null;
  return (
    <span
      className={cn(
        "mt-0.5 line-clamp-2 break-words text-xs leading-5",
        status.section === "attention" ? "text-warning-foreground" : "text-muted-foreground",
      )}
    >
      {excerpt || labels[status.reason]}
    </span>
  );
}

function Row({ work, row }: { work: Work; row: Workstream }) {
  const gt = useGT();
  const messages = useMessages();
  const { project, tasks } = row;
  const key = JSON.stringify([work.home?.environmentId, work.home?.path, project.id]);
  const open = work.expanded.has(key);
  const toggle = () => work.toggle(key, !open);
  const [first, ...rest] = tasks;
  if (!first?.status) return null;
  const label = work.projectLabel(project);
  const { when } = first.status;
  return (
    <li className="mb-1">
      <div className="flex items-start rounded-lg hover:bg-muted/70">
        <button
          type="button"
          onClick={() => work.focus(first.thread)}
          className="min-w-0 flex-1 rounded-lg px-3 py-2 text-left focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={project.workspaceRoot}
        >
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{label}</span>
            <time dateTime={when} className="shrink-0 text-xs text-muted-foreground">
              {formatRelativeTimeLabel(when, undefined, messages)}
            </time>
          </span>
          <span className="mt-0.5 line-clamp-2 break-words text-sm leading-5 text-foreground/85">
            {first.thread.title}
          </span>
          <TaskDetail task={first} primary />
        </button>
        {rest.length > 0 ? (
          <Button
            size="icon-xs"
            variant="ghost"
            className="mt-1 mr-1"
            aria-expanded={open}
            aria-label={gt`Tasks in ${{ label }}`}
            onClick={toggle}
          >
            <ChevronRightIcon className={cn(open && "rotate-90")} />
          </Button>
        ) : null}
      </div>
      {rest.length > 0 ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="ml-3 flex flex-wrap gap-2 rounded-sm pb-2 text-xs font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          {sections.map((section) => {
            const count = rest.filter((task) => task.status?.section === section).length;
            if (!count) return null;
            return (
              <span key={section} className={cn(section !== "done" && tones[section])}>
                {section === "working"
                  ? gt`${{ count }} working`
                  : section === "done"
                    ? gt`${{ count }} done`
                    : count === 1
                      ? gt`1 more needs you`
                      : gt`${{ count }} more need you`}
              </span>
            );
          })}
        </button>
      ) : null}
      {open ? (
        <ul className="mb-3 ml-3 border-l pl-1">
          {rest.map((task) => (
            <li key={task.thread.id}>
              <button
                type="button"
                onClick={() => work.focus(task.thread)}
                className="w-full rounded-md px-3 py-1.5 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="line-clamp-2 text-sm wrap-anywhere">{task.thread.title}</span>
                <TaskDetail task={task} />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function Board({ work }: { work: Work }) {
  const labels = useLabels();
  const gt = useGT();
  const { home, overview } = work;
  if (!overview || !home) return null;
  const { rows, total, ownRequest } = overview;
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto px-3 pb-5"
      ref={work.restoreScroll(folderKey(home))}
    >
      <div className="px-3 pb-5 text-xs text-muted-foreground" role="status">
        {work.live ? null : (
          <strong className="mb-1 block text-warning-foreground">
            <T>Last known</T>
          </strong>
        )}
        {work.partial ? (
          <strong className="mb-1 block text-warning-foreground">
            <T>Older tasks are unavailable</T>
          </strong>
        ) : null}
        {rows.length === 1 ? gt`1 workstream` : gt`${{ count: rows.length }} workstreams`} ·{" "}
        {total === 1 ? gt`1 task` : gt`${{ count: total }} tasks`}
      </div>
      {ownRequest ? (
        <button
          type="button"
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
        return (
          <section key={section} className="mb-5">
            <h3 className="mb-1 flex items-center gap-2 px-3 text-sm font-semibold">
              <Icon className={cn("size-4", tones[section])} />
              {labels[section]}
              <span className="text-xs font-normal text-muted-foreground">
                {matches.length}
                <span className="sr-only">
                  {" "}
                  {matches.length === 1 ? <T>workstream</T> : <T>workstreams</T>}
                </span>
              </span>
            </h3>
            <ul>
              {matches.map((row) => (
                <Row key={row.project.id} work={work} row={row} />
              ))}
            </ul>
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
  const linked = latest && fileRoot ? linkedFiles(latest.text, fileRoot) : [];
  const firstLink = linked.length === 1 && !latest?.streaming ? linked[0] : null;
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
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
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
      {linked.length > 0 ? (
        <div className="mb-4">
          <h3 className="mb-2 px-2 text-xs font-medium text-muted-foreground">
            <T>Linked in the conversation</T>
          </h3>
          {linked.map((path) => (
            <button
              key={path}
              type="button"
              onClick={() => work.openEvidence(path)}
              className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted"
            >
              <FileTextIcon className="size-4" />
              <span className="min-w-0 flex-1 truncate">{path}</span>
              <ArrowUpRightIcon className="size-3.5" />
            </button>
          ))}
        </div>
      ) : null}
      <h3 className="mb-2 px-2 text-xs font-medium break-all text-muted-foreground">{fileRoot}</h3>
      <FolderContents work={work} root={{ environmentId: project.environmentId, path: fileRoot }} />
    </div>
  );
}

export function WorkPanel({ work, sheet }: { work: Work; sheet: boolean }) {
  const gt = useGT();
  const label = work.coordinator ? gt`Updates` : gt`Evidence`;
  const close = () => work.setSheet(false);
  if (sheet && !work.sheet) return null;
  const panel = (
    <PreviewPanelShell
      mode={sheet ? "sheet" : "inline"}
      workspaceArea
      workspaceLabel={label}
      widthStorageKey={work.coordinator ? "t3code:work:updates" : "t3code:work:evidence"}
      defaultWidth={work.coordinator ? 360 : 480}
    >
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center justify-between gap-2 px-6 wco:pr-(--workspace-native-controls-inset)">
        <h2 className="truncate text-sm font-semibold">{label}</h2>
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
      {work.coordinator ? <Board work={work} /> : <Evidence work={work} sheet={sheet} />}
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

export function WorkSummary({ work }: { work: Work }) {
  const gt = useGT();
  const labels = useLabels();
  const overview = work.overview;
  if (!overview) return null;
  const count = overview.counts.attention;
  const title = !work.live
    ? gt`Last known updates`
    : count > 1
      ? gt`${{ count }} tasks need you`
      : count === 1
        ? gt`One task needs you`
        : work.scopeName;
  return (
    <div className="@container pb-1">
      <h1 className="truncate text-2xl font-semibold tracking-tight">{title}</h1>
      {overview.rows.length ? (
        <div className="mt-3 space-y-1">
          {sections.map((section) => {
            const row = overview.rows.find((entry) => entry.tasks[0]?.status?.section === section);
            const task = row?.tasks[0];
            if (!task?.status || !row) return null;
            const Icon = icons[section];
            return (
              <button
                type="button"
                key={section}
                onClick={() => work.focus(task.thread)}
                className="group -mx-1 flex min-h-7 w-full items-center gap-2 rounded-md px-1 text-left text-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <Icon className={cn("size-4 shrink-0", tones[section])} />
                <span className="min-w-0 truncate">
                  <span className="mr-2 hidden font-medium @lg:inline">
                    {work.projectLabel(row.project)}
                  </span>
                  {task.thread.title}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {labels[task.status.reason]}
                </span>
                <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground group-hover:text-foreground" />
              </button>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-sm text-muted-foreground">
          <T>Open a file, ask a question or delegate a task.</T>
        </p>
      )}
    </div>
  );
}
