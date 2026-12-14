import { use } from "react";
import { ArrowUpRightIcon } from "lucide-react";
import { msg, T, useGT, useMessages } from "gt-react";
import { fileBasename } from "@t3tools/shared/path";
import type { ChatMessage } from "~/types";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import {
  TimelineRowActivityCtx,
  TimelineRowCtx,
  type TimelinePresentation,
} from "../chat/timelineRowContext";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ExpandableText } from "../settings/ExpandableText";
import { useThreadWork } from "./WorkContext";
import { FileChangeNotice, useFileLabel } from "./WorkReviewControls";
import { WorkPath } from "./WorkPath";

function EarlierSources({ message }: { message: ChatMessage }) {
  const work = useThreadWork(use(TimelineRowCtx).threadRef);
  const label = useFileLabel(false);
  const gt = useGT();
  if (!work) return null;
  const at = Date.parse(message.createdAt);
  const warnings = work.reviewState.replyWarnings.filter(
    (file) => file.run.runId === message.runId && file.observedAt === at,
  );
  if (!warnings.length) return null;
  const links = warnings.map((file) => (
    <SharedTooltipTrigger
      key={file.absolute}
      label={file.absolute}
      render={
        <button
          type="button"
          className="block min-h-6 max-w-full truncate rounded-sm text-left font-medium text-warning-foreground hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          aria-description={file.absolute}
          onClick={() => work.openEvidence(file.path)}
        />
      }
    >
      {label(file)} · {fileBasename(file.path)}
      <ArrowUpRightIcon className="ml-1 inline size-3.5" />
    </SharedTooltipTrigger>
  ));
  return (
    <div className="min-w-0 text-(length:--work-label) text-warning-foreground">
      {links.length === 1 ? (
        links
      ) : (
        <details>
          <summary className="min-h-6 cursor-pointer font-medium hover:underline">
            {gt`${{ count: links.length }} references to check`}
          </summary>
          {links}
        </details>
      )}
    </div>
  );
}

function BriefingLabel({
  scope,
  message,
  format,
}: {
  scope: string | null;
  message: ChatMessage;
  format: TimestampFormat;
}) {
  const messages = useMessages();
  const { latestRunId } = use(TimelineRowActivityCtx);
  const earlier = !!latestRunId && !!message.runId && latestRunId !== message.runId;
  const sources = earlier && <EarlierSources message={message} />;
  if (!scope) return sources;
  return (
    <div
      data-earlier-briefing={earlier || undefined}
      className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-baseline gap-2">
        <span className="font-semibold">
          {earlier ? <T>Earlier briefing</T> : <T>Project briefing</T>}
        </span>
        {!earlier && <span className="truncate">{scope}</span>}
        <span aria-hidden>·</span>
        <time className="shrink-0 tabular-nums" dateTime={message.updatedAt}>
          {formatDayAwareTimestamp(message.updatedAt, format, undefined, undefined, messages)}
        </time>
      </div>
      {sources}
    </div>
  );
}

/** Keep this value independent of folder expansion, file checks and streaming text.
 * A change here invalidates every visible timeline row. */
export function transcriptPresentation({
  scope,
  title,
  activity,
}: {
  scope: string | null;
  title: string | undefined;
  activity: boolean;
}): TimelinePresentation {
  return {
    assistantHeading: (message, format) => (
      <BriefingLabel scope={scope} message={message} format={format} />
    ),
    collapsePrompt: (text) =>
      !activity && (text.length > 50 || text.includes("\n") || text.trim() === title),
    summary: (text) =>
      markdownPlainText(text.slice(0, 1500), { escapeHtml: true, singleTilde: false }) || text,
    fileApproval: (kind) =>
      kind === "file-change"
        ? { label: msg("Allow this file change?"), notice: <FileChangeNotice /> }
        : kind === "file-read"
          ? { label: msg("Allow reading this file?") }
          : undefined,
    renderFailure: (failure) =>
      failure.class === "provider_error" && failure.message.includes("provider-session:") ? (
        <ExpandableText
          className="ms-7.5 py-1 text-sm leading-relaxed text-foreground/80"
          text={failure.message}
          collapsedText=""
        />
      ) : null,
    renderPath: (path) => <WorkPath key="path" path={path} />,
  };
}
