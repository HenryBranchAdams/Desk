import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId, FilesystemEntryMetadata } from "@t3tools/contracts";
import { fileBasename, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { Checkbox } from "../ui/checkbox";
import type { Work } from "./WorkContext";
import { instructionPaths, instructionsFile, workspaceRootFor } from "./workRollup";

type Entry = { path: string; stamp: FilesystemEntryMetadata };
const query = { refresh: true, reportFailure: false };

// An explicit briefing and a handoff should see the same procedure hierarchy.
// Return metadata only. The instruction preview is a separate, intentional read.
export function useInstructionLookup(host: EnvironmentId | undefined) {
  const { canReadFiles } = useFilesystemReadAccess(host ?? null);
  const stat = useAtomQueryRunner(filesystemEnvironment.getMetadata, query);
  if (!canReadFiles || !host) return null;
  return async (ceiling: string, folder: string, signal?: AbortSignal) => {
    const { paths, limited } = instructionPaths(ceiling, folder);
    const response = paths.length
      ? await stat(
          { environmentId: host, input: { paths, statOnly: true } },
          signal ? { signal } : undefined,
        )
      : null;
    if (signal?.aborted) return;
    const entries = response?._tag === "Success" ? response.value.entries : [];
    const files = paths.flatMap((path, index) => {
      const stamp = entries[index];
      return stamp?.kind === "file" ? [{ path, stamp }] : [];
    });
    return { files, limited: limited || entries.length !== paths.length };
  };
}

export function useFolderInstructions(
  work: Work,
  destination: EnvironmentProject | null | undefined,
  folder: string | undefined,
  scope?: string,
) {
  const host = destination?.environmentId;
  const lookup = useInstructionLookup(host);
  const base =
    scope ??
    (destination && folder
      ? workspaceRootFor(work.projects, destination).workspaceRoot
      : undefined);
  const ceiling =
    folder && base && workspaceRelativeFilePath(folder, base) !== null ? base : folder;
  const key =
    work.live && lookup && folder && host
      ? JSON.stringify([host, ceiling, folder, work.filesRevision])
      : null;
  const [result, setResult] = useState<{
    key: string;
    signal: AbortSignal;
    files: Entry[];
    limited: boolean;
  }>();
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const load = useStableCallback(async (key: string, signal: AbortSignal) => {
    if (!ceiling || !folder || !lookup) return;
    const data = await lookup(ceiling, folder, signal);
    if (data && !signal.aborted) setResult({ key, signal, ...data });
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Read just the instruction filenames when an assignment or instruction sheet opens or changes destination.
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void load(key, controller.signal);
    return () => controller.abort();
  }, [key, load]);

  const current = key && result?.key === key && !result.signal.aborted ? result : undefined;
  const files = current?.files ?? [];
  const picked = files.filter(
    ({ path }) => choices[path] ?? fileBasename(path) === instructionsFile,
  );
  return {
    host,
    ceiling,
    files,
    picked,
    checking: !!key && !current,
    limited: !!folder && (!key || current?.limited),
    choose: (path: string, value: boolean) => setChoices((old) => ({ ...old, [path]: value })),
  };
}

function InstructionPreview({
  host,
  root,
  path,
}: {
  host: EnvironmentId;
  root: string;
  path: string;
}) {
  const [text, setText] = useState<string | null>();
  const read = useAtomQueryRunner(projectEnvironment.readFile, query);
  const show = useStableCallback(async (signal: AbortSignal) => {
    const response = await read(
      { environmentId: host, input: { cwd: root, relativePath: path } },
      { signal },
    );
    if (!signal.aborted)
      setText(
        response._tag === "Success" && !response.value.truncated && !response.value.readOnly
          ? response.value.contents
          : null,
      );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Open a plain text preview only after the user expands this file.
  useEffect(() => {
    const controller = new AbortController();
    void show(controller.signal);
    return () => controller.abort();
  }, [show]);

  return (
    <div
      className="my-2 max-h-44 overflow-auto rounded-sm border px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap wrap-anywhere select-text"
      tabIndex={0}
    >
      {text === undefined ? (
        <T>Loading…</T>
      ) : text ? (
        text.slice(0, 12000)
      ) : text === "" ? (
        <T>Empty file</T>
      ) : (
        <T>Can’t preview this file. Check it before sharing.</T>
      )}
      {text && text.length > 12000 ? (
        <p className="text-muted-foreground">
          <T>Only the beginning is shown.</T>
        </p>
      ) : null}
    </div>
  );
}

export function FolderInstructions({
  info,
  inspect,
}: {
  info: ReturnType<typeof useFolderInstructions>;
  inspect?: boolean;
}) {
  const gt = useGT();
  const { host, ceiling, files, picked, checking, limited } = info;
  const [open, setOpen] = useState<string>();
  if (checking)
    return (
      <p className="text-sm text-muted-foreground" role="status">
        <T>Checking folder instructions…</T>
      </p>
    );
  if (!ceiling || !host || (!files.length && !limited)) return null;
  return (
    <fieldset className="min-w-0 space-y-1 text-sm">
      <legend className="mb-1 font-medium">
        <T>Folder instructions</T>
      </legend>
      {files.map(({ path }) => {
        const relative = workspaceRelativeFilePath(path, ceiling)!;
        const label = fileBasename(ceiling) + " / " + relative.replaceAll("/", " / ");
        return (
          <div key={path}>
            <div className="flex min-h-8 items-center gap-2">
              {!inspect ? (
                <Checkbox
                  aria-label={gt`Include ${{ file: label }}`}
                  checked={picked.some((item) => item.path === path)}
                  onCheckedChange={(value) => info.choose(path, value)}
                />
              ) : null}
              <button
                type="button"
                className="min-w-0 flex-1 py-1 text-left text-(--work-ink) hover:underline focus-visible:underline"
                aria-expanded={open === path}
                aria-description={path}
                onClick={() => setOpen(open === path ? undefined : path)}
              >
                <bdi className="wrap-anywhere">{label}</bdi>
              </button>
            </div>
            {open === path ? (
              <InstructionPreview host={host} root={ceiling} path={relative} />
            ) : null}
          </div>
        );
      })}
      {limited ? (
        <p role="status" className="text-xs text-warning-foreground">
          <T>Some folders couldn’t be checked. Confirm the instructions before sending.</T>
        </p>
      ) : null}
      {!inspect && files.length ? (
        <p className="text-xs leading-4.5 text-muted-foreground">
          <T>Open a file to inspect it. Your agent may also load its own instructions.</T>
        </p>
      ) : null}
    </fieldset>
  );
}
