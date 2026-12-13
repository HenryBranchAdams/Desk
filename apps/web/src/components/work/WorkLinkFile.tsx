import type { EnvironmentId } from "@t3tools/contracts";
import { fileBasename, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { T, useGT, useMessages } from "gt-react";
import { LinkIcon } from "lucide-react";
import { useState } from "react";
import { useProjectPathSearch } from "~/state/queries";
import { Button } from "../ui/button";
import {
  Combobox,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxPopup,
  ComboboxSearchInput,
  ComboboxTrigger,
} from "../ui/combobox";
import { fileBreadcrumbParent } from "../files/filePath";
import { FileGlyph } from "./WorkFiles";
import { workpaperPath } from "./workRollup";

/** Use the host's ordinary file search only on demand. A stale result can't travel
 * to a different host, folder or query during the native debounce. */
export function WorkLinkFile({
  host,
  root,
  onPick,
}: {
  host: EnvironmentId;
  root: string;
  onPick: (absolute: string) => void;
}) {
  const gt = useGT();
  const [query, setQuery] = useState<string | null>(null);
  const search = useProjectPathSearch(
    { environmentId: host, cwd: root, query, kind: "file" },
    32,
    { allowEmptyQuery: true },
    useMessages(),
  );
  const files =
    !search.isPending && !search.error && query !== null
      ? search.entries.flatMap((item) => {
          const path = item.kind === "file" && workpaperPath(item.path, root);
          return path && path.length + root.length < 4096 ? [path] : [];
        })
      : [];
  const literal = files.filter((item) =>
    item.toLowerCase().includes(query?.trim().toLowerCase() ?? ""),
  );
  return (
    <Combobox<string>
      items={literal.length ? literal : files}
      value={null}
      filter={null}
      autoHighlight
      open={query !== null}
      inputValue={query ?? ""}
      onInputValueChange={(value) => setQuery((current) => (current === null ? null : value))}
      onOpenChange={(open) => setQuery(open ? "" : null)}
      onValueChange={(path) => {
        if (path && files.includes(path)) {
          onPick(resolveWorkspaceFilePath(path, root));
          setQuery(null);
        }
      }}
    >
      <ComboboxTrigger
        aria-label={gt`Link a file`}
        aria-description={root}
        render={<Button type="button" size="sm" variant="ghost" />}
      >
        <LinkIcon />
        <T>Link a file</T>
      </ComboboxTrigger>
      <ComboboxPopup
        align="start"
        data-work-picker=""
        className="w-96 max-w-[var(--available-width)]"
      >
        <ComboboxSearchInput aria-label={gt`Search files…`} placeholder={gt`Search files…`} />
        <div className="px-2.5 py-1.5 text-xs text-muted-foreground truncate" dir="auto">
          {fileBasename(root) || root}
        </div>
        <ComboboxEmpty>
          {search.isPending ? (
            <T>Searching workspace files…</T>
          ) : (
            (search.error ?? <T>No matching files.</T>)
          )}
        </ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-60">
          {(path: string) => (
            <ComboboxItem key={path} value={path} aria-description={path}>
              <FileGlyph path={path} />
              <bdi className="min-w-0 text-sm wrap-anywhere">
                {fileBasename(path)}
                <span className="block text-xs text-muted-foreground">
                  {fileBreadcrumbParent(path)}
                </span>
              </bdi>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
