import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, CircleSlashIcon, TriangleAlertIcon } from "lucide-react";
import { fileDisplayName } from "@t3tools/shared/path";
import { fileBreadcrumbParent } from "../files/filePath";
import { useComposerHandleContext } from "~/composerHandleContext";
import { composerTargetKey } from "~/composerDraftStore";
import { toastManager } from "../ui/toast";
import { appendRequest } from "./handoffDraft";
import { useQuietThreadProjection } from "~/state/entities";
import { useLabels, taskAppearance, taskResult } from "./WorkTask";
import { BriefingUpdates, WorkQueue } from "./WorkUpdates";
import { EvidenceWarning, ReturnResult } from "./WorkReviewControls";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import type { Work } from "./WorkContext";
import { useSharedTooltip, withSharedTooltip } from "../ui/shared-tooltip";
import { FileGlyph } from "./WorkFiles";
import { taskHeading, folderKey, projectFolder, matchesThread } from "./workRollup";

function RequestSources({ work }: { work: Work }) {
  const gt = useGT();
  const composer = useComposerHandleContext();
  const { thread, activeRef } = work;
  if (!composer || !activeRef || work.readOnly || thread?.latestRun?.status !== "completed")
    return null;
  const request = gt`Recheck your last answer. Link each material claim to its source file and the exact page, section or cell. Flag missing, conflicting or outdated evidence. Read and report only.`;
  return (
    <Button
      size="xs"
      variant="outline"
      onClick={() => {
        const editor = composer.current;
        if (!editor || editor.getAttachmentTargetKey() !== composerTargetKey(activeRef)) return;
        if (editor.readSnapshot().value.includes(request)) editor.focusAtEnd();
        else if (!appendRequest(editor, request))
          toastManager.add({ type: "warning", title: gt`The composer is not ready` });
      }}
    >
      <T>Draft a source request</T>
    </Button>
  );
}

export function WorkPostscript({ work }: { work: Work }) {
  const detail = useQuietThreadProjection(work.thread ? work.activeRef : null);
  const labels = useLabels();
  const result = work.thread && taskResult(work, work.thread, detail?.projection);
  const warning = result?.warning;
  const activity = (
    <Button
      size="xs"
      variant="outline"
      aria-pressed={work.activity}
      onClick={() => work.setActivity(!work.activity)}
    >
      {work.activity ? <T>Hide activity</T> : <T>Show activity</T>}
    </Button>
  );
  const note =
    warning === "unconfirmed" && !work.reviewState.checking
      ? labels.unverifiedResult
      : result?.unlinked
        ? labels.unlinked
        : null;
  const notice =
    note && work.live ? (
      <div className="chat-content-lane px-1">
        <div className="flex flex-wrap items-center gap-2 border-t pt-2 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 basis-52">{note}</span>
          {result?.unlinked ? <RequestSources work={work} /> : null}
          {activity}
        </div>
      </div>
    ) : null;
  if (warning === "declined" || warning === "writeFailed") {
    const Icon = warning === "declined" ? CircleSlashIcon : TriangleAlertIcon;
    return (
      <div className="chat-content-lane px-1">
        <div
          aria-live="polite"
          className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm font-medium text-warning-foreground"
        >
          <Icon className="size-4 shrink-0" />
          {labels[warning]}
          {activity}
          <ReturnResult work={work} />
        </div>
      </div>
    );
  }
  // When a reply omits citations, keep the user's files reachable without implying a read.
  const files = result?.unlinked ? result.sources : result?.recorded;
  const attachments = files?.length ? (
    <div className="chat-content-lane px-1">
      <div
        className="flex flex-wrap items-center gap-2 border-t pt-3 text-(length:--work-label) text-muted-foreground"
        aria-live="polite"
      >
        {result?.unlinked ? <T>From request</T> : <T>Changed files</T>}
        {files.slice(0, 2).map((file) => {
          const name = fileDisplayName(file.path);
          const parent = fileBreadcrumbParent(file.path);
          return (
            <WorkFileHint key={file.path} path={file.absolute}>
              <Button
                size="sm"
                variant="outline"
                aria-description={file.absolute}
                onClick={() => work.openEvidence(file.path)}
                className="max-w-full"
              >
                <FileGlyph path={file.path} />
                {parent ? (
                  <span
                    data-work-filename=""
                    className="max-w-[40%] truncate text-muted-foreground"
                  >
                    {fileDisplayName(parent)} /
                  </span>
                ) : null}
                <span data-work-filename="" className="truncate">
                  {name}
                </span>
              </Button>
            </WorkFileHint>
          );
        })}
        <Button size="xs" variant="ghost" onClick={() => work.openReport("files")}>
          <T>File activity</T>
        </Button>
      </div>
    </div>
  ) : null;
  if (work.view === "home") {
    const reply = detail?.projection.messages.some(
      (message) =>
        message.runId === work.thread?.latestRun?.runId &&
        message.role === "assistant" &&
        !message.streaming,
    );
    return reply ? (
      <>
        {notice}
        {attachments}
        <BriefingUpdates work={work} />
      </>
    ) : null;
  }
  return (
    <>
      {notice}
      {attachments}
      <div className="chat-content-lane px-1 pt-3 empty:hidden">
        <ReturnResult work={work} />
      </div>
    </>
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

export function WorkSummary({ work }: { work: Work }) {
  const gt = useGT();
  const labels = useLabels();
  const { overview, thread, coordinator } = work;
  const detail = useQuietThreadProjection(!coordinator && thread ? work.activeRef : null);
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
    source && status ? taskAppearance(work, source.thread, status, detail?.projection) : null;
  // A declined request already has an outcome and activity control below the exchange.
  const Icon =
    appearance?.warning === "declined" || appearance?.warning === "writeFailed"
      ? null
      : appearance?.Icon;
  const opening = thread?.title.endsWith("...")
    ? detail?.projection.runs.find((run) => run.ordinal === 1)
    : null;
  const prompt =
    opening && detail?.projection.messages.find((message) => message.id === opening.userMessageId);
  const title = coordinator
    ? (decision?.thread.title ?? work.scopeName)
    : thread && taskHeading(thread.title, prompt?.text);
  const total = counts.attention + (ownRequest ? 1 : 0);
  return (
    <div
      className={cn(
        "@container",
        thread && "chat-content-lane px-1 pb-3.5 @xl/work:pt-5 @xl/work:pb-7 @5xl/work:pt-10",
      )}
    >
      {work.live && status && Icon && appearance ? (
        <div className="mb-2 flex items-center gap-2 text-(length:--work-label) font-medium text-muted-foreground">
          <span className={cn("flex shrink-0 items-center gap-1.5", appearance.tone)}>
            <Icon className="size-4" />
            {coordinator && total > 1
              ? gt`${{ count: total }} tasks need you`
              : status.section === "done"
                ? labels[appearance.warning ?? (appearance.excerpt ? "reply" : "finished")]
                : labels[coordinator && !ownRequest ? status.section : status.reason]}
          </span>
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
      {decision && appearance?.question && appearance.question !== title ? (
        <p className="mt-2 max-w-prose text-(length:--work-text) leading-6 text-pretty wrap-anywhere text-foreground/85 select-text">
          {appearance.question}
        </p>
      ) : null}
      {!thread ? <EvidenceWarning work={work} /> : null}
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
