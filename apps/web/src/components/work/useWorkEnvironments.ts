import { useAtomValue } from "@effect/atom-react";
import { useGT } from "gt-react";
import { isElectron } from "~/env";
import { useEnvironmentIdentities } from "~/state/environments";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";

export function useWorkEnvironments() {
  const gt = useGT();
  const local = useAtomValue(localEnvironmentIdAtom);
  const here = gt`This device`;
  const hosts = useEnvironmentIdentities().map(({ environmentId, label }) => ({
    environmentId,
    label: isElectron && environmentId === local ? here : label,
  }));
  return hosts.map((host) => {
    const { label, environmentId } = host;
    if (isElectron && environmentId === local) return host;
    const same = hosts.filter((other) => other !== host && other.label === label);
    // A remote can have the same name as another machine, including “This device”.
    if (!same.length && label !== here) return host;
    const length = same.some(
      (other) => other.environmentId.slice(0, 8) === environmentId.slice(0, 8),
    )
      ? undefined
      : 8;
    return { environmentId, label: label + " · " + environmentId.slice(0, length) };
  });
}
