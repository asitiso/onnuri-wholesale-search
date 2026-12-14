// Only the normal search controls and the selected product's visible offer are used.
function prepareHmpSearch(query, byCode, deadline) {
  const guard = globalThis.__centralSearchJob;
  const expired = () => guard?.cancelled || globalThis.__centralSearchJob !== guard || Date.now() >= deadline;
  const visible = node => !!node?.getClientRects().length;
  if (location.origin !== 'https://www.hmpmall.co.kr') return {status:'FETCH_FAILED'};
  if (location.pathname === '/login.do' || visible(document.querySelector('input[type=password]'))) return {status:'LOGIN_REQUIRED'};
  if (location.pathname !== '/home.do' || !query || query.length > 120 || (byCode && !/^\d{9}$/.test(query))) return {status:'FETCH_FAILED'};
  if (expired()) return {status:'CANCELLED'};
  const code = document.querySelector('#insuranceCodeText');
  const field = document.querySelector('#searchField');
  const promo = document.querySelector('#keywordField');
  const button = document.querySelector('#searchKeywordBtn');
  const activate = byCode ? code : visible(field) ? field : promo;
  if (!visible(activate)) return {status:'FETCH_FAILED'};
  activate.click();
  const target = byCode ? code : field;
  if (!visible(target) || !visible(button) || button.disabled || target.disabled ||
      (target.maxLength > 0 && query.length > target.maxLength) ||
      !/^\s*(?:javascript:\s*)?headerTop\.searchBtnClick\(\);?\s*$/.test(button.getAttribute('onclick') || '')) return {status:'FETCH_FAILED'};
  if (byCode ? field?.value.trim() : code?.value.trim()) return {status:'FETCH_FAILED'};
  target.value = query;
  target.dispatchEvent(new Event('input', {bubbles:true}));
  if (target.value !== query || expired()) return {status:'FETCH_FAILED'};
  button.click();
  return {status:'SEARCH_STARTED'};
}

async function readHmpResults(query, request, deadline, openForStaff=false) {
  const guard = globalThis.__centralSearchJob;
  const visible = node => !!node?.getClientRects().length;
  const txt = node => (node?.innerText || '').replace(/\s+/g,' ').trim();
  const money = node => {
    const s = txt(node).replace(/\s*원$/,'');
    return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(s) && Number(s.replaceAll(',','')) > 0 ? Number(s.replaceAll(',','')) : null;
  };
  const fail = status => ({status,rows:[],source_complete:false});
  const check = () => {
    if (guard?.cancelled || globalThis.__centralSearchJob !== guard) throw Error('CANCELLED');
    if (Date.now() >= deadline) throw Error('TIMEOUT');
  };
  const pause = () => new Promise(resolve=>setTimeout(resolve,80));
  const byCode = request.kind === 'DISPENSE' && /^\d{9}$/.test(query);
  if (location.origin !== 'https://www.hmpmall.co.kr') return fail('FETCH_FAILED');
  if (location.pathname === '/login.do') return fail('LOGIN_REQUIRED');
  if (location.pathname !== '/search/searchTwoStepList.do') return fail('FETCH_FAILED');
  try {
    check();
    while (!document.getElementById('mainListTable') || !document.querySelector('.content_product .heading h2 .bold')) {check();await pause();}
    const table = document.getElementById('mainListTable');
    const heading = document.querySelector('.content_product .heading h2');
    const headers = [...(table?.rows[0]?.cells || [])].map(txt);
    if (!visible(table) || !visible(heading) || headers.join('|') !== '이미지|제조사|상품명|단위|일반가|구분') return fail('FETCH_FAILED');
    const term = txt(heading.querySelector('.tx')).replace(/^['‘“]|['’”]$/g,'').trim();
    const count = txt(heading.querySelector('.bold')).match(/^([\d,]+)개\s*상품$/);
    if (!count || (!byCode && term !== query) || (byCode && term && term !== query)) return fail('FETCH_FAILED');
    const total = Number(count[1].replaceAll(',',''));
    const items = [...table.querySelectorAll('tr[id^=mainList]')].filter(visible);
    if (!items.length) return total === 0 && term === query ? {status:'NO_RESULT',rows:[],source_complete:true,total_count:0} : fail('FETCH_FAILED');
    if (total < items.length) return fail('FETCH_FAILED');
    const entries = [];
    for (const tr of items.slice(0,100)) {
      const link = tr.cells[2]?.querySelector('a');
      const ref = link?.getAttribute('href')?.match(/^javascript:searchTwoStepList\.searchSubList\(\s*'(\d+)'\s*,\s*'(\d+)'\s*,/);
      if (tr.cells.length !== 6 || !ref || tr.id !== 'mainList'+ref[1]) return fail('FETCH_FAILED');
      entries.push({tr,rowId:tr.id,listPrice:money(tr.cells[4]),row:{source_product_id:ref[2],manufacturer:txt(tr.cells[1]),name:txt(link),pack:txt(tr.cells[3]),price:null,price_unit:'UNKNOWN'}});
    }
    const detail = document.getElementById('area_supply_detail_s');
    if (!detail || new Set(entries.map(e=>e.row.source_product_id)).size !== entries.length) return fail('FETCH_FAILED');
    let changingOffer=null,preferSeller=null;
    const extraOffers=[];
    const fingerprint = row => JSON.stringify([row.name,row.pack,row.manufacturer]);
    const matchingEntries=row=>entries.filter(e=>fingerprint(e.row)===fingerprint(row));
    const itemCode=()=>txt([...detail.querySelectorAll('#pInfo dt')].find(dt=>txt(dt).replace(/[\s:]/g,'')==='상품코드')?.nextElementSibling);
    const read = row => {
      if (!visible(detail) || txt(detail.querySelector('#subListName')) !== row.name) return null;
      const info = new Map([...detail.querySelectorAll('#pInfo dt')].map(dt=>[txt(dt).replace(/[\s:]/g,''),txt(dt.nextElementSibling)]));
      if (info.get('단위') !== row.pack || info.get('제조사') !== row.manufacturer) return null;
      const code = info.get('보험코드');
      if (byCode && code !== query) return null;
      const productCode=info.get('상품코드'),peers=matchingEntries(row),duplicate=peers.length>1;
      if(duplicate&&(!/^\d{1,18}$/.test(productCode||'')||peers.some(e=>e.row.hmp_item_code===productCode&&e.row!==row)))return null;
      const offerRows = [...detail.querySelectorAll('.tbl_supply .subListBody')];
      const offers = offerRows.filter(visible);
      const selected = offers.find(tr=>tr.querySelector('input[type=radio]:checked'));
      const seller = txt(detail.querySelector('#selectedSeller'));
      const supplyPrice = money(detail.querySelector('#selectedPrice'));
      const stockPositive = node => /^[\d,]+$/.test(txt(node)) && Number(txt(node).replaceAll(',','')) > 0;
      const soldOut = tr => /품절/.test(txt(tr.cells[4])) || [...(tr.cells[4]?.querySelectorAll('img') || [])].some(img=>visible(img) && /품절/.test(img.alt));
      const allSold = offers.length > 0 && offers.length === offerRows.length && txt(document.querySelector('#comboSupply')) === '입점업체 전체' &&
        offers.every(tr=>tr.cells.length === 5 && soldOut(tr));
      const identity = {insurance_code:/^\d{9}$/.test(code || '') ? code : '',evidence:{fresh_list:true,detail_confirmed:true,source_consistent:true},
        ...(duplicate?{hmp_item_code:productCode}:{})};
      if (allSold) return duplicate?null:{...identity,explicit_sold_out:true,cart_ready:false};
      const wantedSeller=preferSeller||filter?.row_fingerprint;
      if (wantedSeller && ProductCore.rowFingerprint({...row,seller}) !== wantedSeller) {
        const matching=offers.filter(tr=>tr.cells.length===5 && ProductCore.rowFingerprint({...row,seller:txt(tr.cells[1])})===wantedSeller);
        const radio=matching.length===1?matching[0].querySelector('input[type=radio]'):null;
        if (radio && !radio.disabled && !radio.checked && changingOffer!==row.source_product_id) {
          check();
          changingOffer=row.source_product_id;
          radio.click();
        }
        return null;
      }
      if (!selected || selected.cells.length !== 5 || !seller || txt(selected.cells[1]) !== seller) return null;
      const normal = money(selected.cells[2]), discounted = money(selected.cells[3]);
      // The selected offer must agree with the displayed payable supply price.
      if (supplyPrice !== null && supplyPrice !== normal && supplyPrice !== discounted) return null;
      if(duplicate){
        // The list master ID and the selected supplier's product code are
        // different identifiers. Use the former to open a row, then require
        // an unambiguous list price and a fresh, matching selected offer.
        const entry=peers.find(e=>e.row===row);
        if(!entry?.listPrice||entry.listPrice!==supplyPrice||peers.filter(e=>e.listPrice===supplyPrice).length!==1||
           document.getElementById(entry.rowId)!==entry.tr||!table.contains(entry.tr)||money(entry.tr.cells[4])!==entry.listPrice)return null;
      }
      const button = detail.querySelector('#shoppitnCartBtn'), quantity = detail.querySelector('#stockInputBox');
      const enabled = node => visible(node) && !node.disabled && node.getAttribute('aria-disabled') !== 'true';
      const available = !soldOut(selected) && stockPositive(selected.cells[4]) && stockPositive(detail.querySelector('#selectedStock')) &&
        enabled(quantity) && !quantity.readOnly && enabled(button) && button.textContent.replace(/\s/g,'').includes('장바구니담기');
      const terms=txt(detail),minimum=Number(terms.match(/최소주문수량\s*[:：]?\s*([\d,]+)\s*개/)?.[1]?.replaceAll(',',''))||1;
      const step=Number(terms.match(/포장수량\s*[:：]?\s*([\d,]+)\s*개\s*단위/)?.[1]?.replaceAll(',',''))||1;
      return {...identity,seller,price:supplyPrice,price_unit:'PACK',min_order:minimum,order_step:step,cart_ready:available,orderable:available ? true : null};
    };
    const pack = request.package_filter || (request.kind === 'SALE' && request.context?.pack);
    const filter = request.candidate_filter?.supplier === 'HMP' ? request.candidate_filter : null;
    if (filter && !filter.source_id) return fail('FETCH_FAILED');
    if (openForStaff && !filter) return {status:'OK',rows:[]};
    const targets = entries.filter(({row})=>{
      if (filter) return row.source_product_id === filter.source_id;
      return !pack || (request.kind==='SALE'?ProductCore.salePackMatches(pack,row):ProductCore.packEqual(pack, ProductCore.parsePack(row.pack)));
    }).slice(0,filter ? 1 : byCode || pack ? 6 : 1);
    const initialPrice=money(detail.querySelector('#selectedPrice'));
    if(!filter)targets.sort((a,b)=>Number(matchingEntries(a.row).length>1&&a.listPrice===initialPrice)-Number(matchingEntries(b.row).length>1&&b.listPrice===initialPrice));
    const offerState=()=>[...detail.querySelectorAll('.tbl_supply .subListBody')].map(tr=>txt(tr)).join('|');
    function nextDetailChange(){
      if(typeof MutationObserver!=='function')return pause();
      return new Promise(resolve=>{
        const observer=new MutationObserver(finish),timer=setTimeout(finish,180);
        function finish(){observer.disconnect();clearTimeout(timer);resolve();}
        observer.observe(detail,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','disabled','checked']});
      });
    }
    for (const {row,rowId,listPrice} of targets) {
      check();
      const peers=matchingEntries(row),duplicate=peers.length>1;
      if(duplicate&&(!listPrice||peers.filter(e=>e.listPrice===listPrice).length!==1))continue;
      let value = duplicate?null:read(row);
      if (!value) {
        // A later click may replace the product facts and the offers separately.
        // Require new offer rows as well as the matching current detail.
        const old = detail.querySelector('.tbl_supply .subListBody'),oldOffers=offerState();
        const priorCode=duplicate?itemCode():'',priorPrice=duplicate?money(detail.querySelector('#selectedPrice')):null;
        if (changingOffer !== row.source_product_id && !ProductCore.selectHmpDetail(document,{...row,rowId})) continue;
        const until = Math.min(deadline, Date.now()+(byCode?5500:2800));
        let refreshed=false;
        while (Date.now()<until) {
          check();
          if(!refreshed)refreshed=!old||!old.isConnected||old!==detail.querySelector('.tbl_supply .subListBody')||offerState()!==oldOffers;
          // The price may change before the item code when switching between
          // two identical labels. Never pair a prior code with a new price.
          if ((changingOffer === row.source_product_id || refreshed) &&
              (!duplicate || priorPrice===listPrice || itemCode()!==priorCode)) value=read(row);
          if (value) break;
          await nextDetailChange();
        }
      }
      if (value) {
        Object.assign(row,value);
        if(!duplicate&&!filter&&!openForStaff&&request.kind==='SALE'&&value.orderable&&value.min_order>1&&ProductCore.saleRowMatches(request,'HMP',row)){
          const offers=[...detail.querySelectorAll('.tbl_supply .subListBody')].filter(tr=>visible(tr)&&tr.cells.length===5&&txt(tr.cells[1])!==value.seller&&/^[\d,]+$/.test(txt(tr.cells[4]))&&Number(txt(tr.cells[4]).replaceAll(',',''))>0)
            .map(tr=>({seller:txt(tr.cells[1]),price:money(tr.cells[3])||money(tr.cells[2])})).filter(o=>o.seller&&o.price).sort((a,b)=>a.price-b.price).slice(0,3);
          for(const offer of offers){
            if(Date.now()+600>=deadline)break;
            preferSeller=ProductCore.rowFingerprint({...row,seller:offer.seller});changingOffer=null;
            const until=Math.min(deadline-200,Date.now()+1450);let other;
            do{check();other=read(row);if(other?.seller===offer.seller)break;await pause();}while(Date.now()<until);
            if(other?.orderable&&other.seller===offer.seller){extraOffers.push({...row,...other});if(other.min_order===1&&other.order_step===1)break;}
          }
          preferSeller=null;changingOffer=null;
        }
      }
    }
    check();
    if (byCode && !entries.some(e=>e.row.insurance_code===query)) return fail('FETCH_FAILED');
    return {status:'OK',rows:[...entries.map(e=>e.row),...extraOffers],total_count:total,source_complete:total===entries.length,has_more:total>entries.length};
  } catch (error) {return fail(['TIMEOUT','CANCELLED'].includes(error.message)?error.message:'FETCH_FAILED');}
}
if (typeof module !== 'undefined') module.exports={prepareHmpSearch,readHmpResults};
