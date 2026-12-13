import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { canCreateProjectInEnvironment } from "@t3tools/client-runtime/operations/projects";
import {
  findProjectByPath,
  inferProjectTitleFromPath,
} from "@t3tools/client-runtime/state/projects";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts";
import { useRouter } from "@tanstack/react-router";
import { T, useGT, useMessages } from "gt-react";
import { FolderPlusIcon } from "lucide-react";
import { useState } from "react";
import { openCommandPalette } from "~/commandPaletteBus";
import { readPrimaryEnvironmentTarget } from "~/environments/primary/target";
import { isElectron } from "~/env";
import { isWindowsPlatform, newProjectId } from "~/lib/utils";
import { readLocalApi } from "~/localApi";
import { readProjects, waitForProject } from "~/state/entities";
import {
  readEnvironment,
  useEnvironmentIdentities,
  usePrimaryEnvironmentId,
} from "~/state/environments";
import { projectEnvironment } from "~/state/projects";
import { readEnvironmentScope, useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { folderKey, projectFolder } from "./workRollup";
import { toastManager } from "../ui/toast";
import type { Work } from "./WorkContext";

/** Registration is explicit. Browsing or referring to a path never creates a project. */
export function WorkInFolder({
  work,
  from = "here",
}: {
  work: Work;
  from?: "here" | "sidebar" | "empty";
}) {
  const { home } = work;
  const primary = usePrimaryEnvironmentId();
  const identities = useEnvironmentIdentities();
  const { setOpenMobile } = useSidebarMobile();
  const gt = useGT();
  const m = useMessages();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const create = useAtomCommand(projectEnvironment.create, { reportFailure: false });
  const allowed = useEnvironmentScope(home?.environmentId ?? null, AuthOrchestrationOperateScope);
  // Leave host selection, WSL routing and archived projects to the native add-project flow.
  const choose = async () => {
    setOpenMobile(false);
    const env = primary && readEnvironment(primary);
    const api = readLocalApi();
    const desktop = isElectron ? readPrimaryEnvironmentTarget() : null;
    if (
      desktop?.source !== "desktop-managed" ||
      !api ||
      !primary ||
      !env ||
      identities.length !== 1 ||
      env.entry.target._tag !== "PrimaryConnectionTarget" ||
      env.entry.target.httpBaseUrl !== desktop.target.httpBaseUrl ||
      isWindowsPlatform(navigator.platform) ||
      !canCreateProjectInEnvironment(env.connection.phase) ||
      !readEnvironmentScope(primary, AuthOrchestrationOperateScope)
    ) {
      openCommandPalette({ open: "add-project" });
      return null;
    }
    const path = await api.dialogs.pickFolder();
    return path ? { environmentId: primary, path } : null;
  };
  const register = async () => {
    const origin = router.latestLocation;
    const folder = from === "here" ? home : await choose();
    if (!folder || router.latestLocation !== origin) return;
    const { environmentId, path } = folder;
    const existing = findProjectByPath(
      readProjects().filter((p) => p.environmentId === environmentId),
      path,
    );
    if (existing) {
      if (existing.archivedAt != null || existing.isScratch)
        return openCommandPalette({ open: "add-project" });
      work.toggle(folderKey(folder), true);
      await work.coordinate(projectFolder(existing));
      return;
    }
    const projectId = newProjectId();
    const result = await create({
      environmentId,
      input: {
        projectId,
        title: inferProjectTitleFromPath(path),
        workspaceRoot: path,
        createWorkspaceRootIfMissing: false,
        defaultModelSelection: null,
      },
    });
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) return;
      throw squashAtomCommandFailure(result);
    }
    await waitForProject(scopeProjectRef(environmentId, projectId));
    if (router.latestLocation === origin) {
      work.toggle(folderKey(folder), true);
      await work.coordinate(folder);
    }
  };
  const begin = () => {
    setPending(true);
    void register()
      .catch((error: unknown) => {
        toastManager.add({
          type: "error",
          title: gt`Cannot add project`,
          description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
        });
      })
      .finally(() => setPending(false));
  };
  if (from === "empty")
    return (
      <Button size="sm" onClick={begin} disabled={pending}>
        <FolderPlusIcon />
        <T>Open folder</T>
      </Button>
    );
  if (from === "sidebar") {
    const label = gt`Open folder`;
    return (
      <SharedTooltipTrigger
        label={label}
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            onClick={begin}
            disabled={pending}
            aria-label={label}
          />
        }
      >
        <FolderPlusIcon />
      </SharedTooltipTrigger>
    );
  }
  if (!home) return null;
  return (
    <Menu>
      <MenuTrigger
        render={<Button variant="outline" size="sm" disabled={!allowed || !work.live || pending} />}
      >
        <FolderPlusIcon />
        <T>Work in this folder</T>
      </MenuTrigger>
      <MenuPopup className="w-72" align="start">
        <p className="px-3 py-2 text-sm break-all">{home.path}</p>
        <p className="px-3 pb-3 text-xs text-muted-foreground">
          <T>
            Add this folder as a project to start independent tasks here. Your current draft stays
            with its original project.
          </T>
        </p>
        <MenuItem onClick={begin}>
          <FolderPlusIcon />
          <T>Add existing folder</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
