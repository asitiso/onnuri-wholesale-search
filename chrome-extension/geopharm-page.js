// Standalone isolated-world collector. Search and ordinary product-row selection
// only; order/cart/quantity controls are read only.
async function searchGeopharmPage(query,deadline,request={},expectedJobId){
 const started=Date.now();let stage='origin';
 const trace=status=>{try{console.info('[central-geopharm-trace]',JSON.stringify({stage,status,elapsed_ms:Date.now()-started}));}catch{}};
 const result=(status,rows=[],metadata={})=>{trace(status);return {status,rows,source_complete:false,has_more:false,...(status==='TIMEOUT'?{search_stage:stage}:{}),...metadata};};
 const job=globalThis.__centralSearchJob;
 const progress=next=>{
  stage=next;
  if(job?.id&&typeof chrome!=='undefined')chrome.runtime.sendMessage({kind:'supplier-search-stage',supplier:'GEOPHARM',job:job.id,stage}).catch(()=>{});
 };
 const stopped=()=>!job||(expectedJobId!==undefined&&job.id!==expectedJobId)||job.cancelled||globalThis.__centralSearchJob!==job?'CANCELLED':Date.now()>=deadline?'TIMEOUT':null;
 const guard=()=>{const status=stopped();if(status)throw status;};
 let listFrame,detailFrame;
 const sleep=()=>new Promise(resolve=>{
  if(!listFrame?.addEventListener||!detailFrame?.addEventListener){setTimeout(resolve,150);return;}
  let timer;
  const finish=()=>{clearTimeout(timer);listFrame?.removeEventListener?.('load',finish);detailFrame?.removeEventListener?.('load',finish);resolve();};
  listFrame?.addEventListener?.('load',finish);detailFrame?.addEventListener?.('load',finish);
  timer=setTimeout(finish,150);
 });
 const text=node=>String(node?.innerText??'').trim();
 const compact=value=>String(value??'').replace(/\s+/g,' ').trim();
 const packKey=value=>compact(value).replace(/\s/g,'');
 const core=globalThis.ProductCore;
 const fingerprint=row=>core?.rowFingerprint?core.rowFingerprint(row):JSON.stringify([row.name,row.manufacturer,row.pack,row.code]);
 const validDocument=(doc,path)=>{
  if(!doc||doc.readyState!=='complete')return false;
  try{const url=new URL(doc.location.href);return url.origin===location.origin&&url.pathname===path;}catch{return false;}
 };
 const listPath='/pharmorder/sc_item_list_iframe.php',detailPath='/pharmorder/item_detail_view.php';
 trace('START');
 try{
  guard();
  if(location.origin!=='https://orderpharm.geo-pharm.com'||location.pathname!=='/pharmorder/order.php')return result('FETCH_FAILED');
  if(document.querySelector('input[type="password"]'))return result('LOGIN_REQUIRED');
  progress('controls');let field,button;
  const controlsUntil=Math.min(deadline,Date.now()+3000);
  while(Date.now()<controlsUntil){
   guard();field=document.querySelector('input[name="item_name"]');button=document.querySelector('input[type="submit"][value="검색"]');listFrame=document.querySelector('#item_list_iframe');detailFrame=document.querySelector('#order_item_view_iframe');
   if(field&&button&&listFrame&&detailFrame)break;
   await sleep();
  }
  guard();if(!field||!button||button.disabled||!listFrame||!detailFrame)return result('FETCH_FAILED');
  // Let initial iframe navigation and its load handlers finish before search.
  progress('initial-frames');let initialList,initialDetail,stableSince=Date.now();
  while(true){
   guard();const l=listFrame.contentDocument,d=detailFrame.contentDocument;
   const valid=validDocument(l,listPath)&&validDocument(d,detailPath)&&/총\s*[\d,]+\s*건/.test(l.body?.innerText||'');
   if(!valid||l!==initialList||d!==initialDetail){initialList=l;initialDetail=d;stableSince=Date.now();}
   else if(Date.now()-stableSince>=450)break;
   await sleep();
  }
  const oldList=listFrame.contentDocument,oldDetail=detailFrame.contentDocument;
  stage='search';guard();Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,query);
  guard();field.dispatchEvent(new Event('input',{bubbles:true}));
  guard();button.click();trace('CLICKED');
  progress('list');let freshList,total,items;
  const readItems=doc=>[...doc.querySelectorAll('tr')].filter(tr=>tr.children.length===6&&tr.children[2].querySelector('a')).map(tr=>{
   const cells=[...tr.children],link=cells[2].querySelector('a');
   // Parse only the observed numeric identifier. Never evaluate this string or
   // invoke the private function; use the ordinary row click for selection.
   const source=(tr.getAttribute?.('onclick')||'').match(/\bitem_detail_view\s*\(\s*['"]?(\d+)['"]?\s*(?:,|\))/)?.[1]||'';
   const raw={manufacturer:text(cells[1]),name:compact(link.title||text(cells[2])),pack:text(cells[3]),code:text(cells[4]),price:null,price_unit:'UNKNOWN',orderable:null,explicit_sold_out:false,evidence:{fresh_list:true,detail_confirmed:false,source_consistent:false}};
   if(source)raw.source_product_id=source;
   raw.row_fingerprint=fingerprint(raw);
   return {tr,raw};
  });
  while(true){
   guard();await sleep();guard();if(field.value!==query)return result('FETCH_FAILED');
   const list=listFrame.contentDocument;if(!list||list===oldList||list.readyState!=='complete')continue;
   if(!validDocument(list,listPath)||new URL(list.location.href).searchParams.get('item_name')!==query)return result('FETCH_FAILED');
   const count=list.body?.innerText.match(/총\s*([\d,]+)\s*건/);if(!count)return result('FETCH_FAILED');
   total=Number(count[1].replaceAll(',',''));if(!Number.isSafeInteger(total)||total<0)return result('FETCH_FAILED');
   const observed=readItems(list);
   if(total===0){if(observed.length)return result('FETCH_FAILED');return result('NO_RESULT',[],{source_complete:true,has_more:false,total_count:0});}
   if(!observed.length||observed.length>total||observed.some(item=>!item.raw.name))return result('FETCH_FAILED');
   freshList=list;items=observed.slice(0,200);break;
  }
  const metadata={source_complete:items.length===total,has_more:items.length<total,total_count:total};
  // Reidentify before each selection. Neither row position nor captured nodes
  // alone can establish identity after a table redraw.
  const currentItem=raw=>{
   if(listFrame.contentDocument!==freshList||freshList.readyState!=='complete'||field.value!==query)return null;
   const matches=readItems(freshList).filter(item=>item.raw.source_product_id===raw.source_product_id&&item.raw.row_fingerprint===raw.row_fingerprint);
   return matches.length===1?matches[0]:null;
  };
  const detailFor=(doc,raw)=>{
   if(!validDocument(doc,detailPath)||!raw.source_product_id)return null;
   const fields={};
   for(const tr of doc.querySelectorAll('tr')){const cells=[...tr.children];for(let i=0;i+1<cells.length;i+=2)fields[text(cells[i]).replace(/\s/g,'')]=text(cells[i+1]);}
   // Only the observed whitespace-delimited trailing category is removable.
   // A slash inside a package (15/20P, or 30T/100T) remains package evidence.
   const detailPack=packKey((fields['규격구분']||'').replace(/\s+\/\s+[^/]*$/,'')),listPack=packKey(raw.pack);
   if(fields['제품코드']!==raw.source_product_id||compact(fields['제품명'])!==raw.name||!listPack||detailPack!==listPack)return null;
   const stock=fields['재고수량']||'',add=doc.querySelector('#btn_add_cart'),sold=stock==='품절';
   const zero=stock==='0'&&text(currentItem(raw)?.tr.children[5])==='0';
   return {...raw,...(zero?{stock_signal:'ZERO'}:{}),detail_code:fields['제품코드'],detail_pack:fields['규격구분'],price:fields['단가']||null,price_unit:fields['단가']?'PACK':'UNKNOWN',cart_ready:!!add&&!add.disabled&&/^[\d,]+$/.test(stock)&&Number(stock.replaceAll(',',''))>0,orderable:/^[\d,]+$/.test(stock)&&Number(stock.replaceAll(',',''))>0&&add&&!add.disabled?true:null,explicit_sold_out:sold,evidence:{fresh_list:true,detail_confirmed:true,source_consistent:true}};
  };
  const waitDetail=async(raw,previous)=>{
   let stableDoc,stableValue,detailSince=Date.now();
   while(!stopped()){
    if(!currentItem(raw))return null;
    const doc=detailFrame.contentDocument,value=doc!==previous&&doc!==oldDetail?detailFor(doc,raw):null;
    if(value){
     const signature=JSON.stringify(value);
     if(doc!==stableDoc||signature!==stableValue){stableDoc=doc;stableValue=signature;detailSince=Date.now();}
     else if(Date.now()-detailSince>=450)return value;
    }else{stableDoc=null;stableValue=null;}
    await sleep();
   }
   if(stopped()==='CANCELLED')throw 'CANCELLED';
   return null;
  };
  progress('detail');const first=items[0];
  // The automatic first request is a serialization barrier. Do not start the
  // next selection unless its fresh, matching completed document was observed.
  if(!first.raw.source_product_id)return result('OK',items.map(x=>x.raw),metadata);
  const firstDetail=await waitDetail(first.raw,oldDetail);
  if(!firstDetail)return result('OK',items.map(x=>x.raw),{...metadata,search_stage:stage});
  first.raw=firstDetail;
  const filter=request.candidate_filter;
  let candidates=items.slice(1);
  if(filter){
   candidates=filter.supplier&&filter.supplier!=='GEOPHARM'?[]:candidates.filter(({raw})=>filter.source_id?raw.source_product_id===filter.source_id:filter.row_fingerprint?raw.row_fingerprint===filter.row_fingerprint:false);
  }else if(request.package_filter||request.kind==='SALE'&&request.context?.pack){
   const desired=request.package_filter||request.context.pack;
   // Only order detail reads. The normal list/detail checks below and the
   // retail matcher still determine identity, availability and price.
   const rank=({raw})=>{
    if(core?.saleRowMatches?.(request,'GEOPHARM',raw))return 5;
    const pack=core?.parsePack?.(raw.pack);
    if(pack&&pack.quantity===desired.quantity&&pack.unit===desired.unit)return 4;
    if(request.kind!=='SALE'||!['정','캡슐'].includes(desired.unit)||!request.context?.manufacturer||
       core?.saleMaker?.(raw.manufacturer)!==core?.saleMaker?.(request.context.manufacturer))return 0;
    const base=request.query_text?.replace(/정$/,'');
    if(!base||!raw.name.startsWith(base)||!/^(?:정)?(?:\(|\s|$)/.test(raw.name.slice(base.length)))return 0;
    if(pack?.unit===desired.unit&&!pack.content)return 3;
    if(pack?.content===desired.quantity+desired.unit&&pack.unit==='개'){
     if(/\(구[. )]/.test(raw.name))return 0;
     return /\(신[. )]/.test(raw.name)?2:1;
    }
    return 0;
   };
   const scores=new Map(candidates.map(item=>[item,rank(item)]));
   candidates.sort((a,b)=>scores.get(b)-scores.get(a));
  }
  let reads=1;
  // Once a unique requested sale pack has a verified live price and enabled
  // cart row, the other package sizes do not affect this answer.
  const desiredRows=!filter&&request.kind==='SALE'&&core?.saleRowMatches&&core?.selectResult?
   items.filter(({raw})=>core.saleRowMatches(request,'GEOPHARM',raw)):[];
  const confirmed=()=>{
   if(desiredRows.length!==1||!desiredRows[0].raw.evidence.detail_confirmed)return false;
   const selected=core.selectResult(request,'GEOPHARM',{status:'OK',rows:items.map(x=>x.raw),...metadata});
   return selected.status==='AVAILABLE'&&selected.match_grade==='EXACT'&&selected.price>0;
  };
  for(const candidate of candidates){
   if(reads>=3||stopped()||confirmed())break;
   const current=currentItem(candidate.raw);if(!current||!candidate.raw.source_product_id)continue;
   const previous=detailFrame.contentDocument;
   guard();current.tr.click();reads++;
   const detail=await waitDetail(candidate.raw,previous);
   if(!detail)break;
   candidate.raw=detail;
  }
  if(stopped()==='CANCELLED')throw 'CANCELLED';
  return result('OK',items.map(x=>x.raw),metadata);
 }catch(error){return result(error==='CANCELLED'?'CANCELLED':error==='TIMEOUT'?'TIMEOUT':'FETCH_FAILED');}
}

