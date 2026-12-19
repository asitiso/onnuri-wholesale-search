'use strict';
const $=id=>document.getElementById(id),Core=ProductCore;
const hosted=globalThis.location?.origin==='https://onnuri-wholesale-search.vercel.app';
let pcChannels={};
const cartStates=new Map();
const cartQuantities=new Map();
const selectedSellers=new Map();
let setupArmed=false;
try{setupArmed=sessionStorage.getItem('onnuri-setup')==='pending';}catch{}
function armSetup(armed){
 setupArmed=armed;
 try{if(armed)sessionStorage.setItem('onnuri-setup','pending');else sessionStorage.removeItem('onnuri-setup');}catch{}
}
function installed(){return !!document.documentElement?.dataset.onnuriExtension;}
function extensionAtLeast(minor,patch){
 const version=/^(\d+)\.(\d+)\.(\d+)$/.exec(document.documentElement?.dataset.onnuriExtension||'');
 return !!version&&(Number(version[1])>0||Number(version[2])>minor||Number(version[2])===minor&&Number(version[3])>=patch);
}
function saveWaitingSearch(){
 if(!hosted||!state.request)return;
 try{sessionStorage.setItem('onnuri-waiting-search',JSON.stringify({product:state.selected?.id,request:state.request,input:$('query').value}));}catch{}
}
function forgetWaitingSearch(){try{sessionStorage.removeItem('onnuri-waiting-search');}catch{}}
function restoreWaitingSearch(){
 if(!hosted)return;
 try{
  const item=JSON.parse(sessionStorage.getItem('onnuri-waiting-search'));
  if(!item)return;
  const request=Core.normalizeRequest({...item.request,client_id:state.client,attempt:crypto.randomUUID()});
  state.selected=state.products.find(product=>product.id===item.product)||null;
  $('query').value=typeof item.input==='string'?item.input:request.query_text;
  begin(request);
 }catch{forgetWaitingSearch();}
}
const monotonicNow=()=>globalThis.performance?.now()??Date.now();
let liveTiming=null;
const state={products:[],suppliers:[],selected:null,request:null,results:new Map(),streams:[],epoch:0,attempts:new Map(),requests:new Map(),shown:new Map(),expanded:new Set(),client:crypto.randomUUID()};
const labels={LOADING:'조회 중',UNVERIFIED:'미연동 · 실조회 미검증',AVAILABLE:'주문 가능',SOLD_OUT:'품절',PRICE_ONLY:'가격 확인 · 주문 여부 미확인',MATCH_REVIEW:'후보 확인',NO_RESULT:'검색 결과 없음',LOGIN_REQUIRED:'로그인 필요',FETCH_FAILED:'조회 실패',TIMEOUT:'응답 지연',CANCELLED:'이전 검색 취소'};
let recent=[];try{recent=JSON.parse(localStorage.getItem('wholesale-recent')||'[]');if(!Array.isArray(recent))recent=[];}catch{}
function element(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
function connectionLink(){
 const link=element('a','도매 연결','site-link');link.href='#device-panel';
 link.onclick=event=>{
  event.preventDefault();
  if(hosted&&!installed())armSetup(true);
  $('device-panel').open=true;($('device-connect').hidden?$('device-install'):$('device-connect')).focus();
 };
 return link;
}
function meta(p){return p.type==='SALE'?`판매약 · ${p.pack?packLabel(p.pack):'포장 선택 필요'}`:`조제약 · ${/^\d{9}$/.test(p.code||'')?p.code:'보험코드 미등록'}`;}
function showRecent(){
 const box=$('recent-items'),products=recent.map(id=>state.products.find(p=>p.id===id)).filter(Boolean);
 box.replaceChildren();$('recent').hidden=!products.length;
 const buttons=products.map(p=>{
  const b=element('button',p.name);b.title=p.name+' · '+meta(p);b.onclick=()=>select(p);box.append(b);return b;
 });
 const more=element('button',undefined,'recent-more');
 const show=expanded=>{
  box.className=expanded?'expanded':'';
  buttons.forEach((button,i)=>{button.hidden=!expanded&&i>=4;});
  more.textContent=expanded?'접기':'전체 '+buttons.length+'개';
  more.setAttribute?.('aria-expanded',String(expanded));
  more.onclick=()=>show(!expanded);
 };
 if(buttons.length>4)box.append(more);
 show(false);
}
function suggestions(){const box=$('candidates');box.replaceChildren();const r=Engine.search(state.products,$('query').value);if($('query').value&&!r.length)box.append(element('p','목록에 없는 약도 검색 버튼 또는 Enter로 8개 도매에서 찾을 수 있습니다.','muted'));for(const item of r){const b=element('button',item.product.name,'candidate');b.append(element('span',(item.suggestion?'오타 후보 · ':'')+meta(item.product),'meta'));b.onclick=()=>select(item.product);box.append(b);}}
function packLabel(pack){return (pack.content?pack.content+' × ':'')+pack.quantity+pack.unit;}
// Show one common choice per pack. A click always starts a new live search.
function showPackChoices(rows){
 const r=state.request,box=$('pack-choices');
 if(!box)return;
 box.hidden=true;box.replaceChildren();
 if(!state.selected&&(!r||r.kind==='QUERY'&&!r.package_filter)&&state.productChoices?.length){
  box.hidden=false;box.append(element('span','상품·포장 선택'));
  for(const p of state.productChoices){
   const choice=element('button',p.name);choice.type='button';
   choice.onclick=()=>{if(state.request===r){$('query').value=p.name;select(p);}};
   box.append(choice);
  }
  return;
 }
 if(r.kind!=='SALE'||!r.context?.manufacturer||r.package_filter||r.candidate_filter||!state.selected)return;
 if(r.context.pack){
  const counted=['정','캡슐'].includes(r.context.pack.unit);
  if(counted&&!rows.some(row=>row.different_pack))return;
  if(!counted&&(!globalThis.Otc?.alternativeProduct||!['g','ml'].includes(r.context.pack.unit)||
     rows.some(row=>row.status==='LOADING'||row.status==='AVAILABLE'||row.candidate_offer)))return;
  const alternatives=new Map();
  for(const row of rows){
   if(counted){
    for(const {pack} of row.alternatives||[]){
     if(pack.includes('×')||alternatives.has(pack))continue;
     const item=Otc.sibling(state.selected,pack,state.products);
     if(item)alternatives.set(pack,item);
    }
    continue;
   }
   if(row.mode!=='LIVE'||row.status!=='MATCH_REVIEW'||!row.review_reason?.includes('조회된 포장'))continue;
   for(const c of row.candidates||[]){
    const fill=Otc.listedFill(r,c);
    if(!fill||alternatives.has(packLabel(fill)))continue;
    const item=Otc.alternativeProduct(r,c,state.products);
    if(item)alternatives.set(packLabel(fill),item);
   }
  }
  if(!alternatives.size)return;
  box.hidden=false;box.append(element('span','다른 포장'));
  for(const [name,item] of alternatives){
   const choice=element('button',name+' 새로 검색');choice.type='button';
   choice.title=item.name+' · 8곳 실시간 조회';
   choice.onclick=()=>{if(state.request===r){$('query').value=item.name;select(item);}};
   box.append(choice);
  }
  return;
 }
 const options=new Map();
 for(const row of rows)for(const p of row.pack_choices||[])options.set(packLabel(p),p);
 if(!options.size)return;
 box.hidden=false;
 box.append(element('span','도매에서 찾은 포장'));
 for(const [name,p] of [...options].sort(([a],[b])=>a.localeCompare(b,'ko',{numeric:true})).slice(0,10)){
  const choice=element('button',name);choice.type='button';
  choice.title='이 포장으로 8곳 다시 조회';
  choice.onclick=()=>{
   if(state.request!==r)return;
   const next=Core.normalizeRequest({...r,context:{...r.context,pack:p},attempt:crypto.randomUUID()});
   begin(next);
   $('identity').textContent='판매약 · 선택 포장 '+name;
  };
  box.append(choice);
 }
}
function updateTiming(rows,loading) {
 if(!liveTiming || !rows.length)return;
 const now=(monotonicNow()-liveTiming.start)/1000;
 const hasProduct=rows.some(r=>r.status==='AVAILABLE'||(r.status==='SOLD_OUT'&&r.availability_basis!=='EMPTY_SEARCH_RULE'));
 if(hasProduct && liveTiming.first===null)liveTiming.first=now;
 if(!loading && !rows.some(row=>row.readingBundle) && liveTiming.last===null)liveTiming.last=now;
 const times=[];
 if(liveTiming.first!==null)times.push('첫 상품 확인 '+liveTiming.first.toFixed(2)+'초');
 if(liveTiming.last!==null)times.push('전체 응답 종료 '+liveTiming.last.toFixed(2)+'초');
 if(times.length)$('summary').textContent+=' · '+times.join(' · ');
}
function closeStreams(){
 for(const s of state.streams)s.close();
 state.streams=[];
 liveTiming=$('mode').value==='live'?{start:monotonicNow(),first:null,last:null}:null;
}
function select(p){state.selected=p;const request=(globalThis.Otc?.request||Core.fromProduct)(p,{client_id:state.client,attempt:crypto.randomUUID()});recent=[p.id,...recent.filter(id=>id!==p.id)].slice(0,20);try{localStorage.setItem('wholesale-recent',JSON.stringify(recent));}catch{}showRecent();begin(request);notice();}
function searchInput(){
 const query=$('query').value.trim();if(!query)return;
 try{
  const matches=Engine.search(state.products,query);
  const exact=matches.filter(m=>m.rank===1&&!m.suggestion);
  const product=matches.length===1&&!matches[0].suggestion?matches[0].product:exact.length===1&&exact[0].product.type==='SALE'?exact[0].product:null;
  if(product?.type==='DISPENSE'||product?.type==='SALE'){select(product);return;}
  if(matches.length>1&&matches.every(m=>m.product.type==='DISPENSE')&&!matches.some(m=>m.suggestion)){
   suggestions();$('notice').textContent='여러 조제약이 검색됐습니다. 목록에서 함량과 약품코드를 선택하세요.';return;
  }
  const meta={client_id:state.client,attempt:crypto.randomUUID()};
  const typed=query.length<=120?globalThis.Otc?.typed(query,meta,state.products):null;
  state.productChoices=matches.filter(m=>!m.suggestion&&m.product.type==='SALE').map(m=>m.product)
   .sort((a,b)=>Number(!!b.pack)-Number(!!a.pack)).slice(0,6);
  state.selected=null;
  if(!typed&&matches.every(m=>!m.suggestion&&m.product.type==='SALE')&&globalThis.Otc?.brandChoices?.(query,state.productChoices)){
   closeStreams();state.epoch++;state.attempts.clear();state.requests.clear();state.results.clear();
   state.request=null;forgetWaitingSearch();$('rows').replaceChildren();$('candidates').replaceChildren();
   $('selection').hidden=false;$('site-feedback').hidden=true;$('supplier-table').hidden=true;
   $('title').textContent=query;$('identity').textContent='';$('summary').textContent='상품과 포장을 선택하면 8곳을 조회합니다.';
   showPackChoices([]);return;
  }
  begin(typed||Core.normalizeRequest({query_text:query,...meta}));
 }catch{$('notice').textContent='검색어는 1~120자로 입력해 주세요.';}
}
function begin(request){closeStreams();state.epoch++;state.request=request;state.results=new Map(state.suppliers.map(s=>[s.id,{wholesale_id:s.id,name:s.name,status:'LOADING',price:null}]));state.shown.clear();state.expanded.clear();$('site-feedback').hidden=true;for(const s of state.suppliers)state.attempts.set(s.id,request.attempt);$('selection').hidden=false;$('title').textContent=state.selected?.name||request.context?.name||request.query_text;
 $('identity').textContent=state.selected?meta(state.selected):request.kind==='DISPENSE'?'조제약 · 보험코드 검색':
  request.kind==='SALE'&&request.context?.pack?'입력한 포장 · '+packLabel(request.context.pack)+' · '+(request.context.manufacturer||'제조사 확인 필요'):'자유 검색 · 도매 원문 상품과 포장을 확인해 주세요.';if(request.package_filter)$('identity').textContent+=' · 선택 포장 '+packLabel(request.package_filter);$('price-title').textContent=request.kind==='DISPENSE'?'도매 포장 · 가격':'포장 가격';$('difference-title').hidden=true;$('candidates').replaceChildren();render();connect(request);}
function retry(supplier,filter){liveTiming=null;const request=Core.normalizeRequest({...state.request,attempt:crypto.randomUUID(),...(filter?{candidate_filter:filter}:{candidate_filter:undefined})});state.attempts.set(supplier,request.attempt);const old=state.results.get(supplier);state.results.set(supplier,{wholesale_id:supplier,name:old.name,status:'LOADING',price:null});state.shown.delete(supplier);render();connect(request,supplier);}
// A direct portal search may have cleared Samwon's grid since the last
// app lookup. A confirmed empty response only shortens the wait for recovery.
let samwonWasEmpty=false;
function supplierLookup(request,id){
 const planned=globalThis.Otc?.lookup?.(request,id)||request;
 return extensionAtLeast(9,7)||!globalThis.Otc?planned:Otc.legacyLookup(planned,id);
}
function sendLookup(s,request,canRestart=true){
 const pending=state.results.get(s.id);
 const current=()=>state.attempts.get(s.id)===request.attempt&&state.results.get(s.id)===pending&&pending.status==='LOADING';
 const timer=setTimeout(()=>{if(current()){state.results.set(s.id,{wholesale_id:s.id,name:s.name,status:'TIMEOUT',mode:'LIVE'});render();}},65000);
 state.streams.push({close:()=>clearTimeout(timer)});
 const lookup=supplierLookup(request,s.id);
 if(s.id==='SAMWON'){
  const restartDelay=samwonWasEmpty?3800:8500;
  samwonWasEmpty=false;
  if(canRestart&&extensionAtLeast(9,9)&&request.kind==='SALE'&&
     !request.candidate_filter&&!request.package_filter&&Core.planQueries(lookup).length===1){
   // Superseding a pending direct lookup cancels its collector and reloads
   // the dedicated tab. Accept only the new attempt, even if the old one
   // finishes during recovery. Never infer an empty result from a delay.
   const restart=setTimeout(()=>{
    if(!current()||pending.received||!installed()||pcChannels.samwon!=='CHROME_CONNECTED')return;
    const next=Core.normalizeRequest({...request,attempt:crypto.randomUUID()});
    state.attempts.set(s.id,next.attempt);state.requests.set(s.id,next);
    pending.restarting=true;render();
    sendLookup(s,next,false);
   },restartDelay);
   state.streams.push({close:()=>clearTimeout(restart)});
  }
 }
 document.dispatchEvent(new CustomEvent('onnuri-search',{detail:JSON.stringify({supplier:s.id,request:lookup})}));
}
function connect(request,supplier){
 for(const s of state.suppliers)if(!supplier||s.id===supplier)state.requests.set(s.id,request);
 if(hosted){
  if(!supplier){
   if(!installed()||!Object.values(pcChannels).includes('CHROME_CONNECTED'))saveWaitingSearch();
   else forgetWaitingSearch();
  }
  for(const s of state.suppliers.filter(s=>!supplier||s.id===supplier)){
   if(!installed()||pcChannels[s.id.toLowerCase()]!=='CHROME_CONNECTED'){
    state.results.set(s.id,{wholesale_id:s.id,name:s.name,status:'UNVERIFIED',error_category:'CHROME_BRIDGE_NOT_CONNECTED'});continue;
   }
   sendLookup(s,request);
  }
  render();return;
 }
 const epoch=state.epoch;const url='/api/stream?request='+encodeURIComponent(JSON.stringify(request))+'&mode='+$('mode').value+(supplier?'&supplier='+encodeURIComponent(supplier):'');const stream=new EventSource(url);state.streams.push(stream);if($('mode').value==='live')stream.addEventListener('start',()=>{if(epoch===state.epoch&&typeof document.dispatchEvent==='function')document.dispatchEvent(new Event('central-search-start'));});stream.addEventListener('result',event=>{if(epoch!==state.epoch)return;const r=JSON.parse(event.data);if(state.attempts.get(r.wholesale_id)!==r.attempt)return;state.results.set(r.wholesale_id,r);render();});stream.addEventListener('done',()=>stream.close());stream.onerror=()=>{stream.close();if(epoch!==state.epoch)return;for(const [id,r] of state.results)if(r.status==='LOADING'&&(!supplier||id===supplier)&&state.attempts.get(id)===request.attempt)state.results.set(id,{...r,status:'FETCH_FAILED'});render();};
}
function candidateBox(r){const box=element('div',undefined,'supplier-candidates');const count=r.candidates.length,showTotal=Number.isInteger(r.total_count)&&(r.total_count>count||r.source_complete&&!r.has_more),summary=element('div',`${count}개 후보${showTotal?' / 전체 '+r.total_count+'개':''}${r.has_more||r.source_complete===false?' · 일부 결과 · 검색어/포장으로 좁혀 주세요':''}`, 'candidate-heading');box.append(summary);const list=element('div');const shown=state.shown.get(r.wholesale_id)||20;
 for(const [i,c] of r.candidates.slice(0,shown).entries()){
  const row=element('div',undefined,'supplier-candidate');
  const shopSale=state.request.kind==='SALE'&&r.wholesale_id==='THESHOP';
  const soldListing=shopSale&&c.explicit_sold_out;
  const other=r.other_capsule_counts&&r.alternatives[i];
  const otherCapsule=!!other;
  const spec=shopSale&&c.raw_spec&&c.raw_spec!=='-'?c.raw_spec:'';
  const metadata=[c.raw_manufacturer,spec,c.raw_pack,c.seller,c.hmp_item_code?'상품코드 '+c.hmp_item_code:'',c.code_fields?.insurance_code].filter(Boolean);
  row.append(element('strong',c.raw_name),element('span',metadata.join(' · '),'candidate-meta'));
  const unit=c.price_unit==='PACK'?' / '+(c.raw_pack||'포장'):c.price_unit==='MINIMUM'?' / 최소단위':' · 가격단위 확인 필요';
  const price=Number.isFinite(c.price)?(soldListing?'품절 표시가 ':'')+c.price.toLocaleString('ko-KR')+'원'+unit:'상세 가격 미확인';
  const available=otherCapsule&&other.listed?'다른 포장 · 목록만 확인':c.explicit_sold_out?'품절':c.orderable===true?'주문 가능':c.stock_signal==='ZERO'?
   ((r.zero_stock||other?.zero)&&c.evidence?.detail_confirmed?'현재 재고 없음':'현재 재고 없음 · 주문 미확인'):'미확인';
  row.append(element('span',available+(c.cart_ready&&!c.explicit_sold_out&&!r.different_pack?' · 담기 가능':'')),element('span',price,'candidate-price'));
  if(soldListing||otherCapsule||r.different_pack&&r.alternatives.some(a=>a.name===c.raw_name&&a.pack===c.raw_pack)){
   list.append(row);continue;
  }
  const dispensing=state.request.kind==='DISPENSE';
  const discoveredCode=state.request.kind!=='SALE'&&!/^\d{9}$/.test(state.request.context?.code||state.request.query_text)&&c.evidence?.fresh_list&&c.evidence.source_consistent&&/^\d{9}$/.test(c.code_fields?.insurance_code)?c.code_fields.insurance_code:null;
  if(discoveredCode){
   const byCode=element('button','이 보험코드로 8곳 조회');
   byCode.onclick=()=>{
    const context={...state.request.context,name:c.raw_name,code:discoveredCode};
    state.selected={...state.selected,type:'DISPENSE',name:c.raw_name,code:discoveredCode};
    begin(Core.normalizeRequest({...state.request,kind:'DISPENSE',query_text:discoveredCode,context,attempt:crypto.randomUUID(),candidate_filter:undefined}));
   };
   row.append(byCode);
  }
  if(!dispensing||!discoveredCode){
   const verify=element('button',Number.isFinite(c.price)?'이 상품 확인':'상세 가격 확인');
   verify.onclick=()=>retry(r.wholesale_id,{supplier:r.wholesale_id,...(c.source_id?{source_id:c.source_id,...(r.wholesale_id==='HMP'&&c.seller?{row_fingerprint:c.row_fingerprint}:{})}:{row_fingerprint:c.row_fingerprint})});
   row.append(verify);
  }
  const sized=state.request.kind==='SALE'&&['g','ml'].includes((state.request.package_filter||state.request.context?.pack)?.unit);
  if(c.package?.quantity&&c.package.unit&&(dispensing||!globalThis.Otc?.isBundle?.(c))&&!(sized&&c.package.quantity===1&&['개','관','병'].includes(c.package.unit))){
   const pack=element('button',dispensing?c.raw_pack+' 포장 보기':packLabel(c.package)+' 포장 검색');
   pack.onclick=()=>{
    const {quantity,unit,content}=c.package;
    begin(Core.normalizeRequest({...state.request,attempt:crypto.randomUUID(),candidate_filter:undefined,package_filter:{quantity,unit,...(!dispensing&&content?{content}:{})}}));
   };
   row.append(pack);
  }
  list.append(row);}
 box.append(list);if(count>shown){const more=element('button','후보 20개 더 보기');more.onclick=()=>{state.shown.set(r.wholesale_id,shown+20);render();};box.append(more);}return box;
}
function siteAction(supplier, result) {
 const request=state.request, term=Core.planQueries(globalThis.Otc?.lookup?.(request,supplier.id)||request)[0];
 const link=element('a',supplier.id==='THESHOP'?'도매몰 검색':'도매몰 열기','site-link');
 link.href=supplier.id==='THESHOP'?supplier.site_url+'&searchVal='+encodeURIComponent(term):supplier.site_url;
 link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';
 {
  link.setAttribute('data-supplier-search',supplier.id);link.setAttribute('data-query',term);
  link.setAttribute('data-by-code',String(request.kind==='DISPENSE'&&/^\d{9}$/.test(term)));
  if(supplier.id==='HMP' && result.selected_source_id)link.setAttribute('data-source-id',result.selected_source_id);
  if(supplier.id==='HMP' && result.offer_fingerprint)link.setAttribute('data-offer',result.offer_fingerprint);
  if(supplier.id==='HMP' && result.selected_candidate && result.confirmed_candidate && result.seller)link.setAttribute('data-offer',Core.rowFingerprint({...result.confirmed_candidate,seller:result.seller}));
 }
 link.title=supplier.name+' 탭으로 이동 · '+term+(request.package_filter?' · '+packLabel(request.package_filter):request.kind==='SALE'&&request.context?.pack?' · '+packLabel(request.context.pack):'');
 link.onclick=()=>{
  if(supplier.id==='THESHOP')return;
  const feedback=$('site-feedback'),epoch=state.epoch;
  feedback.hidden=false;
  const manual=()=>{if(epoch!==state.epoch)return;feedback.replaceChildren(element('span','도매몰 검색어 '));const field=element('input');field.readOnly=true;field.value=term;field.setAttribute('aria-label','도매몰에 입력할 검색어');feedback.append(field);};
  try{
   const pending=globalThis.navigator?.clipboard?.writeText(term);
   if(!pending){manual();return;}
   feedback.textContent='도매몰을 여는 중';
   pending.then(()=>{if(epoch===state.epoch)feedback.textContent='검색어 복사됨 · '+term;},manual);
  }catch{manual();}
 };
 return link;
}
function displayOffer(r,liveRequest){
 const original=state.requests.get(r.wholesale_id);
 if(globalThis.Otc)r=Otc.resolve(original?.candidate_filter?original:liveRequest,r);
 if(r.mode==='LIVE'&&r.status==='PRICE_ONLY'&&!r.package_offers?.length&&r.price&&r.candidates?.length){
  const rows=r.candidates.filter(c=>c.price===r.price&&(!r.selected_source_id||r.selected_source_id===c.source_id)&&
    (!r.confirmed_pack||r.confirmed_pack===c.raw_pack||r.confirmed_pack.endsWith(' · '+c.raw_pack))&&(!r.seller||c.seller===r.seller));
  if(rows.length===1&&rows[0].stock_signal==='ZERO'&&rows[0].supplier===r.wholesale_id&&rows[0].evidence?.fresh_list&&
     rows[0].evidence.source_consistent&&!rows[0].explicit_sold_out&&rows[0].orderable!==true){
    const verified=liveRequest.kind==='SALE'&&!original?.candidate_filter&&!r.selected_candidate&&r.match_grade==='EXACT'&&
     ['GEOYOUNG','GEOPHARM'].includes(r.wholesale_id)&&rows[0].evidence.detail_confirmed&&r.source_complete===true&&!r.has_more;
    return {...r,zero_stock:!!verified,review_reason:verified?'현재 재고 없음':'현재 재고 없음 · 주문 미확인',
     cart_ready:false,cart_item:null,cart_offers:[]};
   }
 }
 if(state.request.kind==='SALE'&&r.wholesale_id==='THESHOP'&&r.status==='SOLD_OUT'){
  // TheShop can publish its sold-out offers in several batches. A partial
  // list cannot establish a representative seller or a buyable price.
  const specs=new Set((r.candidates||[]).filter(c=>c.explicit_sold_out&&c.raw_pack===r.confirmed_pack&&
   c.evidence?.detail_confirmed&&c.evidence.fresh_list&&c.evidence.source_consistent&&c.raw_spec&&c.raw_spec!=='-').map(c=>c.raw_spec));
  const pack=specs.size===1&&r.confirmed_pack?[...specs][0]+' · '+r.confirmed_pack:r.confirmed_pack;
  return {...r,confirmed_pack:pack,price:null,seller:'',cart_item:null,cart_offers:[],cart_ready:false};
 }
 if(!r.cart_offers?.length)return r;
 const index=selectedSellers.get(state.attempts.get(r.wholesale_id)+'-'+r.wholesale_id)||0,choice=r.cart_offers[index];
 return choice?{...r,seller:choice.seller,price:r.package_offers?r.price:choice.price,cart_item:choice,offerIndex:index}:r;
}
function render() {
 const body=$('rows'), mock=$('mode').value==='mock';
 const request=state.request, isDispense=request.kind==='DISPENSE';
 const observations=[...state.results.values()];
 const eligible=id=>!state.requests.get(id)?.candidate_filter;
 const liveRequest=globalThis.Otc?.liveContext?.(request,observations,eligible,state.selected?.type==='SALE')||request;
 const verified=Core.corroborateSaleRows(liveRequest,observations,eligible);
 const rows=(globalThis.Otc?.corroborateStrength?.(liveRequest,verified,eligible)||verified).map(row=>displayOffer(row,liveRequest));
 showPackChoices(rows);
 // Only compare exact, orderable, live offers for the selected sales pack.
 // Displayed prices are not adjusted for tax, rebates or minimum quantities.
 const comparable=rows.filter(r=>r.mode===(mock?'MOCK':'LIVE')&&r.status==='AVAILABLE'&&r.match_grade==='EXACT'&&
  !r.selected_candidate&&!r.candidate_offer&&!state.requests.get(r.wholesale_id)?.candidate_filter&&
  Number.isSafeInteger(r.price)&&r.price>0);
 const pack=request.package_filter||request.context?.pack;
 const samePack=request.kind==='SALE'&&!!pack?.unit&&pack.quantity>0&&comparable.length>=2;
 const knownBases=comparable.map(r=>r.price_basis).filter(b=>b==='VAT_INCLUDED'||b==='VAT_EXCLUDED');
 const differentTax=samePack&&new Set(knownBases).size>1;
 const displayed=samePack&&knownBases.length<comparable.length;
 const canCompare=samePack&&!differentTax;
 const minimum=canCompare?Math.min(...comparable.map(r=>r.price)):null;
 const winners=canCompare?comparable.filter(r=>r.price===minimum):[];
 $('difference-title').textContent=displayed?'표시가 차액':'최저가와 차액';
 $('difference-title').hidden=!canCompare;body.replaceChildren();
 for(const r of rows){
  const tr=element('tr'), name=element('td',r.name);
  if(r.seller)name.append(element('small',r.seller,'confirmed-candidate'));
  if(r.confirmed_pack&&!isDispense){
   const strength=r.corroborated_strength&&!Engine.saleText?.(r.confirmed_pack)?.includes(r.corroborated_strength)?r.corroborated_strength+' · ':'';
   name.append(element('small','확인 포장 '+strength+r.confirmed_pack,'confirmed-candidate'));
  }
  if(r.selected_candidate&&r.confirmed_candidate)name.append(element('small',r.confirmed_candidate.name+' · '+r.confirmed_candidate.pack,'confirmed-candidate'));
  if(r.mode==='LIVE'&&r.observed_at&&['AVAILABLE','SOLD_OUT','MATCH_REVIEW','PRICE_ONLY','NO_RESULT','CANDIDATE_CONFIRMED'].includes(r.status))name.title='도매 응답 '+new Date(r.observed_at).toLocaleString('ko-KR');
  let status=r.status==='LOADING'&&(r.retrying||r.restarting)?'자동 재조회 중':labels[r.status]||'미확인';
  if(r.status==='TIMEOUT'&&r.search_stage){
   const stages={'supplier-tab':'도매 탭 열기','order-document':'주문 화면 열기','search-document':'검색 화면 열기','result-table':'상품표 응답',OFFER:'판매처 상세',OPTIONS:'검색 목록',READY:'검색창 준비',RESULT_WAIT:'상품표 응답',SEARCH_CLICKED:'검색 응답',controls:'검색창 준비','initial-frames':'주문 화면 준비',list:'검색 목록',detail:'상품 상세'};
   if(stages[r.search_stage])status='응답 지연 · '+stages[r.search_stage];
  }
  if(r.error_category==='CHROME_BRIDGE_NOT_CONNECTED')status='미확인 · Chrome 연결 필요';
  if(hosted&&r.wholesale_id==='THESHOP'&&!extensionAtLeast(9,7)&&request.kind==='SALE'&&
     (r.status==='TIMEOUT'&&r.search_stage==='OFFER'||r.status==='FETCH_FAILED'))status+=' · 확장 0.9.7에서 포장 재조회';
  if(hosted&&r.wholesale_id==='THESHOP'&&extensionAtLeast(9,7)&&!extensionAtLeast(9,9)&&
     request.kind==='SALE'&&r.status==='TIMEOUT'&&r.search_stage==='OFFER')status+=' · 확장 0.9.9에서 수출명 표기 지원';
  if(r.status==='MATCH_REVIEW')status='미확인 · 상품 선택';
  if(r.review_reason)status=r.review_reason;
  if(r.error_category==='ACTIVE_CART')status='도매몰에서 주문 화면 확인';
  if(r.status==='LOGIN_REQUIRED'&&r.loginReason){
   const reasons={HMP_LOGIN:'HMP 로그인 화면 유지 · 도매몰 안내 확인',WAIT:'로그인 재시도 대기 · 최대 5분',UNSAVED:'이 Chrome에 계정 미등록',FORM:'로그인 화면 확인 필요',MANUAL:'입력된 계정 확인 필요',ERROR:'자동 로그인 실행 오류',VERIFY:'로그인 결과·추가 인증 확인'};
   if(Object.hasOwn(reasons,r.loginReason))status=reasons[r.loginReason];
  }
  if(r.wholesale_id==='SEHWA'&&r.status==='LOGIN_REQUIRED'&&!r.loginReason)status='로그인 또는 세화 의약품 주문 화면 열기';
  if(r.candidate_offer)status='선택 후보 · '+(r.candidate_offer.status==='AVAILABLE'?'주문 가능':r.candidate_offer.status==='SOLD_OUT'?'품절':r.candidate_offer.stock_signal==='ZERO'?'현재 재고 없음 · 주문 미확인':'가격 확인');
  if(r.availability_basis==='EMPTY_SEARCH_RULE')status='검색 결과 없음 · 주문 여부 미확인';
  tr.append(name,element('td',(mock?'모의 · ':'')+status,r.status==='AVAILABLE'?'available':r.status==='SOLD_OUT'&&r.availability_basis!=='EMPTY_SEARCH_RULE'?'sold-out':'muted'));
  const hasPrice=r.match_grade==='EXACT'&&Number.isFinite(r.price)&&r.price>0;
  if(isDispense&&r.package_offers?.length){
   const cell=element('td');
   for(const offer of r.package_offers){
    const amount=Number.isFinite(offer.price)?offer.price.toLocaleString('ko-KR')+'원':'가격 미확인';
    const status=offer.status==='SOLD_OUT'?' · 품절':offer.status==='UNVERIFIED'?(offer.stock_signal==='ZERO'?' · 현재 재고 없음 · 주문 미확인':' · 주문 미확인'):'';
    cell.append(element('span',(mock?'모의 ':'')+offer.pack+' · '+amount+status,'pack-offer'));
   }
   tr.append(cell);
  }else if(!isDispense&&r.different_pack){
   const cell=element('td');
   for(const a of r.alternatives.slice(0,3)){
    const price=a.price?a.price.toLocaleString('ko-KR')+'원':r.readingBundle===a.pack?'묶음가 조회 중':a.listed?'목록에 표시':'가격 미확인';
    const stock=a.sold?'품절 · ':a.available?'주문 가능 · ':a.zero?'현재 재고 없음 · ':a.price?'주문 미확인 · ':'';
    cell.append(element('span',(a.name?a.name+' · ':'')+a.pack+' · '+stock+price,'pack-offer muted'));
   }
   tr.append(cell);
  }else if(!isDispense&&r.preview?.length){
   const cell=element('td');
   for(const item of r.preview.slice(0,3)){
    const price=item.price?item.price.toLocaleString('ko-KR')+'원':'가격 미확인';
    const stock=item.stock_signal==='ZERO'?'현재 재고 없음 · ':r.preview.length>1?(item.sold?'품절 · ':item.available?'주문 가능 · ':'주문 미확인 · '):'';
    const maker=r.review_reason?.includes('제조사')&&item.manufacturer?item.manufacturer+' · ':'';
    const label=(r.preview.length>1&&item.seller?item.seller+' · ':'')+(item.name?item.name+' · ':'');
    cell.append(element('span','후보 · '+label+maker+item.pack+' · '+stock+price,'pack-offer muted'));
   }
   if(r.preview.length>3)cell.append(element('small','외 '+(r.preview.length-3)+'개 · 후보 펼치기','muted'));
   tr.append(cell);
  }else tr.append(element('td',isDispense?'—':r.candidate_offer&&Number.isFinite(r.candidate_offer.price)?r.candidate_offer.price.toLocaleString('ko-KR')+'원 (선택 후보)':hasPrice?(mock?'모의 ':'')+r.price.toLocaleString('ko-KR')+'원':'—'));
  const delta=element('td');delta.hidden=!canCompare;
  if(canCompare&&comparable.includes(r)){
   if(r.price===minimum){
    delta.textContent=winners.length>1?'공동 최저가':'최저가';delta.className='best-price';
   }else delta.textContent='+'+(r.price-minimum).toLocaleString('ko-KR')+'원';
  }
  tr.append(delta);
  const actions=element('td',undefined,'row-actions');
  if(!mock&&r.cart_item){
   const attemptKey=state.attempts.get(r.wholesale_id)+'-'+r.wholesale_id;
   const key=r.cart_offers?.length?attemptKey+'-'+(r.offerIndex||0):attemptKey;
   if(r.cart_offers?.length){
    const sellers=element('select');sellers.setAttribute('aria-label',r.name+(isDispense?' 담을 포장·판매처':' 장바구니 판매처'));
    r.cart_offers.forEach((offer,index)=>{
     const option=element('option',[isDispense?Core.displayPack(offer.name,offer.pack):'',offer.seller,offer.price.toLocaleString('ko-KR')+'원'].filter(Boolean).join(' ')+(offer.min_order>1?' · 최소 '+offer.min_order+'포장':''));
     option.value=String(index);sellers.append(option);
    });
    sellers.value=String(r.offerIndex||0);sellers.onchange=()=>{
     selectedSellers.set(attemptKey,Number(sellers.value));if(selectedSellers.size>128)selectedSellers.delete(selectedSellers.keys().next().value);render();
    };actions.append(sellers);
   }
   const group=element('span',undefined,'cart-entry'),qty=element('input');
   const min=r.cart_item.min_order||1,step=r.cart_item.order_step||1;
   qty.type='number';qty.min=String(min);qty.max='999';qty.step=String(step);
   const limits=min>1||step>1?'최소 '+min+'포장 · '+step+'포장 단위':'';
   qty.value=cartQuantities.get(key)??(limits?'':'1');qty.placeholder=limits?'수량':'1';qty.title=limits||'포장 수량';
   qty.setAttribute('aria-label',r.name+' 담을 포장 수량');
   qty.oninput=()=>{cartQuantities.set(key,qty.value);if(cartQuantities.size>128)cartQuantities.delete(cartQuantities.keys().next().value);};
   const stateText=cartStates.get(key);
   const button=element('button',stateText==='added'?'담김':stateText==='pending'?'확인 중':stateText==='uncertain'?'장바구니 확인':'담기');button.type='button';
   button.setAttribute('data-cart-supplier',r.wholesale_id);button.setAttribute('data-cart-name',r.name);button.setAttribute('data-cart-item',JSON.stringify(r.cart_item));button.setAttribute('data-action-id',key);
   button.disabled=['added','pending','uncertain'].includes(stateText);
   qty.disabled=button.disabled;
   button.onclick=e=>{if(!extensionAtLeast(9,0)){e.stopPropagation();const note=$('site-feedback');note.hidden=false;note.textContent='도매 연결에서 확장을 갱신하고 이 검색 탭을 새로고침하세요.';}};
   group.append(qty,button);if(limits)group.append(element('small',limits,'confirmed-candidate'));actions.append(group);
  }else if(!mock&&r.preview?.length===1&&r.preview[0].verify){
   const confirm=element('button','이 상품 확인');confirm.type='button';
   confirm.onclick=()=>retry(r.wholesale_id,r.preview[0].verify);
   actions.append(confirm);
  }else if(!mock && r.status==='AVAILABLE')actions.append(element('span','담을 포장·판매처 선택','muted'));
  const retryButton=element('button','재조회');retryButton.disabled=r.status==='LOADING';retryButton.onclick=()=>retry(r.wholesale_id);actions.append(retryButton);
  const supplier=state.suppliers.find(s=>s.id===r.wholesale_id);
  if(!mock&&supplier?.site_url)actions.append(siteAction(supplier,r));
  tr.append(actions);body.append(tr);
  if(r.candidates?.length){
   const id=r.wholesale_id,detail=element('tr'),cell=element('td'),count=r.candidates.length;
   const partial=r.has_more||r.source_complete===false;
   const suffix=Number.isInteger(r.total_count)&&r.total_count>count?'/'+r.total_count:partial?' 일부':'';
   const toggle=element('button',undefined,'candidate-toggle');
   detail.id='offers-'+id;detail.className='candidate-detail';cell.colSpan=canCompare?5:4;
   toggle.type='button';toggle.setAttribute?.('aria-controls',detail.id);
   const update=()=>{
    const open=state.expanded.has(id);
    toggle.setAttribute?.('aria-expanded',String(open));
    toggle.textContent=(open?'▾ ':'▸ ')+'후보 '+count+suffix;
    toggle.title=r.name+' 후보 '+(open?'접기':'펼치기')+(partial?' · 일부 결과':'');
    detail.hidden=!open;
   };
   toggle.onclick=()=>{
    if(state.expanded.has(id))state.expanded.delete(id);else state.expanded.add(id);
    update();
   };
   update();actions.append(toggle);cell.append(candidateBox(r));detail.append(cell);body.append(detail);
  }
 }
 const available=rows.filter(r=>r.status==='AVAILABLE').length,sold=rows.filter(r=>r.status==='SOLD_OUT'&&r.availability_basis!=='EMPTY_SEARCH_RULE').length,loading=rows.filter(r=>r.status==='LOADING').length;
 const empty=rows.filter(r=>r.status==='NO_RESULT'||r.availability_basis==='EMPTY_SEARCH_RULE').length;
 if(!mock && rows.length && rows.every(r=>r.error_category==='CHROME_BRIDGE_NOT_CONNECTED')){
  const summary=$('summary');
  summary.textContent='도매 '+rows.length+'곳 조회 미시작 · Chrome 확장을 연결해 주세요.';
  const again=element('button','연결 후 전체 재조회');
  again.type='button';
  again.onclick=()=>begin(Core.normalizeRequest({...request,attempt:crypto.randomUUID()}));
  if(hosted){
   body.replaceChildren();$('supplier-table').hidden=true;
   summary.append(connectionLink());
  }else summary.append(connectionLink(),again);
  return;
 }
 $('supplier-table').hidden=false;
 const chosen=rows.filter(r=>r.candidate_offer).length;
 const different=rows.filter(r=>r.different_pack).length;
 const zero=rows.filter(r=>r.zero_stock).length;
 const unknown=rows.length-available-sold-empty-loading-chosen-different-zero;
 const packs=rows.filter(r=>r.pack_choices?.length).length;
 if(!mock&&packs&&!request.context?.pack&&!request.package_filter&&!chosen&&!available&&!sold){
  $('summary').textContent='포장 선택 전 · 포장 후보 '+packs+'곳'+(loading?' · 조회 중 '+loading+'곳':'')+' · 위에서 포장을 선택하면 8곳을 다시 조회합니다.';
  updateTiming(rows,loading);return;
 }
 const priceSummary=canCompare?
  ' · '+(loading?'현재 확인된 최저가 ':'최종 조회 최저가 ')+minimum.toLocaleString('ko-KR')+'원'+
   ' · '+(displayed?'표시가 ':'같은 포장 확정가 ')+comparable.length+'곳 비교'+
   (displayed?' · 부가세 포함 여부 미확인':knownBases[0]==='VAT_EXCLUDED'?' · 부가세 별도':'')+
   (winners.some(r=>r.cart_item?.min_order>1||r.cart_item?.order_step>1)?' · 최저가 주문 단위 확인':''):
  isDispense?' · 도매 포장가':differentTax?' · 부가세 기준이 달라 비교 제외':
   request.kind!=='SALE'||loading?'':!pack?' · 포장 선택 전 최저가 순위 없음':
    comparable.length===1?' · 비교 가능 1곳 · 최저가 순위 없음':' · 최저가 순위 없음';
 $('summary').textContent=(mock?'모의 검증 · ':'')+'주문 가능 '+available+'곳 · 품절 '+sold+'곳'+
  (zero?' · 재고 없음 '+zero+'곳':'')+(empty?' · 검색 결과 없음 '+empty+'곳':'')+
  (different?' · 다른 포장 '+different+'곳':'')+' · 미확인 '+unknown+'곳'+(chosen?' · 별도 선택 후보 확인 '+chosen+'곳':'')+(loading?' · 조회 중 '+loading+'곳':'')+
  (request.kind==='SALE'&&!request.context?.manufacturer&&liveRequest.context?.manufacturer?' · 도매 확인 제조사 '+liveRequest.context.manufacturer:'')+priceSummary;
 updateTiming(rows,loading);
}

$('query').oninput=suggestions;$('query').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();searchInput();}};$('search-button').onclick=searchInput;
$('mode').onchange=()=>{notice();if(state.request)begin(Core.normalizeRequest({...state.request,attempt:crypto.randomUUID()}));};
document.addEventListener?.('visibilitychange',()=>{
 if(document.visibilityState==='visible' && state.suppliers.length && $('mode').value==='live'){
  if(hosted&&installed())askDevice();else notice();
 }
});
globalThis.addEventListener?.('focus',()=>{if(hosted&&installed())askDevice();});
let noticeVersion=0;
function notice(){
 const version=++noticeVersion;
 const box=$('notice'),mock=$('mode').value==='mock';
 box.classList.toggle('mock',mock);
 box.textContent=mock?'모의 검증 · 예시 가격과 상태':'8개 도매 연결 확인 중';
 if(mock)return;
 (hosted?Promise.resolve(pcChannels):fetch('/api/connection-status').then(r=>r.json())).then(data=>{
  if(version!==noticeVersion || $('mode').value!=='live')return;
  const names={baekje:'백제',boksan:'복산',geoyoung:'지오영',sehwa:'세화',samwon:'삼원',geopharm:'지오팜',hmp:'HMP',theshop:'더샵'};
  const on=Object.keys(names).filter(k=>data[k]==='CHROME_CONNECTED').map(k=>names[k]);
  box.textContent=on.length?on.join('·')+' Chrome 연결 ('+on.length+'/8) · 로그인 여부는 도매별 조회에서 확인합니다.':'Chrome 연결 0/8곳 · 실조회하려면 이 PC의 확장을 연결해 주세요.';
  if(hosted&&!installed()){
   box.textContent='이 Chrome에서 도매 확장을 찾지 못했습니다.';
   const start=connectionLink();start.textContent='확장 설치 · 도매 연결';box.append(start);return;
  }
  if(hosted&&!on.length)box.textContent='확장 설치됨 · 이 PC에서 8개 도매를 연결하세요.';
  if(on.length<8)box.append(connectionLink());
 }).catch(()=>{if(version===noticeVersion && $('mode').value==='live')box.textContent='연결 상태 미확인 · 도매별 결과를 확인하세요.';});
}
function requestSupplierDetail(supplier,request){
 return new Promise(resolve=>{
  const finish=value=>{clearTimeout(timer);document.removeEventListener('onnuri-result',receive);resolve(value);};
  const receive=event=>{
   let reply;try{reply=JSON.parse(event.detail);}catch{return;}
   if(reply.supplier===supplier&&reply.attempt===request.attempt)finish(reply.result);
  };
  const timer=setTimeout(()=>finish(null),13000);
  document.addEventListener('onnuri-result',receive);
  state.streams.push({close:()=>finish(null)});
  document.dispatchEvent(new CustomEvent('onnuri-search',{detail:JSON.stringify({supplier,request})}));
 });
}
// In 0.9.0/1 TheShop fails on an unfiltered insurance-code lookup before
// reading offers. Use pack sizes from this search as hints, then require
// TheShop's own fresh code, selling pack, price and availability for each.
async function recoverShopPackages(request,original){
 const current=()=>state.attempts.get('THESHOP')===request.attempt&&state.results.get('THESHOP')?.status==='LOADING';
 const hints=new Map(),seen=new Set(),candidates=[];
 const peers=()=>[...state.results.values()].filter(r=>r.wholesale_id!=='THESHOP');
 const until=Date.now()+4800;
 for(;;){
  if(!current())return original;
  for(const peer of peers()){
   for(const c of peer.candidates||[]){
    if(c.code_fields?.insurance_code!==request.query_text||!c.evidence?.fresh_list||!c.evidence.source_consistent||!c.package?.quantity||!c.package.unit)continue;
    const pack={quantity:c.package.quantity,unit:c.package.unit};
    hints.set(JSON.stringify(pack),pack);
   }
  }
  const next=[...hints].find(([key])=>!seen.has(key));
  if(next&&seen.size<4){
   const [key,pack]=next;seen.add(key);
   const subset=await requestSupplierDetail('THESHOP',Core.normalizeRequest({...request,attempt:crypto.randomUUID(),package_filter:pack}));
   if(!current())return original;
   if(subset&&['MATCH_REVIEW','AVAILABLE','PRICE_ONLY','SOLD_OUT'].includes(subset.status))candidates.push(...(subset.candidates||[]));
   else if(!subset||['LOGIN_REQUIRED','TIMEOUT','CANCELLED'].includes(subset.status))return candidates.length?partial():subset||original;
   continue;
  }
  if(seen.size>=4||Date.now()>=until||!peers().some(r=>r.status==='LOADING'))break;
  await new Promise(resolve=>setTimeout(resolve,120));
 }
 return candidates.length?partial():original;
 function partial(){return {status:'MATCH_REVIEW',source_complete:false,has_more:true,candidates};}
}
async function completeHmpPacks(request,initial){
 if(!/^\d{9}$/.test(request.query_text))return initial;
 const rows=[...initial.candidates],packs=new Set(rows.filter(c=>c.code_fields?.insurance_code===request.query_text&&c.evidence?.detail_confirmed).map(c=>c.raw_pack));
 const remaining=rows.filter(c=>c.source_id&&c.raw_pack&&!packs.has(c.raw_pack)&&!c.evidence?.detail_confirmed);
 let reads=0;
 for(const c of remaining){
  if(reads===3||state.attempts.get('HMP')!==request.attempt)break;
  if(packs.has(c.raw_pack))continue;
  reads++;
  const more=await requestSupplierDetail('HMP',Core.normalizeRequest({...request,attempt:crypto.randomUUID(),candidate_filter:{supplier:'HMP',source_id:c.source_id}}));
  const verified=more?.candidates?.filter(row=>row.source_id===c.source_id&&row.raw_pack===c.raw_pack&&
   row.code_fields?.insurance_code===request.query_text&&row.evidence?.detail_confirmed&&row.evidence.fresh_list&&row.evidence.source_consistent)||[];
  if(!verified.length)continue;
  packs.add(c.raw_pack);rows.splice(rows.indexOf(c),1,...verified);
 }
 return {...initial,candidates:rows};
}
document.addEventListener?.('onnuri-result',async event=>{
 if(!hosted)return;
 let value;try{value=JSON.parse(event.detail);}catch{return;}
 const s=state.suppliers.find(s=>s.id===value.supplier);
 if(!s||!value.result||state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)?.status!=='LOADING')return;
 if(state.results.get(s.id)?.retrying)return;
 if(s.id==='SAMWON'){
  if(state.results.get(s.id).received)return;
  state.results.get(s.id).received=true;
 }
 const request=state.requests.get(s.id);
 // Older extensions already send raw supplier packs and provenance with every
 // fresh result. Grade those candidates on the site as well so existing PCs
 // use the same code and pricing rules immediately after a page refresh.
 let incoming=value.result;
 // One retry of a failed, read-only initial lookup. A new search cancels
 // the wait. Never retry a cart action, login, missing item or timed-out site.
 if(s.id==='BAEKJE'&&request===state.request&&!request.candidate_filter&&incoming.status==='FETCH_FAILED'&&
    !incoming.error_category&&!incoming.candidates?.length&&liveTiming&&monotonicNow()-liveTiming.start<12000){
  const pending=state.results.get(s.id);
  pending.retrying=true;render();
  const retryRequest=Core.normalizeRequest({...request,attempt:crypto.randomUUID()});
  const fresh=await requestSupplierDetail(s.id,supplierLookup(retryRequest,s.id));
  if(state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)!==pending)return;
  incoming=fresh||{status:'TIMEOUT',search_stage:'result-table'};
 }
 if(s.id==='THESHOP'&&incoming.status==='FETCH_FAILED'&&globalThis.Otc){
  const unfiltered=Otc.shopDetailRequest(request);
  if(unfiltered){
   const more=await requestSupplierDetail(s.id,Core.normalizeRequest({...unfiltered,attempt:crypto.randomUUID()}));
   if(state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)?.status!=='LOADING')return;
   if(more?.candidates?.length||more?.status==='LOGIN_REQUIRED')incoming=more;
  }
 }
 if(request?.kind==='SALE'&&globalThis.Otc&&incoming.source_complete===true&&!incoming.has_more&&!incoming.candidates?.length&&
    (incoming.status==='NO_RESULT'||incoming.availability_basis==='EMPTY_SEARCH_RULE')){
  const term=Otc.fallback(request);
  if(term){
   const next=Core.normalizeRequest({...request,query_text:term,attempt:crypto.randomUUID()});
   const attempt=state.attempts.get(s.id);
   const more=await requestSupplierDetail(s.id,next);
   if(state.attempts.get(s.id)!==attempt||state.results.get(s.id)?.status!=='LOADING')return;
   incoming=more||{status:'TIMEOUT',search_stage:'RESULT_WAIT'};
  }
 }
 if(s.id==='THESHOP'&&request?.kind==='DISPENSE'&&!request.package_filter&&!request.candidate_filter&&incoming.status==='FETCH_FAILED'&&extensionAtLeast(9,0)&&!extensionAtLeast(9,2)){
  incoming=await recoverShopPackages(request,incoming);
  if(state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)?.status!=='LOADING')return;
 }
 if(s.id==='HMP'&&request?.kind==='DISPENSE'&&!request.package_filter&&!request.candidate_filter&&incoming.candidates?.length&&
    ['AVAILABLE','MATCH_REVIEW','PRICE_ONLY','SOLD_OUT'].includes(incoming.status)&&extensionAtLeast(9,0)&&!extensionAtLeast(9,2)){
  incoming=await completeHmpPacks(request,incoming);
  if(state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)?.status!=='LOADING')return;
 }
 const result=request?.kind==='DISPENSE'?Core.dispenseResult(request,s.id,incoming):
  request?.kind==='SALE'?Core.supplementSaleResult(request,s.id,incoming):incoming;
 const row={...result,wholesale_id:s.id,name:s.name,mode:'LIVE',observed_at:new Date().toISOString()};
 if(s.id==='SAMWON')samwonWasEmpty=row.status==='NO_RESULT'&&row.source_complete&&!row.has_more&&row.total_count===0;
 const bundle=globalThis.Otc?.missingBundle?.(request,row);
 if(bundle)row.readingBundle=bundle.label;
 state.results.set(s.id,row);render();
 if(bundle){
  const c=bundle.candidate;
  const detail=Core.normalizeRequest({...request,attempt:crypto.randomUUID(),candidate_filter:{supplier:s.id,source_id:c.source_id}});
  const extra=await requestSupplierDetail(s.id,detail);
  if(state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)!==row)return;
  const matches=extra?.candidates?.filter(item=>item.supplier===s.id&&item.source_id===c.source_id&&
   item.row_fingerprint===c.row_fingerprint&&item.raw_name===c.raw_name&&item.raw_pack===c.raw_pack&&
   item.raw_manufacturer===c.raw_manufacturer&&item.evidence?.detail_confirmed&&item.evidence.fresh_list&&item.evidence.source_consistent);
  if(matches?.length===1&&['MATCH_REVIEW','CANDIDATE_CONFIRMED','PRICE_ONLY','AVAILABLE','SOLD_OUT'].includes(extra.status))
   row.candidates=row.candidates.map(item=>item===c?matches[0]:item);
  delete row.readingBundle;render();
 }
});
document.addEventListener?.('onnuri-cart-message',event=>{
 const result=JSON.parse(event.detail);
 if(result.actionId){
  if(result.state==='unsent')cartStates.delete(result.actionId);else cartStates.set(result.actionId,result.state);
  if(cartStates.size>128)cartStates.delete(cartStates.keys().next().value);
  if(state.request)render();
 }
 const output=$('site-feedback');output.hidden=false;output.textContent=result.message;
});
function setupControls(){
 const ready=installed();
 $('install-steps').hidden=ready&&extensionAtLeast(9,5);
 $('device-connect').hidden=!ready;$('device-accounts').hidden=!ready;
}
setupControls();
$('device-panel').addEventListener?.('toggle',()=>{if(hosted&&$('device-panel').open&&!installed())armSetup(true);});
const deviceHelp=()=>$('device-feedback').textContent='이 화면에서 확장을 받고 Chrome에 추가하세요. 설치가 끝나면 연결을 이어갑니다.';
$('device-install').onclick=()=>{armSetup(true);$('device-feedback').textContent='설치를 기다리고 있습니다. Chrome에 추가하면 이 화면에서 연결을 이어갑니다.';};
$('copy-extensions').onclick=async()=>{try{await navigator.clipboard.writeText('chrome://extensions');$('device-feedback').textContent='Chrome 주소창에 붙여넣으세요.';}catch{$('device-feedback').textContent='Chrome 주소창에 chrome://extensions 를 입력하세요.';}};
$('device-connect').onclick=()=>{if(!document.documentElement.dataset.onnuriExtension)deviceHelp();else $('device-feedback').textContent='이 PC의 도매 연결을 확인하고 있습니다.';};
$('device-accounts').onclick=()=>{if(!document.documentElement.dataset.onnuriExtension)deviceHelp();};
document.addEventListener?.('onnuri-channel',event=>{
 const value=JSON.parse(event.detail);
 if(!value.ok){$('device-feedback').textContent='확장과 통신이 끊겼습니다. 이 검색 탭을 새로고침해 주세요.';return;}
 const wasOnline=Object.values(pcChannels).includes('CHROME_CONNECTED');
 pcChannels=value.channels;setupControls();
 const onlineCount=Object.values(pcChannels).filter(x=>x==='CHROME_CONNECTED').length;
 $('device-feedback').textContent='이 PC 도매 연결 '+onlineCount+'/8곳'+(installed()?' · 사용 중인 확장 '+document.documentElement.dataset.onnuriExtension:'')+(value.enabled&&onlineCount<8?' · 남은 사이트의 Chrome 접근을 허용하세요.':'')+(installed()&&!extensionAtLeast(9,15)?' · HMP 로그인 개선을 적용하려면 확장 0.9.15로 갱신하세요.':'');
 if(hosted)$('device-connect').textContent=value.enabled?(onlineCount===8?'연결 다시 확인':'남은 '+(8-onlineCount)+'곳 접근 허용'):'8개 도매 연결';
 if(hosted&&setupArmed&&!value.enabled){document.dispatchEvent(new Event('onnuri-resume-install'));return;}
 if(value.enabled&&onlineCount)armSetup(false);
 if(hosted&&onlineCount&&state.request&&state.results.size){
  const blocked=[...state.results.values()].filter(r=>r.error_category==='CHROME_BRIDGE_NOT_CONNECTED'&&pcChannels[r.wholesale_id.toLowerCase()]==='CHROME_CONNECTED');
  if(!wasOnline&&blocked.length&&[...state.results.values()].every(r=>r.error_category==='CHROME_BRIDGE_NOT_CONNECTED'))begin(Core.normalizeRequest({...state.request,attempt:crypto.randomUUID()}));
  else for(const row of blocked)retry(row.wholesale_id);
 }
 if(hosted)notice();else if(value.enabled)setTimeout(notice,850);
});
function askDevice(){document.dispatchEvent(new Event('onnuri-status'));}
document.addEventListener?.('onnuri-ready',()=>{setupControls();askDevice();});
if(document.documentElement?.dataset.onnuriExtension)askDevice();
if(hosted)$('mode').closest('label').hidden=true;
Promise.all([fetch(hosted?'/catalog.json':'/api/catalog').then(r=>r.json()),fetch(hosted?'/suppliers.json':'/api/suppliers').then(r=>r.json())]).then(([c,s])=>{state.products=globalThis.Otc?c.products.map(Otc.prepare):c.products;state.suppliers=s;notice();showRecent();suggestions();restoreWaitingSearch();}).catch(()=>{$('notice').textContent='상품 자료를 읽지 못했습니다. 화면을 새로고침하세요.';});



