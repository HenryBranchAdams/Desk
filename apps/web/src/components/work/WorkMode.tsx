import { useGT } from "gt-react";
import { WorkReport, type Report } from "./WorkReport";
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
  Panel,
  Drawer,
  Summary,
  Postscript,
};
export interface Handoff {
  readonly selection?: string;
  readonly document?: string;
  readonly returnTo?: import("@t3tools/contracts").ScopedThreadRef;
}

export type Work = ReturnType<typeof useWorkNavigation> & {
  readonly ui: typeof ui;
  readonly placeholder: string;
  readonly timeline: ReturnType<typeof transcriptPresentation>;
  readonly openReport: (report: Report | null) => void;
  readonly handoff: Handoff | null;
  readonly setHandoff: (input: Handoff | null) => void;
  readonly reviewState: ReturnType<typeof useWorkActivity>;
};

export default function WorkMode({ publish }: { publish: (work: Work) => void }) {
  const navigation = useWorkNavigation();
  const reviewState = useWorkActivity(navigation);
  const [report, openReport] = useState<Report | null>(null);
  const [draft, setDraft] = useState<{ key: string; input: Handoff } | null>(null);
  const key = JSON.stringify([navigation.activeRef, navigation.home, navigation.fileRoot]);
  if (draft && draft.key !== key) setDraft(null);
  // An editor or another agent can change a source while the window stays focused.
  // Capture the visible handoff selection first, then check it against the host.
  const { refresh } = reviewState;
  const reviewing = !!report || !!draft;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- an explicit review opens a new read of external files even without a window focus event.
  useEffect(() => {
    if (reviewing) refresh();
  }, [refresh, reviewing]);
  const timeline = transcriptPresentation({
    scope: navigation.coordinator ? (navigation.scopeName ?? null) : null,
    title: navigation.thread?.title,
    activity: navigation.activity,
    latest: navigation.thread?.latestRun?.runId,
    foldCurrent: !!navigation.pending || navigation.thread?.latestRun?.status === "completed",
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
  const work = {
    ...navigation,
    timeline,
    placeholder,
    ui,
    reviewState,
    openReport,
    handoff: draft?.key === key ? draft.input : null,
    setHandoff: (input: Handoff | null) => setDraft(input ? { key, input } : null),
  };
  useWorkCommands(work, !!report);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish the lazy navigation to the persistent chat tree before paint without reparenting its editor.
  useLayoutEffect(() => publish(work), [work, publish]);
  return report && navigation.home ? <WorkReport work={work} view={report} /> : null;
}
