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
    for (const role of ["alert", "status"]) {
      preview.setAttribute("role", role);
      expect(documentSelection(work, document)).toBeUndefined();
    }
    preview.removeAttribute("role");
    selection.setBaseAndExtent(passage, 5, outside, 8);
    expect(documentSelection(work, document)).toBeUndefined();
    selection.setBaseAndExtent(passage, 5, passage, 12);
    store.openFile(local, "Other.md");
    expect(documentSelection(work, document)).toBeUndefined();
    store.openFile(local, "Policy.md");
    store.close(local);
    expect(documentSelection(work, document)).toBeUndefined();

    selection.removeAllRanges();
    store.openFile(local, "Statement.csv");
    preview.dataset.workDocument = JSON.stringify([
      local.environmentId,
      local.threadId,
      "Statement.csv",
    ]);
    const table = document.createElement("table");
    table.setAttribute("role", "table");
    const header = table.insertRow().insertCell();
    header.setAttribute("role", "columnheader");
    header.dataset.sourceColumn = "D";
    header.setAttribute("aria-colindex", "5");
    const row = table.insertRow();
    row.dataset.previewRow = "1";
    row.dataset.sourceRow = "2";
    const amount = row.insertCell();
    amount.setAttribute("role", "cell");
    amount.setAttribute("aria-colindex", "5");
    const value = document.createTextNode("(1,200.00)");
    amount.append(value);
    preview.replaceChildren(table);
    selection.setBaseAndExtent(value, 3, value, 6);
    expect(documentSelection(work, document)).toEqual({
      document: "Statement.csv",
      anchor: "Excerpt from D2",
      selection: "Excerpt from D2\n200",
    });
    selection.selectAllChildren(amount);
    expect(documentSelection(work, document)?.selection).toBe("D2\n(1,200.00)");
    selection.removeAllRanges();
    const file = "Monthly review.xlsx";
    store.openFile(local, file);
    preview.dataset.workDocument = JSON.stringify([local.environmentId, local.threadId, file]);
    const grid = document.createElement("div");
    grid.setAttribute("role", "grid");
    grid.dataset.sheet = "2";
    grid.setAttribute("aria-label", "Owner's ledger");
    grid.setAttribute("aria-activedescendant", "amount");
    const cell = document.createElement("span");
    cell.id = "amount";
    cell.role = "gridcell";
    cell.setAttribute("aria-label", "C2");
    cell.textContent = "900";
    grid.append(cell);
    preview.replaceChildren(grid);
    expect(documentSelection(work, document)).toBeUndefined();
    expect(documentSelection(work, document, file)).toEqual({
      document: file,
      anchor: "'Owner''s ledger'!C2",
      selection: "'Owner''s ledger'!C2\n900",
    });
    expect(documentSelection({ ...work, activeRef: remote }, document, file)).toBeUndefined();
    expect(documentSelection(work, document, "Other.xlsx")).toBeUndefined();
    grid.setAttribute("aria-activedescendant", "pending");
    expect(documentSelection(work, document, file)).toBeUndefined();
    preview.hidden = true;
    expect(documentSelection(work, document, file)).toBeUndefined();
  } finally {
    selection.removeAllRanges();
    outside.remove();
    preview.remove();
    store.removeThread(local);
    store.removeThread(remote);
  }
});
