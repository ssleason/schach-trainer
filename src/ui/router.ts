type RouteHandler = (params: Record<string, string>) => void | Promise<void>;

interface Route {
  pattern: RegExp;
  keys: string[];
  handler: RouteHandler;
}

const routes: Route[] = [];
let notFoundHandler: RouteHandler = () => {
  app().innerHTML = `<p>Seite nicht gefunden.</p>`;
};

function app(): HTMLElement {
  return document.getElementById("app")!;
}

export function route(path: string, handler: RouteHandler): void {
  const keys: string[] = [];
  const pattern = new RegExp(
    "^" +
      path.replace(/:[a-zA-Z]+/g, (m) => {
        keys.push(m.slice(1));
        return "([^/]+)";
      }) +
      "$",
  );
  routes.push({ pattern, keys, handler });
}

export function setNotFound(handler: RouteHandler): void {
  notFoundHandler = handler;
}

export function navigate(path: string): void {
  window.location.hash = path;
}

async function resolve(): Promise<void> {
  const hash = window.location.hash.slice(1) || "/";
  for (const r of routes) {
    const m = hash.match(r.pattern);
    if (m) {
      const params: Record<string, string> = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      await r.handler(params);
      return;
    }
  }
  await notFoundHandler({});
}

export function startRouter(): void {
  window.addEventListener("hashchange", resolve);
  void resolve();
}
