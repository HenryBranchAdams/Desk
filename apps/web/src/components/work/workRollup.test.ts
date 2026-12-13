import { isWorkReference } from "./workDraft";
import * as DateTime from "effect/DateTime";
import { threadKey } from "@t3tools/client-runtime/state/entities";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
  ThreadRunSummary,
  ThreadRuntimeSummary,
} from "@t3tools/client-runtime/state/models";
import { EnvironmentId, ProjectId, ProviderInstanceId, RunId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { makeThreadFixture } from "~/test-fixtures";
import {
  briefingTasks,
  sinceBriefing,
  contains,
  recoverWorkDraft,
  workDraftKey,
  workpaperPath,
  linkedFiles,
  owningProject,
  parentFolder,
  projectFolder,
  projectLabel,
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
      "a\\..\\b",
      "/Teams/Rates.xlsx",
      "C:\\Other\\Bills.md",
    ]) {
      expect(workpaperPath(path, "/Team")).toBeNull();
    }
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
