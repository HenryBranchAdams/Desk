import { useState } from "react";
import { useStableCallback } from "~/hooks/useStableCallback";
import { projectEnvironment } from "~/state/projects";
import { filesystemEnvironment, useFilesystemReadAccess } from "~/state/filesystem";
import { useAtomQueryRunner } from "~/state/use-atom-query-runner";
import { getProjectFileContents } from "../files/projectFilesQueryState";
import { localSource, sameFile } from "./handoffDraft";
import type { Work } from "./WorkContext";

const query = { refresh: true, reportFailure: false };

// A selected passage predates the metadata read in the dialog. Compare the
// reader's actual text, even if a change preserved size and modification time.
// Binary readers have no cached text. Use an observed version when available.
export function usePreviewCheck(work: Work, document?: string) {
  const host = work.home?.environmentId;
  const root = work.fileRoot;
  const { canReadFiles } = useFilesystemReadAccess(host ?? null);
  const read = useAtomQueryRunner(projectEnvironment.readFile, query);
  const stat = useAtomQueryRunner(filesystemEnvironment.getMetadata, query);
  const [seen] = useState(() => {
    const path = document && localSource(document, root);
    if (!host || !root || !document || !path || !canReadFiles) return;
    const contents = getProjectFileContents(host, root, document);
    const modified = work.reviewState.files.find((file) =>
      sameFile(file.absolute, path),
    )?.modifiedAt;
    return { host, root, path, contents, modified };
  });
  return useStableCallback(async (signal?: AbortSignal) => {
    if (!document) return true;
    if (
      !seen ||
      !host ||
      !root ||
      seen.host !== host ||
      seen.root !== root ||
      !canReadFiles ||
      !work.live
    )
      return false;
    const options = signal ? { signal } : undefined;
    if (seen.contents !== undefined) {
      const result = await read(
        { environmentId: host, input: { cwd: root, relativePath: document } },
        options,
      );
      return (
        result._tag === "Success" &&
        !result.value.readOnly &&
        !result.value.truncated &&
        seen.contents === result.value.contents
      );
    }
    if (seen.modified === undefined) return true;
    const result = await stat(
      { environmentId: host, input: { paths: [seen.path], statOnly: true } },
      options,
    );
    return result._tag === "Success" && result.value.entries[0]?.mtimeMs === seen.modified;
  });
}
