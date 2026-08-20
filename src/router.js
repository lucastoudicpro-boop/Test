import { HttpError, sendJson } from './http.js';

// Mini-routeur : motifs de type '/api/products/:id', paramètres décodés,
// gestion centralisée des erreurs (HttpError -> statut, sinon 500).
export function createRouter() {
  const routes = [];

  function add(method, pattern, handler) {
    const keys = [];
    const regexSrc = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          keys.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    routes.push({ method, regex: new RegExp(`^${regexSrc}$`), keys, handler });
  }

  async function handle(req, res, url) {
    const pathName = url.pathname;
    // HEAD est servi par les gestionnaires GET (Node supprime le corps de lui-même).
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const allowed = new Set();
    let pathMatched = false;
    for (const route of routes) {
      const match = route.regex.exec(pathName);
      if (!match) continue;
      pathMatched = true;
      allowed.add(route.method);
      if (route.method !== method) continue;
      const params = {};
      route.keys.forEach((key, i) => {
        try {
          params[key] = decodeURIComponent(match[i + 1]);
        } catch {
          params[key] = match[i + 1];
        }
      });
      try {
        await route.handler(req, res, { params, query: url.searchParams });
      } catch (err) {
        if (err instanceof HttpError) {
          sendJson(res, err.status, { error: err.message, details: err.details });
        } else {
          console.error(`[erreur] ${req.method} ${pathName}`, err);
          sendJson(res, 500, { error: 'Erreur interne du serveur.' });
        }
      }
      return true;
    }
    if (pathMatched) {
      if (allowed.has('GET')) allowed.add('HEAD');
      res.setHeader('Allow', [...allowed].sort().join(', '));
      sendJson(res, 405, { error: 'Méthode non autorisée.' });
      return true;
    }
    return false;
  }

  return {
    get: (p, h) => add('GET', p, h),
    post: (p, h) => add('POST', p, h),
    put: (p, h) => add('PUT', p, h),
    delete: (p, h) => add('DELETE', p, h),
    handle,
  };
}
