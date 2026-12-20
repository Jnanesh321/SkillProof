import type { RequestHandler, Router } from "express";

export const wrap =
  (fn: RequestHandler): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

/** Wraps all async route handlers on an Express 4 App/Router so rejected promises forward to error middleware. */
export function patchRouterAsync(router: Router): Router {
  for (const method of ["get", "post", "put", "patch", "delete"] as const) {
    const orig = router[method].bind(router) as (...args: unknown[]) => unknown;
    (router as unknown as Record<string, (...args: unknown[]) => unknown>)[method] = (
      path: unknown,
      ...handlers: unknown[]
    ) => {
      if (handlers.length === 0) return orig(path);
      return orig(
        path,
        ...handlers.map((h) => (typeof h === "function" ? wrap(h as RequestHandler) : h))
      );
    };
  }
  return router;
}
