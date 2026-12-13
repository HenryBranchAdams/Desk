import { useEnvironmentIdentities, usePrimaryEnvironmentId } from "~/state/environments";
import { isElectron } from "~/env";
import { useGT } from "gt-react";

export function useWorkEnvironments() {
  const gt = useGT();
  const identities = useEnvironmentIdentities();
  const primary = usePrimaryEnvironmentId();
  return identities.map(({ environmentId, label }) => {
    const others = identities.filter(
      (other) => other.environmentId !== environmentId && other.label === label,
    );
    if (!others.length) return { environmentId, label };
    if (isElectron && environmentId === primary) return { environmentId, label: gt`This device` };
    return {
      environmentId,
      label:
        isElectron && others.every((other) => other.environmentId === primary)
          ? label
          : label + " · " + environmentId.slice(0, 8),
    };
  });
}
