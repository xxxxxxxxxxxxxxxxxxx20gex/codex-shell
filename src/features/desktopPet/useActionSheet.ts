import { useEffect, useState } from "react";
import { decodeGifs } from "./gifSprite";
import { gifBlob } from "./PetImage";
import { actorOf, pageFor, pages } from "./dogAtlas";

type Page = NonNullable<ReturnType<typeof pageFor>>;
type Sheet = Awaited<ReturnType<typeof decodeGifs>>;

async function load(page: Page, signal: AbortSignal) {
  const files: Blob[] = [];
  for (const { tag } of page) {
    signal.throwIfAborted();
    files.push(await gifBlob(tag));
  }
  return decodeGifs(files, signal, page.map(item => item.label));
}

// Keep the common entrances plus two recent pages. Late loads must not
// replace the pose requested by a newer gesture or task.
export function useActionSheet(row: number) {
  const page = pageFor(row);
  const crossing = actorOf(row) !== "小白";
  const [loaded, setLoaded] = useState<ReadonlyMap<Page, Sheet>>();
  const [failure, setFailure] = useState<Page>();
  const meeting = loaded?.get(pages.meeting);
  const sheet = page && loaded?.get(page);
  useEffect(() => {
    setFailure(undefined);
    if (!page || sheet) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function fetchPage(target: Page) {
      const bridge = crossing && !meeting ? await load(pages.meeting, signal) : meeting;
      const result = target === pages.meeting && bridge ? bridge : await load(target, signal);
      if (signal.aborted) return;
      setLoaded(previous => {
        const next = new Map(previous);
        next.delete(pages.meeting);
        next.set(target, result);
        if (next.size > 2) next.delete(next.keys().next().value!);
        if (bridge) next.set(pages.meeting, bridge);
        return next;
      });
    }
    void fetchPage(page).catch(() => { if (!signal.aborted) setFailure(page); });
    return () => controller.abort();
  }, [page, sheet, crossing, meeting]);
  const index = page?.findIndex(item => item.row === row) ?? -1;
  return { sheet, index, pose: page?.[index], meeting, failed: !!page && failure === page };
}
