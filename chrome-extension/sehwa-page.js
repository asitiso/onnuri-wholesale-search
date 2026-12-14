// Standalone serialized function. Search and product selection only.
async function searchSehwaPage(query, deadline, request = {}) {
 const fail = status => ({status, rows: [], source_complete: false, has_more: false});
 const job = globalThis.__centralSearchJob;
 const guard = () => {
  if (job?.cancelled || (job && globalThis.__centralSearchJob !== job)) throw 'CANCELLED';
  if (Date.now() >= deadline) throw 'TIMEOUT';
 };
 try { guard(); } catch (error) { return fail(error); }
 if (location.origin !== 'https://esehwa.co.kr') return fail('FETCH_FAILED');
 const field = document.querySelector('#tx_pnm'), button = document.querySelector('span[data-ng-click="Search()"]');
 if (!field && document.querySelector('input[type="password"]')) return fail('LOGIN_REQUIRED');
 const list = document.querySelector('#area-physic-list'), info = document.querySelector('#area-physic-info');
 const core = globalThis.ProductCore;
 if (location.pathname !== '/contents/order/order.asp' || !field || !button || button.disabled || !list || !core || !document.querySelector('#rdi_srch_flag_all')?.checked) return fail('FETCH_FAILED');
 const text = element => String(element?.innerText ?? '').trim();
 const normalized = value => String(value ?? '').replace(/\s+/g, '').toLowerCase();
 const loading = (region, bind) => {
  const element = region?.querySelector('[data-ng-show="' + bind + '"]');
  if (!element) throw 'FETCH_FAILED';
  return !element.classList.contains('ng-hide');
 };
 const detailLoading = () => {
  try { return loading(info, 'phyInfo.loading'); } catch { return false; }
 };
 const getRows = () => [...(list.querySelector('table.list')?.querySelectorAll('tr') || [])];
 // Sehwa puts its status icon in the same cell as the item label. Keep it
 // out of the name comparison, but only for a separate visible status node.
 const rowName = cell => {
  const label=text(cell),children=Array.from(cell.children||[]);
  const badges=children.filter(n=>n.classList?.contains('phy-icon')&&n.getClientRects?.().length&&text(n)==='품절');
  const name=text(children.at(-1));
  return badges.length===1&&name&&normalized(label)===normalized('품절'+name)?{name,badge:true}:{name:label,badge:false};
 };
 let sawAutoLoading = false;
 // Observe both explicit loaders; the polling timer also detects cancellation without a DOM mutation.
 const waitFor = (check, action, stopAt = deadline, timeoutStatus = 'TIMEOUT') => new Promise((resolve, reject) => {
  let settled = false, timer, poll;
  const observer = new MutationObserver(inspect);
  const done = (error, value) => {
   if (settled) return;
   settled = true; clearTimeout(timer); clearInterval(poll); observer.disconnect();
   error ? reject(error) : resolve(value);
  };
  function inspect() {
   try {
    guard();
    if (field.value !== query) throw 'FETCH_FAILED';
    if (detailLoading()) sawAutoLoading = true;
    const value = check();
    if (value) done(null, value);
   } catch (error) { done(error === 'TIMEOUT' || error === 'CANCELLED' ? error : 'FETCH_FAILED'); }
  }
  observer.observe(list, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class']});
  if (info) observer.observe(info, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['class']});
  timer = setTimeout(() => { try { guard(); done(timeoutStatus); } catch (error) { done(error); } }, Math.max(1, stopAt - Date.now()));
  poll = setInterval(inspect, 25);
  try { guard(); action(); inspect(); } catch (error) { done(error === 'TIMEOUT' || error === 'CANCELLED' ? error : 'FETCH_FAILED'); }
 });
 const packEqual = (left, right) => {
  if (normalized(left) === normalized(right) && normalized(left)) return true;
  const a = core.parsePack(left), b = core.parsePack(right);
  return !!a?.quantity && !!a.unit && a.quantity === b?.quantity && a.unit === b.unit && JSON.stringify(a.content ?? null) === JSON.stringify(b.content ?? null);
 };
 const nameEqual = (left, right) => {
  if (!normalized(left) || !normalized(right)) return false;
  const a = core.identity(left), b = core.identity(right);
  return !!a?.name_key && a.name_key === b?.name_key && a.strength === b.strength && a.form === b.form && JSON.stringify(a.flags ?? null) === JSON.stringify(b.flags ?? null);
 };
 const priceEqual = (left, right) => {
  const clean = value => String(value ?? '').replace(/[,\s원₩]/g, '');
  const a = clean(left), b = clean(right);
  return /^\d+(?:\.\d+)?$/.test(a) && /^\d+(?:\.\d+)?$/.test(b) && Number(a) === Number(b);
 };
 try {
  if (loading(list, 'physic.loading') || detailLoading()) return fail('FETCH_FAILED');
  const oldRows = new Set(getRows().slice(1));
  let sawListLoading = false;
  const fresh = await waitFor(() => {
   if (loading(list, 'physic.loading')) { sawListLoading = true; return null; }
   if (!sawListLoading) return null;
   const all = getRows(), header = all[0], data = all.slice(1);
   if (!header || !['약품명','규격','제조사','재고','금액','수량'].every((value, index) => text(header.children[index]) === value)) throw 'FETCH_FAILED';
   if (!data.length || data.some(row => oldRows.has(row))) return null;
   if (data.length === 1 && data[0].children.length === 1 && text(data[0].children[0]) === '제품이 없습니다.') return {items: [], all: data, has_more: false};
   if (data.some(row => row.children.length !== 7 || !text(row.children[0]))) throw 'FETCH_FAILED';
   const paging = [...list.querySelectorAll('a')].some(link => link.getClientRects().length && /^(?:[2-9]\d*|1\d+|다음|next|>|»)$/.test(text(link).toLowerCase()));
   return {
    all: data, has_more: paging || data.length > 200,
    items: data.slice(0, 200).map(tr => {
     const input = tr.children[5].querySelector('input'), stock = text(tr.children[3]);
     const quantity_enabled = !!input && !input.disabled && !input.readOnly;
     const {name,badge}=rowName(tr.children[0]);
     const raw = {name, pack:text(tr.children[1]), manufacturer:text(tr.children[2]), price:text(tr.children[4]), price_unit:'PACK', quantity_enabled, explicit_sold_out:stock === '품절'||badge&&stock==='0', orderable:null, evidence:{fresh_list:true, detail_confirmed:false, source_consistent:false}};
     if (quantity_enabled && /^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(stock) && Number(stock.replaceAll(',', '')) > 0 && !badge && !raw.explicit_sold_out) raw.orderable = true;
     if(!badge&&stock==='0')raw.stock_signal='ZERO';
     raw.row_fingerprint = core.rowFingerprint(raw);
     return {tr, raw, badge, stock};
    })
   };
  }, () => {
   guard(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(field, query);
   guard(); field.dispatchEvent(new Event('input', {bubbles:true}));
   guard(); button.click();
  });
  if (!fresh.items.length) return {status:'NO_RESULT', rows:[], source_complete:true, has_more:false};
  const result = () => ({status:'OK', rows:fresh.items.map(item => item.raw), source_complete:!fresh.has_more, has_more:fresh.has_more});
  const stableList = () => {
   const current = getRows().slice(1);
   return !loading(list, 'physic.loading') && current.length === fresh.all.length && fresh.all.every((row, index) => row === current[index]) && fresh.items.every(({tr,raw,badge,stock}) =>{
    const label=rowName(tr.children[0]);
    return badge===label.badge&&stock===text(tr.children[3])&&
     core.rowFingerprint({name:label.name,pack:text(tr.children[1]),manufacturer:text(tr.children[2])})===raw.row_fingerprint&&text(tr.children[4])===raw.price;
   });
  };
  if (request.candidate_filter && (request.candidate_filter.supplier !== 'SEHWA' || request.candidate_filter.source_id || !request.candidate_filter.row_fingerprint)) return result();
  const selectedFingerprint = request.candidate_filter?.row_fingerprint;
  let likely = selectedFingerprint ? fresh.items.filter(item => item.raw.row_fingerprint === selectedFingerprint) : fresh.items.slice();
  if (selectedFingerprint && likely.length !== 1) return result();
  // A visible fingerprint must identify exactly one row before a detail can be attached to it.
  likely = likely.filter(item => fresh.items.filter(other => other.raw.row_fingerprint === item.raw.row_fingerprint).length === 1);
  if (!selectedFingerprint && request.context?.name) {
   const wanted = core.identity(request.context.name);
   const rank=item=>core.saleRowMatches?.(request,'SEHWA',item.raw)?2:Number(core.identity(item.raw.name).name_key===wanted.name_key);
   likely.sort((a,b)=>rank(b)-rank(a));
  }
  // The site's automatic first request also consumes a detail slot, even if it is not a likely match.
  likely = likely.slice(0, sawAutoLoading && !likely.slice(0, 3).includes(fresh.items[0]) ? 2 : 3);
  const detailBudget = () => Math.min(deadline - 50, Date.now() + 4000);
  // The site's automatic first detail must finish before any other row selection.
  if (detailLoading()) {
   try { await waitFor(() => !detailLoading() || null, () => {}, detailBudget(), 'DETAIL_UNAVAILABLE'); }
   catch (error) { if (error === 'CANCELLED' || error === 'TIMEOUT') throw error; return result(); }
  }
  for (const selected of likely) {
   guard();
   if (!stableList() || detailBudget() <= Date.now()) break;
   let sawDetailLoading = selected === fresh.items[0] && sawAutoLoading;
   const useAuto = sawDetailLoading;
   try {
    const detail = await waitFor(() => {
     if (!stableList()) throw 'FETCH_FAILED';
     if (detailLoading()) { sawDetailLoading = true; return null; }
     if (!sawDetailLoading) return null;
     const read = bind => text(info?.querySelector('[data-ng-bind="' + bind + '"]'));
     const raw = {name:read('phyInfo.data.physicNm'), pack:read('phyInfo.data.std'), manufacturer:read('phyInfo.data.makerNm'), code:read('phyInfo.data.insuCd'), price:read('phyInfo.data.unitCost|number')};
     const valid = nameEqual(raw.name, selected.raw.name) && packEqual(raw.pack, selected.raw.pack) && normalized(raw.manufacturer) === normalized(selected.raw.manufacturer) && !!normalized(raw.manufacturer) && priceEqual(raw.price, selected.raw.price);
     return {raw, valid};
    }, () => { if (!useAuto) { guard(); selected.tr.click(); } }, detailBudget(), 'DETAIL_UNAVAILABLE');
    if (detail.valid) {
     if (/^\d{9}$/.test(detail.raw.code)) selected.raw.code = detail.raw.code;
     selected.raw.evidence.detail_confirmed = true;
     selected.raw.evidence.source_consistent = true;
    }
   } catch (error) {
    if (error === 'CANCELLED' || error === 'TIMEOUT') throw error;
    // An unconnected detail remains an honest list candidate; no further selection while loading.
    if (detailLoading() || !stableList()) break;
   }
  }
  guard();
  return result();
 } catch (error) { return fail(error === 'TIMEOUT' || error === 'CANCELLED' ? error : 'FETCH_FAILED'); }
}
