import { fileBasename, isHostPath } from "@t3tools/shared/path";

/** Keep the exact path selectable as one string. Only emphasize a clear final segment. */
export function WorkPath({ path }: { path: string }) {
  if (!isHostPath(path) || /[\r\n]/.test(path)) return path;
  const name = fileBasename(path);
  if (!name || name === path || !path.endsWith(name)) return path;
  return (
    <>
      <span className="text-muted-foreground">{path.slice(0, -name.length)}</span>
      <wbr />
      <strong className="inline-block max-w-full font-semibold wrap-anywhere text-foreground">
        {name}
      </strong>
    </>
  );
}
