import { AuthFilesystemWriteScope, type FilesystemEntryMetadata } from "@t3tools/contracts";
import {
  fileBasename,
  resolveWorkspaceFilePath,
  workspaceRelativeFilePath,
} from "@t3tools/shared/path";
import { T, useGT, useLocale } from "gt-react";
import { useEffect, useRef, useState } from "react";
import { useClientSettings } from "~/hooks/useSettings";
import { formatFullTimestamp } from "~/timestampFormat";
import { useStableCallback } from "~/hooks/useStableCallback";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../ui/select";
import { WorkLinkFile } from "./WorkLinkFile";
import { Textarea } from "../ui/textarea";
import { toastManager } from "../ui/toast";
import type { Work } from "./WorkContext";
import { FolderInstructions, useFolderInstructions } from "./WorkInstructions";
import { WorkPath } from "./WorkPath";
import { useFileLabel } from "./WorkReviewControls";
import { usePreviewCheck } from "./usePreviewCheck";
import { useWorkEnvironments } from "./useWorkEnvironments";
import { proposedFile, sameFile } from "./handoffDraft";
import {
  type Note,
  literal,
  noteFolder,
  reviewLink,
  reviewName,
  reviewPath,
  reviewQuote,
  reviewSources,
  sameVersion,
} from "./reviewRecord";
import { instructionPaths, instructionsFile, workpaperPath } from "./workRollup";

type Stamp = FilesystemEntryMetadata | null;
const valid = (stamp?: Stamp) => stamp?.kind === "file" && stamp.mtimeMs !== undefined;

export function WorkNote({ work, note }: { work: Work; note: Note }) {
  const folder = noteFolder(work, note);
  return folder && work.home ? (
    <NoteForm key={folder} work={work} note={note} folder={folder} />
  ) : null;
}

function NoteForm({ work, note, folder: origin }: { work: Work; note: Note; folder: string }) {
  const gt = useGT();
  const locale = useLocale();
  const format = useClientSettings((s) => s.timestampFormat);
  const environmentId = work.home!.environmentId;
  const host = useWorkEnvironments().find((item) => item.environmentId === environmentId);
  const access = useFilesystemReadAccess(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthFilesystemWriteScope);
  const guide = note.kind === "instructions";
  const base = work.workspaceRoot ?? origin;
  const scopes = guide ? instructionPaths(base, origin).scopes.reverse() : [];
  const [folder, setFolder] = useState(origin);
  const instructions = useFolderInstructions(work, work.project, guide ? folder : undefined, base);
  function labelFor(path: string) {
    const route = workspaceRelativeFilePath(path, base);
    return [fileBasename(base) || base, ...(route && route !== "." ? route.split("/") : [])].join(
      " / ",
    );
  }
  const existing =
    guide &&
    instructions.files.some(({ path }) =>
      sameFile(path, resolveWorkspaceFilePath(instructionsFile, folder)),
    );
  const [sources, setSources] = useState(() => reviewSources(work, note, origin));
  const [chosen, setChosen] = useState(() =>
    sources.filter((source) => source.selected).map((source) => source.path),
  );
  const [includeQuote, setIncludeQuote] = useState(!!note.selection);
  const [author, setAuthor] = useState("");
  const [message, setMessage] = useState("");
  const [checked, setChecked] = useState(false);
  const [name, setName] = useState(() => gt`Review note`);
  const [problem, setProblem] = useState("");
  const [discard, setDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const label = useFileLabel(false);
  const filename = guide ? instructionsFile : reviewName(name, folder);
  const destination = filename && proposedFile(filename, folder);
  const canRead = work.live && access.canReadFiles;
  const write = useAtomCommand(projectEnvironment.writeFile, { reportFailure: false });
  const stat = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    refresh: true,
    reportFailure: false,
  });
  const [versions, setVersions] = useState<readonly Stamp[] | null>();
  const [changed, setChanged] = useState(false);
  const previewMatches = usePreviewCheck(work, note.document);
  const inspect = useStableCallback(async (signal?: AbortSignal) => {
    if (!sources.length) return [];
    const result = await stat(
      { environmentId, input: { paths: sources.map((source) => source.path), statOnly: true } },
      signal ? { signal } : undefined,
    );
    return result._tag === "Success" ? result.value.entries : null;
  });
  const checkSources = useStableCallback(async (signal?: AbortSignal) => {
    const next = await inspect(signal);
    if (signal?.aborted || !panel.current) return;
    const stale = next && note.document && !changed && !(await previewMatches(signal));
    if (signal?.aborted || !panel.current) return;
    if (stale) {
      setChecked(false);
      setChanged(true);
      setProblem(gt`The open file may have changed. Reopen it before checking this evidence.`);
    }
    // Keep the versions the user saw before adding another file.
    setVersions((current) =>
      next && current
        ? next.map((stamp, index) => (valid(current[index]) ? current[index]! : stamp))
        : next,
    );
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Check the visible evidence once and compare it with a fresh host read at save.
  useEffect(() => {
    if (!canRead || !sources.length) return;
    const controller = new AbortController();
    void checkSources(controller.signal);
    return () => controller.abort();
  }, [canRead, checkSources, sources]);
  const evidence = sources.flatMap((file, index) => {
    if (!chosen.includes(file.path)) return [];
    const version = versions?.[index];
    const change = work.reviewState.files.find(
      (item) => item.change && sameFile(file.path, item.absolute),
    );
    return [{ ...file, index, version, change, name: reviewPath(file.path, folder, base) }];
  });
  const available =
    !changed && evidence.length > 0 && evidence.every((item) => valid(item.version));
  const quote =
    !changed &&
    note.selection &&
    includeQuote &&
    sources[0]?.selected &&
    chosen.includes(sources[0].path)
      ? note.selection
      : null;
  const text = message.trim();
  const reviewer = author.trim();
  const status = checked ? gt`Checked` : gt`Needs follow-up`;
  const explanation = [
    changed ? gt`Evidence could not be confirmed. Check it again before acting.` : "",
    gt`This review does not authorize any action.`,
  ]
    .filter(Boolean)
    .join(" ");
  const ready = !!(
    canRead &&
    canWrite &&
    !existing &&
    !instructions.checking &&
    !saving &&
    destination &&
    text &&
    (guide
      ? (!scopes.length || scopes.includes(folder)) && evidence.every((item) => valid(item.version))
      : reviewer && (!checked || available)) &&
    (!evidence.length ||
      (versions?.length === sources.length && evidence.every((file) => file.name)))
  );
  const current = useStableCallback(
    (path: string) =>
      canRead &&
      canWrite &&
      destination === path &&
      (folder === origin || scopes.includes(folder)) &&
      readEnvironmentScope(environmentId, AuthFilesystemWriteScope),
  );
  const close = () => work.openNote(null);
  function dismiss() {
    if (busy.current) return;
    if (text || reviewer) setDiscard(true);
    else close();
  }

  function published(at: number) {
    return (
      new Date(at).toLocaleString(locale, {
        timeZone: "UTC",
        dateStyle: "medium",
        timeStyle: "medium",
      }) + " UTC"
    );
  }

  function describe(version?: Stamp, portable = false) {
    if (!valid(version)) return gt`Unverified`;
    const iso = new Date(version!.mtimeMs!).toISOString();
    const modified = portable ? published(version!.mtimeMs!) : formatFullTimestamp(iso, format);
    if (!portable) return gt`Modified ${{ modified }}`;
    return (
      gt`Modified ${{ modified }}` +
      (version?.byteLength !== undefined ? " · " + version.byteLength + " B" : "")
    );
  }

  function record(title: string, at?: number) {
    const lines = evidence.map(({ name, version, index, change }) => {
      const link = "- " + reviewLink(name!);
      if (guide) return link;
      const event =
        change &&
        change.observedAt !== null &&
        change.modifiedAt === version?.mtimeMs &&
        change.state !== "pending"
          ? "  \n  " +
            gt`Task history` +
            " · " +
            literal(change.task.thread.title) +
            " · " +
            label(change) +
            " · " +
            published(change.observedAt)
          : "";
      const excerpt = quote && index === 0 ? reviewQuote(quote, note.anchor) : "";
      return (
        link +
        excerpt +
        (excerpt.startsWith("\n") ? "\n\n  " : "  \n  ") +
        "*" +
        describe(version, true) +
        "*" +
        event
      );
    });
    if (guide)
      return (
        text + (lines.length ? "\n\n## " + gt`References` + "\n\n" + lines.join("\n") : "") + "\n"
      );
    return (
      [
        "# " + literal(title.slice(0, -3)),
        "**" +
          status +
          "** · " +
          literal(reviewer) +
          " · " +
          (at !== undefined ? published(at) : gt`Time added on save`),
        text,
        lines.length ? "## " + gt`Evidence` + "\n\n" + lines.join("\n") : "",
        "*" + explanation + "*",
      ]
        .filter(Boolean)
        .join("\n\n") + "\n"
    );
  }

  const save = useStableCallback(async () => {
    if (!filename || !destination || !ready || busy.current) return;
    busy.current = true;
    setSaving(true);
    setProblem("");
    const uncertain = gt`Save unconfirmed. Check the folder before trying again.`;
    try {
      const result = await stat({
        environmentId,
        input: { paths: [destination], statOnly: true, creationRoot: folder },
      });
      if (!panel.current || !current(destination)) return;
      if (result._tag !== "Success" || !result.value.confirmedMissing) {
        setProblem(
          result._tag === "Success" && result.value.entries[0]
            ? gt`That file already exists. Choose a new name to protect the original.`
            : gt`Can’t verify this location. Check your connection and host version.`,
        );
        return;
      }
      if (evidence.length) {
        const fresh = await inspect();
        const stale =
          !changed &&
          (checked || quote) &&
          sources[0]?.selected &&
          chosen.includes(sources[0].path) &&
          !(await previewMatches());
        if (!panel.current || !current(destination)) return;
        if (
          stale ||
          !fresh ||
          evidence.some(({ index, version }) => !sameVersion(fresh[index], version))
        ) {
          setChecked(false);
          if (fresh) {
            setChanged(true);
            setVersions(fresh);
          }
          setProblem(gt`The evidence may have changed. Check it again before saving.`);
          return;
        }
      }
      const saved = await write({
        environmentId,
        input: {
          cwd: folder,
          relativePath: filename,
          contents: { createOnly: record(filename, Date.now()) },
        },
      });
      if (saved._tag !== "Success") {
        setProblem(uncertain);
        return;
      }
      toastManager.add({ type: "success", title: gt`Saved to folder`, description: destination });
      if (!panel.current) return;
      work.refreshFiles();
      close();
      const file = work.fileRoot && workpaperPath(destination, work.fileRoot);
      if (file || guide) work.openEvidence(file ?? destination);
    } catch {
      setProblem(uncertain);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  });

  const missing =
    guide && evidence.some((item) => versions?.length === sources.length && !valid(item.version));
  const warning = !work.live
    ? gt`Reconnect to save a note.`
    : !canRead || !canWrite
      ? gt`You need permission to read and save files here.`
      : missing
        ? gt`A reference is unavailable. Remove it or check again.`
        : !destination
          ? gt`Choose a new Markdown filename in this folder.`
          : problem;
  const showText = canWrite && !existing && !instructions.checking;
  const picker =
    canRead && sources.length < 32 ? (
      <WorkLinkFile
        host={environmentId}
        root={base}
        key={base}
        onPick={(path) => {
          const prior = sources.find((item) => sameFile(path, item.path));
          if (!prior) setSources([...sources, { path, selected: false }]);
          const selected = prior?.path ?? path;
          if (!chosen.includes(selected)) {
            setChosen([...chosen, selected]);
            setChecked(false);
          }
        }}
      />
    ) : null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) dismiss();
      }}
    >
      <DialogPopup ref={panel} data-work-panel="" className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{guide ? <T>Folder instructions</T> : <T>Record review</T>}</DialogTitle>
          <DialogDescription className="wrap-anywhere select-text">
            {host && host.label + " · "}
            <WorkPath path={folder} />
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <fieldset disabled={saving || discard} className="min-w-0 space-y-4 text-sm">
            {guide ? (
              <>
                {scopes.length > 1 ? (
                  <div className="space-y-1.5">
                    <span className="block font-medium">
                      <T>Applies to this folder and its subfolders</T>
                    </span>
                    <Select<string>
                      value={folder}
                      disabled={saving || discard}
                      onValueChange={(value) => {
                        if (value && scopes.includes(value)) {
                          setProblem("");
                          setFolder(value);
                        }
                      }}
                    >
                      <SelectTrigger aria-label={gt`Destination folder`}>
                        <span className="min-w-0 truncate">{labelFor(folder)}</span>
                      </SelectTrigger>
                      <SelectPopup
                        data-work-picker=""
                        alignItemWithTrigger={false}
                        className="max-w-[var(--available-width)]"
                      >
                        {scopes.map((path) => (
                          <SelectItem value={path} key={path}>
                            <bdi className="wrap-anywhere">{labelFor(path)}</bdi>
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : null}
                <FolderInstructions info={instructions} inspect />
                {existing ? (
                  <p>
                    <T>
                      Instructions.md is already here. Open it in Code or your usual editor to make
                      changes.
                    </T>
                  </p>
                ) : (
                  <p className="text-muted-foreground">
                    <T>
                      Describe the procedure. Keep figures, exceptions and approvals in the period
                      they concern.
                    </T>
                  </p>
                )}
              </>
            ) : null}
            {showText ? (
              <>
                <label className="block space-y-1.5">
                  <span className="font-medium">
                    {guide ? instructionsFile : <T>Review note</T>}
                  </span>
                  <Textarea
                    rows={guide ? 6 : 3}
                    value={message}
                    placeholder={
                      guide
                        ? gt`What should someone doing this work know next time?`
                        : gt`What did you check? What still needs attention?`
                    }
                    onChange={(event) => setMessage(event.target.value)}
                  />
                </label>
                {!guide ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="space-y-1.5">
                        <span className="font-medium">
                          <T>Reviewed by</T>
                        </span>
                        <Input
                          value={author}
                          maxLength={100}
                          placeholder={gt`Your name or initials`}
                          onChange={(event) => setAuthor(event.target.value)}
                        />
                      </label>
                      <label className="space-y-1.5">
                        <span className="font-medium">
                          <T>Filename</T>
                        </span>
                        <Input
                          aria-invalid={!!name && !destination}
                          value={name}
                          onChange={(event) => {
                            setName(event.target.value);
                            setProblem("");
                          }}
                        />
                      </label>
                    </div>
                  </>
                ) : null}
                {sources.length ? (
                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="mb-2 font-medium">
                      {guide ? <T>References</T> : <T>Link evidence</T>}
                    </legend>
                    {sources.map(({ path }, index) => {
                      const name = workpaperPath(path, folder) ?? labelFor(path);
                      const selected = chosen.includes(path);
                      const version = versions?.[index];
                      return (
                        <div key={path}>
                          <label className="flex gap-2 py-1">
                            <Checkbox
                              className="mt-0.5"
                              checked={selected}
                              onCheckedChange={(value) => {
                                setChecked(false);
                                setChosen((old) =>
                                  value ? [...old, path] : old.filter((item) => item !== path),
                                );
                              }}
                            />
                            <span className="min-w-0 leading-5 wrap-anywhere">
                              <bdi>{name}</bdi>
                              {selected && !guide ? (
                                <span className="block text-xs leading-4.5 text-muted-foreground tabular-nums">
                                  {versions === undefined || versions?.length !== sources.length ? (
                                    <T>Checking…</T>
                                  ) : (
                                    describe(version)
                                  )}
                                </span>
                              ) : null}
                            </span>
                          </label>
                          {!changed && sources[index]?.selected && selected && note.selection ? (
                            <label className="my-1 ml-5 flex items-start gap-2 rounded-sm bg-muted px-2 py-1.5">
                              <Checkbox
                                aria-label={gt`Selected text`}
                                className="mt-0.5"
                                checked={includeQuote}
                                onCheckedChange={setIncludeQuote}
                              />
                              <span className="max-h-24 min-w-0 overflow-auto text-sm whitespace-pre-wrap wrap-anywhere select-text">
                                {note.selection}
                              </span>
                            </label>
                          ) : null}
                        </div>
                      );
                    })}
                  </fieldset>
                ) : null}
                {picker}
                {!guide ? (
                  <div className="space-y-2">
                    <label className="flex items-center gap-2">
                      <Checkbox
                        checked={checked}
                        disabled={!available}
                        onCheckedChange={setChecked}
                      />
                      <T>I checked the linked evidence</T>
                    </label>
                    <p className="text-(length:--work-label) text-muted-foreground">
                      <span className="font-medium text-foreground">{status}</span> ·{" "}
                      {gt`This review does not authorize any action.`}
                    </p>
                  </div>
                ) : null}
                {filename && text && (guide || reviewer) && evidence.every((file) => file.name) ? (
                  <details>
                    <summary className="cursor-pointer text-sm font-medium text-(--work-ink) hover:underline">
                      <T>Preview Markdown</T>
                    </summary>
                    <pre
                      tabIndex={0}
                      className="my-2 max-h-60 overflow-auto border-y py-3 text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere select-text"
                    >
                      {record(filename)}
                    </pre>
                  </details>
                ) : null}
              </>
            ) : null}
          </fieldset>
          {versions === null || missing ? (
            <Button variant="outline" size="sm" onClick={() => void checkSources()}>
              <T>Check again</T>
            </Button>
          ) : null}
          {warning ? (
            <p role="alert" className="mt-3 text-sm text-warning-foreground">
              {warning}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          {discard ? (
            <>
              <span role="alert" className="mr-auto text-sm">
                <T>Discard this note?</T>
              </span>
              <Button variant="outline" onClick={() => setDiscard(false)}>
                <T>Keep writing</T>
              </Button>
              <Button variant="destructive" onClick={close}>
                <T>Discard</T>
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" disabled={saving} onClick={dismiss}>
                {!canWrite || existing ? <T>Close</T> : <T>Cancel</T>}
              </Button>
              {canWrite && !existing ? (
                <Button disabled={!ready} onClick={() => void save()}>
                  {saving ? <T>Saving…</T> : guide ? <T>Save instructions</T> : <T>Save review</T>}
                </Button>
              ) : null}
            </>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
