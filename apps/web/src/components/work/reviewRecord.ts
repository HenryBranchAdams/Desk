import type { FilesystemEntryMetadata } from "@t3tools/contracts";
import { fileBasename, isNetworkPath, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { fileBreadcrumbParent } from "../files/filePath";
import type { Work } from "./WorkContext";
import { localSource, proposedFile, sameFile, sourcesFor } from "./handoffDraft";
import { workpaperPath } from "./workRollup";

export type Note = {
  readonly kind: "instructions" | "review";
  readonly document?: string;
  readonly selection?: string;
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
  const paths = [
    ...sources.selected,
    ...sources.paths,
    ...work.reviewState.files.map((file) => file.absolute),
  ];
  const files = new Set<string>();
  for (const path of paths) {
    const absolute = localSource(path, folder);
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
    name: workpaperPath(path, folder) ?? fileBasename(path),
    selected: sources.selected.some((other) => sameFile(other, path)),
  }));
}

export function reviewLink(name: string) {
  const url = name
    .split("/")
    .map((part) => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29"))
    .join("/");
  return "[" + literal(name) + "](./" + url + ")";
}

export function literal(text: string) {
  return text.replace(/[\r\n]+/g, " ").replace(/([\\`*_~[\]<>|!])/g, "\\$1");
}

export function sameVersion(
  a: FilesystemEntryMetadata | null | undefined,
  b: FilesystemEntryMetadata | null | undefined,
) {
  return a?.kind === b?.kind && a?.mtimeMs === b?.mtimeMs && a?.byteLength === b?.byteLength;
}
