import { useEffect } from "react";
import { isCommandPaletteOpen } from "~/commandPaletteBus";
import { type CommandHandlers, registerCommands, registerMenuAction } from "~/shortcuts/dispatcher";
import type { Work } from "./WorkContext";
import type { WorkCommand } from "./WorkPaletteItems";
import { nextDecision, openTask } from "./WorkReviewControls";

/** Register the same live actions for T3's shortcut dispatcher and the palette. */
export function useWorkCommands(work: Work, blocked: boolean) {
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- bind the active folder to the application dispatcher for the lifetime of this view.
  useEffect(() => {
    if (!work.home || blocked || work.modalOpen || work.handoff) return;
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
    add("work.catchUp", () => work.openReport("updates"));
    add("work.decisions", () => work.openReport("decisions"));
    add("work.deliverables", () => work.openReport("files"));
    if (work.live && !work.readOnly && work.view !== "delegate") {
      add("work.delegate", () => work.setHandoff({}));
    }
    const next = nextDecision(work);
    if (next) add("work.nextDecision", () => openTask(work, next));
    dispose.push(
      registerCommands(handlers, {
        when: (event) =>
          !isCommandPaletteOpen() &&
          !event.getModifierState("AltGraph") &&
          !(
            event.target instanceof Element && event.target.closest('[role="dialog"],[role="menu"]')
          ),
        context: () => ({ workActive: true }),
      }),
    );
    return () => {
      for (const remove of dispose) remove();
    };
  }, [work, blocked]);
}
