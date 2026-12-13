import {
  AuthProvidersManageScope,
  type ServerProvider,
  type RuntimeMode,
} from "@t3tools/contracts";
import {
  runtimeModeConfig,
  resolveCompatibleRuntimeMode,
  runtimeModeDenial,
} from "../chat/runtimeModeConfig";
import { useNavigate } from "@tanstack/react-router";
import { useManagedPolicy } from "~/state/managedPolicy";
import { useEnvironmentScope } from "~/state/session";
import { fileBasename, fileDisplayName, workspaceRelativeFilePath } from "@t3tools/shared/path";
import { T, useGT, useMessages } from "gt-react";
import { ArrowUpRightIcon, ChevronDownIcon, CircleSlashIcon, FolderIcon } from "lucide-react";
import { cn } from "~/lib/utils";
import { WorkPath } from "./WorkPath";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import type { PendingApproval } from "../../session-logic";
import { ComposerSurface } from "../chat/ComposerSurface";
import { EvidenceWarning } from "./WorkReviewControls";
import { useWorkEnvironments } from "./useWorkEnvironments";
import type { Work } from "./WorkContext";

// The editor placeholder vanishes on the first keystroke. Keep the effect of sending
// visible for exactly the requests the native typing guard has revealed.
export function WorkDrawer({
  work,
  children,
  approvals,
}: {
  work: Work;
  children: React.ReactNode;
  approvals: readonly PendingApproval[];
}) {
  const gt = useGT();
  const first = approvals[0];
  const targets = first?.supportsFeedback ? [first] : approvals;
  const count = targets.filter((item) => item.responseCapability === "live").length;
  return (
    <>
      <EvidenceWarning work={work} compact />
      {count ? (
        <div
          role="status"
          className="flex items-start gap-1.5 px-4 pt-3 text-(length:--work-label) font-medium text-warning-foreground work-short:pt-1.5 work-short:text-xs"
        >
          <CircleSlashIcon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          {count === 1
            ? gt`Sending this reply declines the request.`
            : gt`Sending this reply declines ${{ count }} requests.`}
        </div>
      ) : null}
      {children ? (
        <div
          className="px-1 pt-2 pb-1 text-xs work-short:pt-1 work-short:pb-0"
          data-chat-composer-top-drawer="true"
        >
          {children}
        </div>
      ) : null}
    </>
  );
}

export function WorkDestination({
  work,
  mode,
  active,
  selections,
  providers: catalog,
  children,
}: {
  work: Work;
  mode: RuntimeMode;
  active: ServerProvider | null;
  selections: readonly Pick<ServerProvider, "instanceId">[] | null;
  providers: readonly ServerProvider[];
  children: React.ReactNode;
}) {
  const gt = useGT();
  const environments = useWorkEnvironments();
  const navigate = useNavigate();
  const problem =
    active &&
    (active.status === "error" ||
      active.auth.status === "unauthenticated" ||
      active.availability === "unavailable")
      ? active.instanceId
      : work.thread?.latestRun?.status === "failed"
        ? work.thread.providerInstanceId
        : null;
  const canManageProviders = useEnvironmentScope(
    problem ? (work.project?.environmentId ?? null) : null,
    AuthProvidersManageScope,
  );
  const environmentId = work.project?.environmentId;
  const env = environments.find((e) => e.environmentId === environmentId);
  const relative =
    work.view === "home" && work.home
      ? workspaceRelativeFilePath(work.home.path, work.fileRoot)
      : null;
  const subfolder = relative && relative !== "." ? work.home?.path : null;
  const messages = useMessages();
  // The native picker offers the union for a multi-model draft. Name the providers
  // that cannot honor that choice instead of implying it applies to every send.
  const providers = selections?.length
    ? catalog.filter((provider) =>
        selections.some((choice) => choice.instanceId === provider.instanceId),
      )
    : active
      ? [active]
      : [];
  const denied = runtimeModeDenial(
    useManagedPolicy(work.project?.environmentId ?? null),
    mode,
    messages,
  );
  const unsupported = providers.filter(
    (provider) => resolveCompatibleRuntimeMode(mode, provider.supportedRuntimeModes).mode !== mode,
  );
  const notice =
    !work.live ||
    work.readOnly ||
    denied ||
    (providers.length && unsupported.length === providers.length)
      ? null
      : mode === "full-access"
        ? gt`Commands and file edits can run without approval.`
        : mode === "auto-accept-edits"
          ? gt`The agent can save edits without asking.`
          : mode === "auto"
            ? gt`The provider may approve routine actions.`
            : null;
  return (
    <ComposerSurface.ContextStrip className="flex-wrap gap-x-2 gap-y-1 text-xs work-short:pt-0.5">
      {work.readOnly ? (
        <span
          className="shrink-0 font-medium text-warning-foreground"
          aria-description={gt`This connection cannot change threads.`}
        >
          {gt`Read-only`}
        </span>
      ) : (
        <FolderIcon className="ml-1 size-3.5 shrink-0" />
      )}
      <div className="min-w-0 flex-1">
        <Popover>
          <PopoverTrigger
            aria-description={work.fileRoot}
            render={<Button size="compact" variant="ghost-muted" className="-mx-2 max-w-full" />}
          >
            <span className="truncate">
              {environments.length > 1 && env ? env.label + " · " : null}
              {work.project ? work.projectLabel(work.project) : null}
            </span>
            {subfolder ? (
              <span className="max-w-2/3 shrink-0 truncate">
                {relative === fileBasename(subfolder) ? "/ " : "/ … / "}
                {fileDisplayName(subfolder)}
              </span>
            ) : null}
            <ChevronDownIcon aria-hidden className="size-3 shrink-0" />
          </PopoverTrigger>
          <PopoverPopup
            align="start"
            side="top"
            width="sm"
            aria-label={gt`Current folder`}
            className="wrap-anywhere select-text"
          >
            {environments.length > 1 && env ? (
              <p className="mb-1 font-medium">{env.label}</p>
            ) : null}
            {subfolder ? (
              <>
                <p className="text-xs font-medium">{gt`Current folder`}</p>
                <p className="mb-2">
                  <WorkPath path={subfolder} />
                </p>
                <p className="text-xs font-medium">{gt`Project folder`}</p>
              </>
            ) : null}
            {work.fileRoot ? <WorkPath path={work.fileRoot} /> : null}
          </PopoverPopup>
        </Popover>
      </div>

      {work.live && problem && environmentId && canManageProviders ? (
        <Button
          size="xs"
          variant="ghost"
          onClick={() =>
            void navigate({
              to: "/settings/providers",
              search: {
                environmentId,
                instanceId: problem,
              },
            })
          }
        >
          <T>Provider settings</T>
        </Button>
      ) : null}
      {work.thread ? <LinkedTasks work={work} /> : null}
      <span
        className={cn(
          "flex shrink-0 items-center",
          notice &&
            "rounded-md bg-warning/10 text-warning-foreground [&_button]:text-warning-foreground",
        )}
      >
        {children}
      </span>
      {notice ? (
        <p role="status" className="w-full text-right leading-4.5 text-warning-foreground">
          {notice}
        </p>
      ) : null}
      {work.live && !denied && !work.readOnly && unsupported.length ? (
        <p role="status" className="w-full wrap-anywhere text-warning-foreground">
          {unsupported.every((p) => p.supportedRuntimeModes?.includes("approval-required"))
            ? gt`${{ names: unsupported.map((p) => p.displayName ?? p.instanceId).join(", ") }} will use ${{ supervised: messages(runtimeModeConfig["approval-required"].label) }} because ${{ permission: messages(runtimeModeConfig[mode].label) }} is unavailable.`
            : gt`${{ permission: messages(runtimeModeConfig[mode].label) }} is unavailable for ${{ names: unsupported.map((p) => p.displayName ?? p.instanceId).join(", ") }}. Check permissions before sending.`}
        </p>
      ) : null}
    </ComposerSurface.ContextStrip>
  );
}

function LinkedTasks({ work }: { work: Work }) {
  const gt = useGT();
  const assigned = work.view === "home" ? work.assigned : undefined;
  const linked = work.reviewState.linkedTasks.map(({ thread }) => thread);
  const tasks = assigned
    ? [assigned, ...linked.filter((thread) => thread.id !== assigned.id)]
    : linked;
  const first = tasks[0];
  if (!first) return null;
  if (tasks.length === 1) {
    const label = assigned ? gt`Open assignment` : gt`Open linked task`;
    return (
      <Button
        variant="ghost"
        size="xs"
        aria-label={label}
        aria-description={first.title}
        className="pointer-coarse:min-h-9 pointer-coarse:min-w-9"
        title={first.title}
        onClick={() => work.focus(first)}
      >
        <ArrowUpRightIcon />
        <span className="hidden @lg/work:inline">{label}</span>
      </Button>
    );
  }
  return (
    <Menu>
      <MenuTrigger render={<Button size="xs" variant="ghost" aria-label={gt`Linked tasks`} />}>
        <ArrowUpRightIcon />
        <span className="hidden @lg/work:inline">
          <T>Linked tasks</T>
        </span>
        <span className="tabular-nums">{tasks.length}</span>
        <ChevronDownIcon />
      </MenuTrigger>
      <MenuPopup align="end">
        {tasks.map((thread) => (
          <MenuItem key={thread.id} onClick={() => work.focus(thread)}>
            {thread.title}
          </MenuItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}
