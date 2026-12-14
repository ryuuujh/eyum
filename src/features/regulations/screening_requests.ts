type RequestResult<T> = { status: "ready"; value: T } | { status: "failed" };

// 검토 화면이 사용하는 키만 유지한다. 같은 HS를 쓰는 두 제품은 진행 중인 조회도 공유한다.
export function screening_requests<T>(load: (key: string, signal: AbortSignal) => Promise<T>) {
  const listeners = new Set<() => void>();
  const requests = new Map<string, AbortController>();
  let results = new Map<string, RequestResult<T>>();

  function publish(next: Map<string, RequestResult<T>>) {
    results = next;
    listeners.forEach((notify) => notify());
  }

  async function start(key: string) {
    const request = new AbortController();
    requests.set(key, request);
    let result: RequestResult<T>;
    try {
      result = { status: "ready", value: await load(key, request.signal) };
    } catch {
      result = { status: "failed" };
    }
    if (!request.signal.aborted) publish(new Map(results).set(key, result));
  }

  function select(keys: readonly string[]) {
    const selected = new Set(keys);
    const removed = [...requests.keys()].filter((key) => !selected.has(key));
    if (removed.length) {
      const next = new Map(results);
      for (const key of removed) {
        requests.get(key)?.abort();
        requests.delete(key);
        next.delete(key);
      }
      publish(next);
    }
    for (const key of selected) {
      if (!requests.has(key)) void start(key);
    }
  }

  function reload(key: string) {
    if (!results.has(key)) return;
    const next = new Map(results);
    next.delete(key);
    publish(next);
    void start(key);
  }

  return {
    select, reload,
    snapshot: () => results,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
  };
}
