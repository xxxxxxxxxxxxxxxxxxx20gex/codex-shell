import { useEffect, useState } from "react";
import { decodeGifs } from "./gifSprite";
import { gifBlob } from "./PetImage";
import { pageFor } from "./whiteActions";

type Page = NonNullable<ReturnType<typeof pageFor>>;
type Sheet = Awaited<ReturnType<typeof decodeGifs>>;

async function load(page: Page, signal: AbortSignal) {
  const files: Blob[] = [];
  for (const { tag } of page) {
    signal.throwIfAborted();
    files.push(await gifBlob(`小白/${tag}`));
  }
  return decodeGifs(files, signal, page.map(item => item.label));
}

// Two fixed, immutable pages per visible player at most. Do not let an old
// load switch the pose after the task or gesture has already changed.
export function useActionSheet(row: number) {
  const page = pageFor(row);
  const [loaded, setLoaded] = useState<ReadonlyMap<Page, Sheet>>();
  const [failure, setFailure] = useState<Page>();
  const sheet = page && loaded?.get(page);
  useEffect(() => {
    setFailure(undefined);
    if (!page || sheet) return;
    const controller = new AbortController();
    void load(page, controller.signal).then(result => {
      if (!controller.signal.aborted) setLoaded(previous => new Map(previous).set(page, result));
    }, () => {
      if (!controller.signal.aborted) setFailure(page);
    });
    return () => controller.abort();
  }, [page, sheet]);
  const index = page?.findIndex(item => item.row === row) ?? -1;
  return { sheet, index, pose: page?.[index], failed: !!page && failure === page };
}
