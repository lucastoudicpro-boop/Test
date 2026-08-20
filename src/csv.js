// Export CSV : point-virgule + BOM UTF-8 pour compatibilité Excel français.
const BOM = '\uFEFF';

function csvEscape(value, delimiter) {
  let str = value === null || value === undefined ? '' : String(value);
  // Anti-injection de formule (OWASP) : un texte utilisateur commençant par
  // = + - @ ou un caractère de contrôle serait interprété comme formule par un
  // tableur. Préfixé d'une apostrophe. Les nombres (calculés par le serveur)
  // ne sont pas concernés.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (str.includes('"') || str.includes(delimiter) || str.includes('\n') || str.includes('\r')) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

// columns : [{ key, label }] — rows : objets.
export function toCsv(rows, columns, delimiter = ';') {
  const lines = [columns.map((c) => csvEscape(c.label, delimiter)).join(delimiter)];
  for (const row of rows) {
    lines.push(columns.map((c) => csvEscape(row[c.key], delimiter)).join(delimiter));
  }
  return BOM + lines.join('\r\n') + '\r\n';
}

// Détecte le délimiteur ( ; ou , ) sur la première ligne, hors guillemets.
function detectDelimiter(text) {
  const firstLine = text.slice(0, text.indexOf('\n') === -1 ? text.length : text.indexOf('\n'));
  let semis = 0;
  let commas = 0;
  let inQuotes = false;
  for (const ch of firstLine) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && ch === ';') semis++;
    else if (!inQuotes && ch === ',') commas++;
  }
  return semis >= commas ? ';' : ',';
}

// Parseur CSV complet : guillemets, guillemets doublés, CRLF/LF, BOM.
// Retourne un tableau de lignes (tableaux de chaînes). Les lignes vides sont
// ignorées. Chaque ligne porte une propriété `line` : le numéro de ligne
// physique du fichier où l'enregistrement commence (pour des rapports
// d'erreur exacts malgré lignes vides et champs multi-lignes).
export function parseCsv(text) {
  if (text.startsWith(BOM)) text = text.slice(1);
  const delimiter = detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  let lineNum = 1;
  let rowStart = 1;
  const pushRow = () => {
    row.push(field);
    field = '';
    if (row.some((f) => f.trim() !== '')) {
      row.line = rowStart;
      rows.push(row);
    }
    row = [];
  };
  while (i < text.length) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i++;
        }
      } else {
        if (ch === '\n') lineNum++;
        field += ch;
        i++;
      }
    } else if (ch === '"') {
      inQuotes = true;
      i++;
    } else if (ch === delimiter) {
      row.push(field);
      field = '';
      i++;
    } else if (ch === '\r') {
      i++;
    } else if (ch === '\n') {
      pushRow();
      lineNum++;
      rowStart = lineNum;
      i++;
    } else {
      field += ch;
      i++;
    }
  }
  pushRow();
  return rows;
}
