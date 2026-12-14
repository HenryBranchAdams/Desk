import {
  composerDraftHasUserContent,
  type DraftSessionState,
  type ComposerThreadDraftState,
} from "~/composerDraftStore";
import { scopedProjectKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import type { EnvironmentId } from "@t3tools/contracts";
import { normalizeProjectPathForComparison, resolveWorkspaceFilePath } from "@t3tools/shared/path";
import { collectComposerInlineTokens } from "@t3tools/shared/composerInlineTokens";
import { serializeComposerFileLink } from "@t3tools/shared/composerTrigger";
import { fileBreadcrumbParent } from "../files/filePath";

export type Folder = { readonly environmentId: EnvironmentId; readonly path: string };
export const folderKey = (folder: Folder) =>
  JSON.stringify([folder.environmentId, normalizeProjectPathForComparison(folder.path)]);

/** This key already identifies both the project and the exact folder or file being read. */
export function workDraftKey(
  project: EnvironmentProject,
  folder: Folder,
  view: string,
  file?: string,
) {
  return JSON.stringify([
    "work",
    view,
    scopedProjectKey(scopeProjectRef(project.environmentId, project.id)),
    folderKey(folder),
    file,
  ]);
}

/** A Work visit pre-fills one native link. A different path or even one more character is an edit. */
export function isWorkReference(key: string, prompt: string, project: EnvironmentProject) {
  if (!prompt.startsWith("[") || !prompt.endsWith(") ")) return false;
  const [token] = collectComposerInlineTokens(prompt);
  if (token?.type !== "mention" || prompt !== `${serializeComposerFileLink(token.value)} `)
    return false;
  const file = key.startsWith('["work","review",') ? token.value : undefined;
  const directory = file ? fileBreadcrumbParent(file) : token.value;
  const folder = {
    environmentId: project.environmentId,
    path: directory
      ? resolveWorkspaceFilePath(directory, project.workspaceRoot)
      : project.workspaceRoot,
  };
  return key === workDraftKey(project, folder, file ? "review" : "home", file);
}

/** The link inserted by navigation alone is not a request to start an agent. */
export function onlyWorkReference(
  key: string,
  composer: ComposerThreadDraftState,
  project: EnvironmentProject,
) {
  return (
    isWorkReference(key, composer.prompt, project) &&
    !composerDraftHasUserContent({ ...composer, prompt: "" })
  );
}

export function hasDraftContent(
  session: DraftSessionState | undefined,
  composer: ComposerThreadDraftState | undefined,
  projects?: ReadonlyMap<string, EnvironmentProject>,
) {
  if (!composer || !composerDraftHasUserContent(composer)) return false;
  if (!session?.logicalProjectKey.startsWith('["work",')) return true;
  const project = projects?.get(`${session.environmentId}:${session.projectId}`);
  return !project || !onlyWorkReference(session.logicalProjectKey, composer, project);
}
