import { T, useGT } from "gt-react";
import { useRef, useState } from "react";
import { ArrowRightIcon } from "lucide-react";
import { fileBasename, fileDisplayName, workspaceRelativeFilePath } from "@t3tools/shared/path";
import {
  threadContextRecord,
  formatComposerContextReference,
} from "@t3tools/shared/composerContextReferences";
import {
  composerDraftHasUserContent,
  composerTargetKey,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { useStableCallback } from "~/hooks/useStableCallback";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useQuietThreadProjection, readEnvironmentThreadGroupsEnabled } from "~/state/entities";
import type { ChatComposerHandle } from "../chat/ChatComposer";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter,
  DialogPanel,
} from "../ui/dialog";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import type { Work } from "./WorkContext";
import type { Handoff } from "./WorkMode";
import { useLinkCheck } from "./WorkPaperLinks";
import { WorkLinkFile } from "./WorkLinkFile";
import { FileGlyph } from "./WorkFiles";
import { usePreviewCheck } from "./usePreviewCheck";
import { useWorkEnvironments } from "./useWorkEnvironments";
import { WorkPath } from "./WorkPath";
import { openTask } from "./WorkReviewControls";
import { returnOutcome, useLabels } from "./WorkTask";
import { canReportRun, needsReview } from "./workActivity";
import { FolderInstructions, useFolderInstructions } from "./WorkInstructions";
import { DestinationPicker, WorkInFolder } from "./WorkInFolder";
import {
  addResultToDraft,
  appendRequest,
  handoffFiles,
  proposedFile,
  quoteForTask,
  sameFile,
  sourcesFor,
} from "./handoffDraft";
import { contains, matchesThread, projectFolder, taskRef, workDraftKey } from "./workRollup";

export function WorkHandoff({
  work,
  composer,
  input,
}: {
  work: Work;
  composer: { current: ChatComposerHandle | null };
  input: Handoff;
}) {
  const gt = useGT();
  const { thread, home, project } = work;
  const detail = useQuietThreadProjection(thread ? work.activeRef : null);
  const [sources] = useState(() => {
    const current = detail?.projection.messages.findLast(
      (message) =>
        message.role === "assistant" &&
        message.runId === thread?.latestRun?.runId &&
        !message.streaming,
    );
    return { ...sourcesFor(work, input, current?.text), runId: thread?.latestRun?.runId };
  });
  const [available, setAvailable] = useState(sources.paths);
  const [files, setFiles] = useState(sources.selected);
  const links = useLinkCheck(work, sources.paper, sources.links);
  const previewMatches = usePreviewCheck(work, input.selection ? input.document : undefined);
  const [includeQuote, setIncludeQuote] = useState(!!input.selection);
  const [quote, setQuote] = useState(sources.quote);
  const [link, setLink] = useState(true);
  const [goal, setGoal] = useState("");
  const [output, setOutput] = useState("");
  const [subagent, setSubagent] = useState(false);
  const [selectedId, setSelectedId] = useState(project?.id);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const read = useAtomQueryRunner(filesystemEnvironment.getMetadata, {
    refresh: true,
    reportFailure: false,
  });
  const access = useFilesystemReadAccess(home?.environmentId ?? null);
  const environments = useWorkEnvironments();
  const destination = work.streams
    .flatMap((row) => row.tasks)
    .find((task) => matchesThread(task.thread, input.returnTo));
  const options = work.projects
    .filter((item) => home && contains(home, projectFolder(item)))
    .sort((a, b) => a.title.localeCompare(b.title));
  const selected = input.returnTo
    ? work.projects.find(
        (item) =>
          item.environmentId === home?.environmentId && item.id === destination?.thread.projectId,
      )
    : subagent
      ? project
      : options.find((item) => item.id === selectedId);
  const group =
    thread &&
    thread.projectId === selected?.id &&
    readEnvironmentThreadGroupsEnabled(thread.environmentId)
      ? thread.group
      : undefined;
  const prior = useComposerDraftStore((store) => {
    if (input.returnTo || subagent || !selected) return false;
    const draft = store.getDraftSessionByLogicalProjectKey(
      workDraftKey(selected, projectFolder(selected), "delegate"),
      group?.id,
    );
    return (
      !!draft &&
      !draft.promotedTo &&
      composerDraftHasUserContent(store.getComposerDraft(draft.draftId))
    );
  });
  const root =
    selected &&
    ((subagent ? work.fileRoot : destination?.thread.worktreePath) ?? selected.workspaceRoot);
  const host = environments.find((env) => env.environmentId === home?.environmentId);
  const normal = !subagent && !input.returnTo;
  const unregistered = normal && !options.length;
  const guidance = useFolderInstructions(
    work,
    selected,
    prior || input.returnTo ? undefined : (root ?? undefined),
    subagent ? work.workspaceRoot : undefined,
  );
  const sourcesOnly = available.filter(
    (path) => !guidance.files.some((entry) => sameFile(entry.path, path)),
  );
  const instructions = guidance.picked.map((entry) => entry.path);
  const picker =
    selected && root && access.canReadFiles && work.live && available.length < 32 ? (
      <WorkLinkFile
        key={root}
        host={selected.environmentId}
        root={root}
        onPick={(path) => {
          const guidanceFile = guidance.files.find((entry) => sameFile(entry.path, path));
          if (guidanceFile) {
            guidance.choose(guidanceFile.path, true);
            return;
          }
          const existing = available.find((item) => sameFile(item, path));
          if (!existing) setAvailable([...available, path]);
          if (!files.includes(existing ?? path)) setFiles([...files, existing ?? path]);
        }}
      />
    ) : null;
  const affected = work.reviewState.files.find(
    (file) => matchesThread(file.task.thread, work.activeRef) && needsReview(file),
  );
  const labels = useLabels();
  const status = thread?.latestRun?.status;
  const resultChanged =
    !!input.returnTo && (!canReportRun(status) || sources.runId !== thread?.latestRun?.runId);
  const note =
    input.returnTo && thread && !resultChanged
      ? returnOutcome(work, thread, detail?.projection)
      : null;
  const outcome = note === "unconfirmed" ? labels.unverifiedResult : note && labels[note];
  const reviewNote = affected
    ? gt`Check the source again before relying on this result. Keep all actions on hold.`
    : gt`Please review this result before taking any further action.`;
  const expected = normal && output && root ? proposedFile(output, root) : null;
  const collision =
    expected &&
    ([...files, ...instructions].some((path) => sameFile(path, expected)) ||
      work.reviewState.files.some(
        (file) =>
          file.change &&
          sameFile(file.absolute, expected) &&
          (file.state === "pending" || file.state === "conflict"),
      ));
  const conflict =
    normal && output && root
      ? !expected
        ? gt`Enter a path inside the destination folder.`
        : collision
          ? gt`This name is in use. Choose a different file.`
          : ""
      : "";
  const blocked =
    !!input.returnTo &&
    (destination?.status?.priority === 0 || destination?.status?.section === "working");
  const ready =
    !!selected &&
    !!root &&
    work.live &&
    !work.readOnly &&
    !saving &&
    !guidance.checking &&
    !links.checking &&
    !resultChanged &&
    ((!expected && !input.returnTo) || !work.reviewState.checking) &&
    !conflict &&
    (prior || input.returnTo || goal.trim()) &&
    (!subagent || !work.pending);
  const close = () => work.setHandoff(null);

  // The file check crosses a host boundary. A run or a policy can change while we wait.
  const stillCurrent = useStableCallback(
    (path: string) =>
      work.live &&
      !work.readOnly &&
      access.canReadFiles &&
      path === expected &&
      !collision &&
      !prior &&
      !work.reviewState.checking,
  );

  async function prepare() {
    if (!ready || !root || !selected || busy.current || !home) return;
    busy.current = true;
    setSaving(true);
    setError("");
    try {
      if (prior) {
        if (await work.delegate(selected, undefined, undefined, group ?? undefined)) close();
        else setError(gt`Could not open the draft.`);
        return;
      }
      if (includeQuote && input.selection && quote.trim()) {
        const current = await previewMatches();
        if (!panel.current) return;
        if (!current) {
          setError(
            gt`The open file may have changed. Remove the selected text or reopen the file.`,
          );
          return;
        }
      }
      if (expected) {
        if (!access.canReadFiles) {
          setError(gt`Can't check this destination. Remove the filename or reconnect.`);
          return;
        }
        const result = await read({
          environmentId: home.environmentId,
          input: { paths: [expected], statOnly: true, creationRoot: root },
        });
        if (!panel.current) return;
        if (!stillCurrent(expected)) {
          setError(gt`The destination changed. Check it again.`);
          return;
        }
        if (result._tag === "Success" && result.value.entries[0]) {
          setError(gt`That file already exists. Choose a new name to protect the original.`);
          return;
        }
        if (result._tag !== "Success" || !result.value.confirmedMissing) {
          setError(gt`Can't check this destination. Remove the filename or reconnect.`);
          return;
        }
      }
      if (instructions.length) {
        const check = await read({
          environmentId: home.environmentId,
          input: { paths: instructions, statOnly: true },
        });
        if (!panel.current) return;
        if (
          check._tag !== "Success" ||
          guidance.picked.some(({ stamp }, index) => {
            const fresh = check.value.entries[index];
            return (
              !fresh ||
              fresh.kind !== "file" ||
              fresh.mtimeMs !== stamp.mtimeMs ||
              fresh.byteLength !== stamp.byteLength
            );
          })
        ) {
          setError(gt`The instructions may have changed. Review them again.`);
          work.refreshFiles();
          return;
        }
      }
      const context = [
        includeQuote && quote.trim() ? quoteForTask(quote) : "",
        handoffFiles(
          files.filter((path) => sourcesOnly.includes(path)),
          root,
        ),
        instructions.length
          ? [
              gt`Follow these procedures in order. Check current facts independently. Never reuse prior amounts, exceptions or approvals.`,
              handoffFiles(instructions, root),
            ].join("\n")
          : "",
      ].filter(Boolean);
      const body = goal.trim();
      const outdated =
        !!sources.paper && files.includes(sources.paper) && links.files.some((file) => file.note);
      const sourcing = [
        outdated
          ? gt`The workpaper may be out of date. Reconcile its references with current evidence before relying on it.`
          : "",
        gt`Link the sources you used. Flag missing or conflicting evidence.`,
      ]
        .filter(Boolean)
        .join(" ");
      if (input.returnTo) {
        if (!thread || !destination) return;
        if (!blocked) {
          const message = [outcome, body || reviewNote, ...context].filter(Boolean).join("\n\n");
          if (!addResultToDraft(input.returnTo, taskRef(thread), thread.title, message)) {
            setError(gt`Could not add the link. Your draft is unchanged.`);
            return;
          }
        }
        close();
        openTask(work, destination);
        return;
      }
      if (subagent) {
        const text = [
          gt`Use delegate_task for this read-only investigation. Report back here. If the tool is unavailable, tell me instead of starting an independent task.`,
          body,
          ...context,
          sourcing,
        ].join("\n\n");
        if (!appendRequest(composer.current, text)) {
          setError(gt`Resolve the current request before preparing another message.`);
          return;
        }
        close();
        return;
      }
      const record =
        link && thread
          ? threadContextRecord(
              taskRef(thread),
              work.coordinator && work.scopeName ? work.scopeName : thread.title,
            )
          : undefined;
      const directions = [
        expected
          ? gt`Prepare ${{ file: output }} in this folder. Ask before saving it. Never overwrite an existing file. Link the result and describe your changes.`
          : gt`Return your work in this conversation without writing files.`,
        sourcing,
        gt`Keep drafts unsent. Ask before taking any external action.`,
      ].join("\n");
      const text = [
        body,
        ...context,
        directions,
        record ? formatComposerContextReference(record) : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      const target = await work.delegate(selected, text, record, group ?? undefined);
      if (!target?.draftId) {
        setError(gt`Could not open the draft.`);
        return;
      }
      close();
      const key = composerTargetKey(target.draftId);
      // Review a new assignment from the top. A route change or an edit wins.
      window.requestAnimationFrame(() => {
        const editor = composer.current;
        if (editor?.getAttachmentTargetKey() === key && editor.readSnapshot().value === text)
          editor.focusAt(0);
      });
    } catch {
      setError(gt`Could not open the draft.`);
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  const validation = !work.live
    ? gt`Reconnect to prepare this draft.`
    : resultChanged
      ? gt`This task has a new run. Review it before bringing back a result.`
      : !normal && (!selected || !root)
        ? gt`The destination is unavailable.`
        : conflict || error;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup data-work-panel="" ref={panel} className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {input.returnTo ? <T>Bring back for review</T> : <T>Delegate</T>}
          </DialogTitle>
          {!input.returnTo ? (
            <div className="flex flex-wrap gap-1">
              <Button
                disabled={saving}
                variant={subagent ? "ghost-muted" : "outline"}
                aria-pressed={!subagent}
                size="sm"
                onClick={() => {
                  setSubagent(false);
                  setError("");
                }}
              >
                <T>Independent task</T>
              </Button>
              <Button
                disabled={saving}
                variant={!subagent ? "ghost-muted" : "outline"}
                aria-pressed={subagent}
                size="sm"
                onClick={() => {
                  setSubagent(true);
                  setError("");
                }}
              >
                <T>Subagent</T>
              </Button>
            </div>
          ) : null}
        </DialogHeader>
        <DialogPanel>
          <DialogDescription>
            {input.returnTo ? (
              <T>
                Add a note and a task link to the original conversation. Your draft stays unsent.
              </T>
            ) : subagent ? (
              <T>
                Ask this agent to delegate a read-only investigation. Its subagent shares the
                permission limit and stops with the parent.
              </T>
            ) : (
              <T>
                A separate conversation that keeps running if you stop this one. You review the
                assignment before sending.
              </T>
            )}
          </DialogDescription>
          <fieldset disabled={saving} className="min-w-0 space-y-4 text-sm">
            <div className="space-y-1">
              {unregistered ? (
                <WorkInFolder work={work} />
              ) : normal ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium">
                    <T>Destination</T>
                  </span>
                  <DestinationPicker
                    work={work}
                    selected={selected ?? null}
                    items={options}
                    onChange={(item) => {
                      setSelectedId(item.id);
                      setError("");
                    }}
                  />
                </div>
              ) : (
                <p className="line-clamp-2 font-medium wrap-anywhere">
                  {destination ? (
                    matchesThread(destination.thread, work.briefing?.ref) ? (
                      <T>Coordinator</T>
                    ) : (
                      destination.thread.title
                    )
                  ) : work.coordinator ? (
                    <T>Coordinator</T>
                  ) : (
                    (thread?.title ?? work.scopeName)
                  )}
                </p>
              )}
              <p className="text-xs leading-4.5 wrap-anywhere text-muted-foreground select-text">
                {root ? (
                  <>
                    {host ? host.label + " · " : null}
                    <WorkPath path={root} />
                  </>
                ) : unregistered ? (
                  <T>Add this folder as a project before starting an independent task here.</T>
                ) : normal ? (
                  <T>Choose a registered project inside this folder.</T>
                ) : null}
                {normal && group ? " · " + group.name : null}
              </p>
            </div>
            {normal && !thread && !prior && !unregistered ? (
              <p className="text-xs text-muted-foreground">
                <T>There’s no conversation to link yet. You can find the result in Updates.</T>
              </p>
            ) : null}
            {unregistered ? null : prior ? (
              <p>
                <T>
                  You have an unsent assignment here. Open it to continue without replacing your
                  work.
                </T>
              </p>
            ) : blocked ? (
              <p>
                <T>
                  The linked task is busy or waiting for a decision. Review it first. Its draft will
                  stay unchanged.
                </T>
              </p>
            ) : (
              <>
                {outcome ? (
                  <p
                    className={
                      note === "unlinked"
                        ? "text-sm text-muted-foreground"
                        : "text-sm font-medium text-warning-foreground"
                    }
                    role="status"
                  >
                    {outcome}
                  </p>
                ) : null}
                {affected ? (
                  <p
                    className="text-(length:--work-label) wrap-anywhere text-warning-foreground"
                    role="status"
                  >
                    {gt`Check ${{ name: fileDisplayName(affected.path) }} before using this result.`}
                  </p>
                ) : null}
                <label className="block space-y-1.5">
                  <span className="font-medium">
                    {input.returnTo ? <T>Review note</T> : <T>What should come back?</T>}
                  </span>
                  <Textarea
                    rows={2}
                    placeholder={
                      input.returnTo ? reviewNote : gt`Describe the result and any constraints…`
                    }
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                  />
                </label>
                {normal ? (
                  <label className="block space-y-1.5">
                    <span className="font-medium">
                      <T>Output filename</T>
                    </span>
                    <Input
                      placeholder={gt`Leave blank for a reply only`}
                      value={output}
                      onChange={(e) => {
                        setOutput(e.target.value);
                        setError("");
                      }}
                      aria-invalid={!!conflict}
                    />
                  </label>
                ) : null}
                <FolderInstructions info={guidance} />
                {(normal && thread) ||
                sourcesOnly.length ||
                sources.quote ||
                input.returnTo ||
                picker ? (
                  <fieldset className="min-w-0 space-y-1.5">
                    <legend className="mb-1.5 font-medium">
                      <T>Include</T>
                    </legend>
                    {normal && thread ? (
                      <label className="flex min-w-0 items-center gap-2 py-1">
                        <Checkbox checked={link} onCheckedChange={setLink} />
                        <span className="min-w-0 wrap-anywhere">
                          <T>Link to this conversation</T>
                        </span>
                      </label>
                    ) : null}
                    {sources.quote ? (
                      <label className="flex items-center gap-2 py-1">
                        <Checkbox checked={includeQuote} onCheckedChange={setIncludeQuote} />
                        {input.selection ? (
                          <T>Selected text</T>
                        ) : (
                          <T>Excerpt from the last reply</T>
                        )}
                      </label>
                    ) : null}
                    {includeQuote ? (
                      <Textarea
                        aria-label={gt`Included text`}
                        size="sm"
                        rows={2}
                        value={quote}
                        onChange={(e) => setQuote(e.target.value)}
                      />
                    ) : null}
                    {sourcesOnly.map((path) => {
                      const relative = workspaceRelativeFilePath(path, work.workspaceRoot);
                      const display =
                        workspaceRelativeFilePath(path, root) ??
                        (relative && work.workspaceRoot
                          ? fileBasename(work.workspaceRoot) + "/" + relative
                          : path);
                      const warning = links.files.find((link) => link.target === path)?.note;
                      const directory = display.slice(0, -fileBasename(display).length);
                      return (
                        <label
                          key={path}
                          className="flex min-w-0 items-start gap-2 py-1 leading-5 pointer-coarse:min-h-9"
                        >
                          <Checkbox
                            className="mt-0.5"
                            checked={files.includes(path)}
                            onCheckedChange={(checked) =>
                              setFiles((current) =>
                                checked
                                  ? [...current, path]
                                  : current.filter((file) => file !== path),
                              )
                            }
                          />
                          <span className="mt-0.5 shrink-0">
                            <FileGlyph path={path} />
                          </span>
                          <span className="min-w-0 wrap-anywhere">
                            <bdi>{fileDisplayName(path)}</bdi>{" "}
                            {warning ? (
                              <span className="ml-2 text-xs text-warning-foreground">
                                {warning}
                              </span>
                            ) : null}
                            {directory ? (
                              <bdi className="block text-xs leading-4.5 text-muted-foreground">
                                {directory}
                              </bdi>
                            ) : null}
                          </span>
                        </label>
                      );
                    })}
                    {picker}
                    {normal && link && thread ? (
                      <p className="text-xs leading-4.5 text-muted-foreground">
                        <T>The assigned agent may read the linked conversation.</T>
                      </p>
                    ) : null}
                    {input.returnTo ? (
                      <p className="text-xs leading-4.5 text-muted-foreground">
                        <T>A link to this task will be included.</T>
                      </p>
                    ) : null}
                  </fieldset>
                ) : null}
              </>
            )}
          </fieldset>
          {validation ? (
            <p role="alert" className="mt-3 text-sm text-warning-foreground">
              {validation}
            </p>
          ) : null}
        </DialogPanel>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            <T>Cancel</T>
          </Button>
          <Button onClick={() => void prepare()} disabled={!ready}>
            {saving ? (
              <T>Checking…</T>
            ) : prior ? (
              <T>Open draft</T>
            ) : blocked ? (
              <T>Open linked task</T>
            ) : input.returnTo ? (
              <T>Add to draft</T>
            ) : (
              <T>Prepare draft</T>
            )}
            <ArrowRightIcon />
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
