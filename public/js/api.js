// Client API : lève une Error avec le message français renvoyé par le serveur.
export async function api(path, { method = 'GET', body } = {}) {
  const options = { method, headers: {} };
  if (body !== undefined) {
    if (typeof body === 'string') {
      options.body = body;
      options.headers['Content-Type'] = 'text/csv; charset=utf-8';
    } else {
      options.body = JSON.stringify(body);
      options.headers['Content-Type'] = 'application/json';
    }
  }
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('Serveur injoignable. Vérifiez que l’application est démarrée.');
  }
  if (res.status === 204) return null;
  let data = null;
  try {
    data = await res.json();
  } catch { /* réponse sans corps JSON */ }
  if (!res.ok) {
    throw new Error((data && data.error) || `Erreur ${res.status}`);
  }
  return data;
}

// Signale aux autres composants (badge d'alertes…) que les données ont changé.
export function notifyDataChanged() {
  document.dispatchEvent(new CustomEvent('data-changed'));
}
