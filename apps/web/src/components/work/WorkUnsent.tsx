import { useShallow } from "zustand/react/shallow";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { fileDisplayName, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { T, useGT } from "gt-react";
import { SquarePenIcon } from "lucide-react";
import {
  DraftId,
  type ComposerThreadDraftState,
  useComposerDraftStore,
} from "~/composerDraftStore";
import { Button } from "../ui/button";
import { Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import type { Work } from "./WorkContext";
import { useWorkEnvironments } from "./useWorkEnvironments";
import { hasDraftContent } from "./workDraft";
import { recoverWorkDraft, taskRef } from "./workRollup";
import { openTask } from "./WorkReviewControls";

export function WorkUnsent({ work }: { work: Work }) {
  const gt = useGT();
  const hosts = useWorkEnvironments();
  const projects = new Map(
    work.projects.map((project) => [`${project.environmentId}:${project.id}`, project]),
  );
  const active = work.activeRef && scopedThreadKey(work.activeRef);
  const sessions = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  // Keep parsing of links and folder keys out of the active editor's keystroke path.
  const drafts = useComposerDraftStore(
    useShallow((store) => {
      const other = new Map<string, ComposerThreadDraftState>();
      for (const [key, composer] of Object.entries(store.draftsByThreadKey)) {
        if (key !== work.draftId && key !== active) other.set(key, composer);
      }
      return other;
    }),
  );
  if (!drafts.size) return null;
  const replies = new Set<string>();
  const items = [];
  for (const [key, composer] of drafts) {
    const session = sessions[key];
    if (session?.promotedTo || !hasDraftContent(session, composer, projects)) continue;
    if (!session) {
      replies.add(key);
      continue;
    }
    const project = projects.get(`${session.environmentId}:${session.projectId}`);
    const target = project && recoverWorkDraft(session.logicalProjectKey, project);
    // Never guess a new location for a relocated folder, even with the same name.
    if (!target || !project) continue;
    const folder = workspaceRelativeFilePath(target.home.path, project.workspaceRoot);
    const title =
      target.view === "review"
        ? fileDisplayName(target.file)
        : target.view === "delegate"
          ? gt`Independent task`
          : gt`Coordinator`;
    items.push({
      key,
      project,
      title,
      context: session.group?.name || (folder === "." ? null : folder),
      open: () => work.resumeDraft(DraftId.make(key)),
    });
  }
  for (const { project, tasks } of work.streams) {
    if (!replies.size) break;
    for (const task of tasks) {
      const key = scopedThreadKey(taskRef(task.thread));
      if (!replies.delete(key)) continue;
      items.push({
        key,
        project,
        title: task.thread.title,
        context: null,
        open: () => openTask(work, task),
      });
    }
  }
  if (!items.length) return null;
  return (
    <Menu>
      <div className="shrink-0 px-2.5 pb-2">
        <MenuTrigger
          render={<Button size="sm" variant="ghost-muted" className="w-full justify-start" />}
        >
          <SquarePenIcon />
          <span className="truncate">
            <T>Unsent messages</T>
          </span>
          <span className="ml-auto tabular-nums">{items.length}</span>
        </MenuTrigger>
      </div>
      <MenuPopup align="start" side="top" className="w-80 max-w-[var(--available-width)]">
        <MenuGroup>
          <MenuGroupLabel>
            <T>On this device</T>
          </MenuGroupLabel>
          {items.map(({ key, project, title, context, open }) => {
            const host = hosts.find((h) => h.environmentId === project.environmentId);
            const parent = [hosts.length > 1 && host?.label, work.projectLabel(project), context]
              .filter(Boolean)
              .join(" · ");
            return (
              <MenuItem key={key} onClick={open} aria-description={project.workspaceRoot}>
                <span className="block min-w-0 py-0.5">
                  <span className="block truncate text-xs text-muted-foreground">{parent}</span>
                  <span className="line-clamp-2 wrap-anywhere">{title}</span>
                </span>
              </MenuItem>
            );
          })}
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
