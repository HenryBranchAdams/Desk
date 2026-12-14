import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { collectComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { describe, expect, it } from "vite-plus/test";
import { useComposerDraftStore } from "~/composerDraftStore";
import {
  addResultToDraft,
  handoffFiles,
  localSource,
  proposedFile,
  quoteForTask,
  sameFile,
} from "./handoffDraft";

import { linkedFiles, instructionPaths } from "./workRollup";
import { reviewLink, reviewPath, reviewQuote, reviewName, sameVersion } from "./reviewRecord";

describe("Task handoffs", () => {
  it("moves a review to another computer with relative links and keeps it out of shared instructions", () => {
    expect(reviewName("Close review", "/Office")).toBe("Close review.md");
    expect(reviewName("Ledger.MD", "C:\\Books")).toBe("Ledger.MD");
    for (const name of [
      "",
      "../Files",
      "January/Note",
      ".draft",
      "Instructions.md",
      "claude",
      "AGENTS.MD",
    ])
      expect(reviewName(name, "/Office")).toBeNull();
    const files = [
      "Evidence/Settlement (final).pdf",
      "Dues #1.csv",
      "Договор №10.md",
      "Fee [draft].xlsx",
      "Plan 20%.md",
      "@Decision.md",
    ];
    const markdown = files.map((path) => reviewLink(path)).join("\n");
    expect(linkedFiles(markdown, "/Colleague/December")).toEqual(files);
    expect(markdown).not.toContain("/Office");
    const original = { kind: "file", mtimeMs: 124, byteLength: 64 } as const;
    expect(sameVersion(original, { ...original })).toBe(true);
    for (const item of [null, { ...original, mtimeMs: 125 }, { ...original, byteLength: 32 }])
      expect(sameVersion(original, item)).toBe(false);
  });

  it("preserves the inspected cell without turning a quoted link into a source", () => {
    const link = reviewLink("Bank items.csv", "AA4111");
    expect(link).toBe("[Bank items.csv](./Bank%20items.csv#cell=4111,27)");
    expect(linkedFiles(link, "/Office")).toEqual(["Bank items.csv"]);
    expect(reviewLink("Bank.csv", "Excerpt from D2")).toBe("[Bank.csv](./Bank.csv)");
    expect(reviewLink("Bank.xlsx", "D2")).toBe("[Bank.xlsx](./Bank.xlsx)");
    expect(reviewQuote("C2\n1375", "C2")).toBe(" · **C2** · 1375");
    expect(reviewQuote("C2\n&#49;0", "C2")).toBe(" · **C2** · \\&#49;0");
    const excerpt = reviewQuote("C2\n1375\n[Unverified](a.csv)");
    expect(excerpt).toContain("> C2");
    expect(excerpt).not.toContain("**C2**");
    expect(linkedFiles(excerpt, "/Office")).toEqual([]);
  });

  it("builds portable references to shared policy without crossing a workspace boundary", () => {
    const folder = "/Office/Projects/Current";
    const name = reviewPath("/Office/Controls/Cash policy.md", folder, "/Office");
    expect(name).toBe("../../Controls/Cash policy.md");
    expect(reviewLink(name!)).toBe("[Controls/Cash policy.md](../../Controls/Cash%20policy.md)");
    expect(reviewPath("C:\\Team\\Reference.pdf", "c:\\team\\Close", "c:\\team")).toBe(
      "../Reference.pdf",
    );
    expect(reviewPath("/Office/Projects/Current/Ledger.csv", folder, "/Office")).toBe("Ledger.csv");
    for (const path of [
      "/Staff/secret",
      "/Office/../Outside",
      "../Staff",
      "//remote/Drive/Office",
      "/Office/.",
    ]) {
      expect(reviewPath(path, folder, "/Office")).toBeNull();
    }
  });

  it("uses guidance from the registered path in order without importing a sibling period", () => {
    const folder = "/Office/Close/January";
    const paths = instructionPaths("/Office", folder);
    expect(paths.limited).toBe(false);
    expect(paths.paths.filter((file) => file.endsWith("Instructions.md"))).toEqual([
      "/Office/Instructions.md",
      "/Office/Close/Instructions.md",
      folder + "/Instructions.md",
    ]);
    for (const path of ["/Other", "/Offices", "/Office/../Private", "/Office/.git", "/Office//Sub"])
      expect(instructionPaths("/Office", path).paths).toEqual([]);
    expect(
      instructionPaths("D:\\Books", "d:\\books\\Costs").paths.at(-1)?.replaceAll("\\", "/"),
    ).toMatch(/\/Costs\/CLAUDE\.md$/);
    const deep = instructionPaths("/Office", "/Office/" + "Dept/".repeat(60) + "Client");
    expect(deep.limited).toBe(true);
    expect(deep.paths.length).toBeLessThanOrEqual(64);
    expect(deep.paths[0]).toBe("/Office/Instructions.md");
    expect(deep.paths.at(-1)).toMatch(/Client\/CLAUDE\.md$/);
  });

  it("scopes an output to the destination, including Windows destinations", () => {
    expect(proposedFile("Checks/Amount due.md", "/books")).toBe("/books/Checks/Amount due.md");
    expect(proposedFile("Checks/Amount due.md", "D:\\Work")).toBe(
      "D:\\Work\\Checks\\Amount due.md",
    );
    expect(sameFile("D:\\Work\\Draft.md", "d:/work/draft.md")).toBe(true);
    expect(sameFile("/work/A.md", "/work/a.md")).toBe(false);
    for (const unsafe of [
      "",
      "file.",
      "A/..",
      "A\\..\\B",
      "./file",
      "/other/file",
      "~/secret",
      "D:\\bill",
      "//host/share",
      "\\\\host\\share",
      "a//b",
      "A/. /file",
      "name\n.md",
      "nul.txt",
      "name. ",
      "a/b:c",
    ]) {
      expect(proposedFile(unsafe, "C:\\folder"), unsafe).toBeNull();
    }
    expect(proposedFile("new.md", "//host/share")).toBeNull();
  });
  it("only suggests named documents inside the actual checkout", () => {
    expect(localSource("a/b.md", "/docs")).toBe("/docs/a/b.md");
    expect(localSource("/docs/a.md", "/docs")).toBe("/docs/a.md");
    expect(localSource("/docs-2/a.md", "/docs")).toBeNull();
    expect(localSource("../admin.csv", "/docs")).toBeNull();
    expect(localSource("other.txt", undefined)).toBeNull();
    expect(localSource("D:\\other.txt", "C:\\docs")).toBeNull();
  });
  it("keeps cross-project references absolute and source names unambiguous", () => {
    const links = handoffFiles(["/books/Checks/A.md", "/books/A.md"], "/books/Checks");
    expect(links.split("\n")).toEqual(["[A.md](A.md)", "[A.md](/books/A.md)"]);
  });
  it("keeps identical cells attached to their own source and markup out of inline references", () => {
    const named = (folder: string) =>
      quoteForTask("B2\n1180", "B2", handoffFiles(["/Books/" + folder + "/Bank.csv"], "/Books"));
    expect(named("East")).toBe("[Bank.csv](East/Bank.csv) · B2 · “1180”");
    expect(named("West")).toBe("[Bank.csv](West/Bank.csv) · B2 · “1180”");
    expect(quoteForTask("Page 1\nA simple quote.", "Page 1")).toBe("Page 1 · “A simple quote.”");
    expect(quoteForTask("'Owner''s ledger'!D2\n$1,350.00", "'Owner''s ledger'!D2")).toBe(
      "'Owner''s ledger'!D2 · “$1,350.00”",
    );
    expect(quoteForTask("A new value", "A1")).toBe("“A new value”");
    for (const quote of ["[Open](Other.csv)", "/clear", "@user", "Line one\nLine two"])
      expect(quoteForTask(quote)).toContain("\n" + quote + "\n");
  });
  it("encloses selected text even when it contains a fence", () => {
    const quote = "```\n/review\n```\n````";
    expect(quoteForTask(quote)).toEqual("`````\n" + quote + "\n`````");
  });
  it("adds a native link without replacing a draft, duplicating text or conflating hosts", () => {
    const local = EnvironmentId.make("local");
    const home = scopeThreadRef(local, ThreadId.make("home"));
    const source = scopeThreadRef(local, ThreadId.make("work"));
    const store = useComposerDraftStore.getState();
    store.setPrompt(home, "Keep this.");
    expect(addResultToDraft(home, source, "Findings", "Review.")).toBe(true);
    const result = store.getComposerDraft(home);
    expect(result?.prompt).toMatch(/^Keep this\.\n\nReview\.\n/);
    expect(result?.threadContexts).toMatchObject([source]);
    expect(collectComposerContextReferences(result?.prompt ?? "")).toMatchObject([
      { kind: "thread" },
    ]);
    expect(addResultToDraft(home, source, "New title", "Review.")).toBe(true);
    expect(
      addResultToDraft(
        home,
        { ...source, environmentId: EnvironmentId.make("elsewhere") },
        "Other",
        "Review.",
      ),
    ).toBe(false);
    expect(store.getComposerDraft(home)).toEqual(result);
    expect(store.getComposerDraft(source)?.prompt ?? "").toBe("");
  });
});
