import { useNavigate } from "@tanstack/react-router";
import { fileDisplayName, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  HistoryIcon,
  SearchIcon,
  SettingsIcon,
  SquareCodeIcon,
  XIcon,
} from "lucide-react";
import { openCommandPalette } from "~/commandPaletteBus";
import { updateClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { fileBreadcrumbParent } from "../files/filePath";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { WorkUnsent } from "./WorkUnsent";
import { DeskMark } from "../DeskMark";
import { WorkInFolder } from "./WorkInFolder";
import { useWorkEnvironments } from "./useWorkEnvironments";
import type { Work } from "./WorkContext";
import { contains, folderKey, matchesThread, projectFolder, threadScope } from "./workRollup";
import { FolderGlyph, FolderRow, RefreshFiles, navigateRows, FolderContents } from "./WorkFiles";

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
        const pending =
          group.length > 1
            ? work.streams.reduce(
                (n, { project, tasks }) =>
                  project.environmentId === env.environmentId
                    ? n + tasks.filter((t) => t.status?.priority === 0).length
                    : n,
                0,
              )
            : 0;
        return group.length > 0 ? (
          <div key={env.environmentId}>
            {environments.length > 1 ? (
              <p className="truncate px-2 py-2 text-xs font-medium text-muted-foreground">
                {env.label}
              </p>
            ) : null}
            {group.length > 1 ? (
              <button
                type="button"
                data-work-row
                aria-haspopup="dialog"
                aria-description={env.label}
                className="mb-1 flex h-8.5 w-full items-center gap-2 rounded-md pr-2.5 pl-6 text-left text-(length:--work-nav) font-medium tracking-(--work-tracking) hover:bg-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                onClick={() =>
                  work.openReport({ environmentId: env.environmentId, view: "updates" })
                }
              >
                <HistoryIcon className="size-4 shrink-0 text-(--work-ink)" />
                <span className="truncate">
                  <T>All projects</T>
                </span>
                {pending > 0 ? (
                  <span className="ml-auto text-xs text-warning-foreground tabular-nums">
                    <span className="sr-only">
                      <T>Decisions waiting</T>{" "}
                    </span>
                    {pending}
                  </span>
                ) : null}
              </button>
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
              <DeskMark />
            </svg>
            <span className="truncate text-lg font-semibold tracking-(--work-tight)">
              <T>Desk</T>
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
      <WorkUnsent work={work} />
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
