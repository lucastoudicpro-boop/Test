import { HttpError } from './http.js';

export function vStr(body, field, { required = false, max = 500, def = '', label } = {}) {
  const name = label || field;
  let value = body[field];
  if (value === undefined || value === null) {
    if (required) throw new HttpError(400, `Le champ « ${name} » est obligatoire.`);
    return def;
  }
  if (typeof value !== 'string') {
    // Seuls les nombres sont coercés (SKU ou téléphone saisis en numérique) ;
    // objets, tableaux et booléens sont des payloads mal formés.
    if (typeof value === 'number' && Number.isFinite(value)) value = String(value);
    else throw new HttpError(400, `Le champ « ${name} » est invalide.`);
  }
  value = value.trim();
  if (required && value === '') {
    throw new HttpError(400, `Le champ « ${name} » est obligatoire.`);
  }
  if (value.length > max) {
    throw new HttpError(400, `Le champ « ${name} » dépasse ${max} caractères.`);
  }
  return value;
}

export function vNum(body, field, { required = false, min, max, def = 0, label } = {}) {
  const name = label || field;
  const value = body[field];
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `Le champ « ${name} » est obligatoire.`);
    return def;
  }
  let num;
  if (typeof value === 'number') num = value;
  else if (typeof value === 'string') num = Number(value.replace(',', '.'));
  else num = NaN;
  if (!Number.isFinite(num)) {
    throw new HttpError(400, `Le champ « ${name} » doit être un nombre.`);
  }
  if (min !== undefined && num < min) {
    throw new HttpError(400, `Le champ « ${name} » doit être supérieur ou égal à ${min}.`);
  }
  if (max !== undefined && num > max) {
    throw new HttpError(400, `Le champ « ${name} » doit être inférieur ou égal à ${max}.`);
  }
  return Math.round(num * 100) / 100;
}

export function vInt(body, field, { required = false, min, max, def = 0, label } = {}) {
  const name = label || field;
  const value = body[field];
  if (value === undefined || value === null || value === '') {
    if (required) throw new HttpError(400, `Le champ « ${name} » est obligatoire.`);
    return def;
  }
  let num;
  if (typeof value === 'number') num = value;
  else if (typeof value === 'string') num = Number(value);
  else num = NaN;
  if (!Number.isInteger(num)) {
    throw new HttpError(400, `Le champ « ${name} » doit être un nombre entier.`);
  }
  if (min !== undefined && num < min) {
    throw new HttpError(400, `Le champ « ${name} » doit être supérieur ou égal à ${min}.`);
  }
  if (max !== undefined && num > max) {
    throw new HttpError(400, `Le champ « ${name} » doit être inférieur ou égal à ${max}.`);
  }
  return num;
}

// Identifiant optionnel (clé étrangère) : null si absent/vide.
export function vFk(body, field, label) {
  const value = body[field];
  if (value === undefined || value === null || value === '') return null;
  const num = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(400, `Le champ « ${label || field} » est invalide.`);
  }
  return num;
}

// Identifiant d'URL (:id) : entier strictement positif sinon 404.
export function vRouteId(raw) {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new HttpError(404, 'Ressource introuvable.');
  }
  return num;
}

export function vPagination(query, { perPageDef = 20, perPageMax = 100 } = {}) {
  let page = Number(query.get('page') || 1);
  let perPage = Number(query.get('per_page') || perPageDef);
  if (!Number.isInteger(page) || page < 1) page = 1;
  if (!Number.isInteger(perPage) || perPage < 1) perPage = perPageDef;
  if (perPage > perPageMax) perPage = perPageMax;
  return { page, perPage, offset: (page - 1) * perPage };
}
