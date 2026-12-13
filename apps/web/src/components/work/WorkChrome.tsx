import { useComposerHandleContext } from "~/composerHandleContext";
import { composerTargetKey } from "~/composerDraftStore";
import { includeDocument } from "./handoffDraft";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { fileBreadcrumbParent } from "../files/filePath";
import { selectSelectedRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useClientSettings } from "~/hooks/useSettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  fileDisplayName,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import {
  ActivityIcon,
  BookOpenIcon,
  QuoteIcon,
  NotebookPenIcon,
  NotebookTextIcon,
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  EllipsisIcon,
  XIcon,
  ListChecksIcon,
  FolderIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { WorkHandoff } from "./WorkHandoff";
import { Popover, PopoverPopup, PopoverTrigger, PopoverClose } from "../ui/popover";
import { useSidebar } from "../ui/sidebar";
import { NextDecision, CatchUp, Delegate, RecordReview } from "./WorkReviewControls";
import type { Work } from "./WorkContext";
import { projectFolder, workpaperPath, workspaceRootFor } from "./workRollup";
import { BriefActions, type WorkProps } from "./WorkIntro";

function ThreadActions({ work }: { work: Work }) {
  const gt = useGT();
  const { openMenu } = useThreadActionMenu({
    threadRef: work.activeRef,
    projectCwd: work.project?.workspaceRoot ?? null,
    canShareWithGuest: false,
  });
  const label = gt`Thread actions`;
  return (
    <SharedTooltipTrigger
      label={label}
      render={
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={label}
          aria-haspopup="menu"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            openMenu({ x: rect.left, y: rect.bottom + 4 }, contextMenuSourceOf(event));
          }}
        />
      }
    >
      <EllipsisIcon />
    </SharedTooltipTrigger>
  );
}

export function WorkHeader({
  work,
  composer,
  sheet,
  readerOpen,
  compact,
}: WorkProps & { sheet: boolean; readerOpen: boolean; compact: boolean }) {
  const gt = useGT();
  const timeFormat = useClientSettings((s) => s.timestampFormat);
  const { isMobile, toggleSidebar, open } = useSidebar();
  const { home, project, thread, coordinator } = work;
  if (!home || !project) return null;
  const attention = work.overview?.counts.attention ?? 0;
  const activity = work.activity ? gt`Hide activity` : gt`Show activity`;
  const toggleActivity = thread ? (
    <SharedTooltipTrigger
      label={activity}
      render={
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={activity}
          aria-pressed={work.activity}
          onClick={() => work.setActivity(!work.activity)}
        />
      }
    >
      <ActivityIcon />
    </SharedTooltipTrigger>
  ) : null;
  const path = coordinator ? home.path : work.fileRoot;
  const scope = coordinator ? work.scopeName : work.projectLabel(project);
  const root = workspaceRootFor(work.projects, project);
  const relative = path && workspaceRelativeFilePath(path, root.workspaceRoot);
  const parent = relative && relative !== "." ? fileBreadcrumbParent(relative) : null;
  const parentPath = parent
    ? resolveWorkspaceFilePath(parent, root.workspaceRoot)
    : root.workspaceRoot;
  const showBrief = coordinator && thread && work.live && !work.readOnly;
  const completed = coordinator ? thread?.latestRun?.completedAt : null;
  const time = completed ? (
    <time className="shrink-0 text-xs text-muted-foreground" dateTime={completed}>
      {formatDayAwareTimestamp(completed, timeFormat)}
    </time>
  ) : null;
  const actions = thread ? (
    <div className="ml-auto flex shrink-0 items-center">
      {!coordinator ? (
        <>
          <NextDecision work={work} />
          <Delegate work={work} compact />
        </>
      ) : null}
      {toggleActivity}
      <ThreadActions work={work} />
    </div>
  ) : null;
  return (
    <div className="@container flex w-full min-w-0 items-center gap-1 text-sm max-sm:flex-wrap max-sm:gap-y-0 max-sm:pt-1">
      {work.handoff ? <WorkHandoff work={work} composer={composer} input={work.handoff} /> : null}
      {isMobile && coordinator && !showBrief ? (
        <button
          type="button"
          className="min-w-0 truncate rounded-md py-1 pr-2 text-sm font-medium text-muted-foreground hover:text-foreground max-sm:flex-1"
          onClick={toggleSidebar}
        >
          <T>Workspace</T>
        </button>
      ) : null}
      {!coordinator && (!open || isMobile) ? (
        <Button variant="ghost" size="xs" onClick={() => void work.coordinate(home)}>
          <ArrowLeftIcon />
          <T>Home</T>
        </Button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-0.5 max-sm:order-last max-sm:basis-full">
        {parent !== null && !scope?.includes("/") ? (
          <div
            className={cn(
              "hidden min-w-0 max-w-[44%] items-center",
              coordinator && thread ? "@2xl:flex" : "@sm:flex",
              isMobile && coordinator && "max-sm:@min-[19rem]:flex",
            )}
          >
            <Button
              size="sm"
              variant="ghost-muted"
              className="min-w-0 max-w-full flex-1"
              aria-description={parentPath}
              onClick={() =>
                void work.coordinate({ environmentId: root.environmentId, path: parentPath })
              }
            >
              <span className="truncate">
                {parent ? fileDisplayName(parent) : work.projectLabel(root)}
              </span>
            </Button>
            <ChevronRightIcon className="size-3.5 shrink-0 text-muted-foreground/75" />
          </div>
        ) : null}
        <Popover key={coordinator ? "home" : "task"}>
          <PopoverTrigger
            render={<Button size="sm" variant="ghost" className="min-w-0 max-w-full shrink" />}
          >
            <span className="truncate font-semibold tracking-(--work-tracking)">
              {scope?.replaceAll("/", " / ")}
            </span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverPopup width="sm" aria-label={scope || project.title}>
            <p className="mb-2 flex items-center justify-between gap-2 text-sm font-medium">
              {coordinator ? <T>Coordinator</T> : project.title}
              {time}
            </p>
            <p className="mb-3 select-text text-xs wrap-anywhere text-muted-foreground">{path}</p>
            {thread && !coordinator ? (
              <p className="mb-3 break-words text-sm">{thread.title}</p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              {coordinator ? (
                <BriefActions work={work} composer={composer} />
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void work.coordinate(projectFolder(project))}
                >
                  <FolderIcon />
                  <T>Folder overview</T>
                </Button>
              )}
              {!coordinator && thread && work.canResume(thread) ? (
                <Button variant="ghost" size="sm" onClick={() => work.resume(thread)}>
                  <NotebookTextIcon />
                  <T>Use as briefing</T>
                </Button>
              ) : null}
            </div>
            {work.live ? (
              <div className="mt-3 flex flex-wrap gap-1 border-t pt-2">
                <PopoverClose
                  render={<Button variant="ghost" size="sm" />}
                  onClick={() => work.openNote({ kind: "instructions" })}
                >
                  <BookOpenIcon />
                  <T>Folder instructions</T>
                </PopoverClose>
                {work.canWriteNotes ? (
                  <PopoverClose
                    render={<Button variant="ghost" size="sm" />}
                    onClick={() => work.openNote({ kind: "review" })}
                  >
                    <NotebookPenIcon />
                    <T>Record review</T>
                  </PopoverClose>
                ) : null}
              </div>
            ) : null}
          </PopoverPopup>
        </Popover>
        {!work.live ? (
          <span role="status" className="shrink-0 px-2 text-xs font-medium text-warning-foreground">
            <T>Last known</T>
          </span>
        ) : null}
        {compact ? actions : null}
      </div>
      {showBrief ? (
        <div className="hidden shrink-0 items-center gap-1.5 max-sm:@min-[15.5rem]:flex @min-[19rem]:flex max-sm:[&>button]:px-2 max-sm:[&>button]:text-sm">
          <CatchUp work={work} compact />
          <BriefActions work={work} composer={composer} header />
        </div>
      ) : null}
      {compact ? null : actions}
      {sheet && !readerOpen ? (
        <Button
          data-right-panel-toggle
          className="max-sm:ml-auto"
          size="xs"
          variant="ghost"
          aria-description={
            coordinator && work.live && attention
              ? attention === 1
                ? gt`One task needs you`
                : gt`${{ count: attention }} tasks need you`
              : undefined
          }
          onClick={() => work.setSheet(true)}
        >
          {coordinator ? <T>Updates</T> : <T>Evidence</T>}
          {coordinator && work.live && attention ? (
            <span aria-hidden="true" className="text-warning-foreground tabular-nums">
              {attention}
            </span>
          ) : null}
        </Button>
      ) : null}
    </div>
  );
}

export function WorkReaderControls({
  work,
  onClose,
  inline,
}: {
  work: Work;
  onClose: () => void;
  inline?: boolean;
}) {
  const gt = useGT();
  const pending = work.pending;
  const composer = useComposerHandleContext();
  const cite = gt`Add file or selection to reply`;
  const file = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, work.activeRef),
  );
  const path =
    file?.kind === "file" && !file.attachment && work.fileRoot
      ? workpaperPath(file.relativePath, work.fileRoot)
      : null;
  const delegate = path ? (
    <>
      {work.thread && composer && work.live && !work.readOnly && !pending ? (
        <SharedTooltipTrigger
          label={cite}
          render={
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={cite}
              aria-description={path}
              onMouseDown={(event) => {
                if (!event.currentTarget.ownerDocument.getSelection()?.isCollapsed)
                  event.preventDefault();
              }}
              onClick={(event) => {
                const editor = composer.current;
                if (
                  !work.activeRef ||
                  editor?.getAttachmentTargetKey() !== composerTargetKey(work.activeRef)
                )
                  return;
                if (
                  includeDocument(editor, work, event.currentTarget.ownerDocument, path) &&
                  !inline
                )
                  onClose();
              }}
            >
              <QuoteIcon />
            </Button>
          }
        />
      ) : null}
      <RecordReview work={work} path={path} compact />
      <Delegate work={work} document={path} compact={!!inline} />
    </>
  ) : null;
  if (inline) {
    const label = work.coordinator ? gt`Updates` : gt`Close file`;
    return (
      <>
        {delegate}
        <SharedTooltipTrigger
          label={label}
          render={<Button size="icon-sm" variant="ghost" aria-label={label} onClick={onClose} />}
        >
          {work.coordinator ? <ListChecksIcon /> : <XIcon />}
        </SharedTooltipTrigger>
      </>
    );
  }
  return (
    <>
      {delegate}
      <Button size="xs" variant={pending ? "outline" : "ghost"} onClick={onClose}>
        <ArrowLeftIcon />
        {pending ? <T>Back to request</T> : <T>Close</T>}
      </Button>
    </>
  );
}
