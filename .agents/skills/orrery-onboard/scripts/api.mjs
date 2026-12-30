// The two calls both scripts make to a running Orrery server. No dependencies,
// so they run with plain Node from any directory.

/** Reads and writes one server's API. An error carries the server's own words, which name what is wrong. */
export function httpApi(base) {
  const call = async (path, init) => {
    const res = await fetch(`${base.replace(/\/+$/, '')}${path}`, init).catch((err) => {
      throw new Error(`No Orrery server answers at ${base} (${err.cause?.code ?? err.message})`);
    });
    const body = await res.json().catch(() => null);
    if (!res.ok) throw new Error(body?.error ?? `${path} answered ${res.status}`);
    return body;
  };
  return {
    get: (path) => call(path),
    post: (path, body, actor) =>
      call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(actor ? { 'x-actor': actor } : {}) }, body: JSON.stringify(body) }),
  };
}
