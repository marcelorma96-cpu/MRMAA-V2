"use client";
import {boundedRead,initialRead,isTransientReadError,waitForVisibleConnection} from "./initial-read";
import { useEffect, useRef, useState } from "react";

import {useRefreshTask} from "@/components/pull-refresh";
import {useModulePending} from "@/components/presentation-loading";

type Reader<T> = {
  read: (signal: AbortSignal) => Promise<T>;
  onData: (value: T) => void;
  onError: (error: unknown) => void;
  onLoading: (loading: boolean) => void;
};

/** Team updates queue one follow-up instead of repeatedly aborting a slow read. */
export function createReadQueue<T>({ read, onData, onError, onLoading }: Reader<T>) {
  const controller = new AbortController();
  let stopped = false, running = false, pending = false;
  const waiters=new Set<()=>void>();
  const settled=()=>{for(const done of waiters)done();waiters.clear()};
  async function run() {
    if (stopped) return;
    if (running) { pending = true; return; }
    running = true; onLoading(true);
    do {
      pending = false;
      try {
        // Refresh requests may be queued by focus/realtime while disconnected.
        // Keep their last result and wait instead of running doomed network reads.
        if(typeof window!=='undefined'&&(window.navigator.onLine===false||document.visibilityState==='hidden'))
          await waitForVisibleConnection(controller.signal);
        if(stopped)break;
        const value = await read(controller.signal);
        if (!stopped) onData(value);
      } catch (error) { if (!stopped) onError(error); }
    } while (pending && !stopped);
    running = false;
    if (!stopped) onLoading(false);
    settled();
  }
  return {
    refresh() { void run(); },
    refreshAndWait(){if(stopped)return Promise.resolve();return new Promise<void>(resolve=>{waiters.add(resolve);void run()})},
    stop() { stopped = true; pending = false; controller.abort(); settled(); },
  };
}

/** Changing filters cancels the previous read; invalidations keep the first response useful. */
export function useListQuery<T>(options: Reader<T> & { queryKey: string | undefined; version: string; blockInitialReveal?: boolean }) {
  const [initialPending,setInitialPending]=useState(!!options.queryKey);
  useModulePending(initialPending && options.blockInitialReveal !== false);
  const latest = useRef(options); latest.current = options;
  const queue = useRef<ReturnType<typeof createReadQueue<T>> | null>(null);
  const previousVersion = useRef(options.version);
  useRefreshTask(()=>queue.current?.refreshAndWait());
  useEffect(() => {
    previousVersion.current = latest.current.version;
    if (!options.queryKey) {setInitialPending(false);return;}
    let settled=false,hasData=false;
    setInitialPending(true);
    const reader = createReadQueue({
      read:signal=>(!settled&&latest.current.blockInitialReveal!==false?initialRead:boundedRead)(latest.current.read,signal),
      onData:value=>{hasData=true;settled=true;setInitialPending(false);latest.current.onData(value)},
      onError:error=>{settled=true;setInitialPending(false);
        // An in-flight request can fail just as the browser reports offline.
        // Preserve the snapshot for this exact query, including its counters.
        if(hasData&&typeof window!=='undefined'&&window.navigator.onLine===false&&isTransientReadError(error))return;
        latest.current.onError(error)},
      onLoading:value=>{latest.current.onLoading(value);setInitialPending(!settled&&value)},
    });
    queue.current = reader;
    reader.refresh();
    const online=()=>reader.refresh();
    if(typeof window!=='undefined')window.addEventListener('online',online);
    return () => { if(typeof window!=='undefined')window.removeEventListener('online',online);reader.stop(); if (queue.current === reader) queue.current = null; };
  }, [options.queryKey]);
  useEffect(() => {
    if (previousVersion.current === options.version) return;
    previousVersion.current = options.version;
    queue.current?.refresh();
  }, [options.version]);
}
