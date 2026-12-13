import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { useRightPanelStore } from "~/rightPanelStore";
import { documentSelection } from "./handoffDraft";

it("includes a passage only when it belongs to this task's visible file", () => {
  const local = scopeThreadRef(EnvironmentId.make("local"), ThreadId.make("review"));
  const remote = scopeThreadRef(EnvironmentId.make("remote"), local.threadId);
  const work = { activeRef: local, fileRoot: "/books" };
  const store = useRightPanelStore.getState();
  const preview = document.createElement("div");
  const passage = document.createTextNode("Keep on hold.");
  const outside = document.createTextNode("An unrelated note.");
  preview.dataset.workDocument = JSON.stringify([local.environmentId, local.threadId, "Policy.md"]);
  preview.append(passage);
  document.body.append(preview, outside);
  const selection = document.getSelection()!;
  try {
    store.openFile(local, "Policy.md");
    store.openFile(remote, "Policy.md");
    selection.setBaseAndExtent(passage, 5, passage, 12);
    expect(documentSelection(work, document)).toEqual({
      document: "Policy.md",
      selection: "on hold",
    });
    expect(documentSelection({ ...work, activeRef: remote }, document)).toBeUndefined();
    selection.setBaseAndExtent(passage, 5, outside, 8);
    expect(documentSelection(work, document)).toBeUndefined();
    selection.setBaseAndExtent(passage, 5, passage, 12);
    store.openFile(local, "Other.md");
    expect(documentSelection(work, document)).toBeUndefined();
    store.openFile(local, "Policy.md");
    store.close(local);
    expect(documentSelection(work, document)).toBeUndefined();
  } finally {
    selection.removeAllRanges();
    outside.remove();
    preview.remove();
    store.removeThread(local);
    store.removeThread(remote);
  }
});
