import type { ReactNode } from "react";
import type { EnvironmentId } from "@t3tools/contracts";
import { fileDisplayName, isHostPath } from "@t3tools/shared/path";
import { ContextChipLabel } from "../ContextChip";
import { fileBreadcrumbParent } from "../files/filePath";
import { WorkspaceEntryIcon } from "./WorkspaceEntryIcon";

export function FileTagChipContent(props: {
  icon?: ReactNode;
  path: string;
  label: string;
  theme: "light" | "dark";
  environmentId?: EnvironmentId | null | undefined;
  cwd?: string | undefined;
}) {
  const folder = isHostPath(props.path) ? null : fileBreadcrumbParent(props.path);
  return (
    <>
      {props.icon ?? (
        <WorkspaceEntryIcon
          path={props.path}
          environmentId={props.environmentId}
          cwd={props.cwd}
          theme={props.theme}
        />
      )}
      <ContextChipLabel data-file-folder={folder ? fileDisplayName(folder) : undefined}>
        {props.label}
      </ContextChipLabel>
    </>
  );
}
