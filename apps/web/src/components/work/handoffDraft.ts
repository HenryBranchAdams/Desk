import { msg } from "gt-react";
import { m } from "~/i18n/messages";
import { type ScopedThreadRef, type ThreadContextRecord } from "@t3tools/contracts";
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
import { getProjectFileContents } from "../files/projectFilesQueryState";
import { linkedFiles, matchesThread, paperLinks, workpaperPath } from "./workRollup";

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
export function quoteForTask(text: string, anchor?: string, link?: string) {
  const location = anchor && text.startsWith(anchor + "\n") ? anchor : "";
  const value = location ? text.slice(location.length + 1) : text;
  // A cell or short passage can sit beside the reference. Keep syntax,
  // multi-line quotes and arbitrary identifiers inside a literal block.
  if (value.length <= 320 && /^[\p{L}\p{M}\p{N}\p{Sc} .,%()'‘’!?:;–—-]+$/u.test(location + value))
    return [link, location, "“" + value + "”"].filter(Boolean).join(" · ");
  let size = 3;
  for (const [run] of text.matchAll(/`+/g)) size = Math.max(size, run.length + 1);
  const fence = "`".repeat(size);
  return (link ? link + "\n\n" : "") + fence + "\n" + text + "\n" + fence;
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

/** Keep the file beside its excerpt. Two different sheets may have exactly
 * the same text in the same cell. */
export function includeDocument(
  editor: ChatComposerHandle | null,
  work: Work,
  owner: Document,
  path: string,
) {
  if (!editor || editor.getSendContext().answeringPendingUserInput) return false;
  const link = serializeComposerFileLink(path);
  const selection = documentSelection(work, owner, path);
  const text = selection ? quoteForTask(selection.selection, selection.anchor, link) : link;
  if (editor.readSnapshot().value.includes(text)) {
    editor.focusAtEnd();
    return true;
  }
  return selection
    ? appendRequest(editor, text)
    : editor.insertTextAtEnd(link + " ", { ensureLeadingBoundary: true });
}

export function localSource(path: string, root: string | undefined) {
  const relative = root && workpaperPath(path, root);
  return root && relative ? resolveWorkspaceFilePath(relative, root) : null;
}

/** Capture a location from the same visible reader as the passage. The workbook already
 * exposes the focused cell and its displayed value to assistive technology. */
function workbookCell(panel: HTMLElement) {
  const grid = panel.querySelector<HTMLElement>('[role="grid"][data-sheet]');
  const id = grid?.getAttribute("aria-activedescendant");
  if (!grid || !id || !grid.getClientRects().length) return;
  const cell = Array.from(grid.querySelectorAll('[role="gridcell"]')).find(
    (item) => item.id === id,
  );
  const address = cell?.getAttribute("aria-label");
  const name = grid.getAttribute("aria-label");
  if (!cell || !address || !/^[A-Z]{1,3}[1-9][0-9]*$/.test(address) || !name) return;
  const anchor = `'${name.replaceAll("'", "''")}'!${address}`;
  return { anchor, selection: anchor + "\n" + cell.textContent };
}

function passageLocation(element: Element, text: string) {
  const page = element.closest("[data-pdf-text-layer]")?.previousElementSibling;
  if (page?.tagName === "CANVAS") return page.getAttribute("aria-label");
  const cell = element.closest('[role="cell"]');
  const col = cell?.getAttribute("aria-colindex");
  const row = cell?.closest("[data-preview-row]")?.getAttribute("data-source-row");
  if (!row || !col || !/^\d+$/.test(col)) return;
  const column = cell
    ?.closest('[role="table"]')
    ?.querySelector(`[role="columnheader"][aria-colindex="${col}"]`)
    ?.getAttribute("data-source-column");
  if (!column || !cell) return;
  const address = column + row;
  // A double-click inside "(1,200.00)" can select just "200". Never present
  // a fragment as the whole amount or silently share the unselected part.
  return text === cell.textContent ? address : m(msg`Excerpt from ${{ cell: address }}`);
}

/** Read only on an explicit request. Selections can survive changing tabs, tasks and hosts. */
export function documentSelection(
  work: Pick<Work, "activeRef" | "fileRoot">,
  owner: Document,
  requested?: string,
): { document: string; selection: string; anchor?: string } | undefined {
  const ref = work.activeRef;
  if (!ref || !work.fileRoot) return;
  const file = selectActiveRightPanelSurface(useRightPanelStore.getState().byThreadKey, ref);
  if (file?.kind !== "file" || file.attachment) return;
  const path = workpaperPath(file.relativePath, work.fileRoot);
  if (!path || (requested && requested !== path)) return;
  const key = JSON.stringify([ref.environmentId, ref.threadId, file.relativePath]);
  const selection = owner.getSelection();
  if (!selection || selection.isCollapsed) {
    if (!/\.(?:xls[xmb]?|ods)$/i.test(path)) return;
    const panel = Array.from(owner.querySelectorAll<HTMLElement>("[data-work-document]")).find(
      (node) =>
        node.dataset.workDocument === key &&
        node.getClientRects().length &&
        (requested || node.contains(owner.activeElement)),
    );
    const cell = panel && workbookCell(panel);
    if (cell) return { document: path, ...cell };
    return;
  }
  if (selection.rangeCount !== 1) return;
  const node = selection.getRangeAt(0).commonAncestorContainer;
  const element = isElementOfAnyWindow(node) ? node : node.parentElement;
  const panel = element?.closest<HTMLElement>("[data-work-document]");
  if (
    !element ||
    !panel?.getClientRects().length ||
    panel.dataset.workDocument !== key ||
    element.closest("input, textarea, button, [contenteditable=true], [role=alert], [role=status]")
  )
    return;
  const text = selection.toString();
  const location = passageLocation(element, text);
  if (text.trim())
    return location
      ? { document: path, anchor: location, selection: location + "\n" + text }
      : { document: path, selection: text };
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
  let links: ReturnType<typeof paperLinks> | null = null;
  // A feedback note carries references of its own. Offer the open document's
  // direct links without including or reading any of them by default.
  if (
    activeRef &&
    document &&
    fileRoot &&
    input.document &&
    /\.(?:md|markdown|mdx)$/i.test(document)
  ) {
    const text = getProjectFileContents(activeRef.environmentId, fileRoot, input.document);
    if (text) {
      links = paperLinks(text, document, work.workspaceRoot ?? fileRoot);
      for (const file of links.paths) paths.add(file);
    }
  }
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
    paper: document || undefined,
    links,
    paths: visible,
    selected: visible.filter((item) => chosen.includes(item)),
    quote: input.selection ?? (excerpt ? markdownPlainText(excerpt.slice(0, 3000)) : ""),
  };
}
