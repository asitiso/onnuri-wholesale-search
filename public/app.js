'use strict';
const $=id=>document.getElementById(id),Core=ProductCore;
const hosted=globalThis.location?.origin==='https://onnuri-wholesale-search.vercel.app';
let pcChannels={};
const monotonicNow=()=>globalThis.performance?.now()??Date.now();
let liveTiming=null;
const state={products:[],suppliers:[],selected:null,request:null,results:new Map(),streams:[],epoch:0,attempts:new Map(),shown:new Map(),expanded:new Set(),client:crypto.randomUUID()};
const labels={LOADING:'조회 중',UNVERIFIED:'미연동 · 실조회 미검증',AVAILABLE:'주문 가능',SOLD_OUT:'품절',PRICE_ONLY:'가격 확인 · 주문 여부 미확인',MATCH_REVIEW:'후보 확인',NO_RESULT:'검색 결과 없음',LOGIN_REQUIRED:'로그인 필요',FETCH_FAILED:'조회 실패',TIMEOUT:'응답 지연',CANCELLED:'이전 검색 취소'};
let recent=[];try{recent=JSON.parse(localStorage.getItem('wholesale-recent')||'[]');if(!Array.isArray(recent))recent=[];}catch{}
function element(tag,text,className){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;}
function connectionLink(){
 const link=element('a','도매 연결','site-link');link.href='#device-panel';
 link.onclick=event=>{event.preventDefault();$('device-panel').open=true;$('device-connect').focus();};
 return link;
}
function meta(p){return p.type==='SALE'?`판매약 · ${p.pack?p.pack.quantity+p.pack.unit:'포장 확인 필요'}`:`조제약 · ${p.code}`;}
function showRecent(){const box=$('recent-items');box.replaceChildren();for(const id of recent){const p=state.products.find(p=>p.id===id);if(!p)continue;const b=element('button',p.name);b.onclick=()=>select(p);box.append(b);}}
function suggestions(){const box=$('candidates');box.replaceChildren();const r=Engine.search(state.products,$('query').value);if($('query').value&&!r.length)box.append(element('p','목록에 없는 약도 검색 버튼 또는 Enter로 8개 도매에서 찾을 수 있습니다.','muted'));for(const item of r){const b=element('button',item.product.name,'candidate');b.append(element('span',(item.suggestion?'오타 후보 · ':'')+meta(item.product),'meta'));b.onclick=()=>select(item.product);box.append(b);}}
function packLabel(pack){return (pack.content?pack.content+' × ':'')+pack.quantity+pack.unit;}
function updateTiming(rows,loading) {
 if(!liveTiming || !rows.length)return;
 const now=(monotonicNow()-liveTiming.start)/1000;
 const hasProduct=rows.some(r=>r.status==='AVAILABLE'||(r.status==='SOLD_OUT'&&r.availability_basis!=='EMPTY_SEARCH_RULE'));
 if(hasProduct && liveTiming.first===null)liveTiming.first=now;
 if(!loading && liveTiming.last===null)liveTiming.last=now;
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
function select(p){state.selected=p;const request=Core.fromProduct(p,{client_id:state.client,attempt:crypto.randomUUID()});recent=[p.id,...recent.filter(id=>id!==p.id)].slice(0,20);try{localStorage.setItem('wholesale-recent',JSON.stringify(recent));}catch{}showRecent();begin(request);}
function searchInput(){const query=$('query').value.trim();if(!query)return;try{state.selected=null;begin(Core.normalizeRequest({query_text:query,client_id:state.client,attempt:crypto.randomUUID()}));}catch{$('notice').textContent='검색어는 1~120자로 입력해 주세요.';}}
function begin(request){closeStreams();state.epoch++;state.request=request;state.results=new Map(state.suppliers.map(s=>[s.id,{wholesale_id:s.id,name:s.name,status:'LOADING',price:null}]));state.shown.clear();state.expanded.clear();$('site-feedback').hidden=true;for(const s of state.suppliers)state.attempts.set(s.id,request.attempt);$('selection').hidden=false;$('title').textContent=state.selected?.name||request.query_text;$('identity').textContent=state.selected?meta(state.selected):request.kind==='DISPENSE'?'조제코드 검색 · 최소단위는 확인 후 표시':'자유 검색 · 도매 원문 상품과 포장을 확인해 주세요.';if(request.package_filter)$('identity').textContent+=' · 선택 포장 '+packLabel(request.package_filter);$('price-title').textContent=request.kind==='DISPENSE'?'확인용 최소단위 가격':'확정 포장 가격';$('difference-title').hidden=true;$('candidates').replaceChildren();render();connect(request);}
function retry(supplier,filter){liveTiming=null;const request=Core.normalizeRequest({...state.request,attempt:crypto.randomUUID(),...(filter?{candidate_filter:filter}:{candidate_filter:undefined})});state.attempts.set(supplier,request.attempt);const old=state.results.get(supplier);state.results.set(supplier,{wholesale_id:supplier,name:old.name,status:'LOADING',price:null});state.shown.delete(supplier);render();connect(request,supplier);}
function connect(request,supplier){
 if(hosted){
  for(const s of state.suppliers.filter(s=>!supplier||s.id===supplier)){
   if(!document.documentElement.dataset.onnuriExtension||pcChannels[s.id.toLowerCase()]!=='CHROME_CONNECTED'){
    state.results.set(s.id,{wholesale_id:s.id,name:s.name,status:'UNVERIFIED',error_category:'CHROME_BRIDGE_NOT_CONNECTED'});continue;
   }
   const timer=setTimeout(()=>{if(state.attempts.get(s.id)===request.attempt&&state.results.get(s.id)?.status==='LOADING'){state.results.set(s.id,{wholesale_id:s.id,name:s.name,status:'TIMEOUT',mode:'LIVE'});render();}},65000);
   state.streams.push({close:()=>clearTimeout(timer)});
   document.dispatchEvent(new CustomEvent('onnuri-search',{detail:JSON.stringify({supplier:s.id,request})}));
  }
  render();return;
 }
 const epoch=state.epoch;const url='/api/stream?request='+encodeURIComponent(JSON.stringify(request))+'&mode='+$('mode').value+(supplier?'&supplier='+encodeURIComponent(supplier):'');const stream=new EventSource(url);state.streams.push(stream);if($('mode').value==='live')stream.addEventListener('start',()=>{if(epoch===state.epoch&&typeof document.dispatchEvent==='function')document.dispatchEvent(new Event('central-search-start'));});stream.addEventListener('result',event=>{if(epoch!==state.epoch)return;const r=JSON.parse(event.data);if(state.attempts.get(r.wholesale_id)!==r.attempt)return;state.results.set(r.wholesale_id,r);render();});stream.addEventListener('done',()=>stream.close());stream.onerror=()=>{stream.close();if(epoch!==state.epoch)return;for(const [id,r] of state.results)if(r.status==='LOADING'&&(!supplier||id===supplier)&&state.attempts.get(id)===request.attempt)state.results.set(id,{...r,status:'FETCH_FAILED'});render();};
}
function candidateBox(r){const box=element('details',undefined,'supplier-candidates');box.open=state.expanded.has(r.wholesale_id);box.ontoggle=()=>{if(box.isConnected){if(box.open)state.expanded.add(r.wholesale_id);else state.expanded.delete(r.wholesale_id);}};const count=r.candidates.length,summary=element('summary',`${count}개 후보${Number.isInteger(r.total_count)?' / 전체 '+r.total_count+'개':''}${r.has_more||r.source_complete===false?' · 일부 결과 · 검색어/포장으로 좁혀 주세요':''}`);box.append(summary);const list=element('div');const shown=state.shown.get(r.wholesale_id)||20;
 for(const c of r.candidates.slice(0,shown)){const row=element('div',undefined,'supplier-candidate');row.append(element('strong',c.raw_name),element('span',[c.raw_manufacturer,c.raw_pack,c.seller,c.code_fields?.insurance_code].filter(Boolean).join(' · '),'candidate-meta'));const price=Number.isFinite(c.price)?c.price.toLocaleString('ko-KR')+'원'+(c.price_unit==='PACK'?' / '+(c.raw_pack||'포장'):c.price_unit==='MINIMUM'?' / 최소단위':' · 가격단위 확인 필요'):'상세 가격 미확인';const available=c.explicit_sold_out?'품절':c.orderable===true?'주문 가능':'미확인';row.append(element('span',available+(c.cart_ready?' · 담기 가능':'')),element('span',price,'candidate-price'));const verify=element('button',Number.isFinite(c.price)?'이 상품 확인':'상세 가격 확인');verify.onclick=()=>retry(r.wholesale_id,{supplier:r.wholesale_id,...(c.source_id?{source_id:c.source_id,...(r.wholesale_id==='HMP'&&c.seller?{row_fingerprint:c.row_fingerprint}:{})}:{row_fingerprint:c.row_fingerprint})});row.append(verify);if(c.package?.quantity&&c.package.unit){const pack=element('button',packLabel(c.package)+'로 좁히기');pack.onclick=()=>{const {quantity,unit,content}=c.package;begin(Core.normalizeRequest({...state.request,attempt:crypto.randomUUID(),candidate_filter:undefined,package_filter:{quantity,unit,...(content?{content}:{})}}));};row.append(pack);}list.append(row);}
 box.append(list);if(count>shown){const more=element('button','후보 20개 더 보기');more.onclick=()=>{state.shown.set(r.wholesale_id,shown+20);render();};box.append(more);}return box;
}
function siteAction(supplier, result) {
 const request=state.request, term=Core.planQueries(request)[0];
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
 link.title=supplier.name+' 탭으로 이동 · '+term+(request.context?.pack?' · '+packLabel(request.context.pack):'');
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
function render() {
 const body=$('rows'), mock=$('mode').value==='mock', rows=[...state.results.values()];
 const request=state.request, isDispense=request.kind==='DISPENSE';
 const comparable=rows.filter(r=>r.mode===(mock?'MOCK':'LIVE')&&r.status==='AVAILABLE'&&r.match_grade==='EXACT'&&Number.isFinite(r.price)&&r.price>0);
 // Only the same selected PMIT package can contribute to a cross-supplier comparison.
 const canCompare=request.kind==='SALE' && !!(request.package_filter||request.context?.pack) && comparable.length>=2 &&
  !comparable.some(r=>r.selected_candidate) && comparable.every(r=>r.price_basis==='VAT_INCLUDED'||r.price_basis==='VAT_EXCLUDED') &&
  new Set(comparable.map(r=>r.price_basis)).size===1;
 const minimum=canCompare?Math.min(...comparable.map(r=>r.price)):null;
 $('difference-title').hidden=!canCompare;body.replaceChildren();
 for(const r of rows){
  const tr=element('tr'), name=element('td',r.name);
  if(r.seller)name.append(element('small',r.seller,'confirmed-candidate'));
  if(r.confirmed_pack)name.append(element('small','확인 포장 '+r.confirmed_pack,'confirmed-candidate'));
  if(r.selected_candidate&&r.confirmed_candidate)name.append(element('small',r.confirmed_candidate.name+' · '+r.confirmed_candidate.pack,'confirmed-candidate'));
  if(r.mode==='LIVE'&&r.observed_at&&['AVAILABLE','SOLD_OUT','MATCH_REVIEW','PRICE_ONLY','NO_RESULT'].includes(r.status))name.title='도매 응답 '+new Date(r.observed_at).toLocaleString('ko-KR');
  let status=labels[r.status]||'미확인';
  if(r.error_category==='CHROME_BRIDGE_NOT_CONNECTED')status='미확인 · Chrome 연결 필요';
  if(r.status==='MATCH_REVIEW')status='미확인 · 상품 선택';
  if(r.availability_basis==='EMPTY_SEARCH_RULE')status='품절 처리 · 검색 결과 없음';
  tr.append(name,element('td',(mock?'모의 · ':'')+status,r.status==='AVAILABLE'?'available':r.status==='SOLD_OUT'?'sold-out':'muted'));
  const hasPrice=r.match_grade==='EXACT'&&Number.isFinite(r.price)&&r.price>0;
  tr.append(element('td',hasPrice?(mock?'모의 ':'')+r.price.toLocaleString('ko-KR')+'원'+(isDispense?'/'+(r.unit||'단위 미확인'):''):'—'));
  const delta=element('td');delta.hidden=!canCompare;
  if(canCompare&&comparable.includes(r))delta.textContent=r.price===minimum?'최저가':'+'+(r.price-minimum).toLocaleString('ko-KR')+'원';
  tr.append(delta);
  const actions=element('td',undefined,'row-actions');
  if(!mock)actions.append(element('span',r.cart_ready&&r.status==='AVAILABLE'?'담기 가능':r.status==='SOLD_OUT'?'품절':'담기 미확인',r.cart_ready?'available':'muted'));
  const retryButton=element('button','재조회');retryButton.disabled=r.status==='LOADING';retryButton.onclick=()=>retry(r.wholesale_id);actions.append(retryButton);
  const supplier=state.suppliers.find(s=>s.id===r.wholesale_id);
  if(!mock&&supplier?.site_url)actions.append(siteAction(supplier,r));
  tr.append(actions);body.append(tr);
  if(r.candidates?.length){const detail=element('tr'),cell=element('td');cell.colSpan=canCompare?5:4;cell.append(candidateBox(r));detail.append(cell);body.append(detail);}
 }
 const available=rows.filter(r=>r.status==='AVAILABLE').length,sold=rows.filter(r=>r.status==='SOLD_OUT').length,loading=rows.filter(r=>r.status==='LOADING').length;
 if(!mock && rows.length && rows.every(r=>r.error_category==='CHROME_BRIDGE_NOT_CONNECTED')){
  const summary=$('summary');
  summary.textContent='도매 '+rows.length+'곳 조회 미시작 · Chrome 확장을 연결해 주세요.';
  const again=element('button','연결 후 전체 재조회');
  again.type='button';
  again.onclick=()=>begin(Core.normalizeRequest({...request,attempt:crypto.randomUUID()}));
  summary.append(connectionLink(),again);
  return;
 }
 $('summary').textContent=(mock?'모의 검증 · ':'')+'주문 가능 '+available+'곳 · 품절 '+sold+'곳 · 미확인 '+(rows.length-available-sold-loading)+'곳'+(loading?' · 조회 중 '+loading+'곳':'')+(canCompare?' · 같은 포장 확정가 '+comparable.length+'곳 비교':isDispense?' · 가격은 상품 확인용':' · 가격 기준 확인 전 최저가 순위 없음');
 updateTiming(rows,loading);
}

$('query').oninput=suggestions;$('query').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();searchInput();}};$('search-button').onclick=searchInput;
$('mode').onchange=()=>{notice();if(state.request)begin(Core.normalizeRequest({...state.request,attempt:crypto.randomUUID()}));};
document.addEventListener?.('visibilitychange',()=>{
 if(document.visibilityState==='visible' && state.suppliers.length && $('mode').value==='live')notice();
});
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
  if(on.length<8)box.append(connectionLink());
 }).catch(()=>{if(version===noticeVersion && $('mode').value==='live')box.textContent='연결 상태 미확인 · 도매별 결과를 확인하세요.';});
}
document.addEventListener?.('onnuri-result',event=>{
 if(!hosted)return;
 let value;try{value=JSON.parse(event.detail);}catch{return;}
 const s=state.suppliers.find(s=>s.id===value.supplier);
 if(!s||!value.result||state.attempts.get(s.id)!==value.attempt||state.results.get(s.id)?.status!=='LOADING')return;
 state.results.set(s.id,{...value.result,wholesale_id:s.id,name:s.name,mode:'LIVE',observed_at:new Date().toISOString()});render();
});
const deviceHelp=()=>$('device-feedback').textContent='이 Chrome에 전용 확장 0.8.0을 설치하거나 기존 확장을 새로고침한 뒤 이 페이지를 새로고침하세요.';
$('device-connect').onclick=()=>{if(!document.documentElement.dataset.onnuriExtension)deviceHelp();else $('device-feedback').textContent='이 PC의 도매 연결을 확인하고 있습니다.';};
$('device-accounts').onclick=()=>{if(!document.documentElement.dataset.onnuriExtension)deviceHelp();};
document.addEventListener?.('onnuri-channel',event=>{
 const value=JSON.parse(event.detail);
 if(!value.ok){$('device-feedback').textContent='확장 연결에 실패했습니다. 페이지를 새로고침하고 다시 연결하세요.';return;}
 pcChannels=value.channels;
 $('device-feedback').textContent='이 PC 도매 연결 '+Object.values(pcChannels).filter(x=>x==='CHROME_CONNECTED').length+'/8곳';
 if(hosted)notice();else if(value.enabled)setTimeout(notice,850);
});
function askDevice(){document.dispatchEvent(new Event('onnuri-status'));}
document.addEventListener?.('onnuri-ready',askDevice);
if(document.documentElement?.dataset.onnuriExtension)askDevice();
if(hosted)$('mode').closest('label').hidden=true;
Promise.all([fetch(hosted?'/catalog.json':'/api/catalog').then(r=>r.json()),fetch(hosted?'/suppliers.json':'/api/suppliers').then(r=>r.json())]).then(([c,s])=>{state.products=c.products;state.suppliers=s;notice();showRecent();suggestions();}).catch(()=>{$('notice').textContent='상품 자료를 읽지 못했습니다. 화면을 새로고침하세요.';});



