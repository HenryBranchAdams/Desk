import { useNavigate } from "@tanstack/react-router";
import { fileDisplayName, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { T, useGT, useMessages } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  SquareCodeIcon,
  XIcon,
  FileImageIcon,
  FileSpreadsheetIcon,
  FileIcon,
} from "lucide-react";
import { openCommandPalette } from "~/commandPaletteBus";
import { updateClientSettings } from "~/hooks/useSettings";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { cn } from "~/lib/utils";
import { fileBreadcrumbChildren, fileBreadcrumbParent } from "../files/filePath";
import { useProjectEntriesQuery } from "../files/projectFilesQueryState";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { WorkInFolder, WorkMark } from "./WorkInFolder";
import { useWorkEnvironments } from "./useWorkEnvironments";
import type { Work } from "./WorkContext";
import {
  contains,
  folderKey,
  matchesThread,
  projectFolder,
  threadScope,
  type Folder,
} from "./workRollup";

// Retain native buttons and Tab order. Arrow navigation only visits rows the person has opened.
export function navigateRows(event: React.KeyboardEvent<HTMLElement>) {
  const { key, target, currentTarget } = event;
  if (
    event.altKey ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    !(target instanceof HTMLButtonElement)
  )
    return;
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
  const row = target.closest<HTMLElement>("[data-work-row]");
  if (!row) return;

  event.preventDefault();
  const rows = [...currentTarget.querySelectorAll<HTMLElement>("[data-work-row]")];
  const index = rows.indexOf(row);
  const group = row.closest("[data-work-group]");
  const disclosure = row.hasAttribute("aria-expanded")
    ? row
    : row.querySelector<HTMLButtonElement>("[aria-expanded]");
  const open = disclosure?.getAttribute("aria-expanded") === "true";
  if (disclosure && ((key === "ArrowRight" && !open) || (key === "ArrowLeft" && open))) {
    disclosure.click();
    return;
  }
  let next: HTMLElement | undefined | null;
  if (key === "Home") {
    // Moving focus to a pinned heading alone can leave the first row hundreds of items away.
    currentTarget.scrollTop = 0;
    next = rows[0];
  }
  if (key === "End") next = rows.at(-1);
  if (key === "ArrowDown") next = rows[index + 1];
  if (key === "ArrowUp") next = rows[index - 1];
  if (key === "ArrowRight" && open && group?.contains(rows[index + 1] ?? null))
    next = rows[index + 1];
  if (key === "ArrowLeft") {
    const parent = disclosure ? group?.parentElement?.closest("[data-work-group]") : group;
    next = parent?.querySelector<HTMLElement>("[data-work-row]");
  }
  const button = next?.matches("button") ? next : next?.querySelector("button:last-of-type");
  if (button instanceof HTMLButtonElement) button.focus();
}

function FolderGlyph({ open, active }: { open?: boolean; active?: boolean }) {
  const Icon = open ? FolderOpenIcon : FolderIcon;
  return (
    <Icon
      strokeWidth={1.55}
      className={cn(
        "size-4 shrink-0 fill-current/10",
        active ? "text-(--work-ink)" : "text-muted-foreground",
      )}
    />
  );
}

export function FileGlyph({ path }: { path: string }) {
  const sheet = /\.(csv|tsv|xlsx?)$/i.test(path);
  const Icon = sheet
    ? FileSpreadsheetIcon
    : /\.(jpe?g|png|gif|webp|svg)$/i.test(path)
      ? FileImageIcon
      : /\.(docx?|txt|md|pdf)$/i.test(path)
        ? FileTextIcon
        : FileIcon;
  return (
    <Icon
      strokeWidth={1.6}
      className={cn("size-4 shrink-0", sheet ? "text-success-foreground" : "text-muted-foreground")}
    />
  );
}

function RefreshFiles({ work }: { work: Work }) {
  const gt = useGT();
  const label = gt`Refresh files`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button size="icon-sm" variant="ghost" aria-label={label} onClick={work.refreshFiles} />
      }
    >
      <RefreshCwIcon />
    </SharedTooltipTrigger>
  );
}

/** Refresh on demand or when a run finishes. Only expanded folders have readers. */
function folderRevision(work: Work, folder: Folder) {
  let latest: string | null = null;
  for (const stream of work.streams) {
    if (stream.project.environmentId !== folder.environmentId) continue;
    for (const { thread } of stream.tasks) {
      const done = thread.latestRun?.completedAt;
      if (
        done &&
        (latest === null || done > latest) &&
        contains(
          {
            environmentId: folder.environmentId,
            path: thread.worktreePath ?? stream.project.workspaceRoot,
          },
          folder,
        )
      )
        latest = done;
    }
  }
  return work.filesRevision ? `${work.filesRevision}:${latest ?? ""}` : latest;
}

function FolderRow({
  work,
  root,
  path,
  label,
}: {
  work: Work;
  root: Folder;
  path: string;
  label: string;
}) {
  const gt = useGT();
  const folder = {
    environmentId: root.environmentId,
    path: path ? resolveWorkspaceFilePath(path, root.path) : root.path,
  };
  const key = folderKey(folder);
  const selected = !!(work.coordinator && work.home && folderKey(work.home) === key);
  const ancestor = !!(work.coordinator && work.home && contains(folder, work.home));
  const open = work.expanded.get(key) ?? ancestor;
  const activeBranch = ancestor && !open && !selected;
  let activity: "attention" | "working" | null = null;
  if (work.coordinator) {
    for (const stream of work.streams) {
      const section = stream.tasks[0]?.status?.section;
      if (!section || section === "done") continue;
      const owner = projectFolder(stream.project);
      if (open ? key !== folderKey(owner) : !contains(folder, owner)) continue;
      activity = section;
      if (section === "attention") break;
    }
  }
  return (
    <li className="@container/branch" data-work-group>
      <div
        data-work-row
        className={cn(
          "group/row flex items-center rounded-md motion-safe:transition-colors motion-safe:duration-100",
          selected
            ? "bg-(--work-selection) text-(--work-ink)"
            : "text-foreground/85 hover:bg-accent hover:text-foreground",
        )}
      >
        <button
          type="button"
          className="flex h-8.5 w-6 shrink-0 items-center justify-center rounded text-muted-foreground/80 hover:bg-foreground/5 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-expanded={open}
          aria-label={open ? gt`Collapse ${{ label }}` : gt`Expand ${{ label }}`}
          onClick={() => work.toggle(key, !open)}
        >
          <ChevronRightIcon
            className={cn("size-3.5 motion-safe:transition-transform", open && "rotate-90")}
          />
        </button>
        <button
          type="button"
          className="flex h-8.5 min-w-0 flex-1 items-center gap-2 rounded pr-2 text-left text-(length:--work-nav) tracking-(--work-tracking) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={folder.path}
          aria-current={selected ? "location" : undefined}
          data-workspace-focus-default={selected || (ancestor && !open) || undefined}
          onClick={() => (work.coordinator ? work.selectFolder(folder) : work.toggle(key, !open))}
        >
          <FolderGlyph open={open} active={selected || (ancestor && !open)} />
          <SharedTooltipTrigger
            label={folder.path}
            side="right"
            className="max-w-sm break-all"
            render={
              <span
                className={cn(
                  "min-w-0 flex-1 truncate",
                  (!path || ancestor) && "font-medium",
                  selected && "font-semibold",
                  activeBranch && "font-semibold text-(--work-ink)",
                )}
              />
            }
          >
            {label}
          </SharedTooltipTrigger>
          {activity ? (
            <span
              className={cn(
                "size-1.5 shrink-0 rounded-full",
                activity === "attention" ? "bg-warning" : "bg-info",
              )}
              role="img"
              aria-label={activity === "attention" ? gt`Needs you` : gt`Working`}
            />
          ) : null}
        </button>
      </div>
      {open ? (
        <div className="@min-[11rem]/branch:ml-2.5 @min-[11rem]/branch:border-l @min-[11rem]/branch:border-foreground/7 @min-[11rem]/branch:pl-px">
          <FolderContents work={work} root={root} directory={path} />
        </div>
      ) : null}
    </li>
  );
}

export function FolderContents({
  work,
  root,
  directory = "",
  linked,
}: {
  work: Work;
  root: Folder;
  directory?: string;
  linked?: ReadonlySet<string>;
}) {
  const gt = useGT();
  const messages = useMessages();
  const folder = {
    environmentId: root.environmentId,
    path: directory ? resolveWorkspaceFilePath(directory, root.path) : root.path,
  };
  const query = useProjectEntriesQuery(
    root.environmentId,
    root.path,
    directory,
    folderRevision(work, folder),
    messages,
  );
  const selected = useRightPanelStore((state) => {
    if (work.coordinator) return null;
    const surface = selectActiveRightPanelSurface(state.byThreadKey, work.activeRef);
    return surface?.kind === "file" && !surface.attachment ? surface.relativePath : null;
  });
  const entries = fileBreadcrumbChildren(query.data?.entries ?? [], directory).filter(
    (entry) => entry.label !== ".." && entry.label !== ".",
  );
  // The evidence chooser has already listed direct references above the folder.
  // The ordinary tree still shows every file in its original location.
  const visible = linked?.size
    ? entries.filter((entry) => entry.kind === "directory" || !linked.has(entry.path))
    : entries;
  if (!visible.length && entries.length && !query.error && !query.data?.truncated) return null;
  return (
    <>
      {linked ? (
        <h3
          className="mb-2 px-2 text-xs font-semibold text-muted-foreground"
          aria-description={root.path}
        >
          {linked.size ? <T>Other files</T> : <T>Files</T>}
          <span aria-hidden className="ml-1.5 font-normal">
            ·
          </span>
          <SharedTooltipTrigger
            label={root.path}
            className="max-w-sm break-all"
            render={<span className="ml-1.5 font-normal wrap-anywhere" />}
          >
            {fileDisplayName(root.path)}
          </SharedTooltipTrigger>
        </h3>
      ) : null}
      <ul>
        {visible.map(({ path, kind, label }) => {
          if (kind === "directory")
            return <FolderRow key={path} work={work} root={root} path={path} label={label} />;
          return (
            <li key={path}>
              <button
                data-work-row
                type="button"
                aria-description={path}
                aria-current={selected === path ? "page" : undefined}
                className={cn(
                  "flex min-h-8.5 w-full items-center gap-2.5 rounded-md pr-1.5 text-left text-(length:--work-nav) tracking-(--work-tracking) text-foreground/85 hover:bg-accent aria-[current=page]:bg-(--work-selection) aria-[current=page]:font-medium aria-[current=page]:text-(--work-ink) focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  work.coordinator ? "pl-6" : linked ? "px-2 py-2 text-sm" : "px-2",
                )}
                onClick={() =>
                  work.coordinator || work.view === "review"
                    ? void work.review(folder, label)
                    : work.openEvidence(path)
                }
              >
                <FileGlyph path={path} />
                <SharedTooltipTrigger
                  label={path}
                  side="right"
                  className="max-w-sm break-all"
                  render={<span className={linked ? "wrap-anywhere" : "truncate"} />}
                >
                  {label}
                </SharedTooltipTrigger>
              </button>
            </li>
          );
        })}
      </ul>
      {query.error || entries.length === 0 || query.data?.truncated ? (
        <div className="flex items-center justify-between gap-1 px-2 py-1 text-xs text-muted-foreground">
          <span className="min-w-0 break-words">
            {query.error ??
              (query.isPending
                ? gt`Loading…`
                : query.data?.truncated
                  ? gt`Some files are hidden`
                  : gt`No files here`)}
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Refresh files`}
            onClick={query.refresh}
          >
            <RefreshCwIcon />
          </Button>
        </div>
      ) : null}
    </>
  );
}

function Workspace({ work }: { work: Work }) {
  const gt = useGT();
  const environments = useWorkEnvironments();
  const roots = work.projects.filter(
    (project) =>
      !work.projects.some(
        (other) =>
          other !== project &&
          folderKey(projectFolder(other)) !== folderKey(projectFolder(project)) &&
          contains(projectFolder(other), projectFolder(project)),
      ),
  );
  return (
    <div
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pb-4"
      role="group"
      aria-label={gt`Workspace`}
      onKeyDown={navigateRows}
      ref={work.restoreScroll("workspace")}
    >
      {environments.map((env) => {
        const group = roots.filter((p) => p.environmentId === env.environmentId);
        return group.length > 0 ? (
          <div key={env.environmentId}>
            {environments.length > 1 ? (
              <p className="truncate px-2 py-2 text-xs font-medium text-muted-foreground">
                {env.label}
              </p>
            ) : null}
            <ul>
              {group.map((project) => (
                <FolderRow
                  key={project.id}
                  work={work}
                  root={projectFolder(project)}
                  path=""
                  label={work.projectLabel(project)}
                />
              ))}
            </ul>
          </div>
        ) : null;
      })}
    </div>
  );
}

function revealTask(node: HTMLButtonElement | null) {
  node?.scrollIntoView({ block: "nearest" });
}

function Threads({ work }: { work: Work }) {
  const gt = useGT();
  const home = work.home;
  if (!home || !work.project || !work.fileRoot) return null;
  const directory =
    work.view === "review" && work.file ? (fileBreadcrumbParent(work.file) ?? "") : "";
  const scope =
    work.view === "review"
      ? {
          environmentId: work.project.environmentId,
          path: directory ? resolveWorkspaceFilePath(directory, work.fileRoot) : work.fileRoot,
        }
      : threadScope(work.projects, home, work.project);
  const streams = work.streams
    .filter(({ project }) => contains(scope, projectFolder(project)))
    .sort((a, b) => {
      const atRoot = (entry: typeof a) =>
        Number(folderKey(projectFolder(entry.project)) === folderKey(scope));
      return atRoot(b) - atRoot(a) || a.project.title.localeCompare(b.project.title);
    });
  return (
    <div
      role="group"
      aria-label={gt`Threads`}
      onKeyDown={navigateRows}
      className="flex min-h-0 flex-1 flex-col px-2.5"
    >
      <div
        hidden={!streams.length}
        className="max-h-[60%] min-h-0 shrink-0 scroll-pt-10 overflow-y-auto overscroll-contain pb-1"
      >
        <h2 className="sticky top-0 z-1 flex h-10 items-center gap-2 bg-sidebar px-2 text-xs font-semibold text-muted-foreground">
          <T>Threads</T>
        </h2>
        {streams.map(({ project, tasks }) => {
          const compact = streams.length > 8 && project !== work.project;
          const key = JSON.stringify(["threads", project.environmentId, project.id, compact]);
          const collapsed = !!work.expanded.get(key) !== compact;
          const primary = tasks[0]?.status?.section;
          return (
            <div key={project.id} data-work-group className={cn(!collapsed && "mb-2")}>
              <button
                data-work-row
                type="button"
                aria-expanded={!collapsed}
                onClick={() => work.toggle(key, !work.expanded.get(key))}
                className="group flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 text-(length:--work-nav) font-medium tracking-(--work-tracking) hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                aria-description={project.workspaceRoot}
              >
                <FolderGlyph
                  open={work.project === project && !collapsed}
                  active={work.project === project}
                />
                <span className="min-w-0 flex-1 truncate text-left">
                  {work.projectLabel(project)}
                </span>
                {collapsed && primary && primary !== "done" ? (
                  <span
                    role="img"
                    aria-label={primary === "attention" ? gt`Needs you` : gt`Working`}
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      primary === "attention" ? "bg-warning" : "bg-info",
                    )}
                  />
                ) : null}
                <ChevronRightIcon
                  className={cn(
                    "ml-auto size-3.5 shrink-0 text-muted-foreground motion-safe:transition-transform",
                    !collapsed &&
                      "rotate-90 opacity-0 group-focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100",
                  )}
                />
              </button>
              {tasks.map(({ thread, status }) =>
                collapsed && !matchesThread(thread, work.activeRef) ? null : (
                  <button
                    key={thread.id}
                    data-work-row
                    type="button"
                    onClick={() =>
                      matchesThread(thread, work.briefing?.ref)
                        ? void work.coordinate(home)
                        : work.focus(thread)
                    }
                    aria-description={project.workspaceRoot}
                    aria-current={matchesThread(thread, work.activeRef) ? "page" : undefined}
                    ref={matchesThread(thread, work.activeRef) ? revealTask : undefined}
                    className="flex min-h-8 w-full scroll-mt-8 scroll-mb-12 items-center gap-2 rounded-md py-1.5 pr-2.5 pl-8.5 text-left text-(length:--work-label) leading-5 tracking-(--work-tracking) text-foreground/75 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-(--work-selection) aria-[current=page]:font-semibold aria-[current=page]:text-(--work-ink)"
                  >
                    <SharedTooltipTrigger
                      label={thread.title}
                      side="right"
                      className="max-w-sm break-words"
                      render={<span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere" />}
                    >
                      {matchesThread(thread, work.briefing?.ref) ? (
                        <T>Project briefing</T>
                      ) : (
                        thread.title
                      )}
                    </SharedTooltipTrigger>
                    {status && status.section !== "done" ? (
                      <span
                        role="img"
                        aria-label={status.section === "attention" ? gt`Needs you` : gt`Working`}
                        className={cn(
                          "size-1.5 shrink-0 rounded-full",
                          status.section === "attention" ? "bg-warning" : "bg-info",
                        )}
                      />
                    ) : null}
                  </button>
                ),
              )}
            </div>
          );
        })}
      </div>
      <div
        key={work.fileRoot}
        className="min-h-0 flex-1 scroll-pt-12 overflow-y-auto overscroll-contain border-t"
      >
        <div className="sticky top-0 z-1 mb-1 flex items-center bg-sidebar pt-2">
          <h2
            className="min-w-0 flex-1 truncate px-2 py-2 text-xs font-semibold text-muted-foreground"
            aria-description={work.fileRoot}
          >
            <T>Files</T>{" "}
            <span className="ml-1.5 font-normal">
              {fileDisplayName(directory || work.fileRoot)}
            </span>
          </h2>
          <RefreshFiles work={work} />
        </div>
        <FolderContents
          work={work}
          root={{ environmentId: work.project.environmentId, path: work.fileRoot }}
          directory={directory}
        />
      </div>
    </div>
  );
}

export function WorkSidebar({ work }: { work: Work }) {
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  const home = work.home;
  const workspace = work.coordinator || !home;
  return (
    <>
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 pr-3 pl-(--workspace-controls-left)">
        <span aria-hidden className="w-(--workspace-titlebar-control-size) shrink-0" />
        {workspace ? (
          <div className="ml-2 flex min-w-0 flex-1 items-center gap-1.5">
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="currentColor"
              className="size-6 shrink-0 text-(--work-ink)"
            >
              <WorkMark />
            </svg>
            <span className="truncate text-lg font-semibold tracking-(--work-tight)">
              <T>Work</T>
            </span>
          </div>
        ) : (
          <Button
            data-workspace-focus-default
            size="sm"
            variant="ghost"
            onClick={() => void work.coordinate(home)}
          >
            <ArrowLeftIcon />
            <T>Home</T>
          </Button>
        )}
        <Button
          size="icon-sm"
          variant="ghost"
          className="ml-auto"
          aria-label={gt`Search threads`}
          onClick={() => {
            setOpenMobile(false);
            openCommandPalette({ query: "" });
          }}
        >
          <SearchIcon />
        </Button>
        {isMobile ? (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Close sidebar`}
            onClick={() => setOpenMobile(false)}
          >
            <XIcon />
          </Button>
        ) : null}
      </div>
      {workspace ? (
        <>
          <div className="flex h-10 shrink-0 items-center gap-0.5 pr-2.5 pl-4.5">
            <h2 className="mr-auto min-w-0 truncate text-xs font-semibold text-muted-foreground">
              <T>Workspace</T>
            </h2>
            {work.projects.length ? <RefreshFiles work={work} /> : null}
            <WorkInFolder work={work} from="sidebar" />
          </div>
          <Workspace work={work} />
        </>
      ) : (
        <Threads work={work} />
      )}
      <div className="mx-2.5 flex shrink-0 items-center justify-between border-t py-2.5">
        <Button
          size="sm"
          variant="ghost-muted"
          onClick={() => {
            setOpenMobile(false);
            void navigate({ to: "/settings" });
          }}
        >
          <SettingsIcon />
          <T>Settings</T>
        </Button>
        <Button
          size="sm"
          variant="ghost-muted"
          onClick={() => void updateClientSettings({ interfaceMode: "code-with-work" })}
        >
          <SquareCodeIcon />
          <T>Code</T>
        </Button>
      </div>
    </>
  );
}
