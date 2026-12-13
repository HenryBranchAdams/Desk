import { useEffect } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { workpaperPath } from "./workRollup";
import {
  selectActiveRightPanelSurface,
  selectSelectedRightPanelSurface,
  useRightPanelStore,
} from "~/rightPanelStore";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { type CommandHandlers, registerCommands, registerMenuAction } from "~/shortcuts/dispatcher";
import type { Work } from "./WorkContext";
import type { WorkCommand } from "./WorkPaletteItems";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { documentSelection } from "./handoffDraft";
import { nextDecision, openTask } from "./WorkReviewControls";

/** Register the same live actions for T3's shortcut dispatcher and the palette. */
export function useWorkCommands(work: Work, blocked: boolean) {
  // A file check or a visit mark must not reorder native shortcut scopes. Only
  // register again when a command becomes available or leaves the palette.
  const view = useOwnerWindow();
  const current = useStableCallback(() => work);
  const enabled = !!work.home && !blocked && !work.modalOpen && !work.handoff;
  const canDelegate = work.live && !work.readOnly && work.view !== "delegate";
  const canInspect = work.live;
  const canReview = work.live && work.canWriteNotes;
  const hasNext = !!nextDecision(work);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind available commands to the native menu and key dispatcher.
  useEffect(() => {
    if (!enabled) return;
    const dispose: (() => void)[] = [];
    const handlers: CommandHandlers = {};
    const add = (id: WorkCommand, run: () => void) => {
      dispose.push(registerMenuAction(id, run));
      handlers[id] = (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) run();
      };
    };
    add("work.catchUp", () => current().openReport("updates"));
    add("work.decisions", () => current().openReport("decisions"));
    add("work.deliverables", () => current().openReport("files"));
    if (canDelegate)
      add("work.delegate", () => {
        const work = current();
        work.setHandoff(documentSelection(work, view.document) ?? {});
      });
    if (canInspect) add("work.instructions", () => current().openNote({ kind: "instructions" }));
    if (canReview)
      add("work.recordReview", () => {
        const work = current();
        const file = selectActiveRightPanelSurface(
          useRightPanelStore.getState().byThreadKey,
          work.activeRef,
        );
        const path =
          file?.kind === "file" &&
          !file.attachment &&
          work.fileRoot &&
          workpaperPath(file.relativePath, work.fileRoot);
        work.openNote(
          path
            ? { kind: "review", document: path, ...documentSelection(work, view.document, path) }
            : { kind: "review" },
        );
      });
    if (hasNext)
      add("work.nextDecision", () => {
        const work = current();
        const next = nextDecision(work);
        if (next) openTask(work, next);
      });
    dispose.push(
      registerCommands(handlers, {
        when: (event) =>
          !isCommandPaletteOpen() &&
          !event.getModifierState("AltGraph") &&
          !(
            event.target instanceof Element &&
            event.target.closest('[role="dialog"],[role="menu"],[data-side-chat-pane]')
          ),
        context: () => {
          // The dispatcher treats the whole right panel as a browser preview. A
          // read-only workpaper belongs to the current task. Keep webviews isolated.
          const surface = selectSelectedRightPanelSurface(
            useRightPanelStore.getState().byThreadKey,
            current().activeRef,
          );
          return surface?.kind === "file"
            ? { workActive: true, previewFocus: false }
            : { workActive: true };
        },
      }),
    );
    return () => {
      for (const remove of dispose) remove();
    };
  }, [current, enabled, canDelegate, canInspect, canReview, hasNext, view]);
}
