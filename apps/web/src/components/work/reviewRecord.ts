import type { FilesystemEntryMetadata } from "@t3tools/contracts";
import {
  isAbsolutePath,
  isNetworkPath,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
  isWindowsAbsolutePath,
} from "@t3tools/shared/path";
import { fileBreadcrumbParent } from "../files/filePath";
import type { Work } from "./WorkContext";
import { localSource, proposedFile, sameFile, sourcesFor } from "./handoffDraft";
import { workpaperPath } from "./workRollup";

export type Note = {
  readonly kind: "instructions" | "review";
  readonly document?: string;
  readonly selection?: string;
  readonly anchor?: string;
};

export function noteFolder(work: Work, note: Note) {
  if (!work.home || !work.project || !work.fileRoot) return;
  if (note.document) {
    const file = workpaperPath(note.document, work.fileRoot);
    if (!file) return;
    const parent = fileBreadcrumbParent(file);
    return parent ? resolveWorkspaceFilePath(parent, work.fileRoot) : work.fileRoot;
  }
  return work.view === "home" ? work.home.path : work.fileRoot;
}

export function reviewName(name: string, root: string) {
  const value = name.trim();
  const filename = /\.md$/i.test(value) ? value : value + ".md";
  if (
    !value ||
    /^[.]/.test(filename) ||
    /[/\\]/.test(filename) ||
    /^(?:AGENTS|CLAUDE|Instructions)\.md$/i.test(filename)
  )
    return null;
  return proposedFile(filename, root) ? filename : null;
}

export function reviewSources(work: Work, note: Note, folder: string) {
  if (note.kind !== "review" || isNetworkPath(folder)) return [];
  const sources = sourcesFor(work, note, undefined);
  const recent = work.reviewState.files;
  const sibling = (path: string) => {
    const local = workpaperPath(path, folder);
    return local && !local.includes("/");
  };
  // A folder briefing may cite many unrelated documents. Suggest the paper's
  // own references and nearby outputs. Other files are available through search.
  const paths = note.document
    ? [
        ...sources.selected,
        ...(sources.links?.paths ?? []),
        ...recent
          .filter((file) => file.state === "recorded" && sibling(file.absolute))
          .map((file) => file.absolute),
        ...sources.paths.filter(sibling),
      ]
    : [...sources.paths, ...recent.map((file) => file.absolute)];
  const files = new Set<string>();
  for (const path of paths) {
    const absolute = localSource(path, work.workspaceRoot ?? folder);
    if (
      absolute &&
      absolute.length <= 4096 &&
      !Array.from(files).some((other) => sameFile(other, absolute))
    )
      files.add(absolute);
    if (files.size >= 16) break;
  }
  return Array.from(files, (path) => ({
    path,
    selected: sources.selected.some((other) => sameFile(other, path)),
  }));
}

/** Compute a portable reference only between two known places in the same workspace.
 * Never put a host path in a handoff meant to survive a copy to another computer. */
export function reviewPath(path: string, folder: string, root: string) {
  if (
    ![path, folder, root].every(
      (part) => isAbsolutePath(part) && !isNetworkPath(part) && !/[\0-\x1f]/.test(part),
    )
  )
    return null;
  const target = workpaperPath(path, root);
  const source = workspaceRelativeFilePath(folder, root);
  if (!target || !source || (source !== "." && !workpaperPath(source, root))) return null;
  const destination = target.split("/");
  const origin = source === "." ? [] : source.split("/");
  const compare = (part: string) => (isWindowsAbsolutePath(root) ? part.toLowerCase() : part);
  let common = 0;
  while (
    common < origin.length &&
    common < destination.length - 1 &&
    compare(origin[common]!) === compare(destination[common]!)
  )
    common++;
  return "../".repeat(origin.length - common) + destination.slice(common).join("/");
}

export function reviewLink(name: string, anchor?: string) {
  // Preserve the human-readable A1 address next to the link. CSV readers can
  // also follow the standard one-based record,field fragment (RFC 7111).
  const cell = /\.csv$/i.test(name) ? anchor?.match(/^([A-Z]{1,3})([1-9]\d{0,9})$/) : null;
  const column = cell
    ? [...cell[1]!].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0)
    : 0;
  const url = name
    .split("/")
    .map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"))
    .join("/");
  return (
    "[" +
    literal(name.replace(/^(?:\.\.\/)+/, "")) +
    "](" +
    (url.startsWith("../") ? "" : "./") +
    url +
    (cell ? "#cell=" + cell[2] + "," + column : "") +
    ")"
  );
}

export function literal(text: string) {
  return text.replace(/[\r\n]+/g, " ").replace(/([\\`*_~[\]<>|!&])/g, "\\$1");
}

/** Keep the selected passage literal in other Markdown readers too. A workbook
 * address is structural only when it came from the active reader. */
export function reviewQuote(text: string, anchor?: string) {
  if (anchor && text.startsWith(anchor + "\n")) {
    const value = text.slice(anchor.length + 1);
    if (!/[\n\r]/.test(value)) return " · **" + literal(anchor) + "** · " + literal(value);
  }
  return (
    "\n\n" +
    text
      .split(/\r?\n/)
      .map((line) => "  > " + literal(line).replace(/^(\s*)([#=+.-])/, "$1\\$2"))
      .join("  \n")
  );
}

export function sameVersion(
  a: FilesystemEntryMetadata | null | undefined,
  b: FilesystemEntryMetadata | null | undefined,
) {
  return a?.kind === b?.kind && a?.mtimeMs === b?.mtimeMs && a?.byteLength === b?.byteLength;
}
