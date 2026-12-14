import type { OrchestrationV2RecentRun } from "@t3tools/contracts";
import {
  activityScope,
  assessFiles,
  byLocation,
  fileGroups,
  canReportRun,
  competingWrite,
  reviewOutcome,
  fileRecords,
  hasNewActivity,
  questionPreview,
  type Stats,
  type Task,
} from "./workActivity";
import { isWorkReference, onlyWorkReference } from "./workDraft";
import { useComposerDraftStore } from "~/composerDraftStore";
import * as DateTime from "effect/DateTime";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
  ThreadRunSummary,
  ThreadRuntimeSummary,
} from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  ProjectId,
  ProviderInstanceId,
  RunId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadFixture } from "~/test-fixtures";
import {
  briefingSource,
  briefingTasks,
  sinceBriefing,
  taskHeading,
  contains,
  recoverWorkDraft,
  workDraftKey,
  workpaperPath,
  linkedFiles,
  paperLinks,
  owningProject,
  parentFolder,
  projectFolder,
  projectLabel,
  fileTabFolders,
  rollup,
  taskRef,
  threadScope,
  matchesThread,
  workstreams,
  workspaceRootFor,
} from "./workRollup";

const now = "2026-05-01T12:30:00.000Z";
const earlier = "2026-05-01T10:00:00.000Z";
const local = EnvironmentId.make("local");
const remote = EnvironmentId.make("remote");

function project(name: string, path: string, environmentId = local): EnvironmentProject {
  return {
    environmentId,
    id: ProjectId.make(name),
    title: "Review",
    workspaceRoot: path,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: earlier,
    updatedAt: earlier,
    scripts: [],
  };
}
const root = project("team", "/Team");
const close = project("close", "/Team/Close");
const owners = project("owners", "/Team/Close/Owners");
const bank = project("recs", "/Team/Close/Bank");
const data = project("import", "/Team/Close/Data");
const sibling = project("sibling", "/Team/Closed");
const away = project("owners", owners.workspaceRoot, remote);
const projects = [root, close, owners, bank, data, sibling, away];

function run(
  status: ThreadRunSummary["status"],
  completedAt: string | null = now,
): ThreadRunSummary {
  return {
    runId: RunId.make("r1"),
    status,
    requestedAt: earlier,
    startedAt: earlier,
    completedAt,
    assistantMessageId: null,
  };
}
function runtime(status: ThreadRuntimeSummary["status"]): ThreadRuntimeSummary {
  return {
    status,
    activeRunId: null,
    providerInstanceId: ProviderInstanceId.make("replay"),
    providerName: null,
    lastError: null,
    updatedAt: now,
  };
}
function task(
  owner: EnvironmentProject,
  name: string,
  fields: Partial<EnvironmentThreadShell> = {},
) {
  return makeThreadFixture({
    environmentId: owner.environmentId,
    projectId: owner.id,
    id: ThreadId.make(name),
    title: "Inspect the statement",
    updatedAt: now,
    ...(fields.latestRun ? { runtime: runtime(fields.latestRun.status) } : {}),
    ...fields,
  });
}
function streams(threads: EnvironmentThreadShell[], underParent = new Set<string>()) {
  return workstreams(projects, threads, underParent, now);
}

describe("physical folder ownership", () => {
  it("reviews unrelated folders only on request and only on the chosen host", () => {
    const other = project("another", "/Unrelated");
    const current = task(owners, "here", { latestRun: run("completed") });
    const pending = task(other, "pending", { hasPendingApprovals: true });
    const remoteTask = task(away, "here", { hasPendingUserInput: true });
    const all = workstreams([...projects, other], [current, pending, remoteTask], new Set(), now);
    const scope = { home: projectFolder(close), activeRef: taskRef(current), streams: all };
    expect(activityScope(scope).map((t) => t.thread)).toEqual([current]);
    expect(activityScope(scope, local).map((t) => t.thread)).toEqual([pending, current]);
    expect(activityScope(scope, remote).map((t) => t.thread)).toEqual([remoteTask]);
  });

  it("recovers the exact folder after opening a Work draft outside its history entry", () => {
    const folder = projectFolder(owners);
    const key = workDraftKey(root, folder, "home");
    expect(recoverWorkDraft(key, root)).toEqual({ view: "home", home: folder });
    expect(recoverWorkDraft(key, away)).toBeNull();
    expect(recoverWorkDraft(key, close)).toBeNull();
    const file = "Close/Owners/May review.md";
    expect(recoverWorkDraft(workDraftKey(root, folder, "review", file), root)).toEqual({
      view: "review",
      file,
      home: folder,
    });
    const home = projectFolder(root);
    expect(recoverWorkDraft(workDraftKey(root, home, "delegate"), root)).toEqual({
      view: "delegate",
      home,
    });
    for (const invalid of [
      "native",
      '["work",',
      workDraftKey(root, { ...folder, path: "/Team/../Outside" }, "home"),
      workDraftKey(root, folder, "review", "Other/Memo.md"),
      workDraftKey(root, home, "review", "../Memo.md"),
      workDraftKey(root, home, "review", "..\\Memo.md"),
      workDraftKey(root, home, "review", "~/.hidden"),
    ])
      expect(recoverWorkDraft(invalid, root)).toBeNull();
  });

  it("recognizes only an unchanged link to the draft's own file or folder", () => {
    const key = workDraftKey(root, projectFolder(owners), "home");
    const folder = "[Owners](Close/Owners) ";
    expect(isWorkReference(key, folder, root)).toBe(true);
    expect(isWorkReference(key, folder + "Check it", root)).toBe(false);
    expect(isWorkReference(key, folder + folder, root)).toBe(false);
    expect(isWorkReference(key, "[Bank](Close/Bank) ", root)).toBe(false);
    expect(isWorkReference(key, folder, away)).toBe(false);

    const file = "Close/Owners/May review.md";
    const review = workDraftKey(root, projectFolder(owners), "review", file);
    const prompt = "[May review.md](Close/Owners/May%20review.md) ";
    expect(isWorkReference(review, prompt, root)).toBe(true);
    expect(isWorkReference(key, prompt, root)).toBe(false);
    expect(isWorkReference(review, "[Other](Close/Owners/May%20review.md) ", root)).toBe(false);
  });

  it("treats a prefilled file as context until the user supplies intent", () => {
    const ref = { environmentId: local, threadId: ThreadId.make("bare-link") };
    const key = workDraftKey(root, projectFolder(owners), "review", "Close/Owners/May review.md");
    const prompt = "[May review.md](Close/Owners/May%20review.md) ";
    const store = useComposerDraftStore.getState();
    store.setPrompt(ref, prompt);
    const draft = store.getComposerDraft(ref)!;
    expect(onlyWorkReference(key, draft, root)).toBe(true);
    expect(onlyWorkReference(key, { ...draft, prompt: prompt + "Check it." }, root)).toBe(false);
    expect(onlyWorkReference("native", draft, root)).toBe(false);
    store.setPrompt(ref, "");
  });

  it("uses host path boundaries and the closest unambiguous project", () => {
    const inside = { environmentId: local, path: "/Team/Close/Owners/Source" };
    expect(owningProject(projects, inside)).toBe(owners);
    expect(owningProject(projects, { ...inside, environmentId: remote })).toBe(away);
    expect(
      owningProject([...projects, project("duplicate", owners.workspaceRoot + "/")], inside),
    ).toBeNull();
    expect(owningProject(projects, { ...inside, path: "/Team/Close/../Other" })).toBeNull();
    expect(contains(projectFolder(close), projectFolder(sibling))).toBe(false);
    expect(workspaceRootFor(projects, owners)).toBe(root);
    expect(parentFolder(projects, owners)).toEqual(projectFolder(close));
    const windows = project("docs", "C:\\Docs\\");
    expect(owningProject([windows], { environmentId: local, path: "c:/docs/Finance" })).toBe(
      windows,
    );
    expect(contains(projectFolder(root), { environmentId: local, path: "/team/Close" })).toBe(
      false,
    );
  });

  it("distinguishes duplicate folder names even when neither is inside another project", () => {
    const east = project("east", "/Team/East/May/Bills");
    const west = project("west", "/Team/West/May/Bills");
    expect(projectLabel([east, west], east)).toBe("East/May/Bills");
    expect(projectLabel([east, west], west)).toBe("West/May/Bills");
    expect(projectLabel([owners, away], owners)).toBe(owners.title);
  });

  it("names the shortest folder that separates duplicate file tabs across periods", () => {
    const tabs = (...names: string[]) =>
      names.map(
        (relativePath) =>
          ({
            id: `file:${relativePath}`,
            kind: "file",
            relativePath,
            revealRequestId: 0,
            revealLine: null,
          }) as const,
      );
    const local = "Payouts/Statement.csv";
    const earlier = "/Team/December/Payouts/Statement.csv";
    const result = fileTabFolders(tabs(local, earlier, "Bank.md"), "/Team/January");
    expect(result?.get("file:" + local)).toBe("January/Payouts");
    expect(result?.get("file:" + earlier)).toBe("December/Payouts");
    expect(result?.has("file:Bank.md")).toBe(false);
    expect(
      fileTabFolders(tabs("Hold.md", "Z:\\West\\Hold.md"), "Z:\\East")?.get("file:Hold.md"),
    ).toBe("East");
  });

  it("keeps nearby workstreams in reach without pulling in unrelated projects", () => {
    const fromRoot = threadScope(projects, projectFolder(root), owners);
    expect(contains(fromRoot, projectFolder(bank))).toBe(true);
    expect(contains(fromRoot, projectFolder(sibling))).toBe(false);
    expect(threadScope(projects, projectFolder(owners), owners)).toEqual(projectFolder(owners));
    expect(threadScope(projects, projectFolder(sibling), owners)).toEqual(fromRoot);
    expect(threadScope(projects, projectFolder(root), away)).toEqual(projectFolder(away));
    const nested = { environmentId: local, path: "/Team/Close" };
    expect(threadScope([root, owners], nested, owners)).toEqual(nested);
    expect(matchesThread(task(away, "abc"), taskRef(task(owners, "abc")))).toBe(false);
  });

  it("only offers a second paper by its path in the same draft workspace", () => {
    expect(workpaperPath("Board/Seats (2).xlsx", "/Team")).toBe("Board/Seats (2).xlsx");
    expect(workpaperPath("/Team/East/Bills.md", "/Team")).toBe("East/Bills.md");
    expect(workpaperPath("c:\\TEAM\\West\\Bills.md", "C:\\Team")).toBe("West/Bills.md");
    for (const path of [
      "",
      ".",
      "~/Outside.md",
      "../file",
      "a/../b",
      "Accounts.csv ",
      "/Team/ Accounts.csv",
      "a\\..\\b",
      "/Teams/Rates.xlsx",
      "C:\\Other\\Bills.md",
    ]) {
      expect(workpaperPath(path, "/Team")).toBeNull();
    }
  });

  it("keeps prior-period tabs and other checkouts out of a new briefing", () => {
    const root = "/Office";
    const sub = root + "/January";
    expect(briefingSource("January/Bill.csv", root, sub)).toBe("January/Bill.csv");
    expect(briefingSource(sub + "/Bill.csv", root, sub)).toBe("January/Bill.csv");
    for (const name of [
      "December/Bill.csv",
      "January prior/Bill.csv",
      "January/../December/Bill.csv",
      "/Other/January/Bill.csv",
      "Instructions.md",
    ])
      expect(briefingSource(name, root, sub)).toBeNull();
    expect(briefingSource("Bill.csv", sub, sub)).toBe("Bill.csv");
  });

  it("checks the first hop of a workpaper after moving the whole folder, without following URLs", () => {
    const text = [
      "[Policy](../Policies/Funding%20terms.md#hold)",
      "[Statement](./Statement.csv)",
      "[Also](Statement.csv#L3)",
      "[Web](https://example.com/elsewhere.md)",
      "[Private](../../Staff/list.csv)",
      "[Agent says](/Team/Policy.md)",
      "[Remote](//team/share.csv)",
      "[Self](./Review.md)",
      "`[Sample](./Unrelated.csv)`",
    ].join("\n");
    const root = "/Relocated/Office";
    expect(paperLinks(text, root + "/Close/Review.md", root)).toEqual({
      paths: [root + "/Policies/Funding terms.md", root + "/Close/Statement.csv"],
      limited: false,
    });
    const links = Array.from({ length: 30 }, (_, i) => "[Bill](./invoice-" + i + ".pdf)").join(" ");
    const batch = paperLinks(links, root + "/Close/Review.md", root);
    expect(batch.paths).toHaveLength(16);
    expect(batch.limited).toBe(true);
    expect(paperLinks(text, "/Office/Close/Review.md", root).paths).toEqual([]);
  });

  it("offers only distinct links from the actual checkout as automatic evidence", () => {
    const links =
      "[A](Files/A%20B.csv) [B](Files/A%20B.csv) [Other](../source.md) [Web](https://example.org/x.md) [Thread](t3-thread://v2/e/t) [Stale](/Team/Close/other.md)";
    expect(linkedFiles(links, "/Worktree")).toEqual(["Files/A B.csv"]);
    expect(linkedFiles("No file given.", "/Worktree")).toEqual([]);
  });
});

describe("Work updates", () => {
  it("counts independent tasks once, including secondary work, and narrows by project even in another checkout", () => {
    const review = task(owners, "review", {
      hasPendingUserInput: true,
      worktreePath: "/Other/Checkouts/Owners",
    });
    const rows = streams([
      review,
      review,
      task(owners, "draft", { runtime: runtime("running") }),
      task(bank, "match", { runtime: runtime("starting") }),
      task(data, "import", { latestRun: run("completed") }),
      task(sibling, "other", { hasPendingApprovals: true }),
      task(away, "review", { hasPendingApprovals: true }),
    ]);
    const all = rollup(rows, projectFolder(close));
    expect(all.counts).toEqual({ attention: 1, working: 2, done: 1 });
    expect(all.total).toBe(4);
    expect(all.rows.map((row) => row.project.id)).toEqual([owners.id, bank.id, data.id]);
    expect(all.rows[0]?.tasks.map((t) => t.status?.reason)).toEqual(["input", "working"]);
    expect(rollup(rows, projectFolder(owners)).total).toBe(2);
    expect(rollup(rows, projectFolder(root)).total).toBe(5);
    expect(rollup(rows, projectFolder(away)).rows[0]?.tasks[0]?.status?.reason).toBe("approval");
  });

  it("surfaces only recent, dated changes to a written briefing in the current scope", () => {
    const request = task(owners, "question", {
      hasPendingUserInput: true,
      pendingUserInputAt: now,
    });
    const completedAt = "2026-05-01T11:58:00.000Z";
    const oldHost = task(bank, "old-host", { latestRun: run("completed", now) });
    const complete = task(bank, "done", {
      latestRun: run("completed", completedAt),
      source: {
        ...task(bank, "done").source,
        latestRunCompletedAt: DateTime.makeUnsafe(completedAt),
      },
    });
    const started = task(owners, "draft", {
      latestRun: { ...run("running", null), startedAt: "2026-05-01T11:45:00.000Z" },
    });
    const rows = rollup(
      streams([
        oldHost,
        task(owners, "renamed", { hasPendingApprovals: true }),
        task(owners, "old", { latestRun: run("completed", earlier) }),
        task(bank, "still-running", { runtime: runtime("running") }),
        task(away, "elsewhere", { latestRun: run("completed") }),
        complete,
        request,
        started,
      ]),
      projectFolder(close),
    ).rows;
    expect(sinceBriefing(rows, earlier).map((entry) => entry.thread.id)).toEqual([
      request.id,
      complete.id,
    ]);
    expect(sinceBriefing(rows, now)).toEqual([]);
    const active = rollup(streams([started]), projectFolder(close)).rows;
    expect(sinceBriefing(active, earlier)[0]?.thread.id).toBe(started.id);
  });

  it("bounds briefing references and puts questions from other workstreams before finished work", () => {
    const first = task(owners, "question", {
      hasPendingUserInput: true,
      pendingUserInputAt: earlier,
    });
    const second = task(data, "permission", { hasPendingApprovals: true });
    const results = [owners, bank, data, close].flatMap((owner) =>
      Array.from({ length: 4 }, (_, i) =>
        task(owner, `${owner.id}-${i}`, { latestRun: run("completed") }),
      ),
    );
    const overview = rollup(streams([first, ...results, second]), projectFolder(close));
    const references = briefingTasks(overview.rows);
    expect(overview.total).toBe(18);
    expect(references).toHaveLength(8);
    expect(references.slice(0, 2).map(({ thread }) => thread)).toEqual([first, second]);
    expect(references.filter((item) => item.project === owners)).toHaveLength(3);
  });

  it("keeps an active row stable and reserves space for results and changed evidence", () => {
    const list = [owners, bank, data, close].flatMap((owner) =>
      Array.from({ length: 3 }, (_, i) =>
        task(
          owner,
          `${owner.id}-${i}`,
          i === 0
            ? { latestRun: run("completed", owner === bank ? earlier : now) }
            : {
                latestRun: { ...run("running", null), startedAt: i === 1 ? earlier : now },
                updatedAt: i === 1 ? now : earlier,
              },
        ),
      ),
    );
    const overview = rollup(streams(list), projectFolder(close));
    expect(overview.rows[0]?.tasks[0]?.thread.id.endsWith("-2")).toBe(true);
    const flagged = ThreadId.make(`${bank.id}-0`);
    const selected = briefingTasks(overview.rows, new Set([flagged]));
    expect(selected).toHaveLength(8);
    expect(selected[0]?.thread.id).toBe(flagged);
    expect(selected.filter((item) => item.status?.section === "done")).toHaveLength(4);
  });

  it("includes an unseen result and a warning even with newer results in the same project", () => {
    const list = Array.from({ length: 8 }, (_, i) =>
      task(data, `receipt-${i}`, { latestRun: run("completed", i < 5 ? now : earlier) }),
    );
    const { rows } = rollup(streams(list), projectFolder(close));
    const result = briefingTasks(rows, new Set([list[7]!.id]), new Set([list[6]!.id]));
    expect(result.map(({ thread }) => thread.id)).toEqual(["receipt-7", "receipt-6", "receipt-0"]);
  });

  it("places genuine requests ahead of recovery and keeps a read failure actionable", () => {
    const list = streams([
      task(bank, "failed", {
        runtime: runtime("failed"),
        latestRun: run("failed", earlier),
        lastVisitedAt: now,
      }),
      task(data, "permission", { hasPendingApprovals: true }),
      task(owners, "question", { hasPendingUserInput: true, pendingUserInputAt: earlier }),
      task(close, "limited", { runtime: { ...runtime("failed"), lastErrorClass: "usage_limit" } }),
    ]);
    expect(
      rollup(list, projectFolder(close)).rows.map((row) => row.tasks[0]?.status?.reason),
    ).toEqual(["input", "approval", "failed", "limited"]);
  });

  it("shows the parent's request once and preserves a coordinator blocker outside task totals", () => {
    const parent = task(bank, "parent", { pendingSubagentRequest: "approval" });
    const child = task(bank, "child", { hasPendingApprovals: true });
    const coordinator = task(close, "coordinator", { hasActionableProposedPlan: true });
    const board = rollup(
      streams([parent, child, coordinator], new Set([threadKey(taskRef(child))])),
      projectFolder(close),
      taskRef(coordinator),
    );
    expect(board.total).toBe(1);
    expect(board.rows[0]?.tasks[0]?.thread).toBe(parent);
    expect(board.ownRequest?.status?.reason).toBe("plan");
  });

  it("keeps inactive conversations reachable without inventing successful work", () => {
    const list = streams([
      task(data, "archived", { archivedAt: now }),
      task(data, "deleted", { deletedAt: now }),
      task(data, "idle"),
      task(data, "idle-summary", { runtime: runtime("idle"), latestRun: run("completed") }),
      task(data, "stopped", { latestRun: run("interrupted") }),
      task(data, "settled", { settledOverride: "settled", latestRun: run("completed") }),
      task(data, "later", {
        snoozedAt: earlier,
        snoozedUntil: "2026-05-02T00:00:00.000Z",
        latestRun: run("completed"),
      }),
    ]);
    expect(list[0]?.tasks).toHaveLength(5);
    expect(rollup(list, projectFolder(close)).total).toBe(0);
  });

  it("keeps new work ahead of prior success, orders results by finish and flags disconnection", () => {
    const list = streams([
      task(owners, "waiting", { runningSubagentCount: 1, latestRun: run("completed") }),
      task(owners, "queued", { latestUserMessageAt: now, latestRun: run("completed", earlier) }),
      task(bank, "older", { latestRun: run("completed", earlier) }),
      task(data, "newer", { latestRun: run("completed") }),
      task(close, "offline", { connectionPhase: "reconnecting", runtime: runtime("running") }),
    ]);
    const report = rollup(list, projectFolder(close));
    expect(report.counts).toEqual({ attention: 0, working: 3, done: 2 });
    expect(report.rows.map((row) => row.tasks.map((t) => t.status?.reason))).toEqual([
      ["reconnecting"],
      ["waiting", "working"],
      ["done"],
      ["done"],
    ]);
    expect(
      rollup(list, projectFolder(close))
        .rows.slice(-2)
        .map((row) => row.project),
    ).toEqual([data, bank]);
  });
});

describe("Work activity", () => {
  it("can report stopped work but never an active or rolled-back result", () => {
    for (const status of ["failed", "cancelled", "interrupted", "completed"] as const)
      expect(canReportRun(status)).toBe(true);
    for (const status of [
      "waiting",
      "starting",
      "running",
      "preparing",
      "queued",
      "rolled_back",
      undefined,
    ] as const)
      expect(canReportRun(status)).toBe(false);
  });

  it("uses a complete opening sentence only for an exact native truncated seed", () => {
    const request =
      "Read the event brief and name one constraint. Do not edit files or run commands.";
    const stub = "Read the event brief and name one constraint. Do n...";
    expect(taskHeading(stub, request)).toBe("Read the event brief and name one constraint.");
    expect(taskHeading("Manual title...", request)).toBe("Manual title...");
    expect(taskHeading(stub, undefined)).toBe(stub);
    expect(taskHeading(stub, "Different prompt")).toBe(stub);
  });
  const reply = DateTime.makeUnsafe("2026-05-01T11:30:00Z");
  const report: OrchestrationV2RecentRun = {
    runId: RunId.make("r1"),
    status: "completed",
    requestedAt: DateTime.makeUnsafe(earlier),
    replyAt: reply,
    completedAt: DateTime.makeUnsafe(now),
    references: ["Statement.csv"],
    changes: [{ path: "Draft.md", status: "completed" }],
    declined: false,
    incomplete: false,
  };
  const flow = (name: string, changes: Partial<EnvironmentThreadShell> = {}): Task => ({
    project: owners,
    thread: task(owners, name, { latestRun: run("completed"), ...changes }),
    status: { section: "done", reason: "done", when: now, priority: 3 },
  });
  const first = flow("review");
  const second = flow("check");
  const file = (at: string) => ({ kind: "file" as const, mtimeMs: Date.parse(at) });
  const stats = new Map([
    [owners.workspaceRoot + "/Draft.md", file("2026-05-01T11:59:00Z")],
    [owners.workspaceRoot + "/Statement.csv", file("2026-05-01T11:45:00Z")],
  ]);
  const assess = (patch: Partial<OrchestrationV2RecentRun>, state: Stats = stats) =>
    assessFiles(
      fileRecords([first], new Map([[first.thread.id, [{ ...report, ...patch }]]])),
      state,
    ).map((f) => f.state);

  it("shows one warning with both conversations for the same file under nested roots", () => {
    const parent = { ...second, project: close, thread: task(close, "briefing") };
    const records = fileRecords(
      [parent, first],
      new Map([
        [parent.thread.id, [{ ...report, references: ["Owners/Statement.csv"] }]],
        [first.thread.id, [report]],
      ]),
    );
    const changed = assessFiles(records, stats).filter((row) => row.state === "changed");
    expect(changed.map((row) => row.path)).toEqual(["Owners/Statement.csv", "Statement.csv"]);
    expect(fileGroups(byLocation(changed, true))).toEqual([changed]);
    const other = {
      ...changed[0]!,
      task: { ...first, project: away, thread: task(away, "review") },
    };
    expect(fileGroups(byLocation([...changed, other], true))).toHaveLength(2);
    const [mixed] = fileGroups([changed[0]!, { ...changed[1]!, fromRequest: true }]);
    expect(mixed?.map((entry) => entry.fromRequest)).toEqual([false, true]);
  });

  it("retains warnings but withholds positive file checks until a refresh finishes", () => {
    const records = fileRecords([first], new Map([[first.thread.id, [report]]]));
    expect(assessFiles(records, stats, true).map((f) => f.state)).toEqual([
      "changed",
      "unconfirmed",
    ]);
    const missing: Stats = new Map([[records[0]!.absolute, null]]);
    expect(assessFiles(records, missing, true)[0]?.state).toBe("missing");
    const current: Stats = new Map([[records[0]!.absolute, file(earlier)]]);
    expect(assessFiles(records, current)[0]?.state).toBe("source");
    expect(assessFiles(records, current, true)[0]?.state).toBe("unconfirmed");
  });

  it("dates sources by reply, dates writes by completed run and leaves unavailable facts unknown", () => {
    expect(assess({})).toEqual(["changed", "recorded"]);
    expect(assess({ replyAt: null })).toEqual(["unconfirmed", "recorded"]);
    expect(assess({}, new Map())).toEqual(["unconfirmed", "unconfirmed"]);
    expect(assess({}, new Map([[owners.workspaceRoot + "/Draft.md", null]]))).toEqual([
      "unconfirmed",
      "missing",
    ]);
    expect(
      assess({}, new Map([[owners.workspaceRoot + "/Draft.md", file("2026-05-01T08:00:00Z")]])),
    ).toEqual(["unconfirmed", "unconfirmed"]);
    expect(
      assess({}, new Map([[owners.workspaceRoot + "/Draft.md", file("2026-05-02T08:00:00Z")]])),
    ).toEqual(["unconfirmed", "changed"]);
  });

  it("does not mistake the proposed output for a second missing source", () => {
    const references = ["Draft.md"];
    const missing: Stats = new Map([[owners.workspaceRoot + "/Draft.md", null]]);
    const request = { ...report, references, completedAt: null, status: "waiting" as const };
    expect(assess(request, missing)).toEqual(["pending"]);
    expect(assess({ ...report, references }, missing)).toEqual(["missing"]);
    expect(assess({ ...report, references, declined: true }, missing)).toEqual(["declined"]);
    const files = fileRecords(
      [first, second],
      new Map([
        [first.thread.id, [request]],
        [second.thread.id, [{ ...report, references, changes: [] }]],
      ]),
    );
    expect(assessFiles(files, missing).map((f) => f.state)).toEqual(["pending", "missing"]);
    // A previous source used in this task is still relevant while awaiting a write.
    const previous = { ...report, runId: RunId.make("prior"), references, changes: [] };
    const earlierUse = fileRecords(
      [first],
      new Map([[first.thread.id, [{ ...request, references: [] }, previous]]]),
    );
    expect(assessFiles(earlierUse, missing).map((f) => f.state)).toEqual(["pending", "missing"]);
  });

  it("shows only the exact open question, never a prior or user-only request", () => {
    const id = RuntimeRequestId.make("current");
    const request = { id, kind: "user_input" as const, createdAt: reply };
    const runs = [{ ...report, pendingQuestion: { id, text: "Which date?" } }];
    expect(questionPreview(request, runs)).toBe("Which date?");
    expect(
      questionPreview({ ...request, id: RuntimeRequestId.make("different") }, runs),
    ).toBeUndefined();
    expect(questionPreview({ ...request, userOnly: true }, runs)).toBeUndefined();
    expect(questionPreview({ ...request, kind: "file-change" }, runs)).toBeUndefined();
    expect(questionPreview(null, runs)).toBeUndefined();
    expect(questionPreview(request, [report])).toBeUndefined();
  });

  it("keeps an earlier citation date when a final acknowledgement follows a source edit", () => {
    expect(
      assess({
        replyAt: DateTime.makeUnsafe(now),
        references: [],
        earlierCitations: [{ path: "Statement.csv", citedAt: reply }],
      }),
    ).toEqual(["changed", "recorded"]);
  });

  it("puts stale evidence and failed writes ahead of an optimistic reply", () => {
    const current = { ...report, replyExcerpt: "Everything is ready." };
    const records = fileRecords([first], new Map([[first.thread.id, [current]]]));
    const files = assessFiles(records, stats);
    expect(reviewOutcome(current, files)).toBe("changed");
    expect(reviewOutcome({ ...current, declined: true }, files)).toBe("declined");
    expect(
      reviewOutcome({ ...current, changes: [{ path: "Draft.md", status: "failed" }] }, files),
    ).toBe("writeFailed");
    expect(reviewOutcome(current, assessFiles(records, new Map()))).toBe("unconfirmed");
    expect(
      reviewOutcome(
        current,
        files.filter((file) => file.change),
      ),
    ).toBeNull();
  });

  it("distinguishes unlinked replies from references and writes that could not be checked", () => {
    const plain = { ...report, changes: [], references: [], replyExcerpt: "Done." };
    expect(reviewOutcome(plain, [])).toBeNull();
    const mixed = {
      ...plain,
      replyAt: DateTime.makeUnsafe(now),
      references: ["Draft.md", "../Elsewhere/draft.md"],
    };
    const records = fileRecords([first], new Map([[first.thread.id, [mixed]]]));
    const inside = assessFiles(records, stats);
    expect(inside.map((entry) => entry.state)).toEqual(["source"]);
    expect(reviewOutcome(mixed, inside)).toBe("unconfirmed");
    expect(reviewOutcome({ ...plain, references: ["../Elsewhere/draft.md"] }, [])).toBe(
      "unconfirmed",
    );
    expect(reviewOutcome({ ...plain, changes: report.changes }, [])).toBe("unconfirmed");
    expect(
      reviewOutcome({ ...plain, earlierCitations: [{ path: "/outside", citedAt: reply }] }, []),
    ).toBe("unconfirmed");
  });

  it("checks relative citations and the selected inherited procedure without expanding checkout scope", () => {
    const path = "/Team/Close/Instructions.md";
    const run = {
      ...report,
      changes: [],
      references: ["./Statement.csv"],
      requestFiles: [path, "Statement.csv"],
    };
    const activity = new Map([[first.thread.id, [run]]]);
    const records = fileRecords([first], activity, projects);
    const versions = new Map([
      [owners.workspaceRoot + "/Statement.csv", file(earlier)],
      [path, file(earlier)],
    ]);
    expect(records.map((r) => [r.path, r.fromRequest])).toEqual([
      ["Statement.csv", false],
      [path, true],
    ]);
    expect(reviewOutcome(run, assessFiles(records, versions))).toBeNull();
    versions.set(path, file(now));
    expect(reviewOutcome(run, assessFiles(records, versions))).toBe("changed");
    expect(fileRecords([first], activity)).toHaveLength(1);
    expect(
      fileRecords([flow("review", { worktreePath: "/Team/Close/Other" })], activity, projects),
    ).toHaveLength(1);
    const outside = {
      ...run,
      requestFiles: [
        "/Team/Bank/Instructions.md",
        "/Team/Close/Policy.md",
        "../Instructions.md",
        "/Instructions.md",
        ".//etc/outside",
      ],
    };
    expect(fileRecords([first], new Map([[first.thread.id, [outside]]]), projects)).toHaveLength(1);
  });

  it("does not repeat recommendations when source checks are unavailable", () => {
    const run = { ...report, changes: [], replyExcerpt: "Proceed." };
    const records = fileRecords([first], new Map([[first.thread.id, [run]]]));
    expect(reviewOutcome(run, assessFiles(records, new Map()))).toBe("unconfirmed");
    expect(reviewOutcome(run, assessFiles(records, stats))).toBe("changed");
  });

  it("keeps an uncited input distinct and checks the time it was supplied", () => {
    const request = {
      ...report,
      changes: [],
      references: [],
      requestFiles: ["Statement.csv"],
    };
    const records = fileRecords([first], new Map([[first.thread.id, [request]]]));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ fromRequest: true, observedAt: Date.parse(earlier) });
    const beforeReply: Stats = new Map([
      [owners.workspaceRoot + "/Statement.csv", file("2026-05-01T11:10:00Z")],
    ]);
    expect(reviewOutcome(request, assessFiles(records, beforeReply))).toBe("changed");
    expect(reviewOutcome(request, [])).toBe("unconfirmed");
    expect(
      assess(request, new Map([[owners.workspaceRoot + "/Statement.csv", file(earlier)]])),
    ).toEqual(["source"]);

    // Repeating a file in a later request isn't evidence the agent reconsidered it.
    const followUp = {
      ...request,
      runId: RunId.make("r2"),
      requestedAt: DateTime.makeUnsafe(now),
      replyAt: DateTime.makeUnsafe(now),
    };
    const history = fileRecords([first], new Map([[first.thread.id, [followUp, report]]]));
    expect(history[0]).toMatchObject({
      fromRequest: false,
      observedAt: DateTime.toEpochMillis(reply),
    });
    expect(assessFiles(history, stats)[0]?.state).toBe("changed");
  });

  it("keeps the warning while the same source is attached to a pending request", () => {
    const next = {
      ...report,
      runId: RunId.make("next"),
      replyAt: null,
      completedAt: null,
      changes: [],
      status: "waiting" as const,
    };
    const records = fileRecords([first], new Map([[first.thread.id, [next, report]]]));
    const files = assessFiles(records, stats);
    expect(files.map((file) => file.state)).toEqual(["changed", "recorded"]);
    expect(files[0]?.run.runId).toBe(report.runId);
  });

  it("keeps an earlier recommendation dated even when a fresh one cites the same statement", () => {
    const followUp = {
      ...report,
      runId: RunId.make("next"),
      references: ["./Statement.csv"],
      replyAt: DateTime.makeUnsafe(now),
      changes: [],
    };
    const activity = new Map([[first.thread.id, [followUp, report]]]);
    const history = assessFiles(fileRecords([first], activity, [owners], "run"), stats);
    expect(
      history.filter((f) => !f.change).map((f) => [f.run.runId, f.state, f.observedAt]),
    ).toEqual([
      ["next", "source", Date.parse(now)],
      ["r1", "changed", DateTime.toEpochMillis(reply)],
    ]);
    const summary = assessFiles(fileRecords([first], activity, [owners]), stats);
    expect(summary.map((f) => f.state)).toEqual(["source", "recorded"]);
  });

  it("keeps a citation available during follow-up, using the most recent reply for that file", () => {
    const record = (references: string[]) =>
      fileRecords(
        [first],
        new Map([
          [
            first.thread.id,
            [
              {
                ...report,
                runId: RunId.make("next"),
                references,
                changes: [],
                replyAt: DateTime.makeUnsafe(now),
              },
              report,
            ],
          ],
        ]),
      );
    expect(assessFiles(record([]), stats).map((file) => file.state)).toEqual([
      "changed",
      "recorded",
    ]);
    expect(assessFiles(record(["Statement.csv"]), stats).map((file) => file.state)).toEqual([
      "source",
      "recorded",
    ]);
  });

  it("never counts rejected, interrupted, incomplete or reversed edits even if a matching file exists", () => {
    expect(assess({ declined: true })).toEqual(["changed", "declined"]);
    expect(assess({ incomplete: true })).toEqual(["changed", "unconfirmed"]);
    expect(assess({ status: "cancelled" })).toEqual(["changed", "stopped"]);
    expect(assess({ status: "interrupted" })).toEqual(["changed", "stopped"]);
    expect(assess({ status: "failed" })).toEqual(["changed", "failed"]);
    expect(assess({ changes: [{ status: "failed", path: "Draft.md" }] })).toEqual([
      "changed",
      "failed",
    ]);
    expect(assess({ status: "rolled_back" })).toEqual([]);
    expect(assess({ status: "waiting", completedAt: null })).toEqual(["changed", "pending"]);
    expect(
      assess({ changes: [{ status: "completed", path: "Draft.md", operation: "delete" }] }),
    ).toEqual(["changed", "removed"]);
  });

  it("compares concurrent writes by actual checkout, ignoring citations and path escapes", () => {
    const files = new Map([
      [first.thread.id, [report]],
      [
        second.thread.id,
        [
          {
            ...report,
            changes: [{ path: owners.workspaceRoot + "/Draft.md", status: "running" as const }],
            completedAt: null,
          },
        ],
      ],
    ]);
    expect(assessFiles(fileRecords([first, second], files), stats).map((f) => f.state)).toEqual([
      "changed",
      "conflict",
      "changed",
      "conflict",
    ]);
    const clash = assessFiles(fileRecords([first, second], files), stats).find((row) =>
      competingWrite(row, second.thread),
    );
    expect(clash?.path).toBe("Draft.md");
    expect(competingWrite(clash!, first.thread)).toBe(false);
    expect(
      competingWrite(clash!, { ...second.thread, environmentId: EnvironmentId.make("remote") }),
    ).toBe(false);
    expect(
      competingWrite(clash!, {
        ...second.thread,
        latestRun: { ...run("completed"), runId: RunId.make("next") },
      }),
    ).toBe(false);
    const other = flow("check", { worktreePath: "/copy/owners" });
    expect(assessFiles(fileRecords([first, other], files), stats).map((f) => f.state)).toEqual([
      "changed",
      "recorded",
      "unconfirmed",
    ]);
    files.set(other.thread.id, [
      { ...report, changes: [{ path: "Draft.md", status: "running" }], completedAt: null },
    ]);
    expect(assessFiles(fileRecords([first, other], files), stats).map((f) => f.state)).toEqual([
      "changed",
      "recorded",
      "unconfirmed",
      "pending",
    ]);
    expect(
      assess({
        references: [
          "../Escape.csv",
          "/Other/file",
          "//share/x",
          "\\\\host\\x",
          "/Team/Close/Owners-old/ledger.md",
          "a\nb",
        ],
        changes: [],
      }),
    ).toEqual([]);
  });

  it("keeps pending decisions visible while only counting unseen, dated work in catch-up", () => {
    const source = { ...first.thread.source, latestRunCompletedAt: DateTime.makeUnsafe(now) };
    expect(hasNewActivity(flow("new", { source, lastVisitedAt: earlier }))).toBe(true);
    expect(hasNewActivity(flow("read", { source, lastVisitedAt: now }))).toBe(false);
    expect(hasNewActivity(flow("old-host", { lastVisitedAt: earlier }))).toBe(false);
  });
});
