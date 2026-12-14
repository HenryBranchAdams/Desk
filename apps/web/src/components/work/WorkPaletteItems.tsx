import { type WORK_KEYBINDING_COMMANDS } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  BriefcaseBusinessIcon,
  CodeIcon,
  FilesIcon,
  HistoryIcon,
  ListChecksIcon,
  ArrowRightIcon,
  ListPlusIcon,
  NotebookPenIcon,
  BookOpenIcon,
} from "lucide-react";
import { updateClientSettings, useClientSettings } from "~/hooks/useSettings";
import { dispatchMenuAction, hasMenuAction } from "~/shortcuts/dispatcher";
import { ITEM_ICON_CLASS, type CommandPaletteActionItem } from "../CommandPalette.logic";

export type WorkCommand = (typeof WORK_KEYBINDING_COMMANDS)[number];

/** The palette is above the sidebar. Only the mounted Work view knows which actions are available. */
export function useWorkPaletteItems(): CommandPaletteActionItem[] {
  const gt = useGT();
  const mode = useClientSettings((settings) => settings.interfaceMode);
  if (mode === "code") return [];
  const items: CommandPaletteActionItem[] = [];
  const command = (id: WorkCommand, title: string, Icon: typeof FilesIcon, terms: string[]) => {
    if (!hasMenuAction(id)) return;
    items.push({
      kind: "action",
      value: "action:" + id,
      title,
      icon: <Icon className={ITEM_ICON_CLASS} />,
      shortcutCommand: id,
      searchTerms: ["desk", "work", ...terms],
      run: async () => dispatchMenuAction(id),
    });
  };
  if (mode === "work") {
    command("work.catchUp", gt`Catch me up`, HistoryIcon, ["updates", "recent", "summary"]);
    command("work.decisions", gt`Decision queue`, ListChecksIcon, ["approvals", "requests"]);
    command("work.deliverables", gt`Deliverables`, FilesIcon, ["outputs", "changes", "evidence"]);
    command("work.delegate", gt`Delegate`, ListPlusIcon, ["assignment", "subagent"]);
    command("work.nextDecision", gt`Next decision`, ArrowRightIcon, ["approval", "question"]);
    command("work.recordReview", gt`Record review`, NotebookPenIcon, [
      "evidence",
      "review note",
      "save",
      "feedback",
    ]);
    command("work.instructions", gt`Folder instructions`, BookOpenIcon, [
      "guidance",
      "procedure",
      "instructions.md",
    ]);
  }
  items.push({
    kind: "action",
    value: "action:work.toggle",
    title: mode === "work" ? gt`Switch to Code` : gt`Switch to Desk`,
    searchTerms: ["desk", "work", "code", "display", "view"],
    icon:
      mode === "work" ? (
        <CodeIcon className={ITEM_ICON_CLASS} />
      ) : (
        <BriefcaseBusinessIcon className={ITEM_ICON_CLASS} />
      ),
    run: async () => {
      await updateClientSettings({ interfaceMode: mode === "work" ? "code-with-work" : "work" });
    },
  });
  return items;
}
