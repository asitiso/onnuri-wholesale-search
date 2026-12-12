// HMP's product links call its own page controller. Only that detail action
// runs in the site world. Insurance codes, stock and prices are read separately.
(() => {
  'use strict';
  if (location.origin !== 'https://www.hmpmall.co.kr' || location.pathname !== '/search/searchTwoStepList.do') return;
  const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();
  const productLink = /^javascript:searchTwoStepList\.searchSubList\(\s*'(\d{1,6})'\s*,\s*'(\d{1,18})'\s*,\s*'([^'\\\r\n]{1,2000})'\s*,\s*'([^'\\\r\n]{1,600})'\s*\)\s*;?\s*$/;
  document.addEventListener('onnuri-hmp-select-product', event => {
    if (typeof event.detail !== 'string' || event.detail.length > 1800) return;
    let wanted;
    try { wanted = JSON.parse(event.detail); } catch { return; }
    if (!wanted || !/^mainList\d{1,6}$/.test(wanted.rowId) || !/^\d{1,18}$/.test(wanted.id)) return;
    const table = document.getElementById('mainListTable');
    const row = document.getElementById(wanted.rowId);
    if (!row || !table?.contains(row) || row.cells?.length !== 6 || !row.getClientRects().length) return;
    const link = row.cells[2].querySelector('a');
    const args = productLink.exec(link?.getAttribute('href') || '');
    if (!args || !link.getClientRects().length || row.id !== 'mainList'+args[1] || wanted.id !== args[2]) return;
    const [, index, id, name, pack] = args;
    const rowName = normalize(link.innerText), rowPack = normalize(row.cells[3].innerText);
    if (rowName !== wanted.name || rowPack !== wanted.pack || normalize(row.cells[1].innerText) !== wanted.manufacturer) return;
    function matchesArgument(value, expected) {
      if (normalize(value) === expected) return true;
      try { return normalize(decodeURIComponent(value)) === expected; } catch { return false; }
    }
    if (!matchesArgument(name, rowName) || !matchesArgument(pack, rowPack)) return;
    if (typeof searchTwoStepList === 'undefined' || typeof searchTwoStepList.searchSubList !== 'function') return;
    // The same four arguments used by this product's visible link.
    searchTwoStepList.searchSubList(index, id, name, pack);
    event.preventDefault();
  });
})();
