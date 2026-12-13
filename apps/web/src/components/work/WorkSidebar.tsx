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
  Table2Icon,
} from "lucide-react";
import { openCommandPalette } from "~/commandPaletteBus";
import { updateClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { fileBreadcrumbChildren, fileBreadcrumbParent } from "../files/filePath";
import { useProjectEntriesQuery } from "../files/projectFilesQueryState";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { WorkInFolder } from "./WorkInFolder";
import { useWork, useWorkEnvironments, type Work } from "./WorkContext";
import {
  contains,
  folderKey,
  matchesThread,
  projectFolder,
  threadScope,
  type Folder,
} from "./workRollup";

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
  const open = work.expanded.has(key);
  const selected = work.coordinator && work.home && folderKey(work.home) === key;
  const busy =
    work.coordinator &&
    work.streams.some(
      (s) =>
        (open
          ? key === folderKey(projectFolder(s.project))
          : contains(folder, projectFolder(s.project))) &&
        s.tasks.some((t) => t.status?.section === "attention"),
    );
  return (
    <li className="@container/branch">
      <div
        className={cn(
          "group/row flex items-center rounded-md hover:bg-accent",
          selected && "bg-accent text-accent-foreground",
        )}
      >
        <button
          type="button"
          className="flex h-8 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-expanded={open}
          aria-label={open ? gt`Collapse ${{ label }}` : gt`Expand ${{ label }}`}
          onClick={() => work.toggle(key, !open)}
        >
          <ChevronRightIcon className={cn("size-3.5", open && "rotate-90")} />
        </button>
        <button
          type="button"
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded pr-2 text-left text-sm focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={folder.path}
          aria-current={selected ? "location" : undefined}
          onClick={() => (work.coordinator ? work.selectFolder(folder) : work.toggle(key, !open))}
        >
          {open ? (
            <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
          )}
          <SharedTooltipTrigger
            label={folder.path}
            side="right"
            className="max-w-sm break-all"
            render={
              <span
                className={cn("min-w-0 flex-1 truncate", (!path || selected) && "font-medium")}
              />
            }
          >
            {label}
          </SharedTooltipTrigger>
          {busy ? (
            <span
              className="size-1.5 shrink-0 rounded-full bg-warning"
              role="img"
              aria-label={gt`Needs you`}
            />
          ) : null}
        </button>
      </div>
      {open ? (
        <div className="@min-[11rem]/branch:ml-2 @min-[11rem]/branch:border-l @min-[11rem]/branch:pl-0.5">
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
}: {
  work: Work;
  root: Folder;
  directory?: string;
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
  const entries = fileBreadcrumbChildren(query.data?.entries ?? [], directory).filter(
    (entry) => entry.label !== ".." && entry.label !== ".",
  );
  return (
    <>
      <ul>
        {entries.map(({ path, kind, label }) => {
          if (kind === "directory")
            return <FolderRow key={path} work={work} root={root} path={path} label={label} />;
          const Icon = /\.(csv|tsv|xlsx?)$/i.test(path) ? Table2Icon : FileTextIcon;
          return (
            <li key={path}>
              <button
                type="button"
                aria-description={path}
                className={cn(
                  "flex min-h-8 w-full items-center gap-2 rounded-md pr-1 text-left text-sm text-foreground/85 hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  work.coordinator ? "pl-6" : "px-2",
                )}
                onClick={() =>
                  work.coordinator || work.view === "review"
                    ? void work.review(folder, label)
                    : work.openEvidence(path)
                }
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <SharedTooltipTrigger
                  label={path}
                  side="right"
                  className="max-w-sm break-all"
                  render={<span className="truncate" />}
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
    <div className="min-h-0 flex-1 overflow-y-auto px-2" ref={work.restoreScroll("workspace")}>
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
  const scope = threadScope(work.projects, home, work.project);
  const directory =
    work.view === "review" && work.file ? (fileBreadcrumbParent(work.file) ?? "") : "";
  return (
    <div className="flex min-h-0 flex-1 flex-col px-2">
      <div className="max-h-[60%] min-h-0 shrink-0 overflow-y-auto overscroll-contain pb-1">
        <h2 className="px-2 py-2 text-xs font-medium text-muted-foreground">
          <T>Threads</T>
        </h2>
        {work.streams
          .filter(({ project }) => contains(scope, projectFolder(project)))
          .map(({ project, tasks }) => (
            <div key={project.id} className="mb-3">
              <p
                className="flex items-center gap-2 px-2 py-1 text-sm font-medium"
                aria-description={project.workspaceRoot}
              >
                <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{work.projectLabel(project)}</span>
              </p>
              {tasks.map(({ thread, status }) => (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() =>
                    matchesThread(thread, work.briefing?.ref)
                      ? void work.coordinate(home)
                      : work.focus(thread)
                  }
                  aria-description={project.workspaceRoot}
                  aria-current={matchesThread(thread, work.activeRef) ? "page" : undefined}
                  ref={matchesThread(thread, work.activeRef) ? revealTask : undefined}
                  className="flex min-h-8 w-full scroll-mt-12 scroll-mb-20 items-center gap-2 rounded-md py-1 pr-2 pl-8 text-left text-sm text-muted-foreground hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-accent aria-[current=page]:font-medium aria-[current=page]:text-foreground"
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
              ))}
            </div>
          ))}
      </div>
      <div
        key={work.fileRoot}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t pt-2"
      >
        <div className="flex items-center">
          <h2
            className="min-w-0 flex-1 truncate px-2 py-2 text-xs font-medium text-muted-foreground"
            aria-description={work.fileRoot}
          >
            <T>Files</T> · {fileDisplayName(directory || work.fileRoot)}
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

export function WorkSidebar() {
  const work = useWork();
  const gt = useGT();
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  if (!work) return null;
  const home = work.home;
  const workspace = work.coordinator || !home;
  return (
    <>
      <div className="drag-region flex h-[var(--workspace-topbar-height)] shrink-0 items-center gap-1 pr-3 pl-(--workspace-controls-left)">
        <span aria-hidden className="w-(--workspace-titlebar-control-size) shrink-0" />
        {workspace ? (
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">
            <T>Workspace</T>
          </h1>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => void work.coordinate(home)}>
            <ArrowLeftIcon />
            <T>Home</T>
          </Button>
        )}
        {workspace && work.projects.length ? <RefreshFiles work={work} /> : null}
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
        {workspace ? <WorkInFolder work={work} from="sidebar" /> : null}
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
      {workspace ? <Workspace work={work} /> : <Threads work={work} />}
      <div className="flex shrink-0 items-center justify-between border-t p-2">
        <Button
          size="sm"
          variant="ghost"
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
          variant="ghost"
          onClick={() => void updateClientSettings({ interfaceMode: "code" })}
        >
          <SquareCodeIcon />
          <T>Code</T>
        </Button>
      </div>
    </>
  );
}
