import { fileBreadcrumbParent } from "../files/filePath";
import { readThreadShells } from "~/state/entities";
import { useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { toastManager } from "../ui/toast";
import { useInstructionLookup } from "./WorkInstructions";
import { composerTargetKey, useComposerDraftStore } from "~/composerDraftStore";
import { newActivity, needsReview } from "./workActivity";
import {
  selectSelectedRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { fileBasename, fileDisplayName, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { formatThreadLink } from "@t3tools/shared/threadLinks";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { appendRequest, handoffFiles, includeDocument } from "./handoffDraft";
import { T, useGT } from "gt-react";
import {
  BookOpenIcon,
  ArrowLeftIcon,
  ArrowUpRightIcon,
  ChevronDownIcon,
  FileTextIcon,
  FolderIcon,
  MessageCircleIcon,
  NotebookTextIcon,
} from "lucide-react";
import { cn } from "~/lib/utils";
import { WorkPath } from "./WorkPath";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { CatchUp, Delegate, RecordReview } from "./WorkReviewControls";
import { WorkInFolder } from "./WorkInFolder";
import { WorkSummary, WorkHeadline, WorkFileHint } from "./WorkSummary";
import type { Work } from "./WorkContext";
import {
  briefingSource,
  briefingTasks,
  instructionsFile,
  contains,
  matchesThread,
  folderKey,
  projectFolder,
  taskRef,
  workpaperPath,
} from "./workRollup";

export interface WorkProps {
  work: Work;
  composer: { current: ChatComposerHandle | null };
}

export function BriefActions({ work, composer, header }: WorkProps & { header?: boolean }) {
  const gt = useGT();
  const { home, overview } = work;
  const lookup = useInstructionLookup(home?.environmentId);
  const [checking, setChecking] = useState(false);
  const ready = useStableCallback(
    () => work.live && !work.pending && !work.readOnly && work.view === "home",
  );
  if (work.view !== "home" || !home || !overview || work.readOnly) return null;
  const destinations = work.projects.filter((p) => contains(home, projectFolder(p)));
  const brief = async (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget;
    const target = work.draftId ?? work.activeRef;
    const root = work.fileRoot;
    if (!target || !root || !work.workspaceRoot || checking) return;
    const key = composerTargetKey(target);
    if (composer.current?.getAttachmentTargetKey() !== key) return;
    const value = composer.current.readSnapshot().value;
    setChecking(true);
    const guidance = await lookup?.(work.workspaceRoot, home.path);
    setChecking(false);
    // An outstanding read must never write into a different conversation or a newer draft.
    const editor = composer.current;
    if (!ready() || !button.isConnected || !editor || editor.getAttachmentTargetKey() !== key)
      return;
    if (editor.readSnapshot().value !== value) {
      toastManager.add({ type: "warning", title: gt`The draft changed. Choose Brief me again.` });
      return;
    }
    const procedures = (guidance?.files ?? [])
      .filter((f) => fileBasename(f.path) === instructionsFile)
      .map((f) => f.path);
    const review = new Set(
      work.reviewState.files.filter(needsReview).map((file) => file.task.thread.id),
    );
    const unread = new Set(
      newActivity(work.reviewState.tasks, readThreadShells()).map((task) => task.thread.id),
    );
    const tasks = briefingTasks(overview.rows, review, unread).map(({ project, thread }) => {
      const files = (work.reviewState.byThread[thread.id] ?? [])
        .filter((file) => !file.change && file.run.runId === thread.latestRun?.runId)
        .toSorted((a, b) => Number(needsReview(b)) - Number(needsReview(a)))
        .flatMap(({ absolute }) => {
          const file = briefingSource(absolute, root, home.path);
          return file ? [serializeComposerFileLink(file)] : [];
        })
        .slice(0, 2);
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
      .flatMap((surface) => {
        const path =
          surface.kind === "file" && briefingSource(surface.relativePath, root, home.path);
        return path ? [path] : [];
      });
    const relative = workspaceRelativeFilePath(home.path, root);
    const scope = relative && relative !== "." ? relative : (work.scopeName ?? home.path);
    const prompt = gt`Brief me on ${{ scope }} and its subfolders. What needs me and why? Link the task and source. Separate facts from recommendations. Check sources for changes, deadlines and dependencies. Flag gaps. Only read and report.`;
    const coverage = work.partial
      ? gt`Some tasks are unavailable. Check the current state of these selected references.`
      : tasks.length < overview.total
        ? gt`These references cover ${{ count: tasks.length }} of ${{ total: overview.total }} tasks. Say which ones you checked.`
        : gt`Check these references for current facts.`;
    const text =
      [
        prompt,
        ...(!guidance || guidance.limited
          ? [gt`Some folder instructions could not be checked.`]
          : []),
        ...(procedures.length
          ? [
              gt`Use these procedures. Check current facts independently. Never reuse prior amounts, exceptions or approvals.`,
              handoffFiles(procedures, root),
            ]
          : []),
        ...(work.partial || tasks.length || sources.length
          ? [coverage, "", ...tasks, ...sources.map(serializeComposerFileLink)]
          : []),
      ].join("\n") + "\n";
    if (!appendRequest(editor, text))
      toastManager.add({ type: "warning", title: gt`The composer is not ready` });
  };
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        aria-label={gt`Brief me`}
        title={gt`Add an editable briefing request`}
        onClick={brief}
        aria-busy={checking}
        disabled={
          checking ||
          !work.live ||
          (!!overview.ownRequest && overview.ownRequest.status?.priority === 0)
        }
        aria-description={gt`Add an editable briefing request`}
      >
        <NotebookTextIcon />
        <span className={header ? "hidden @xl:inline" : undefined}>
          {checking ? <T>Checking…</T> : <T>Brief me</T>}
        </span>
      </Button>
      {!header && !destinations.includes(work.project!) ? <WorkInFolder work={work} /> : null}
      {destinations.length > 0 ? <Delegate work={work} /> : null}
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

/** A resumed assignment has no navigation history. Follow only a single
 * reference still present in its draft, never a title or a remembered folder. */
function AssignmentNavigation({ work }: { work: Work }) {
  const references = useComposerDraftStore((store) =>
    work.draftId ? store.getComposerDraft(work.draftId)?.threadContexts : undefined,
  );
  const link = references?.length === 1 ? references[0] : null;
  const { home, briefing } = work;
  if (!home) return null;
  const origin =
    link?.environmentId === home.environmentId
      ? work.streams.flatMap(({ tasks }) => tasks).find(({ thread }) => matchesThread(thread, link))
      : null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost-muted" size="xs" onClick={() => void work.coordinate(home)}>
        <ArrowLeftIcon />
        {briefing ? <T>Back to briefing</T> : <T>Home</T>}
      </Button>
      {origin && !matchesThread(origin.thread, briefing?.ref) ? (
        <Button
          variant="ghost"
          size="xs"
          aria-description={origin.thread.title}
          title={origin.thread.title}
          onClick={() => work.focus(origin.thread)}
        >
          <ArrowUpRightIcon />
          <T>Open linked task</T>
        </Button>
      ) : null}
    </div>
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
      ? tasks.filter((t) => t.thread.pinnedAt && work.canResume(t.thread))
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
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <ReviewLocation root={work.projectLabel(project)} file={file} />
          {tasks.length ? (
            <Menu>
              <MenuTrigger render={<Button size="xs" variant="ghost-muted" />}>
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
        <WorkHeadline
          onOpen={other ? () => work.openEvidence(file) : undefined}
          fileLabel={gt`Open ${{ name: fileDisplayName(file) }}`}
          description={file}
        >
          {fileDisplayName(file)}
        </WorkHeadline>
        <div className="flex flex-wrap gap-2 empty:hidden">
          {paper && (other || (shown && selected?.kind === "file")) ? null : (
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
                aria-label={!other ? gt`Ask about this file` : undefined}
                onMouseDown={(event) => {
                  if (!event.currentTarget.ownerDocument.getSelection()?.isCollapsed)
                    event.preventDefault();
                }}
                onClick={(event) =>
                  includeDocument(composer.current, work, event.currentTarget.ownerDocument, paper)
                }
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
                  <>
                    <span className="@max-[26rem]:hidden">
                      <T>Ask about this file</T>
                    </span>
                    <span className="@min-[26rem]:hidden">
                      <T>Ask</T>
                    </span>
                  </>
                )}
              </Button>
            </WorkFileHint>
          )}
          {paper ? <Delegate work={work} document={paper} /> : null}
          {paper && shown ? <RecordReview work={work} path={paper} /> : null}
        </div>
      </div>
    );
  }
  if (work.view === "delegate")
    return (
      <div className="@container space-y-4">
        <AssignmentNavigation work={work} />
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
          <T>Review the instructions and permissions. Sending starts a separate task here.</T>
        </p>
      </div>
    );
  return (
    <div className="space-y-4">
      <WorkSummary work={work} />
      <div className="flex flex-wrap items-center gap-2">
        {assigned ? (
          <Button
            className="max-w-full @lg:max-w-1/2"
            size="sm"
            variant={work.overview?.counts.attention ? "ghost" : "default"}
            aria-label={gt`Open assignment`}
            aria-description={assigned.title}
            onClick={() => work.focus(assigned)}
          >
            <ArrowUpRightIcon />
            <T>Open assignment</T>
            {work.overview?.total !== 1 ? (
              <span className="truncate font-normal opacity-85">{assigned.title}</span>
            ) : null}
          </Button>
        ) : null}
        <CatchUp work={work} />
        <BriefActions work={work} composer={composer} />
        {!work.overview?.total && work.live && !work.overview?.ownRequest ? (
          <Button
            variant="ghost-muted"
            size="sm"
            onClick={() => work.openNote({ kind: "instructions" })}
          >
            <BookOpenIcon />
            <T>Folder instructions</T>
          </Button>
        ) : null}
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
    </div>
  );
}
