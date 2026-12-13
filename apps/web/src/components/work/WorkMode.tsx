import { WorkReport, type Report } from "./WorkReport";
import { useLayoutEffect, useState } from "react";
import { useWorkActivity } from "./useWorkActivity";
import { useWorkNavigation } from "./useWorkNavigation";
import { WorkInFolder as InFolder } from "./WorkInFolder";
import { WorkSidebar as Sidebar } from "./WorkSidebar";
import {
  WorkPanel as Panel,
  WorkPostscript as Postscript,
  WorkSummary as Summary,
} from "./WorkBoard";
import {
  WorkHeader as Header,
  WorkIntro as Intro,
  WorkDestination as Destination,
  WorkReaderControls as ReaderControls,
  WorkReplyNotice as ReplyNotice,
} from "./WorkChrome";
import "./work.css";

const ui = {
  Sidebar,
  InFolder,
  Header,
  Intro,
  Destination,
  ReaderControls,
  Panel,
  ReplyNotice,
  Summary,
  Postscript,
};
export type Work = ReturnType<typeof useWorkNavigation> & {
  readonly ui: typeof ui;
  readonly openReport: (report: Report | null) => void;
  readonly reviewState: ReturnType<typeof useWorkActivity>;
};

export default function WorkMode({ publish }: { publish: (work: Work) => void }) {
  const navigation = useWorkNavigation();
  const reviewState = useWorkActivity(navigation);
  const [report, openReport] = useState<Report | null>(null);
  const work = { ...navigation, ui, reviewState, openReport };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish the lazy navigation to the persistent chat tree before paint without reparenting its editor.
  useLayoutEffect(() => publish(work), [work, publish]);
  return report && navigation.home ? <WorkReport work={work} view={report} /> : null;
}
