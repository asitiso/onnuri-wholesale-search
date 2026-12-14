// Standalone isolated-world function: search and product selection only.
async function searchGeoyoungPage(query,deadline,request={}){
 const diagnosticStart=Date.now();let diagnosticStage='AUTO_DETAIL',diagnosticMask=0,lastFailedDiagnostic=null,hasPrice=false;
 const noteFailure=stage=>{lastFailedDiagnostic={stage:stage||diagnosticStage,mask:diagnosticMask};};
 const diagnostics=()=>{
  const value=lastFailedDiagnostic||{stage:hasPrice?'DONE':diagnosticStage,mask:diagnosticMask},elapsed=Date.now()-diagnosticStart;
  return {gy_diagnostic_stage:value.stage,gy_diagnostic_mask:value.mask,gy_diagnostic_elapsed_ms:Number.isFinite(elapsed)?Math.trunc(Math.max(0,Math.min(60000,elapsed))):0};
 };
 const fail=status=>({status,rows:[],source_complete:false,has_more:false,...diagnostics()});
 const job=globalThis.__centralSearchJob;
 const guard=()=>{if(job?.cancelled||(job&&globalThis.__centralSearchJob!==job))throw 'CANCELLED';if(Date.now()>=deadline)throw 'TIMEOUT';};
 const text=e=>String(e?.innerText??e?.textContent??'').trim();
 const norm=value=>String(value??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 const packKey=value=>norm(value).replace(/(?:일급|일비)$/,'').replace(/캡슐|capsules?|caps?/g,'c').replace(/정|tablets?/g,'t').replace(/포|packs?/g,'p');
 const companyKey=value=>norm(value).replace(/주식회사|유한회사|\(주\)|㈜/g,'');
 const operationalName=value=>String(value??'').normalize('NFKC').replace(/\(\s*(?:신포장|구포장|포장변경)\s*\)/g,'').replace(/\s+행사\s*$/,'').trim();
 const shortListName=row=>{
  let name=norm(operationalName(row.name));
  const manufacturers=[norm(row.manufacturer),companyKey(row.manufacturer)].filter(Boolean).sort((a,b)=>b.length-a.length);
  const manufacturer=manufacturers.find(value=>name.endsWith(value));if(manufacturer)name=name.slice(0,-manufacturer.length);
  const packs=[norm(row.pack),packKey(row.pack)].filter(Boolean).sort((a,b)=>b.length-a.length);
  const pack=packs.find(value=>name.endsWith(value));if(pack)name=name.slice(0,-pack.length);
  return name;
 };
 const detailPack=()=>{
  const element=document.querySelector('#product-detail-std');
  // The visible pay badges (e.g. reimbursement/category) are not packaging.
  const nodes=[...(element?.childNodes||[])];
  return nodes.length?nodes.filter(node=>!node.matches?.('span.pay')).map(node=>node.nodeType===3?String(node.textContent||''):text(node)).join('').trim():text(element);
 };
 const fingerprint=row=>globalThis.ProductCore?.rowFingerprint?.(row)??JSON.stringify([row.name,row.pack,row.manufacturer,row.code].map(value=>String(value??'').trim().replace(/\s+/g,' ')));
 const listTable=()=>[...(document.querySelector('#divSearchProductOuter')?.querySelectorAll('table')||[])].find(table=>table.querySelector('tr')?.children?.length===7);
 const detailTable=()=>document.querySelector('#div-product-info')?.querySelector('table');
 const waitFor=(check,action,until=deadline)=>new Promise((resolve,reject)=>{
  let settled=false,timer;const observer=new MutationObserver(inspect);
  const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);observer.disconnect();error?reject(error):resolve(value);};
  function inspect(){try{guard();if(field.value!==query)throw 'FETCH_FAILED';const value=check();if(value)return finish(null,value);if(Date.now()>=until)finish(null,null);}catch(error){finish(error==='CANCELLED'||error==='TIMEOUT'?error:'FETCH_FAILED');}}
  observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
  function tick(){inspect();if(!settled)timer=setTimeout(tick,Math.max(1,Math.min(40,until-Date.now())));}
  timer=setTimeout(tick,Math.max(1,Math.min(40,until-Date.now())));
  try{guard();action();inspect();}catch(error){finish(error==='CANCELLED'||error==='TIMEOUT'?error:'FETCH_FAILED');}
 });
 let field;
 try{
  guard();if(location.origin!=='https://bpm.geoweb.kr')return fail('FETCH_FAILED');
  field=document.querySelector('#txt_product');const button=document.querySelector('#btn_main_search');
  if(!field&&document.querySelector('input[type="password"]'))return fail('LOGIN_REQUIRED');
  if(location.pathname!=='/'||!field||!button||button.disabled||typeof query!=='string'||!query.trim())return fail('FETCH_FAILED');
  const oldRows=new Set([...(listTable()?.querySelectorAll('tr')||[])].slice(1)),oldDetail=detailTable();
  const fresh=await waitFor(()=>{
   const table=listTable();if(!table)return null;
   const trs=[...table.querySelectorAll('tr')],header=trs[0];
   if(!header||!['보험코드','제약사','제품명','규격','재고','반품'].every((name,i)=>text(header.children[i+1])===name))throw 'FETCH_FAILED';
   const data=trs.slice(1);if(!data.length||data.some(row=>oldRows.has(row)))return null;
   if(data.length===1&&data[0].children.length===1&&text(data[0])==='검색된 제품이 없습니다.')return {empty:true};
   if(data.some(row=>row.children.length!==7||!text(row.children[3])))throw 'FETCH_FAILED';
   const region=document.querySelector('#divSearchProductOuter');
   const paging=[...region.querySelectorAll('a,button')].some(e=>!e.disabled&&(/^(?:\d+|다음|이전|처음|마지막|[<>»«])$/.test(text(e))||/[?&](?:page|pageno)=/i.test(e.getAttribute('href')||'')));
   return {table,allRows:data,listKeys:data.map(tr=>[1,2,3,4].map(i=>text(tr.children[i])).join('\u0000')),complete:!paging&&data.length<=200,items:data.slice(0,200).map(tr=>{
    const raw={code:text(tr.children[1]),manufacturer:text(tr.children[2]),name:text(tr.children[3]),pack:text(tr.children[4]),evidence:{fresh_list:true,detail_confirmed:false,source_consistent:false}};
    raw.row_fingerprint=fingerprint(raw);return {tr,raw};
   })};
  },()=>{
   guard();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,query);
   guard();field.dispatchEvent(new Event('input',{bubbles:true}));guard();button.click();
  });
  if(!fresh)throw 'TIMEOUT';guard();
  if(fresh.empty)return {status:'NO_RESULT',rows:[],source_complete:true,has_more:false,total_count:0,...diagnostics()};
  const currentList=()=>{
   if(listTable()!==fresh.table)throw 'FETCH_FAILED';
   const rows=[...fresh.table.querySelectorAll('tr')].slice(1);
   if(rows.length!==fresh.allRows.length||rows.some((row,i)=>row!==fresh.allRows[i]||[1,2,3,4].map(c=>text(row.children[c])).join('\u0000')!==fresh.listKeys[i]))throw 'FETCH_FAILED';
  };
  const labelled=(labels,region=document.querySelector('#div-product-info'))=>{
   for(const tr of [...(region?.querySelectorAll('tr')||[])]){
    const cells=[...(tr.children||[])];
    for(let i=0;i<cells.length-1;i++)if(labels.includes(text(cells[i]).replace(/\s|:/g,'')))return text(cells[i+1]);
   }
   return '';
  };
  const matchingDetail=(item,previous)=>{
   currentList();const table=detailTable();if(!table||table===previous)return null;
   const name=text(document.querySelector('#product-detail-name'))||text(document.querySelector('#product-detail-title'))||labelled(['제품명','상품명']);
   const pack=detailPack()||labelled(['규격','포장']),pack_raw=text(document.querySelector('#product-detail-std'));
   const code=text(document.querySelector('#product-detail-num'));
   const insurance=labelled(['보험코드']),manufacturer=labelled(['제약사','제조사']);
   // Detail number is supplier-local, not the list insurance code.
   // No source id is invented: visible name and pack must identify this row.
   if(!pack||!code||(name&&norm(name)!==norm(item.raw.name))||packKey(pack)!==packKey(item.raw.pack))return null;
   if(insurance&&item.raw.code&&norm(insurance)!==norm(item.raw.code))return null;
   if(manufacturer&&item.raw.manufacturer&&norm(manufacturer)!==norm(item.raw.manufacturer))return null;
   const indistinguishable=fresh.allRows.filter(tr=>norm(text(tr.children[3]))===norm(name||item.raw.name)&&packKey(text(tr.children[4]))===packKey(pack)&&(!insurance||norm(text(tr.children[1]))===norm(insurance))&&(!manufacturer||norm(text(tr.children[2]))===norm(manufacturer)));
   if(indistinguishable.length!==1)return null;
   const region=document.querySelector('#div-product-info');
   const priceRow=[...(region?.querySelectorAll('tr')||[])].find(tr=>text(tr.children[0])==='주문단가');
   if(!priceRow||priceRow.children.length!==4)return null;
   const price=text(priceRow.children[1]);if(!/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)(?:원)?$/.test(price))return null;
   return {table,code,pack,pack_raw,price,confirmed:!!name};
  };
  const filter=request?.candidate_filter;
  let selected;
  if(filter){
   const key=filter.row_fingerprint??filter.fingerprint;
   selected=filter.supplier!=='GEOYOUNG'||filter.source_id||!key?[]:fresh.items.filter(item=>item.raw.row_fingerprint===key);
   if(selected.length!==1)selected=[];
  }else{
   const desired=norm(request?.context?.name||query);
   const likely=fresh.items.filter(item=>globalThis.ProductCore?.saleRowMatches?.(request,'GEOYOUNG',item.raw)||norm(item.raw.code)===norm(query)||norm(item.raw.name).includes(desired));
   selected=(likely.length?likely:fresh.items).filter(item=>fresh.items.filter(other=>other.raw.row_fingerprint===item.raw.row_fingerprint).length===1).slice(0,3);
  }
  const result=()=>({status:'OK',rows:fresh.items.map(item=>item.raw),source_complete:fresh.complete,has_more:!fresh.complete,...(fresh.complete?{total_count:fresh.allRows.length}:{}),...diagnostics()});
  if(!selected.length)return result();
  // Automatic first request must finish before any different row is clicked.
  const reserve=Math.min(250,Math.max(40,Math.floor((deadline-Date.now())/4)));
  const detailUntil=()=>Math.min(deadline-reserve,Date.now()+2000);
  const confirmIdentity=async(item,detail)=>{
   if(detail.confirmed)return detail;
   diagnosticStage='DIALOG';diagnosticMask=0;
   const popupButton=document.querySelector('#product-detail-btn-view-detail');
   guard();if(!popupButton||popupButton.disabled||detailUntil()<=Date.now()){noteFailure();return null;}
   const dialogs=()=>[...(document.querySelectorAll?.('[role="dialog"]')||[])];
   const beforeTables=new Set(dialogs().flatMap(dialog=>[...(dialog.querySelectorAll?.('table')||[])]));
   const sameDetail=()=>{
    currentList();return detailTable()===detail.table&&text(document.querySelector('#product-detail-num'))===detail.code&&detailPack()===detail.pack&&text(document.querySelector('#product-detail-std'))===detail.pack_raw&&
     text([...(document.querySelector('#div-product-info')?.querySelectorAll('tr')||[])].find(tr=>text(tr.children[0])==='주문단가')?.children[1])===detail.price;
   };
   if(!sameDetail()){noteFailure();return null;}
   const freshDialog=await waitFor(()=>{
    const found=dialogs().filter(dialog=>(!dialog.getClientRects||dialog.getClientRects().length)&&dialog.querySelector('table')&&!beforeTables.has(dialog.querySelector('table')));
    if(found.length!==1)return null;
    const dialog=found[0],table=dialog.querySelector('table'),title=text(dialog.querySelector('.ui-dialog-title'));
    const pack=labelled(['포장단위'],table);
    const indistinguishable=fresh.allRows.filter(tr=>norm(text(tr.children[3]))===norm(title)&&packKey(text(tr.children[4]))===packKey(pack));
    const exactTitle=norm(title)===norm(item.raw.name)&&indistinguishable.length===1;
    const rowTitle=norm(operationalName(item.raw.name)),modalTitle=norm(operationalName(title));
    const suffix=modalTitle.startsWith(rowTitle)?modalTitle.slice(rowTitle.length):'';
    const shortName=labelled(['제품명'],table),manufacturer=labelled(['제조/수입자'],table);
    const labelledMatch=row=>!!shortName&&!!manufacturer&&norm(operationalName(shortName))===shortListName(row)&&!!companyKey(row.manufacturer)&&companyKey(manufacturer)===companyKey(row.manufacturer)&&packKey(pack)===packKey(row.pack);
    const uniqueLabelled=fresh.allRows.filter(tr=>labelledMatch({name:text(tr.children[3]),manufacturer:text(tr.children[2]),pack:text(tr.children[4])})).length===1;
    // A distributor annotation alone never proves identity. All labelled
    // fields must independently match, retaining brand and BTL/PTP variants.
    const annotatedTitle=/^\((?:판매원|유통|유통사):[^()]+\)$/.test(suffix)&&labelledMatch(item.raw)&&uniqueLabelled;
    const operationalTitle=modalTitle===rowTitle&&labelledMatch(item.raw)&&uniqueLabelled;
    // Some listings omit the final 정. Require the package, the full name
    // in the manual, the maker and every annotation after the brand to agree.
    const brand=shortListName(item.raw),original=norm(item.raw.name);
    const tabletTitle=request.kind==='SALE'&&/^\d+t(?:\(ptp\))?$/.test(packKey(pack))&&brand.length>=2&&
     !/(?:정|서방|장용|연질|캡슐|시럽|산|액)$/.test(brand)&&original.startsWith(brand)&&
     norm(title)===brand+'정'+original.slice(brand.length)&&norm(shortName)===brand+'정'&&
     !!companyKey(manufacturer)&&companyKey(manufacturer)===companyKey(item.raw.manufacturer)&&
     fresh.allRows.filter(tr=>norm(text(tr.children[3]))===original&&packKey(text(tr.children[4]))===packKey(pack)).length===1;
    const allFields=!!title&&!!shortName&&!!manufacturer&&!!pack;
    // A lot date can be embedded in the list title but omitted by the
    // manual. Accept that annotation only when the current detail's own
    // note identifies it as the expiry and exactly one code/pack row fits.
    const expiry=text(document.querySelector('#product-detail-note')).match(/\[사용기한임박\]\s*((?:\d{4}|\d{2})\.\d{1,2})(?![\d.])/);
    const codedExpiry=allFields&&request.kind==='DISPENSE'&&/^\d{9}$/.test(query)&&item.raw.code===query&&expiry&&
     rowTitle.includes('('+expiry[1]+')')&&rowTitle.replace('('+expiry[1]+')','')===modalTitle&&
     modalTitle.startsWith(norm(shortName))&&companyKey(manufacturer)===companyKey(item.raw.manufacturer)&&
     fresh.allRows.filter(tr=>text(tr.children[1])===query&&packKey(text(tr.children[4]))===packKey(pack)).length===1;
    let baseMatches=false;try{baseMatches=sameDetail();}catch{/* A diagnostic bit cannot change the existing decision. */}
    diagnosticMask=((exactTitle||annotatedTitle||operationalTitle)?1:0)|(pack&&item.raw.pack&&packKey(pack)===packKey(item.raw.pack)?2:0)|
     (shortName&&norm(operationalName(shortName))===shortListName(item.raw)?4:0)|(manufacturer&&companyKey(item.raw.manufacturer)&&companyKey(manufacturer)===companyKey(item.raw.manufacturer)?8:0)|
     (uniqueLabelled?16:0)|(baseMatches?32:0)|(allFields?64:0);
    // The dialog shell/table appears before its asynchronously loaded fields.
    // Incomplete identity is pending, never a completed mismatch to close.
    if(!allFields||norm(title)==='제품메뉴얼')return null;
    return {dialog,table,valid:sameDetail()&&(exactTitle||annotatedTitle||operationalTitle||tabletTitle||codedExpiry)&&packKey(pack)===packKey(item.raw.pack)};
   },()=>{guard();if(!sameDetail())throw 'FETCH_FAILED';guard();popupButton.click();},detailUntil());
   if(!freshDialog){noteFailure();return null;}
   if(!freshDialog.valid)noteFailure('DIALOG');
   diagnosticStage='DIALOG_CLOSE';
   // Close only the newly observed table opened by our normal detail control.
   const close=freshDialog.dialog.querySelector('.ui-dialog-titlebar-close')||[...(freshDialog.dialog.querySelectorAll?.('button')||[])].find(button=>/^(?:닫기|Close)$/i.test(text(button)));
   guard();if(!close||close.disabled){noteFailure();return null;}
   if(freshDialog.dialog.querySelector('table')!==freshDialog.table){noteFailure();return null;}
   const valid=freshDialog.valid&&sameDetail();
   const closed=await waitFor(()=>!dialogs().includes(freshDialog.dialog)||(freshDialog.dialog.getClientRects&&freshDialog.dialog.getClientRects().length===0)?true:null,()=>{guard();close.click();},detailUntil());
   // Completion of a safely closed, unchanged response is a barrier even
   // when its identity is unconfirmed. It never authorizes that row's price.
   guard();if(!closed||!sameDetail()){noteFailure();return null;}return {...detail,confirmed:!!valid};
  };
  diagnosticStage='AUTO_DETAIL';diagnosticMask=0;
  let first=await waitFor(()=>matchingDetail(fresh.items[0],oldDetail),()=>{},detailUntil());
  if(!first){noteFailure();return result();}
  first=await confirmIdentity(fresh.items[0],first);
  if(!first)return result();
  selected=selected.slice(0,selected.includes(fresh.items[0])?3:2);
  const enrich=(item,detail)=>{
   hasPrice=true;
   const qty=document.querySelector('#product-detail-qty'),add=document.querySelector('#product-detail-btn-add-product');
   const stock=text(item.tr.children[5]),sold=stock==='품절',positive=/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(stock)&&Number(stock.replaceAll(',',''))>0;
   const detailStock=labelled(['재고수량']);
   Object.assign(item.raw,{detail_code:detail.code,detail_pack:detail.pack,price:detail.price,price_unit:'PACK',quantity_enabled:!!qty&&!qty.disabled&&!qty.readOnly,
    ...(stock==='0'&&detailStock==='0'?{stock_signal:'ZERO'}:{}),
    explicit_sold_out:sold,cart_ready:!sold&&!!(positive&&qty&&!qty.disabled&&!qty.readOnly&&add&&!add.disabled),orderable:sold?false:positive&&qty&&!qty.disabled&&!qty.readOnly&&add&&!add.disabled?true:null,
    evidence:{fresh_list:true,detail_confirmed:true,source_consistent:true}});
  };
  for(const item of selected){
   guard();currentList();if(Date.now()>=deadline-reserve)break;
   if(item===fresh.items[0]){if(first.confirmed)enrich(item,first);continue;}
   diagnosticStage='ROW_DETAIL';diagnosticMask=0;
   const previous=detailTable();
   let detail=await waitFor(()=>matchingDetail(item,previous),()=>{guard();currentList();guard();item.tr.click();},detailUntil());
   // Never put another selection behind an unfinished detail response.
   if(!detail){noteFailure();break;}
   detail=await confirmIdentity(item,detail);if(!detail)break;
   guard();if(detail.confirmed)enrich(item,detail);
  }
  guard();return result();
 }catch(error){noteFailure();return fail(error==='CANCELLED'||error==='TIMEOUT'?error:'FETCH_FAILED');}
}
