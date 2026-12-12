import { useCallback, useEffect, useRef } from "react";
import type { DisposeWorkspaceWatch, WatchWorkspacePath } from "../runtime/useWorkspaceFiles";

interface Options {
  directories: ReadonlySet<string>;
  watchPath: WatchWorkspacePath;
  onChanged: (directory: string, changedPaths: string[]) => void;
  onError: (error: unknown) => void;
}

const CHANGE_DEBOUNCE_MS = 180;

export function useWorkspaceDirectoryWatches({ directories, watchPath, onChanged, onError }: Options) {
  const watches = useRef(new Map<string, () => void>());
  const subscribe = useCallback((directory: string) => {
    let cancelled = false;
    let release: DisposeWorkspaceWatch | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const paths = new Set<string>();

    void watchPath(directory, (changedPaths) => {
      if (cancelled) return;
      changedPaths.forEach((path) => paths.add(path));
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!cancelled) onChanged(directory, [...paths]);
        paths.clear();
      }, CHANGE_DEBOUNCE_MS);
    }).then(dispose => {
      if (cancelled) return dispose();
      release = dispose;
    }).catch(error => { if (!cancelled) onError(error); });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      void release?.();
    };
  }, [onChanged, onError, watchPath]);

  useEffect(() => {
    const active = watches.current;
    return () => {
      active.forEach(stop => stop());
      active.clear();
    };
  }, [subscribe]);

  useEffect(() => {
    const active = watches.current;
    for (const [path, stop] of active) {
      if (directories.has(path)) continue;
      stop();
      active.delete(path);
    }
    for (const path of directories) {
      if (!active.has(path)) active.set(path, subscribe(path));
    }
  }, [directories, subscribe]);
}
