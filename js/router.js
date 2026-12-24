/**
 * Minimal hash router.
 *   #/top            → { path: '/top', params: {}, query }
 *   #/item/123?x=1   → pattern '/item/:id' gives params.id = '123'
 */

/**
 * @typedef {{ params: Record<string,string>, query: URLSearchParams, path: string }} RouteMatch
 * @typedef {{ pattern: string, handler: (m: RouteMatch) => void }} Route
 */

function compile(pattern) {
  const keys = [];
  const source = pattern.replace(/:(\w+)/g, (_, k) => {
    keys.push(k);
    return '([^/]+)';
  });
  return { regex: new RegExp(`^${source}/?$`), keys };
}

/**
 * @param {{ routes: Route[], fallback: (m: RouteMatch) => void, defaultPath: string }} config
 */
export function createRouter({ routes, fallback, defaultPath }) {
  const compiled = routes.map((r) => ({ ...r, ...compile(r.pattern) }));

  function resolve() {
    const hash = location.hash.replace(/^#/, '');
    if (!hash || hash === '/') {
      location.replace(`#${defaultPath}`);
      return;
    }
    const [path, queryString = ''] = hash.split('?');
    const query = new URLSearchParams(queryString);

    for (const route of compiled) {
      const m = path.match(route.regex);
      if (m) {
        let params;
        try {
          params = Object.fromEntries(route.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
        } catch {
          break; // malformed escape such as "50%": not a page we have
        }
        route.handler({ params, query, path });
        return;
      }
    }
    fallback({ params: {}, query, path });
  }

  return {
    start() {
      window.addEventListener('hashchange', resolve);
      resolve();
    },
    navigate(path) {
      location.hash = path;
    },
    /** Re-resolve the current hash (retry buttons, re-submitting the same search). */
    refresh() {
      resolve();
    },
  };
}
