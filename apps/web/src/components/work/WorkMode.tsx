import { useGT } from "gt-react";
import { AuthFilesystemWriteScope } from "@t3tools/contracts";
import { useEnvironmentScope } from "~/state/session";
import { WorkPaperLinks as PaperLinks, PaperFailure } from "./WorkPaperLinks";
import { WorkNote } from "./WorkNote";
import type { Note } from "./reviewRecord";
import { WorkReport, AllProjectsReport, type Report } from "./WorkReport";
import { useEffect, useLayoutEffect, useState } from "react";
import { useWorkCommands } from "./useWorkCommands";
import { useWorkActivity } from "./useWorkActivity";
import { useWorkNavigation } from "./useWorkNavigation";
import { WorkInFolder as InFolder } from "./WorkInFolder";
import { WorkSidebar as Sidebar } from "./WorkSidebar";
import { WorkPanel as Panel } from "./WorkBoard";
import { WorkPostscript as Postscript, WorkSummary as Summary } from "./WorkSummary";
import { WorkIntro as Intro } from "./WorkIntro";
import { WorkHeader as Header, WorkReaderControls as ReaderControls } from "./WorkChrome";
import { WorkDestination as Destination, WorkDrawer as Drawer } from "./WorkComposer";
import { transcriptPresentation } from "./WorkTranscript";
import "./work.css";

const ui = {
  Sidebar,
  InFolder,
  Header,
  Intro,
  Destination,
  ReaderControls,
  PaperLinks,
  PaperFailure,
  Panel,
  Drawer,
  Summary,
  Postscript,
};
export interface Handoff {
  readonly selection?: string;
  readonly document?: string;
  readonly anchor?: string;
  readonly returnTo?: import("@t3tools/contracts").ScopedThreadRef;
}

export type Work = ReturnType<typeof useWorkNavigation> & {
  readonly ui: typeof ui;
  readonly placeholder: string;
  readonly timeline: ReturnType<typeof transcriptPresentation>;
  readonly openReport: (report: Report | null) => void;
  readonly canWriteNotes: boolean;
  readonly openNote: (input: Note | null) => void;
  readonly handoff: Handoff | null;
  readonly setHandoff: (input: Handoff | null) => void;
  readonly reviewState: ReturnType<typeof useWorkActivity>;
};

export default function WorkMode({ publish }: { publish: (work: Work) => void }) {
  const navigation = useWorkNavigation();
  const reviewState = useWorkActivity(navigation);
  const [report, openReport] = useState<Report | null>(null);
  const [draft, setDraft] = useState<{ key: string; input: Handoff | Note } | null>(null);
  const key = JSON.stringify([navigation.activeRef, navigation.home, navigation.fileRoot]);
  if (draft && draft.key !== key) setDraft(null);
  // An editor or another agent can change a source while the window stays focused.
  // Capture the visible handoff selection first, then check it against the host.
  const { refresh } = reviewState;
  const reviewing = typeof report === "string" || !!draft;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an explicit review opens a new read of external files even without a window focus event.
  useEffect(() => {
    if (reviewing) refresh();
  }, [refresh, reviewing]);
  const timeline = transcriptPresentation({
    scope: navigation.coordinator ? (navigation.scopeName ?? null) : null,
    title: navigation.thread?.title,
    activity: navigation.activity,
  });
  const gt = useGT();
  const placeholder =
    navigation.view === "delegate"
      ? gt`Describe the result you want…`
      : navigation.coordinator
        ? gt`Ask about this folder…`
        : navigation.view === "review"
          ? gt`Ask about this file…`
          : gt`Reply to this task…`;
  const input = draft?.key === key ? draft.input : null;
  const note = input && "kind" in input ? input : null;
  const work = {
    ...navigation,
    timeline,
    placeholder,
    ui,
    reviewState,
    openReport,
    canWriteNotes: useEnvironmentScope(
      navigation.home?.environmentId ?? null,
      AuthFilesystemWriteScope,
    ),
    openNote: (input: Note | null) => setDraft(input ? { key, input } : null),
    handoff: input && !("kind" in input) ? input : null,
    setHandoff: (input: Handoff | null) => setDraft(input ? { key, input } : null),
  };
  useWorkCommands(work, !!report || !!note);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish the lazy navigation to the persistent chat tree before paint without reparenting its editor.
  useLayoutEffect(() => publish(work), [work, publish]);
  if (note) return <WorkNote work={work} note={note} />;
  if (report && typeof report === "object") return <AllProjectsReport work={work} {...report} />;
  return report && navigation.home ? <WorkReport work={work} initial={report} /> : null;
}
