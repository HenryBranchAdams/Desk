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
import { isElementOfAnyWindow } from "~/lib/ownerWindow";
import {
  selectActiveRightPanelSurface,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import { readPastedComposerClipboard } from "../composerInlineTokenPaste";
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

/** Both generated requests use the native paste path, including its undo history and link handling. */
export function appendRequest(editor: ChatComposerHandle | null, text: string) {
  if (!editor || editor.getSendContext().answeringPendingUserInput) return false;
  const clipboardPaste = readPastedComposerClipboard({
    getData: (type) => (type === "text/plain" ? text : ""),
  });
  return editor.insertTextAtEnd(clipboardPaste.text, { clipboardPaste, asBlock: true });
}

export function localSource(path: string, root: string | undefined) {
  const relative = root && workpaperPath(path, root);
  return root && relative ? resolveWorkspaceFilePath(relative, root) : null;
}

/** Read a quote only on an explicit handoff. Selections can survive switching tabs or tasks. */
export function documentSelection(work: Pick<Work, "activeRef" | "fileRoot">, owner: Document) {
  const ref = work.activeRef;
  const selection = owner.getSelection();
  if (!ref || !work.fileRoot || !selection || selection.isCollapsed || selection.rangeCount !== 1)
    return;
  const file = selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, ref);
  if (file?.kind !== "file" || file.attachment) return;
  const path = workpaperPath(file.relativePath, work.fileRoot);
  if (!path) return;
  const node = selection.getRangeAt(0).commonAncestorContainer;
  const element = isElementOfAnyWindow(node) ? node : node.parentElement;
  const panel = element?.closest<HTMLElement>("[data-work-document]");
  if (
    !panel?.getClientRects().length ||
    panel.dataset.workDocument !==
      JSON.stringify([ref.environmentId, ref.threadId, file.relativePath]) ||
    element?.closest("input, textarea, button, [contenteditable=true]")
  )
    return;
  const text = selection.toString();
  if (text.trim()) return { document: path, selection: text };
}

export function sourcesFor(work: Work, input: Handoff, excerpt: string | undefined) {
  const { activeRef, thread, fileRoot } = work;
  const linked = work.reviewState.files.filter((f) => matchesThread(f.task.thread, activeRef));
  const outputs = linked
    .filter((f) => f.state === "recorded" && f.run.runId === thread?.latestRun?.runId)
    .map((f) => f.absolute);
  const tabs = selectThreadRightPanelState(
    useRightPanelStore.getState().byThreadKey,
    activeRef,
  ).surfaces;
  const document = input.document && localSource(input.document, fileRoot);
  const chosen = input.returnTo ? outputs : document ? [document] : [];
  const paths = new Set([...chosen, ...outputs]);
  for (const name of [
    ...tabs
      .flatMap((tab) => (tab.kind === "file" && !tab.attachment ? [tab.relativePath] : []))
      .reverse(),
    ...(excerpt && fileRoot ? linkedFiles(excerpt.slice(0, 8192), fileRoot) : []),
    ...linked.filter((f) => !f.change).map((f) => f.path),
  ]) {
    const path = localSource(name, fileRoot);
    if (path) paths.add(path);
    if (paths.size >= 16) break;
  }
  // Never include anything without a corresponding visible checkbox.
  const visible = [...paths].slice(0, 16);
  return {
    paths: visible,
    selected: visible.filter((item) => chosen.includes(item)),
    quote: input.selection ?? (excerpt ? markdownPlainText(excerpt.slice(0, 3000)) : ""),
  };
}
