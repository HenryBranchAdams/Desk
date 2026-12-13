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
import type { EnvironmentProject } from "@t3tools/client-runtime/state/models";
import { FolderPlusIcon, ChevronDownIcon, FolderIcon } from "lucide-react";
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
import {
  Combobox,
  ComboboxPopup,
  ComboboxTrigger,
  ComboboxSearchInput,
  ComboboxEmpty,
  ComboboxList,
  ComboboxItem,
} from "../ui/combobox";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { useSidebarMobile } from "../ui/sidebar";
import { folderKey, projectFolder } from "./workRollup";
import { toastManager } from "../ui/toast";
import type { Work } from "./WorkContext";

export function WorkMark() {
  return (
    <>
      <path d="M1 6.8 6.5 4 11 18.2 5.6 21Z" opacity=".48" />
      <path d="M9 5.6 15 3l-.2 16L9 21Z" opacity=".76" />
      <path d="M17.8 5 23 3l-4.7 16-5.4 2Z" />
    </>
  );
}

function Welcome({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex w-full max-w-md flex-col items-center px-3 py-8">
      <svg aria-hidden="true" viewBox="0 0 152 112" className="mb-5 w-32 text-(--work-ink)">
        <g transform="rotate(-5 76 56)" fill="currentColor">
          <path opacity=".32" d="M18 26a6 6 0 0 1 6-6h30c7 0 8 9 16 9h54a6 6 0 0 1 6 6v56H18Z" />
          <g transform="rotate(12 74 60)">
            <rect
              x="36"
              y="16"
              width="86"
              height="70"
              rx="4"
              fill="var(--card)"
              stroke="var(--input)"
            />
            <path
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2.5"
              strokeOpacity=".4"
              d="M46 29h32m-32 8h63m-63 8h53"
            />
          </g>
          <path d="M25 50a6 6 0 0 1 6-6h100c4 0 6 3 5 7l-5 39a7 7 0 0 1-7 6H24c-4 0-7-3-6-7Z" />
          <g transform="translate(65 57) scale(1.05)" fill="var(--background)">
            <WorkMark />
          </g>
        </g>
      </svg>
      <h1 className="text-center font-(family-name:--work-display) text-4xl leading-tight font-medium tracking-(--work-tight)">
        <T>Start with a folder</T>
      </h1>
      <p className="mt-2 mb-6 max-w-sm text-center text-(length:--work-text) leading-6 text-pretty text-muted-foreground">
        <T>
          Browse your files, ask for a briefing or assign a task. Your files stay where they are.
        </T>
      </p>
      {children}
    </div>
  );
}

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
      openCommandPalette({ open: "open-folder" });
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
    if (/\s[/\\]*$/.test(path)) {
      throw new Error(
        gt`This folder's name ends in whitespace, which project paths cannot keep. Rename the folder, then choose it again.`,
      );
    }
    const existing = findProjectByPath(
      readProjects().filter((p) => p.environmentId === environmentId),
      path,
    );
    if (existing) {
      if (existing.archivedAt != null || existing.isScratch)
        return openCommandPalette({ open: "open-folder" });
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
      <Welcome>
        <Button size="lg" onClick={begin} disabled={pending} aria-busy={pending}>
          <FolderPlusIcon />
          <T>Open folder</T>
        </Button>
      </Welcome>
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

export function DestinationPicker({
  work,
  items,
  selected,
  onChange,
}: {
  work: Work;
  items: EnvironmentProject[];
  selected: EnvironmentProject | null;
  onChange: (item: EnvironmentProject) => void;
}) {
  const gt = useGT();
  return (
    <Combobox<EnvironmentProject>
      items={items}
      value={selected}
      autoHighlight
      itemToStringLabel={(item) => item.title + " " + item.workspaceRoot}
      onValueChange={(item) => {
        if (item) onChange(item);
      }}
    >
      <ComboboxTrigger
        aria-label={gt`Destination folder`}
        render={<Button size="sm" variant="outline" className="max-w-full" />}
      >
        <FolderIcon />
        <span className="truncate">
          {selected ? work.projectLabel(selected) : <T>Choose a folder</T>}
        </span>
        <ChevronDownIcon />
      </ComboboxTrigger>
      <ComboboxPopup
        align="start"
        data-work-picker=""
        className="w-80 max-w-[var(--available-width)]"
      >
        <ComboboxSearchInput
          aria-label={gt`Search projects`}
          placeholder={gt`Search projects...`}
        />
        <ComboboxEmpty>
          <T>No matching projects.</T>
        </ComboboxEmpty>
        <ComboboxList scrollAreaClassName="max-h-64">
          {(item: EnvironmentProject) => (
            <ComboboxItem
              key={item.id}
              value={item}
              aria-description={item.workspaceRoot}
              onPointerDownCapture={(event) => {
                // Canceling pointerdown suppresses the option's click in touch WebKit.
                if (event.pointerType === "touch") event.preventBaseUIHandler();
              }}
            >
              <span className="min-w-0">
                <span className="block font-medium wrap-anywhere">{work.projectLabel(item)}</span>
                <span className="block text-xs wrap-anywhere text-muted-foreground">
                  {item.workspaceRoot}
                </span>
              </span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxPopup>
    </Combobox>
  );
}
