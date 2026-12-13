import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { AuthProvidersManageScope } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEnvironmentScope } from "~/state/session";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { fileBreadcrumbParent } from "../files/filePath";
import { readRecentReply } from "~/state/threads";
import {
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useClientSettings } from "~/hooks/useSettings";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  fileBasename,
  fileDisplayName,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { readPastedComposerClipboard } from "../composerInlineTokenPaste";
import { T, useGT } from "gt-react";
import {
  ActivityIcon,
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  CircleSlashIcon,
  ChevronRightIcon,
  CornerDownRightIcon,
  EllipsisIcon,
  XIcon,
  ListChecksIcon,
  FileTextIcon,
  FolderIcon,
  MessageCircleIcon,
  NotebookTextIcon,
  PlusIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { WorkPath } from "./WorkPath";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import {
  Combobox,
  ComboboxTrigger,
  ComboboxEmpty,
  ComboboxSearchInput,
  ComboboxList,
  ComboboxItem,
  ComboboxPopup,
} from "../ui/combobox";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { useSidebar } from "../ui/sidebar";
import type { PendingApproval } from "../../session-logic";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { ComposerSurface } from "../chat/ComposerSurface";
import { NextDecision, CatchUp } from "./WorkReviewControls";
import { WorkInFolder } from "./WorkInFolder";
import { WorkSummary, WorkHeadline, WorkFileHint } from "./WorkBoard";
import { useWorkEnvironments } from "./useWorkEnvironments";
import type { Work } from "./WorkContext";
import {
  briefingTasks,
  contains,
  folderKey,
  linkedFiles,
  projectFolder,
  taskRef,
  workpaperPath,
  workspaceRootFor,
} from "./workRollup";

interface WorkProps {
  work: Work;
  composer: { current: ChatComposerHandle | null };
}

function BriefActions({ work, composer, header }: WorkProps & { header?: boolean }) {
  const gt = useGT();
  const { home, overview } = work;
  if (work.view !== "home" || !home || !overview || work.readOnly) return null;
  const destinations = work.projects
    .filter((p) => contains(home, projectFolder(p)))
    .sort(
      (a, b) =>
        Number(b === work.project) - Number(a === work.project) || a.title.localeCompare(b.title),
    );
  const brief = () => {
    const editor = composer.current;
    if (!editor || editor.getSendContext().answeringPendingUserInput) return;
    const tasks = briefingTasks(overview.rows).map(({ project, thread }) => {
      const files = linkedFiles(
        readRecentReply(thread)?.slice(0, 4000) ?? "",
        thread.worktreePath ?? project.workspaceRoot,
      )
        .slice(0, 2)
        .map((path) =>
          serializeComposerFileLink(
            resolveWorkspaceFilePath(path, thread.worktreePath ?? project.workspaceRoot),
          ),
        );
      const folder = workspaceRelativeFilePath(project.workspaceRoot, home.path);
      return [
        folder === "." ? project.title : folder,
        formatThreadLink(taskRef(thread), thread.title.slice(0, 90)),
        ...files,
      ].join(" · ");
    });
    const sources = selectThreadRightPanelState(
      useRightPanelStore.getState().byThreadKey,
      work.activeRef,
    )
      .surfaces.filter((surface) => surface.kind === "file" && !surface.attachment)
      .slice(-3)
      .flatMap((surface) => (surface.kind === "file" ? [surface.relativePath] : []));
    const relative = workspaceRelativeFilePath(home.path, work.fileRoot);
    const scope = relative && relative !== "." ? relative : (work.scopeName ?? home.path);
    const prompt = `Brief me on ${scope} and its subfolders. What needs me and why? Link the task and source. Separate facts from recommendations. Verify dependencies and deadlines. Flag gaps. Only read and report.`;
    const coverage = work.partial
      ? "Some tasks are unavailable. Check the current state of these selected references."
      : tasks.length < overview.total
        ? `These references cover ${tasks.length} of ${overview.total} tasks. Say which ones you checked.`
        : "Check these references for current facts.";
    const text =
      [
        prompt,
        ...(work.partial || tasks.length || sources.length
          ? ["", ...tasks, ...sources.map(serializeComposerFileLink), "", coverage]
          : []),
      ].join("\n") + "\n";
    const clipboardPaste = readPastedComposerClipboard({
      getData: (type) => (type === "text/plain" ? text : ""),
    });
    editor.insertTextAtEnd(clipboardPaste.text, { clipboardPaste, asBlock: true });
  };
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        aria-label={gt`Brief me`}
        title={gt`Add an editable briefing request`}
        onClick={brief}
        disabled={
          !work.live || (!!overview.ownRequest && overview.ownRequest.status?.priority === 0)
        }
        aria-description={gt`Add an editable briefing request`}
      >
        <NotebookTextIcon />
        <span className={header ? "hidden @xl:inline" : undefined}>
          <T>Brief me</T>
        </span>
      </Button>
      {!header && !destinations.includes(work.project!) ? <WorkInFolder work={work} /> : null}
      {destinations.length > 0 ? (
        <Combobox<EnvironmentProject>
          disabled={!work.live}
          items={destinations}
          value={null}
          autoHighlight
          itemToStringLabel={(project) => project.title + " " + project.workspaceRoot}
          onValueChange={(project) => {
            if (project) work.delegate(project);
          }}
        >
          <ComboboxTrigger aria-label={gt`Delegate`} render={<Button size="sm" />}>
            <PlusIcon className={header ? "hidden @md:block" : undefined} />
            <T>Delegate</T>
            <ChevronDownIcon
              className={header ? "hidden max-sm:@min-[19rem]:block @md:block" : undefined}
            />
          </ComboboxTrigger>
          <ComboboxPopup align="start" className="w-84">
            <p className="px-3 pt-2 text-xs font-medium text-muted-foreground">
              <T>Start an independent task in</T>
            </p>
            <ComboboxSearchInput
              aria-label={gt`Search projects`}
              placeholder={gt`Search projects...`}
            />
            <ComboboxEmpty>
              <T>No matching projects.</T>
            </ComboboxEmpty>
            <ComboboxList scrollAreaClassName="max-h-72">
              {(project: EnvironmentProject) => {
                const relative = workspaceRelativeFilePath(project.workspaceRoot, home.path);
                const parent = relative ? fileBreadcrumbParent(relative) : null;
                const directory =
                  relative === "."
                    ? gt`Current folder`
                    : [
                        work.scopeName,
                        parent?.replaceAll("/", " / "),
                        relative && fileBasename(relative) !== project.title
                          ? fileBasename(relative)
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" / ");
                return (
                  <ComboboxItem
                    key={project.id}
                    value={project}
                    hideIndicator
                    aria-description={project.workspaceRoot}
                    title={project.workspaceRoot}
                  >
                    <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium wrap-anywhere">
                        {project.title}
                      </span>
                      <span className="block text-xs leading-5 wrap-anywhere text-muted-foreground">
                        {directory}
                      </span>
                    </span>
                  </ComboboxItem>
                );
              }}
            </ComboboxList>
          </ComboboxPopup>
        </Combobox>
      ) : null}
    </>
  );
}

function ReviewLocation({ root, file }: { root: string; file: string }) {
  const folders = fileBreadcrumbParent(file)?.split("/").filter(Boolean) ?? [];
  const path = [root, ...folders].join(" / ");
  const style =
    "flex items-start gap-2 text-(length:--work-label) leading-5 wrap-anywhere text-muted-foreground";
  const icon = <FolderIcon className="mt-0.5 size-4 shrink-0" />;
  if (folders.length < 4)
    return (
      <p className={style}>
        {icon}
        {path}
      </p>
    );
  return (
    <details className="group/path">
      <summary
        aria-label={path}
        className={cn(
          style,
          "w-fit max-w-full cursor-pointer rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
      >
        {icon}
        <span className="line-clamp-2">{[root, "…", ...folders.slice(-2)].join(" / ")}</span>
        <ChevronDownIcon className="mt-1 size-3 shrink-0 group-open/path:rotate-180" />
      </summary>
      <p className="mt-2 pl-6 text-(length:--work-label) leading-5 wrap-anywhere text-muted-foreground select-text">
        {path}
      </p>
    </details>
  );
}

export function WorkIntro({ work, composer }: WorkProps) {
  const gt = useGT();
  const { home, project, assigned, file } = work;
  // A narrow reader must close before the user can include its selected source.
  const review = work.view === "review" ? work.activeRef : null;
  const selected = useRightPanelStore((state) =>
    selectSelectedRightPanelSurface(state.byThreadKey, review),
  );
  const shown = useRightPanelStore(
    (state) => selectThreadRightPanelState(state.byThreadKey, review).isOpen,
  );
  if (!home || !project) return null;
  const tasks =
    work.streams
      .find((s) => s.project === project)
      ?.tasks.filter(({ thread }) => !thread.worktreePath) ?? [];
  const pinned =
    folderKey(home) === folderKey(projectFolder(project))
      ? tasks.filter((t) => t.thread.pinnedAt)
      : [];
  if (work.view === "review" && file) {
    const paper =
      selected?.kind !== "file"
        ? file
        : selected.attachment
          ? null
          : workpaperPath(selected.relativePath, project.workspaceRoot);
    const other = paper !== file;
    const sourceFolder = paper ? fileBreadcrumbParent(paper) : null;
    return (
      <div className="@container space-y-4">
        <ReviewLocation root={work.projectLabel(project)} file={file} />
        <WorkHeadline
          onOpen={other ? () => work.openEvidence(file) : undefined}
          fileLabel={gt`Open ${{ name: fileDisplayName(file) }}`}
          description={file}
        >
          {fileDisplayName(file)}
        </WorkHeadline>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {other || (shown && selected?.kind === "file") ? null : (
            <Button size="sm" variant="outline" onClick={() => work.openEvidence(file)}>
              <FileTextIcon />
              <T>Open file</T>
            </Button>
          )}
          {work.readOnly || !paper ? null : (
            <WorkFileHint path={paper}>
              <Button
                size="sm-multiline"
                variant="outline"
                className="max-w-full text-left"
                aria-description={paper}
                onClick={() => {
                  const editor = composer.current;
                  if (!editor) return;
                  const link = serializeComposerFileLink(paper);
                  if (editor.readSnapshot().value.includes(link)) editor.focusAtEnd();
                  else editor.insertTextAtEnd(link + " ", { ensureLeadingBoundary: true });
                }}
              >
                <MessageCircleIcon />
                {other ? (
                  <span className="min-w-0">
                    <span
                      data-work-filename
                      className="line-clamp-2 wrap-anywhere"
                    >{gt`Ask about ${{ file: fileDisplayName(paper) }}`}</span>
                    {sourceFolder !== fileBreadcrumbParent(file) ? (
                      <span
                        aria-hidden
                        data-work-filename
                        className="block truncate text-(length:--work-label) font-normal text-muted-foreground"
                      >
                        {sourceFolder?.normalize("NFC") || work.projectLabel(project)}
                      </span>
                    ) : null}
                  </span>
                ) : (
                  <T>Ask about this file</T>
                )}
              </Button>
            </WorkFileHint>
          )}
          {tasks.length ? (
            <Menu>
              <MenuTrigger render={<Button size="sm" variant="ghost" />}>
                <T>Choose thread</T>
                <ChevronDownIcon />
              </MenuTrigger>
              <MenuPopup align="start">
                {tasks.map(({ thread }) => (
                  <MenuItem key={thread.id} onClick={() => work.focus(thread, file)}>
                    {thread.title}
                  </MenuItem>
                ))}
              </MenuPopup>
            </Menu>
          ) : null}
        </div>
      </div>
    );
  }
  if (work.view === "delegate")
    return (
      <div className="@container space-y-4">
        <Button variant="ghost-muted" size="xs" onClick={() => void work.coordinate(home)}>
          <ArrowLeftIcon />
          <T>Back to briefing</T>
        </Button>
        <div className="space-y-2">
          <WorkHeadline>{gt`New task in ${{ folder: work.projectLabel(project) }}`}</WorkHeadline>
          <p className="flex items-start gap-2 text-(length:--work-label) leading-5 wrap-anywhere text-muted-foreground">
            <FolderIcon className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 select-text">
              <WorkPath path={project.workspaceRoot} />
            </span>
          </p>
        </div>
        <p className="max-w-prose text-(length:--work-text) leading-6 text-pretty">
          <T>
            Describe the outcome, name the sources and say what needs your review. Sending starts a
            separate task in this folder.
          </T>
        </p>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            const folder = project.workspaceRoot;
            composer.current?.insertTextAtEnd(
              `In ${folder}, use [sources] to draft [output file]. Check [dependency]. Flag discrepancies, link the draft and ask [question]. Leave it unsent. Do not make external changes.`,
              { ensureLeadingBoundary: true },
            );
          }}
        >
          <CornerDownRightIcon />
          <T>Add assignment outline</T>
        </Button>
      </div>
    );
  return (
    <div className="space-y-4">
      <WorkSummary work={work} />
      <div className="flex flex-wrap items-center gap-2">
        <CatchUp work={work} />
        <BriefActions work={work} composer={composer} />
        {pinned.length ? (
          <Menu>
            <MenuTrigger render={<Button variant="ghost" size="sm" />}>
              <T>Resume briefing</T>
              <ChevronDownIcon />
            </MenuTrigger>
            <MenuPopup align="start">
              {pinned.map(({ thread }) => (
                <MenuItem key={thread.id} onClick={() => work.resume(thread)}>
                  {thread.title}
                </MenuItem>
              ))}
            </MenuPopup>
          </Menu>
        ) : null}
      </div>
      {assigned ? (
        <Button
          className="max-w-full"
          size="sm"
          variant="ghost"
          onClick={() => work.focus(assigned)}
        >
          <ArrowUpRightIcon />
          <T>Open assignment</T>
          <span className="sr-only">{assigned.title}</span>
        </Button>
      ) : null}
    </div>
  );
}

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
      {!coordinator ? <NextDecision work={work} /> : null}
      {toggleActivity}
      <ThreadActions work={work} />
    </div>
  ) : null;
  return (
    <div className="@container flex w-full min-w-0 items-center gap-1 text-sm max-sm:flex-wrap max-sm:gap-y-0 max-sm:pt-1">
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
        <Popover>
          <PopoverTrigger
            render={<Button size="sm" variant="ghost" className="min-w-0 max-w-full" />}
          >
            <span className="truncate font-semibold tracking-(--work-tracking)">
              {scope?.replaceAll("/", " / ")}
            </span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverPopup width="sm">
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
            </div>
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
  if (inline) {
    const label = work.coordinator ? gt`Updates` : gt`Close file`;
    return (
      <SharedTooltipTrigger
        label={label}
        render={<Button size="icon-sm" variant="ghost" aria-label={label} onClick={onClose} />}
      >
        {work.coordinator ? <ListChecksIcon /> : <XIcon />}
      </SharedTooltipTrigger>
    );
  }
  return (
    <Button size="xs" variant={pending ? "outline" : "ghost"} onClick={onClose}>
      <ArrowLeftIcon />
      {pending ? <T>Back to request</T> : <T>Close</T>}
    </Button>
  );
}

// The editor placeholder vanishes on the first keystroke. Keep the effect of sending
// visible for exactly the requests the native typing guard has revealed.
export function WorkReplyNotice({ approvals }: { approvals: readonly PendingApproval[] }) {
  const gt = useGT();
  const first = approvals[0];
  const targets = first?.supportsFeedback ? [first] : approvals;
  const count = targets.filter((item) => item.responseCapability === "live").length;
  if (!count) return null;
  return (
    <div
      role="status"
      className="flex items-start gap-1.5 px-4 pt-3 text-(length:--work-label) font-medium text-warning-foreground work-short:pt-1.5 work-short:text-xs"
    >
      <CircleSlashIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
      {count === 1
        ? gt`Sending this reply declines the request.`
        : gt`Sending this reply declines ${{ count }} requests.`}
    </div>
  );
}

export function WorkDestination({
  work,
  fullAccess,
  children,
}: {
  work: Work;
  fullAccess: boolean;
  children: React.ReactNode;
}) {
  const gt = useGT();
  const environments = useWorkEnvironments();
  const navigate = useNavigate();
  const failed = work.thread?.latestRun?.status === "failed" ? work.thread : null;
  const canManageProviders = useEnvironmentScope(
    failed?.environmentId ?? null,
    AuthProvidersManageScope,
  );
  const env = environments.find((e) => e.environmentId === work.project?.environmentId);
  const relative =
    work.view === "home" && work.home
      ? workspaceRelativeFilePath(work.home.path, work.fileRoot)
      : null;
  const subfolder = relative && relative !== "." ? work.home?.path : null;
  return (
    <ComposerSurface.ContextStrip className="gap-2 text-xs work-short:pt-0.5">
      {work.readOnly ? (
        <span
          className="shrink-0 font-medium text-warning-foreground"
          aria-description={gt`This connection cannot change threads.`}
        >
          {gt`Read-only`}
        </span>
      ) : (
        <FolderIcon className="ml-1 size-3.5 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <Popover>
          <PopoverTrigger
            aria-description={work.fileRoot}
            render={<Button size="compact" variant="ghost-muted" className="-mx-2 max-w-full" />}
          >
            <span className="truncate">
              {environments.length > 1 && env ? env.label + " · " : null}
              {work.project ? work.projectLabel(work.project) : null}
            </span>
            {subfolder ? (
              <span className="max-w-2/3 shrink-0 truncate">
                {relative === fileBasename(subfolder) ? "/ " : "/ … / "}
                {fileDisplayName(subfolder)}
              </span>
            ) : null}
            <ChevronDownIcon aria-hidden className="size-3 shrink-0" />
          </PopoverTrigger>
          <PopoverPopup
            align="start"
            side="top"
            width="sm"
            aria-label={gt`Current folder`}
            className="wrap-anywhere select-text"
          >
            {environments.length > 1 && env ? (
              <p className="mb-1 font-medium">{env.label}</p>
            ) : null}
            {subfolder ? (
              <>
                <p className="text-xs font-medium">{gt`Current folder`}</p>
                <p className="mb-2">
                  <WorkPath path={subfolder} />
                </p>
                <p className="text-xs font-medium">{gt`Project folder`}</p>
              </>
            ) : null}
            {work.fileRoot ? <WorkPath path={work.fileRoot} /> : null}
          </PopoverPopup>
        </Popover>
      </div>

      {failed && canManageProviders ? (
        <Button
          size="xs"
          variant="ghost"
          onClick={() =>
            void navigate({
              to: "/settings/providers",
              search: {
                environmentId: failed.environmentId,
                instanceId: failed.providerInstanceId,
              },
            })
          }
        >
          <T>Provider settings</T>
        </Button>
      ) : null}
      {work.assigned && work.thread && work.view === "home" ? (
        <Button
          variant="ghost"
          size="xs"
          aria-label={gt`Open assignment`}
          title={work.assigned.title}
          onClick={() => work.assigned && work.focus(work.assigned)}
        >
          <ArrowUpRightIcon />
          <span className="hidden @lg/work:inline">
            <T>Open assignment</T>
          </span>
        </Button>
      ) : null}
      <span
        className={cn(
          "flex shrink-0 items-center",
          fullAccess && "rounded-md bg-warning/10 text-warning-foreground",
        )}
      >
        {children}
      </span>
    </ComposerSurface.ContextStrip>
  );
}
