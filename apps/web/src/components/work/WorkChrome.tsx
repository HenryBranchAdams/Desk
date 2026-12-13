import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import * as DateTime from "effect/DateTime";
import { AuthProvidersManageScope } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { useEnvironmentScope } from "~/state/session";
import { useThreadActionMenu } from "~/hooks/useThreadActionMenu";
import { contextMenuSourceOf } from "~/contextMenuSource";
import { fileBreadcrumbParent } from "../files/filePath";
import { readRecentReply } from "~/state/threads";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import { useClientSettings } from "~/hooks/useSettings";
import { useQuietThreadProjection } from "~/state/entities";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  fileBasename,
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
  CornerDownRightIcon,
  EllipsisIcon,
  FileTextIcon,
  FolderIcon,
  MessageCircleIcon,
  NotebookTextIcon,
  UsersIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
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
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { ComposerSurface } from "../chat/ComposerSurface";
import { WorkInFolder } from "./WorkInFolder";
import { WorkSummary } from "./WorkBoard";
import { useWorkEnvironments, type Work } from "./WorkContext";
import {
  briefingTasks,
  contains,
  folderKey,
  linkedFiles,
  projectFolder,
  taskRef,
} from "./workRollup";

interface WorkProps {
  work: Work;
  composer: { current: ChatComposerHandle | null };
}

function BriefActions({ work, composer, header }: WorkProps & { header?: boolean }) {
  const gt = useGT();
  const { home, overview } = work;
  if (work.view !== "home" || !home || !overview || work.readOnly) return null;
  const destinations = work.projects.filter((p) => contains(home, projectFolder(p)));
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
      (editor.readSnapshot().value.trim() ? "\n\n" : "") +
      [
        prompt,
        ...(work.partial || tasks.length || sources.length
          ? ["", ...tasks, ...sources.map(serializeComposerFileLink), "", coverage]
          : []),
      ].join("\n") +
      "\n";
    const clipboardPaste = readPastedComposerClipboard({
      getData: (type) => (type === "text/plain" ? text : ""),
    });
    editor.insertTextAtEnd(clipboardPaste.text, { clipboardPaste });
  };
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        className={header ? "hidden @2xl:inline-flex" : undefined}
        onClick={brief}
        disabled={
          !work.live || (!!overview.ownRequest && overview.ownRequest.status?.priority === 0)
        }
        aria-description={gt`Add an editable briefing request`}
      >
        <NotebookTextIcon />
        <T>Brief me</T>
      </Button>
      {!header && !destinations.includes(work.project!) ? <WorkInFolder work={work} /> : null}
      {destinations.length > 0 ? (
        <Combobox<EnvironmentProject>
          items={destinations}
          value={null}
          autoHighlight
          itemToStringLabel={(project) => project.title + " " + project.workspaceRoot}
          onValueChange={(project) => {
            if (project) work.delegate(project);
          }}
        >
          <ComboboxTrigger
            aria-label={gt`Delegate`}
            render={<Button size={header ? "xs" : "sm"} variant="outline" />}
          >
            <UsersIcon className={header ? "max-sm:hidden" : undefined} />
            <T>Delegate</T>
            <ChevronDownIcon className={header ? "max-sm:hidden" : undefined} />
          </ComboboxTrigger>
          <ComboboxPopup align="start" className="w-80">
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
              {(project: EnvironmentProject) => (
                <ComboboxItem key={project.id} value={project} hideIndicator>
                  <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    {project.title}
                    <span className="block break-all text-xs text-muted-foreground">
                      {project.workspaceRoot}
                    </span>
                  </span>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxPopup>
        </Combobox>
      ) : null}
    </>
  );
}

export function WorkIntro({ work, composer }: WorkProps) {
  const { home, project, assigned, file } = work;
  const selected = useRightPanelStore((state) =>
    selectActiveRightPanelSurface(state.byThreadKey, work.activeRef),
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
  if (work.view === "review" && file)
    return (
      <div className="space-y-3">
        <h1 className="truncate text-2xl font-semibold tracking-tight">{fileBasename(file)}</h1>
        <p className="text-sm wrap-anywhere text-muted-foreground">
          {[work.projectLabel(project), fileBreadcrumbParent(file)?.replaceAll("/", " / ")]
            .filter(Boolean)
            .join(" / ")}
        </p>
        <div className="flex flex-wrap gap-2">
          {selected?.kind === "file" && selected.relativePath === file ? null : (
            <Button size="sm" variant="outline" onClick={() => work.openEvidence(file)}>
              <FileTextIcon />
              <T>Open file</T>
            </Button>
          )}
          {tasks.length ? (
            <Menu>
              <MenuTrigger render={<Button size="sm" variant="outline" />}>
                <MessageCircleIcon />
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
          {work.readOnly ? null : (
            <Button size="sm" variant="ghost" onClick={() => composer.current?.focusAtEnd()}>
              <T>Ask about this file</T>
            </Button>
          )}
        </div>
      </div>
    );
  if (work.view === "delegate")
    return (
      <div className="space-y-3">
        <Button variant="ghost-muted" size="xs" onClick={() => void work.coordinate(home)}>
          <ArrowLeftIcon />
          <T>Back to briefing</T>
        </Button>
        <h1 className="truncate text-2xl font-semibold tracking-tight">
          <T>New task</T> · {work.projectLabel(project)}
        </h1>
        <p className="text-sm wrap-anywhere text-muted-foreground">{project.workspaceRoot}</p>
        <p className="text-sm text-foreground/80">
          <T>
            Name the sources, a separate output file and the decision to bring back. Sending starts
            a new thread.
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
  onClose,
}: WorkProps & { sheet: boolean; readerOpen: boolean; compact: boolean; onClose: () => void }) {
  const gt = useGT();
  const timeFormat = useClientSettings((s) => s.timestampFormat);
  const { isMobile, toggleSidebar, open } = useSidebar();
  const { home, project, thread, coordinator } = work;
  if (!home || !project) return null;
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
  const completed = coordinator ? thread?.latestRun?.completedAt : null;
  const time = completed ? (
    <time className="shrink-0 text-xs text-muted-foreground" dateTime={completed}>
      {formatDayAwareTimestamp(completed, timeFormat)}
    </time>
  ) : null;
  const actions = thread ? (
    <div className="ml-auto flex shrink-0 items-center">
      {toggleActivity}
      <ThreadActions work={work} />
    </div>
  ) : null;
  return (
    <div className="@container flex w-full min-w-0 items-center gap-1 text-sm max-sm:flex-wrap">
      {isMobile ? (
        <button
          type="button"
          className="min-w-0 truncate rounded-md py-1 text-sm font-medium"
          onClick={toggleSidebar}
        >
          {coordinator ? <T>Workspace</T> : <T>Threads</T>}
        </button>
      ) : null}
      {!coordinator && (!open || isMobile) ? (
        <Button variant="ghost" size="xs" onClick={() => void work.coordinate(home)}>
          <ArrowLeftIcon className="max-sm:hidden" />
          <T>Home</T>
        </Button>
      ) : null}
      <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:order-last max-sm:basis-full">
        {coordinator && !isMobile ? (
          <span
            className={cn(
              "hidden shrink-0 text-muted-foreground",
              thread ? "@3xl:inline" : "@md:inline",
            )}
          >
            <T>Coordinator</T> /
          </span>
        ) : null}
        <Popover>
          <PopoverTrigger
            render={
              <Button
                size="sm"
                variant="ghost"
                className={cn("min-w-0 max-w-full", !coordinator && "max-sm:max-w-[50%]")}
              />
            }
          >
            <span className="truncate">{scope}</span>
            <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
          </PopoverTrigger>
          <PopoverPopup width="sm">
            <p className="mb-2 flex items-center justify-between gap-2 text-sm font-medium">
              {coordinator ? <T>Coordinator</T> : project.title}
              {time}
            </p>
            <p className="mb-3 break-all text-xs text-muted-foreground">{path}</p>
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
        {!coordinator ? (
          <>
            <span className="hidden text-muted-foreground @sm:inline max-sm:inline">/</span>
            <span className="hidden min-w-0 flex-1 truncate @sm:inline max-sm:inline">
              {thread?.title ?? (work.file && fileBasename(work.file))}
            </span>
          </>
        ) : null}
        {compact ? actions : null}
      </div>
      {compact ? <span className="flex-1" /> : null}
      {coordinator && thread ? (
        <div className="hidden shrink-0 items-center gap-2 @sm:flex max-sm:flex">
          <span className="hidden @lg:contents">{time}</span>
          <BriefActions work={work} composer={composer} header />
        </div>
      ) : null}
      {compact ? null : actions}
      {sheet && !readerOpen ? (
        <Button
          data-right-panel-toggle
          size="xs"
          variant="ghost"
          onClick={() => work.setSheet(true)}
        >
          {coordinator ? <T>Updates</T> : <T>Evidence</T>}
        </Button>
      ) : null}
      {readerOpen && !sheet ? (
        <Button size="xs" variant="ghost" onClick={onClose}>
          {coordinator ? <T>Updates</T> : <T>Close file</T>}
        </Button>
      ) : null}
    </div>
  );
}

export function WorkReaderControls({ work, onClose }: { work: Work; onClose: () => void }) {
  const pending = work.pending;
  return (
    <Button size="xs" variant={pending ? "outline" : "ghost"} onClick={onClose}>
      <ArrowLeftIcon />
      {pending ? <T>Back to request</T> : <T>Close</T>}
    </Button>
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
  const detail = useQuietThreadProjection(work.thread ? work.activeRef : null);
  const navigate = useNavigate();
  const failed = work.thread?.latestRun?.status === "failed" ? work.thread : null;
  const canManageProviders = useEnvironmentScope(
    failed?.environmentId ?? null,
    AuthProvidersManageScope,
  );
  const runStart = work.thread?.latestRun?.requestedAt;
  const declined =
    runStart &&
    detail?.projection.runtimeRequests.some(
      (request) =>
        request.decision === "decline" && DateTime.formatIso(request.createdAt) >= runStart,
    );
  const env = environments.find((e) => e.environmentId === work.project?.environmentId);
  const relative =
    work.view === "home" && work.home
      ? workspaceRelativeFilePath(work.home.path, work.fileRoot)
      : null;
  return (
    <ComposerSurface.ContextStrip className="gap-2 text-xs">
      {work.readOnly ? (
        <span
          className="shrink-0 font-medium text-warning-foreground"
          aria-description={gt`This connection cannot change threads.`}
        >
          {gt`Read-only`}
        </span>
      ) : declined ? (
        <Button size="xs" variant="ghost-warning" onClick={() => work.setActivity(true)}>
          <T>Action declined</T>
        </Button>
      ) : (
        <FolderIcon className="ml-1 size-3.5 shrink-0" />
      )}
      <SharedTooltipTrigger
        label={work.fileRoot}
        render={<span className="min-w-0 flex-1 truncate" />}
      >
        {environments.length > 1 && env ? env.label + " · " : null}
        {work.project ? work.projectLabel(work.project) : null}
        {relative && relative !== "." ? " / " + relative : null}
      </SharedTooltipTrigger>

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
          onClick={() => work.assigned && work.focus(work.assigned)}
        >
          <ArrowUpRightIcon />
          <T>Open assignment</T>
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
