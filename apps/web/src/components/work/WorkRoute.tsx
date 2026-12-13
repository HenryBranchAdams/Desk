import { lazy, Suspense, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { Spinner } from "../ui/spinner";
import { WorkPublisher, useWork } from "./WorkContext";

// Loading from _chat keeps the shared editor and panel modules in their native entry.
const WorkMode = lazy(() => import("./WorkMode"));

export function WorkRoute({ children }: { children: ReactNode }) {
  const publish = useContext(WorkPublisher);
  const work = useWork();
  // Wait only on a cold Work launch. Once mounted, the editor stays in the same slot.
  const [waiting, setWaiting] = useState(!!publish);
  if (waiting && (!publish || work)) setWaiting(false);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- detach the sidebar from this route when navigating away.
  useLayoutEffect(() => () => publish?.(null), [publish]);
  return (
    <>
      {publish ? (
        <Suspense fallback={null}>
          <WorkMode publish={publish} />
        </Suspense>
      ) : null}
      {waiting ? (
        <div className="grid size-full place-items-center">
          <Spinner size="lg" tone="muted" />
        </div>
      ) : (
        children
      )}
    </>
  );
}
