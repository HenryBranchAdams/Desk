import type { FilesystemEntryMetadata } from "@t3tools/contracts";
import {
  fileBasename,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { ArrowUpRightIcon, ChevronRightIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { cn } from "~/lib/utils";
import { selectActiveRightPanelSurface, useRightPanelStore } from "~/rightPanelStore";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { Button } from "../ui/button";
import { fileBreadcrumbParent } from "../files/filePath";
import type { Work } from "./WorkContext";
import { paperLinks, workpaperPath } from "./workRollup";

export function PaperFailure({
  path,
  attempted,
  cwd,
  message,
  onRetry,
  onBrowse,
}: {
  path: string;
  attempted: string | null;
  cwd: string;
  message: string;
  onRetry: () => void;
  onBrowse: (path: string) => void;
}) {
  // Only offer a directory inside this workspace. Keep the failed citation open
  // in its own tab so the reader can return after locating a moved file.
  const local = workpaperPath(path, cwd);
  const folder = local && fileBreadcrumbParent(local);
  return (
    <div role="alert" className="scrollbar-gutter-both flex min-h-0 flex-1 overflow-auto p-6">
      <div className="m-auto w-full min-w-0 max-w-sm space-y-3 text-sm leading-relaxed">
        <p className="flex items-center gap-2 font-medium text-muted-foreground">
          <TriangleAlertIcon className="size-4 shrink-0 text-warning-foreground" />
          <T>File unavailable</T>
        </p>
        <h2 className="font-(family-name:--work-display) text-2xl font-medium tracking-tight wrap-anywhere">
          {fileBasename(path)}
        </h2>
        <p className="wrap-anywhere text-muted-foreground">{message}</p>
        <div className="flex flex-wrap items-center gap-2 py-1">
          <Button size="sm" variant="outline" onClick={onRetry}>
            <T>Try again</T>
          </Button>
          {folder !== null ? (
            <Button size="sm" variant="ghost" onClick={() => onBrowse(folder)}>
              <T>Open folder</T>
            </Button>
          ) : null}
        </div>
        {attempted ? (
          <details className="text-(length:--work-label) text-muted-foreground">
            <summary className="w-fit cursor-pointer rounded-sm hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
              <T>File path</T>
            </summary>
            <p className="mt-1 wrap-anywhere text-foreground select-all">{attempted}</p>
          </details>
        ) : null}
      </div>
    </div>
  );
}

type Result = {
  key: string;
  signal: AbortSignal;
  entries: readonly (FilesystemEntryMetadata | null)[] | null;
};

export function WorkPaperLinks({
  work,
  path,
  contents,
  revision,
}: {
  work: Work;
  path: string;
  contents: string;
  revision: number;
}) {
  const gt = useGT();
  const root = work.workspaceRoot;
  const visible = useRightPanelStore((state) => {
    const file = selectActiveRightPanelSurface(state.byThreadKey, work.activeRef);
    return file?.kind === "file" && file.relativePath === path && !file.attachment;
  });
  const absolute =
    visible && root && work.fileRoot && resolveWorkspaceFilePath(path, work.fileRoot);
  const links = absolute && root ? paperLinks(contents, absolute, root) : null;
  const { checking, files, key, refresh } = useLinkCheck(
    work,
    absolute || undefined,
    links,
    revision,
  );
  if (!files.length || !links || !absolute) return null;
  const issues = files.filter((file) => file.note);
  const issue = issues[0];
  return (
    <details
      key={absolute}
      className="group/references shrink-0 border-b text-(length:--work-label) text-muted-foreground"
    >
      <summary
        className={cn(
          "flex min-h-8 cursor-pointer list-none items-center gap-2 px-4 py-1.5 hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
          issue && "text-warning-foreground",
        )}
      >
        {issue ? <TriangleAlertIcon className="size-3.5 shrink-0" /> : null}
        <span role="status" className="min-w-0 truncate">
          {checking ? (
            <T>Checking…</T>
          ) : issue ? (
            issues.length > 1 ? (
              gt`${{ count: issues.length }} references to check`
            ) : (
              issue.note + " · " + fileBasename(issue.target)
            )
          ) : (
            <>
              <T>References</T> · {files.length}
              {links.limited ? "+" : ""}
            </>
          )}
        </span>
        <ChevronRightIcon className="size-3 shrink-0 group-open/references:rotate-90" />
      </summary>
      <div className="max-h-48 overflow-y-auto px-4 pb-2">
        {files.map((file) => (
          <button
            type="button"
            key={file.target}
            className="flex min-h-8 w-full flex-wrap items-center gap-x-2 py-1 text-left text-(--work-ink) hover:underline focus-visible:underline"
            aria-description={file.target}
            onClick={() => work.openEvidence(file.path)}
          >
            <span className="min-w-0 wrap-anywhere">{file.label}</span>
            <ArrowUpRightIcon className="size-3" />
            {file.note ? (
              <span className="ml-auto text-warning-foreground">{file.note}</span>
            ) : null}
          </button>
        ))}
        <div className="mt-2 flex items-center gap-2">
          <p className="min-w-0 flex-1 leading-relaxed text-pretty">
            {links.limited ? <T>Only the first local links are shown.</T> : null}{" "}
            <T>Work compares file dates. Check the contents before relying on them.</T>
          </p>
          <Button size="xs" variant="outline" disabled={!key || checking} onClick={refresh}>
            <T>Check again</T>
          </Button>
        </div>
      </div>
    </details>
  );
}

export function useLinkCheck(
  work: Work,
  absolute: string | undefined,
  links: ReturnType<typeof paperLinks> | null,
  revision = 0,
) {
  const gt = useGT();
  const host = work.home?.environmentId;
  const root = work.workspaceRoot;
  const { canReadFiles } = useFilesystemReadAccess(host ?? null);
  const [retry, refresh] = useState(0);
  const [snapshot, setSnapshot] = useState<Result>();
  const stat = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    refresh: true,
    reportFailure: false,
  });
  const key =
    canReadFiles && host && work.live && links?.paths.length
      ? JSON.stringify([host, absolute, links.paths, work.filesRevision, revision, retry])
      : null;
  const check = useStableCallback(async (key: string, signal: AbortSignal) => {
    if (!host || !absolute || !links) return;
    const result = await stat(
      { environmentId: host, input: { paths: [absolute, ...links.paths], statOnly: true } },
      { signal },
    );
    if (!signal.aborted)
      setSnapshot({
        key,
        signal,
        entries: result._tag === "Success" ? result.value.entries : null,
      });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Check the active document's direct links as one batch, retire it on navigation or loss of access.
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void check(key, controller.signal);
    const recheck = () => refresh((i) => i + 1);
    window.addEventListener("focus", recheck);
    return () => {
      controller.abort();
      window.removeEventListener("focus", recheck);
    };
  }, [key, check]);
  if (!host || !absolute || !links?.paths.length || !root || !work.fileRoot)
    return { checking: false, files: [] };
  const current = snapshot?.key === key && !snapshot.signal.aborted ? snapshot : null;
  const checking = !!key && !current;
  const at = current?.entries?.[0]?.mtimeMs;
  const files = links.paths.map((target, index) => {
    const stamp = current?.entries?.[index + 1];
    const note = checking
      ? ""
      : stamp === null || (stamp && stamp.kind !== "file")
        ? gt`Unavailable`
        : at === undefined || stamp?.mtimeMs === undefined
          ? gt`Unverified`
          : stamp.mtimeMs > at
            ? gt`Newer than this document`
            : "";
    const local = workpaperPath(target, work.fileRoot!);
    return {
      note,
      target,
      path: local ?? target,
      label: local ?? workspaceRelativeFilePath(target, root) ?? fileBasename(target),
    };
  });

  return { checking, files, key, refresh: () => refresh((i) => i + 1) };
}
