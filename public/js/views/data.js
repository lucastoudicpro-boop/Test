import { api, notifyDataChanged } from '../api.js';
import { esc, fmtInt, toast } from '../ui.js';

export async function renderData(main) {
  main.innerHTML = `
    <div class="page-header">
      <div>
        <h1>Import / Export</h1>
        <p class="subtitle">Sauvegardez et alimentez vos données</p>
      </div>
    </div>

    <div class="io-grid">
      <div class="card">
        <div class="card-header">⬇️ Exporter</div>
        <div class="card-body">
          <p style="margin-top:0;color:var(--text-muted)">
            Les fichiers CSV sont encodés en UTF-8 avec séparateur « ; »,
            directement lisibles dans Excel ou LibreOffice.
          </p>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <a class="btn btn-secondary" href="/api/export/products.csv" download>🗃️ Produits (CSV)</a>
            <a class="btn btn-secondary" href="/api/export/movements.csv" download>🔄 Mouvements (CSV)</a>
          </div>
          <p style="color:var(--text-muted);font-size:13px;margin-bottom:0">
            💡 Sauvegarde complète : copiez le fichier <code>data/stock.db</code>
            (l'application doit être arrêtée).
          </p>
        </div>
      </div>

      <div class="card">
        <div class="card-header">⬆️ Importer des produits</div>
        <div class="card-body">
          <p style="margin-top:0;color:var(--text-muted)">
            Fichier CSV avec au minimum une colonne <strong>Nom</strong>.
            Un SKU déjà connu met à jour le produit (le stock est ajusté),
            un SKU nouveau crée le produit. Catégories et fournisseurs sont
            créés automatiquement.
          </p>
          <p><a class="link" href="/api/import/template.csv" download>Télécharger le modèle CSV</a></p>
          <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
            <input type="file" id="import-file" accept=".csv,text/csv" style="max-width:320px">
            <button class="btn" id="btn-import">Importer</button>
          </div>
          <div class="import-report" id="import-report"></div>
        </div>
      </div>
    </div>
  `;

  const fileInput = main.querySelector('#import-file');
  const importBtn = main.querySelector('#btn-import');
  const report = main.querySelector('#import-report');

  importBtn.addEventListener('click', async () => {
    const file = fileInput.files[0];
    if (!file) {
      toast('Choisissez d’abord un fichier CSV.', 'error');
      return;
    }
    importBtn.disabled = true;
    report.innerHTML = '';
    try {
      const text = await file.text();
      const result = await api('/api/import/products', { method: 'POST', body: text });
      const parts = [];
      if (result.created > 0) parts.push(`${fmtInt(result.created)} produit(s) créé(s)`);
      if (result.updated > 0) parts.push(`${fmtInt(result.updated)} produit(s) mis à jour`);
      if (parts.length === 0) parts.push('aucun produit importé');
      toast(`Import terminé : ${parts.join(', ')}.`,
        result.errors.length > 0 && result.created + result.updated === 0 ? 'error' : 'success');
      report.innerHTML = `
        <p style="margin:0"><strong>Résultat :</strong> ${esc(parts.join(', '))}.</p>
        ${result.errors.length > 0 ? `
          <p style="margin:8px 0 0;color:var(--danger)"><strong>${fmtInt(result.errors.length)} ligne(s) ignorée(s) :</strong></p>
          <ul>${result.errors.slice(0, 20).map((e) => `<li>${esc(e)}</li>`).join('')}</ul>
          ${result.errors.length > 20 ? `<p style="color:var(--text-muted);font-size:13px">… et ${fmtInt(result.errors.length - 20)} autre(s).</p>` : ''}
        ` : ''}
      `;
      fileInput.value = '';
      notifyDataChanged();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      importBtn.disabled = false;
    }
  });
}
