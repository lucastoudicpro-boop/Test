export class HttpError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function sendCsv(res, filename, text) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  res.end(text);
}

const MAX_BODY = 8 * 1024 * 1024; // 8 Mo (imports CSV compris)

export function readBody(req, limit = MAX_BODY) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(new HttpError(413, 'Corps de requête trop volumineux.'));
        // Draine le reste du flux sans le stocker : détruire la socket ici
        // empêcherait la réponse 413 d'atteindre le client.
        req.removeAllListeners('data');
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Exiger le bon Content-Type force un préflight CORS (jamais approuvé ici) :
// c'est la défense anti-CSRF pour une application servie en local.
export function assertContentType(req, expected, message) {
  const ct = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!expected.includes(ct)) throw new HttpError(415, message);
}

export async function readJsonBody(req) {
  assertContentType(req, ['application/json'], 'En-tête Content-Type application/json requis.');
  const raw = await readBody(req);
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw.toString('utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('not an object');
    }
    return parsed;
  } catch {
    throw new HttpError(400, 'Corps JSON invalide.');
  }
}
