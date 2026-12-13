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

describe("Task handoffs", () => {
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
