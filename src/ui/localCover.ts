// On-demand deduplicated local album art loader.
// Translates lightweight `local-cover:<path>` tokens into `data:` URIs on demand in micro-batches
// so scanning stays instant and `play_queue` never exceeds Decky's 1 MB RPC payload limit.

import { useEffect, useState } from "react";

import { api } from "../api";

export const LOCAL_COVER_PREFIX = "local-cover:";

const MAX_CACHE_ENTRIES = 256;
const BATCH_DELAY_MS = 20;
const CHUNK_SIZE = 8;

const resolvedCache = new Map<string, string>(); // path -> dataUri or ""
const inFlight = new Set<string>();
const queued = new Set<string>();
const subscribers = new Map<string, Set<() => void>>();

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function notifyPath(path: string): void {
  const set = subscribers.get(path);
  if (!set) return;
  for (const fn of [...set]) {
    try {
      fn();
    } catch {
      /* isolate UI listener errors */
    }
  }
}

function setCached(path: string, uri: string): void {
  if (resolvedCache.has(path)) resolvedCache.delete(path);
  resolvedCache.set(path, uri);
  while (resolvedCache.size > MAX_CACHE_ENTRIES) {
    const oldest = resolvedCache.keys().next().value;
    if (oldest === undefined) break;
    resolvedCache.delete(oldest);
  }
}

async function fetchChunk(paths: string[]): Promise<void> {
  try {
    const res = await api.getLocalCovers(paths);
    const covers = res?.covers ?? {};
    const map = res?.map ?? {};
    for (const p of paths) {
      const hash = map[p];
      const uri = hash && covers[hash] ? covers[hash] : "";
      setCached(p, uri);
      inFlight.delete(p);
      notifyPath(p);
    }
  } catch {
    for (const p of paths) {
      setCached(p, "");
      inFlight.delete(p);
      notifyPath(p);
    }
  }
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (queued.size === 0) return;
    const all = Array.from(queued);
    queued.clear();
    for (let i = 0; i < all.length; i += CHUNK_SIZE) {
      const chunk = all.slice(i, i + CHUNK_SIZE);
      for (const p of chunk) inFlight.add(p);
      void fetchChunk(chunk);
    }
  }, BATCH_DELAY_MS);
}

function requestCover(path: string): void {
  if (resolvedCache.has(path) || inFlight.has(path) || queued.has(path)) return;
  queued.add(path);
  scheduleFlush();
}

export function extractLocalCoverPath(src?: string): string | null {
  if (!src || !src.startsWith(LOCAL_COVER_PREFIX)) return null;
  const p = src.slice(LOCAL_COVER_PREFIX.length);
  return p || null;
}

export function useResolvedCover(src?: string): string | undefined {
  const localPath = extractLocalCoverPath(src);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (!localPath) return;
    const cb = () => setTick((n) => n + 1);
    let set = subscribers.get(localPath);
    if (!set) {
      set = new Set();
      subscribers.set(localPath, set);
    }
    set.add(cb);
    requestCover(localPath);
    return () => {
      const current = subscribers.get(localPath);
      if (!current) return;
      current.delete(cb);
      if (current.size === 0) subscribers.delete(localPath);
    };
  }, [localPath]);

  if (!src) return undefined;
  if (!localPath) return src;
  const cached = resolvedCache.get(localPath);
  return cached || undefined;
}
