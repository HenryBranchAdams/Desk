import type { ScopedThreadRef, ThreadContextRecord } from "@t3tools/contracts";
import {
  formatComposerContextReference,
  threadContextRecord,
} from "@t3tools/shared/composerContextReferences";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import {
  isHostPath,
  isWindowsAbsolutePath,
  isNetworkPath,
  normalizeProjectPathForComparison,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { useComposerDraftStore } from "~/composerDraftStore";
import { readRecentReply } from "~/state/threads";
import { selectThreadRightPanelState, useRightPanelStore } from "~/rightPanelStore";
import { markdownPlainText } from "../chat/timelineMinimapItems";
import type { Work } from "./WorkContext";
import type { Handoff } from "./WorkMode";
import { linkedFiles, matchesThread, workpaperPath } from "./workRollup";

export function proposedFile(name: string, root: string) {
  if (
    !name ||
    name !== name.trim() ||
    isNetworkPath(root) ||
    isHostPath(name) ||
    /[\0-\x1f:*?"<>|]/.test(name) ||
    name.length > 512
  )
    return null;
  for (const segment of name.split(/[/\\]/)) {
    if (!segment || segment !== segment.trim() || segment.endsWith(".") || segment.length > 255)
      return null;
    if (isWindowsAbsolutePath(root) && /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(segment))
      return null;
  }
  const path = workpaperPath(name, root);
  if (!path) return null;
  const absolute = resolveWorkspaceFilePath(path, root);
  return absolute.length <= 4096 ? absolute : null;
}

export function sameFile(a: string, b: string) {
  return normalizeProjectPathForComparison(a) === normalizeProjectPathForComparison(b);
}

export function handoffFiles(paths: readonly string[], root: string) {
  return paths
    .map((path) => serializeComposerFileLink(workspaceRelativeFilePath(path, root) ?? path))
    .join("\n");
}

/** Keep quoted text literal. Even a pasted slash command, link or closing fence must stay a quote. */
export function quoteForTask(text: string) {
  let size = 3;
  for (const [run] of text.matchAll(/`+/g)) size = Math.max(size, run.length + 1);
  const fence = "`".repeat(size);
  return fence + "\n" + text + "\n" + fence;
}

export function addResultToDraft(
  destination: ScopedThreadRef,
  from: ScopedThreadRef,
  title: string,
  text: string,
) {
  const store = useComposerDraftStore.getState();
  const draft = store.getComposerDraft(destination);
  const link = threadContextRecord(from, title);
  const prior = draft?.threadContexts.find((item) => item.contextId === link.contextId);
  if (prior && (prior.environmentId !== link.environmentId || prior.threadId !== link.threadId))
    return false;
  const context: ThreadContextRecord = prior ?? link;
  const result = [text, formatComposerContextReference(context)].filter(Boolean).join("\n");
  if (draft?.prompt.includes(result)) return true;
  store.addThreadContexts(destination, [context], { appendReference: false });
  store.setPrompt(destination, [draft?.prompt, result].filter(Boolean).join("\n\n"));
  return true;
}

export function sourcesFor(work: Work, input: Handoff) {
  const { activeRef, thread, fileRoot } = work;
  const excerpt = thread ? readRecentReply(thread) : null;
  const linked = work.reviewState.files.filter((f) => matchesThread(f.task.thread, activeRef));
  const outputs = linked
    .filter((f) => f.state === "recorded" && f.run.runId === thread?.latestRun?.runId)
    .map((f) => f.absolute);
  const tabs = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    activeRef,
  ).surfaces;
  const paths = [
    ...(input.document ? [input.document] : []),
    ...tabs
      .flatMap((tab) => (tab.kind === "file" && !tab.attachment ? [tab.relativePath] : []))
      .reverse(),
    ...(excerpt && fileRoot ? linkedFiles(excerpt.slice(0, 8192), fileRoot) : []),
    ...linked.filter((f) => !f.change).map((f) => f.path),
  ];
  const unique = new Set<string>();
  for (const path of paths) {
    const local = fileRoot ? workpaperPath(path, fileRoot) : null;
    if (local && fileRoot) unique.add(resolveWorkspaceFilePath(local, fileRoot));
  }
  const selected = input.returnTo
    ? outputs
    : input.document && fileRoot
      ? [resolveWorkspaceFilePath(input.document, fileRoot)]
      : [];
  return {
    paths: [...new Set([...selected, ...outputs, ...unique])].slice(0, 16),
    selected,
    quote: input.selection ?? (excerpt ? markdownPlainText(excerpt.slice(0, 3000)) : ""),
  };
}
