import { msg, T, useMessages } from "gt-react";
import type { RunId } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { formatDayAwareTimestamp } from "~/timestampFormat";
import type { TimelinePresentation } from "../chat/timelineRowContext";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import { ExpandableText } from "../settings/ExpandableText";
import { FileChangeNotice } from "./WorkReviewControls";
import { WorkPath } from "./WorkPath";

function BriefingLabel({
  scope,
  updatedAt,
  format,
}: {
  scope: string;
  updatedAt: string;
  format: TimestampFormat;
}) {
  const messages = useMessages();
  return (
    <div className="mb-3 flex items-baseline gap-2 text-xs text-muted-foreground">
      <span className="shrink-0 font-semibold">
        <T>Project briefing</T>
      </span>
      <span className="truncate">{scope}</span>
      <span aria-hidden>·</span>
      <time className="shrink-0 tabular-nums" dateTime={updatedAt}>
        {formatDayAwareTimestamp(updatedAt, format, undefined, undefined, messages)}
      </time>
    </div>
  );
}

/** Keep this value independent of folder expansion, file checks and streaming text.
 * A change here invalidates every visible timeline row. */
export function transcriptPresentation({
  scope,
  title,
  activity,
  foldCurrent,
  latest,
}: {
  scope: string | null;
  title: string | undefined;
  activity: boolean;
  foldCurrent: boolean;
  latest: RunId | undefined;
}): TimelinePresentation {
  return {
    assistantHeading: (updatedAt, format) =>
      scope ? <BriefingLabel scope={scope} updatedAt={updatedAt} format={format} /> : null,
    collapsePrompt: (text, runId) =>
      !activity &&
      (foldCurrent || runId !== latest) &&
      (text.length > 50 || text.includes("\n") || text.trim() === title),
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
