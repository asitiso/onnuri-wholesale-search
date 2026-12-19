importScripts('boksan-page.js');
importScripts('product-core.js');
importScripts('geoyoung-page.js');
importScripts('sehwa-page.js');
importScripts('samwon-page.js');
importScripts('geopharm-page.js');
importScripts('geopharm-navigation.js');
importScripts('hmp-page.js');
importScripts('theshop-page.js');
importScripts('search-viewport.js');
const watchSearchViewport=createSearchViewport(chrome);
const BASE='http://127.0.0.1:4318';const busy=new Set(),running=new Map();let timer;
const suppliers={BAEKJE:{origin:'https://ibjp.co.kr',url:'https://ibjp.co.kr/dist/comOrd',key:'baekjeTabId'},BOKSAN:{origin:'https://wos.nicepharm.com',url:'https://wos.nicepharm.com/Service/Order/Order.asp?mn=1',key:'boksanTabId'},GEOYOUNG:{origin:'https://bpm.geoweb.kr',url:'https://bpm.geoweb.kr/',key:'geoyoungTabId'},SEHWA:{origin:'https://esehwa.co.kr',url:'https://esehwa.co.kr/contents/order/order.asp',key:'sehwaTabId'},SAMWON:{origin:'https://www.pharmbox.co.kr',url:'https://www.pharmbox.co.kr/',key:'samwonTabId'},GEOPHARM:{origin:'https://orderpharm.geo-pharm.com',url:'https://orderpharm.geo-pharm.com/pharmorder/order.php',key:'geopharmTabId'}};
suppliers.HMP={origin:'https://www.hmpmall.co.kr',url:'https://www.hmpmall.co.kr/home.do',key:'hmpTabId'};
suppliers.THESHOP={origin:'https://the.shop.co.kr',url:'https://the.shop.co.kr/',key:'theshopTabId'};
async function api(route,token,body){const r=await fetch(BASE+route,{method:body?'POST':'GET',headers:{'X-Bridge-Token':token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});if(!r.ok)throw Error('bridge');return r.json();}
function boundResponse(response){const value={...response,rows:Array.isArray(response.rows)?response.rows.slice(0,200):[]};let truncated=(response.rows?.length||0)>200;const bytes=text=>new TextEncoder().encode(text).length;while(value.rows.length&&bytes(JSON.stringify(value))>126000){value.rows.pop();truncated=true;}if(bytes(JSON.stringify(value))>126000)return {status:'FETCH_FAILED',rows:[],source_complete:false,has_more:true};if(truncated){value.source_complete=false;value.has_more=true;if(!value.rows.length)value.status='FETCH_FAILED';}return value;}
// Only static enums and bounded elapsed time cross the BAEKJE diagnostic boundary.
function recordSamwonProgress(message,sender){
 try{
  const stages=['SUPPLIER_TAB','TAB_COMMIT_WAIT','RESET_WAIT','INJECT','READY_CONTROLS','INITIAL_LIST','RESULT_WAIT'],owner=running.get('SAMWON');
  if(!owner||owner.cancelled||!Number.isFinite(owner.samwonExpiresAt)||Date.now()>=owner.samwonExpiresAt||message?.kind!=='samwon-progress'||message.job_id!==owner.id||!Number.isInteger(message.round)||message.round<1||message.round!==owner.samwonTraceRound||Object.keys(message).some(key=>!['kind','job_id','round','stage','mask'].includes(key)))return false;
  if(sender?.id!==chrome.runtime.id||sender.frameId!==0||sender.tab?.id!==owner.tabId)return false;
  const url=new URL(sender.url);if(url.origin!=='https://www.pharmbox.co.kr'||url.pathname!=='/')return false;
  const previous=owner.samwonTrace||{stage:'INJECT',mask:0,count:0};
  if(!['READY_CONTROLS','INITIAL_LIST','RESULT_WAIT'].includes(message.stage)||stages.indexOf(message.stage)<stages.indexOf(previous.stage)||!Number.isInteger(message.mask)||message.mask<0||message.mask>1023||(previous.mask|message.mask)!==message.mask||previous.count>=16)return false;
  owner.samwonTrace={stage:message.stage,mask:message.mask,count:previous.count+1};return true;
 }catch{return false;}
}
function samwonDiagnostic(owner,elapsed){
 const trace=owner?.samwonTrace;return {sw_diagnostic_stage:['SUPPLIER_TAB','TAB_COMMIT_WAIT','RESET_WAIT','INJECT','READY_CONTROLS','INITIAL_LIST','RESULT_WAIT'].includes(trace?.stage)?trace.stage:'SUPPLIER_TAB',sw_diagnostic_mask:Number.isInteger(trace?.mask)&&trace.mask>=0&&trace.mask<=1023?trace.mask:0,sw_diagnostic_elapsed_ms:Number.isFinite(elapsed)?Math.min(60000,Math.max(0,Math.floor(elapsed))):0};
}
async function waitSamwonCommittedTab(tab,deadline,owner){
 const guard=()=>{if(!owner||owner.cancelled||running.get('SAMWON')!==owner)throw failure('CANCELLED');if(Date.now()>=deadline)throw failure('TIMEOUT');};
 guard();
 // tabs.create may return before its first URL commits. A pending URL is
 // never proof of the current document; wait for tabs.get's committed URL.
 while(!tab.url||tab.url==='about:blank'){
  await new Promise(resolve=>setTimeout(resolve,100));guard();
  tab=await chrome.tabs.get(tab.id);guard();
 }
 return tab;
}
function baekjeDiagnostic(value,stage,reason,elapsed){
 const output={diagnostic_stage:stage,diagnostic_reason:reason,diagnostic_elapsed_ms:Number.isFinite(elapsed)?Math.min(60000,Math.max(0,Math.floor(elapsed))):0};
 try{
  if(['RESET_WAIT','INJECT','READY','SEARCH_CLICKED','RESULT_WAIT'].includes(value?.diagnostic_stage))output.diagnostic_stage=value.diagnostic_stage;
  if(['RESET_FAILED','INJECTION_ERROR','READY_MISSING','ORIGIN_MISMATCH','LOGIN_REQUIRED','QUERY_CHANGED','HEADER_MISMATCH','EMPTY_UNCONFIRMED','TABLE_REPLACED','NO_MUTATION','NOT_STABLE','DEADLINE','CANCELLED','COMPLETE'].includes(value?.diagnostic_reason))output.diagnostic_reason=value.diagnostic_reason;
  if(Number.isInteger(value?.diagnostic_elapsed_ms)&&value.diagnostic_elapsed_ms>=0&&value.diagnostic_elapsed_ms<=60000)output.diagnostic_elapsed_ms=value.diagnostic_elapsed_ms;
  if(Number.isInteger(value?.diagnostic_flags)&&value.diagnostic_flags>=0&&value.diagnostic_flags<=1023)output.diagnostic_flags=value.diagnostic_flags;
 }catch{/* Optional diagnostics never replace the supplier outcome. */}
 return output;
}
function validBaekjeDiagnostic(value){
 try{const safe=baekjeDiagnostic(value,'','',0);return !!safe.diagnostic_stage&&!!safe.diagnostic_reason&&Number.isInteger(value.diagnostic_elapsed_ms)&&value.diagnostic_elapsed_ms>=0&&value.diagnostic_elapsed_ms<=60000;}catch{return false;}
}
async function searchPage(query,deadline=Date.now()+25000,prepared=false,expectedJobId,freshDocument=false){
 const jobGuard=globalThis.__centralSearchJob;
 const cancelled=()=>jobGuard?.cancelled||globalThis.__centralSearchJob!==jobGuard;
 // Temporary local-console diagnostics: timings/booleans only, never query,
 // table text, prices, stock, account data, URLs, or credentials.
 const traceStart=Date.now();let diagnosticStage='INJECT',diagnosticFlags=0,recordState=()=>diagnosticFlags;
 try{if(document.visibilityState==='visible')diagnosticFlags|=1;}catch{}
 const reply=(value,reason)=>({...value,diagnostic_stage:diagnosticStage,diagnostic_reason:reason,diagnostic_elapsed_ms:Math.max(0,Math.floor(Date.now()-traceStart)),diagnostic_flags:recordState()});
 const fail=(status,reason)=>reply({status,rows:[]},reason);
 const trace=(stage,details={})=>{try{console.info('[central-baekje-trace]',JSON.stringify({stage,elapsed_ms:Date.now()-traceStart,visibility:document.visibilityState,...details}));}catch{/* Diagnostics cannot affect search. */}};
 trace('injected');
 try{
 if(expectedJobId!==undefined&&(!jobGuard||jobGuard.id!==expectedJobId))return fail('CANCELLED','CANCELLED');
 if(location.origin!=='https://ibjp.co.kr'||!location.pathname.startsWith('/dist/'))return fail('FETCH_FAILED','ORIGIN_MISMATCH');
 diagnosticStage='READY';
 if(cancelled())return fail('CANCELLED','CANCELLED');if(Date.now()>=deadline)return fail('TIMEOUT','DEADLINE');
 globalThis.__centralBaekjeReady=false;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));let field,button,table;const readyStart=Date.now();
 // tabs.onUpdated complete may precede the site's rendered search controls.
 // Wait for the observed controls; never treat missing UI as an empty result.
 do{
  if(cancelled())return fail('CANCELLED','CANCELLED');if(Date.now()>=deadline)return fail('TIMEOUT','DEADLINE');
  field=document.querySelector('input[placeholder="품목명/보험코드 입력"], input[placeholder="품목명 / 성분명 / 보험코드 입력"]');
  if(!field&&document.querySelector('input[type="password"]'))return fail('LOGIN_REQUIRED','LOGIN_REQUIRED');
  button=[...document.querySelectorAll('button')].find(b=>b.innerText.trim()==='검색');
  table=[...document.querySelectorAll('table')].find(t=>{const row=t.querySelector('tr');return row?.innerText.includes('보험코드')&&row?.innerText.includes('단가');});
  if(field&&button&&!button.disabled&&table)break;
  await sleep(150);
 }while(Date.now()-readyStart<3000);
 if(Date.now()>=deadline)return fail('TIMEOUT','DEADLINE');
 if(!field||!button||button.disabled||!table)return fail('FETCH_FAILED','READY_MISSING');
 const loadingContainer=typeof table.closest==='function'?table.closest('.q-table__container'):null;
 const isLoading=()=>!!button.disabled||!!button.querySelector('.q-spinner')||button.classList.contains('q-btn--loading')||!!loadingContainer?.classList?.contains('q-table--loading');
 if(isLoading())return fail('FETCH_FAILED','READY_MISSING');
 trace('ready',{query_unchanged:field.value===query});
 const guardQuery=expected=>{if(cancelled())throw 'CANCELLED';if(Date.now()>=deadline)throw 'DEADLINE';if(field.value!==expected)throw 'QUERY_CHANGED';};
 const visible=node=>{
  if(!node?.getClientRects?.().length)return false;
  if(typeof getComputedStyle==='function'){const style=getComputedStyle(node);if(style.display==='none'||style.visibility==='hidden')return false;}
  return true;
 };
 const notice=()=>{
  const dialogs=[...document.querySelectorAll('.q-dialog')].filter(visible);
  if(!dialogs.length)return null;
  if(dialogs.length!==1)throw 'NOTICE_BLOCKED';
  const dialog=dialogs[0],titles=[...dialog.querySelectorAll('.dialog_header span')].filter(node=>visible(node)&&node.innerText.trim()==='지점 공지사항');
  const buttons=[...dialog.querySelectorAll('button')].filter(node=>visible(node)&&!node.disabled&&node.innerText.trim()==='닫기');
  if(titles.length!==1||buttons.length!==1)throw 'NOTICE_BLOCKED';
  return {dialog,button:buttons[0]};
 };
 let noticeCloses=0;
 const closeNotice=async expected=>{
  guardQuery(expected);const current=notice();if(!current)return false;
  // A known notice can be present initially and once more during the search.
  // Never change its day/week persistence checkboxes or any other dialog.
  if(noticeCloses>=2)throw 'NOTICE_BLOCKED';
  guardQuery(expected);current.button.click();noticeCloses++;
  while(true){
   guardQuery(expected);const remaining=notice();if(!remaining)return true;
   if(remaining.dialog!==current.dialog)throw 'NOTICE_BLOCKED';
   await sleep(150);guardQuery(expected);
  }
 };
 const initialQuery=field.value;await closeNotice(initialQuery);guardQuery(initialQuery);
 // Establish a freshly completed empty response before querying existing
 // products or a header-only document with no explicit empty result. An
 // already explicit empty table keeps its direct main-search path.
 // Neither the control products nor their prices escape.
 const cellValue=cell=>(cell.innerText?.trim()||(freshDocument&&!cell.hidden&&cell.getAttribute?.('aria-hidden')!=='true'?cell.textContent?.trim():''))||'';
 const hasRows=()=>[...table.querySelectorAll('tr')].some(tr=>{const cells=[...tr.children].filter(cell=>cell.tagName==='TD');return cells.length===11&&cellValue(cells[1]);});
 if(!prepared&&table.isConnected===true&&(hasRows()||!(freshDocument&&!initialQuery)&&!/검색(?:된)?\s*(?:결과|제품|상품|품목)?.{0,12}없|조회.{0,12}없/.test(table.innerText))){
  guardQuery(initialQuery);
  const controlQuery='CENTRAL'+crypto.randomUUID().replaceAll('-','').slice(0,12);
  const preparation=await searchPage(controlQuery,deadline,true,expectedJobId);
  if(preparation.status!=='NO_RESULT'||!Array.isArray(preparation.rows)||preparation.rows.length!==0||preparation.source_complete!==true||preparation.has_more===true){
   if(globalThis.__centralSearchJob===jobGuard)globalThis.__centralBaekjeReady=false;
   const status=['CANCELLED','TIMEOUT','LOGIN_REQUIRED','FETCH_FAILED'].includes(preparation.status)?preparation.status:'FETCH_FAILED';
   const reason=['NO_MUTATION','NOT_STABLE','TABLE_REPLACED','DEADLINE','CANCELLED','READY_MISSING','QUERY_CHANGED','HEADER_MISMATCH','INJECTION_ERROR','LOGIN_REQUIRED','EMPTY_UNCONFIRMED'].includes(preparation.diagnostic_reason)?preparation.diagnostic_reason:'EMPTY_UNCONFIRMED';
   return fail(status,reason);
  }
  guardQuery(controlQuery);
  const actual=await searchPage(query,deadline,true,expectedJobId);
  if(cancelled())throw 'CANCELLED';if(Date.now()>=deadline)throw 'DEADLINE';
  if(!['CANCELLED','TIMEOUT','LOGIN_REQUIRED','FETCH_FAILED'].includes(actual.status))guardQuery(query);
  return {...actual,diagnostic_elapsed_ms:Math.max(0,Math.floor(Date.now()-traceStart))};
 }
 // Observe an actual result mutation after the search click. Never read the
 // previous query's table as the new result; otherwise return TIMEOUT.
 // Inspect committed product cells even when Chrome has deferred a layout
 // update. A header, a spinner or a repaint of the same rows is not a result.
 const dataText=()=>freshDocument?[...table.querySelectorAll('tr')].filter(tr=>tr.children.length===11&&tr.children[1]?.tagName==='TD').map(tr=>
  [0,1,2,3,4,5,6,7].map(i=>(tr.children[i].textContent??tr.children[i].innerText).trim()).join('\u001f')).join('\n'):'';
 let previousText=table.innerText,previousDomText,previousData='',changed=false,signature='',stableSince=0;
 const noteChange=()=>{const text=table.innerText,products=dataText();if(text!==previousText||products!==previousData)changed=true;const next=freshDocument?text+'\u001e'+products:text;if(next!==signature){signature=next;stableSince=Date.now();}return next;};
 const observer=new MutationObserver(()=>{diagnosticFlags|=32;noteChange();stableSince=Date.now();recordState();});observer.observe(table,{subtree:true,childList:true,characterData:true});
 let loadingSeen=isLoading();
 // Fixed state bits only. Diagnostic reads cannot change the supplier outcome.
 // 1 injected visible;2 latest click visible;4 initial notice;8 late notice;
 // 16 reissued;32 table mutation;64 DOM text changed;128 rendered text changed;
 // 256 loading seen;512 original table still connected.
 recordState=()=>{try{if(previousDomText!==undefined&&table.textContent!==previousDomText)diagnosticFlags|=64;if(table.innerText!==previousText)diagnosticFlags|=128;if(loadingSeen)diagnosticFlags|=256;diagnosticFlags&=~512;if(table.isConnected!==false)diagnosticFlags|=512;}catch{}return diagnosticFlags;};
 const loadingObserver=new MutationObserver(()=>{stableSince=Date.now();loadingSeen=loadingSeen||isLoading();});loadingObserver.observe(button,{subtree:true,childList:true,attributes:true});
 if(loadingContainer)loadingObserver.observe(loadingContainer,{attributes:true,attributeFilter:['class']});
 let start=0,stable=0,polls=0,maxSleep=0,reissued=false;
 try{
 const issueSearch=async retry=>{
 guardQuery(retry?query:initialQuery);const setter=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;setter.call(field,query);guardQuery(query);field.dispatchEvent(new Event('input',{bubbles:true}));
 guardQuery(query);field.dispatchEvent(new Event('change',{bubbles:true}));
 // Let input-triggered model updates finish before the search handler reads
 // them. This does not accept an unchanged table or extend the deadline.
 await Promise.resolve();
 guardQuery(query);
 if(retry){if(notice())throw 'NOTICE_BLOCKED';}else await closeNotice(query);
 guardQuery(query);
 // Discard every pre-click observation, including a first response that arrived
 // while the notice was open. A retry still needs its own changed stable table.
 previousText=table.innerText;previousData=dataText();changed=false;signature='';stableSince=0;stable=0;loadingSeen=isLoading();
 diagnosticFlags&=~(2|32|64|128|256);previousDomText=undefined;
 try{previousDomText=table.textContent;if(document.visibilityState==='visible')diagnosticFlags|=2;}catch{}
 if(!retry&&noticeCloses)diagnosticFlags|=4;
 guardQuery(query);button.click();diagnosticStage='SEARCH_CLICKED';start=Date.now();
 trace('clicked');diagnosticStage='RESULT_WAIT';
 };
 await issueSearch(false);guardQuery(query);
 // Use elapsed quiet time, not three separate timer wake-ups. Background tabs
 // throttle each wake-up independently; the result must still be fresh and
 // unchanged for 450ms, with loading finished and the deadline respected.
 // A quiet intermediate table is still pending until the existing result
 // shape appears; it cannot authorize preparation or supply a zero result.
 const usableResult=()=>hasRows()||/검색(?:된)?\s*(?:결과|제품|상품|품목)?.{0,12}없|조회.{0,12}없/.test(table.innerText);
 while(Date.now()-start<12000){
  const beforeSleep=Date.now();await sleep(150);guardQuery(query);polls++;maxSleep=Math.max(maxSleep,Date.now()-beforeSleep);if(polls===1)trace('first-wake',{sleep_ms:Date.now()-beforeSleep,changed});
  if(notice()){
   diagnosticFlags|=8;
   if(reissued)throw 'NOTICE_BLOCKED';
   await closeNotice(query);guardQuery(query);
   // A fresh response can arrive while the late notice is open. Preserve that
   // post-click observation; submitting the identical query again would erase
   // its freshness boundary and may produce no further table-text change.
   // Still require the ordinary loading/quiet-time/identity checks below.
   const freshRows=changed&&table.isConnected!==false&&hasRows();
   if(!freshRows){reissued=true;diagnosticFlags|=16;await issueSearch(true);guardQuery(query);}
   continue;
  }
  const current=freshDocument?noteChange():table.innerText,loading=isLoading();
  recordState();
  if(changed&&current===signature&&!button.disabled&&!loading&&Date.now()-stableSince>=450&&usableResult()){stable=3;break;}
  if(current!==signature||button.disabled||loading){signature=current;stableSince=Date.now();}
 }
 if(!changed||stable<3||Date.now()>=deadline){
  if(Date.now()<deadline&&changed&&table.isConnected===true&&!isLoading()&&(freshDocument?noteChange():table.innerText)===signature&&Date.now()-stableSince>=450&&!usableResult())return reply({status:'TIMEOUT',rows:[],source_complete:false},'EMPTY_UNCONFIRMED');
  return fail('TIMEOUT',Date.now()>=deadline?'DEADLINE':table.isConnected===false?'TABLE_REPLACED':!changed?'NO_MUTATION':'NOT_STABLE');
 }
  const columns=ProductCore.baekjeColumns(table.querySelector('tr'));
  if(!columns)return fail('FETCH_FAILED','HEADER_MISMATCH');
  if(cancelled())return fail('CANCELLED','CANCELLED');
  const rows=[...table.querySelectorAll('tr')].map(tr=>{
   const cells=[...tr.children].filter(x=>x.tagName==='TD');if(cells.length!==11)return null;
   const text=i=>cellValue(cells[i]),sold=text(5)==='품절';
   const add=[...cells[columns.add].querySelectorAll('button')].find(b=>b.innerText.trim()==='담기');
   const available=!!add&&!add.disabled&&!sold;
   return {code:text(0),name:text(1),pack:text(2),manufacturer:text(columns.maker),price:text(columns.price),price_unit:'PACK',
    evidence:{fresh_list:true,source_consistent:true},cart_ready:available,orderable:available?true:null,explicit_sold_out:sold};
  }).filter(r=>r&&r.name);
  const empty=/검색(?:된)?\s*(?:결과|제품|상품|품목)?.{0,12}없|조회.{0,12}없/.test(table.innerText);
  if(!rows.length&&!empty)return reply({status:'TIMEOUT',rows:[],source_complete:false},'EMPTY_UNCONFIRMED');
  const count=table.parentElement?.innerText?.match(/총\s*([\d,]+)\s*(?:건|개)/);const total=count?Number(count[1].replaceAll(',','')):null;
  // The count below the search grid belongs to the cart. On a small
  // virtualized list both spacer sections must be empty and all rows fit.
  const fullGrid=()=>{
   const viewport=table.parentElement;
   if(!rows.length||rows.length>=200||!viewport?.classList?.contains('q-virtual-scroll')||
      !viewport.clientHeight||viewport.scrollHeight>viewport.clientHeight+1||viewport.scrollTop!==0||
      !loadingContainer||loadingContainer.querySelector('.q-pagination,.q-table__bottom')||
      loadingContainer.querySelector('[role="checkbox"][aria-checked="true"]'))return false;
   const bands=Array.from(table.tBodies||[]);
   if(bands.length!==3||!bands[1].classList.contains('q-virtual-scroll__content')||
     ![bands[0],bands[2]].every(b=>b.classList.contains('q-virtual-scroll__padding')&&b.getBoundingClientRect().height===0))return false;
   return bands[1].rows.length===rows.length&&Array.from(bands[1].rows).every(tr=>tr.cells.length===11&&tr.getBoundingClientRect().height>0);
  };
  const source_complete=rows.length===0?empty&&loadingSeen:total===null?fullGrid():total===rows.length&&rows.length<=200;
  guardQuery(query);if(table.isConnected!==true)return fail('FETCH_FAILED','TABLE_REPLACED');
  if(rows.length||source_complete)globalThis.__centralBaekjeReady=true;
  return reply({status:rows.length?'OK':'NO_RESULT',rows:rows.slice(0,200),source_complete,has_more:!source_complete,total_count:total??rows.length},'COMPLETE');
 }finally{trace('ended',{changed,stable,polls,max_sleep_ms:maxSleep,table_connected:table.isConnected,button_disabled:button.disabled,loading:!!button.querySelector('.q-spinner')||button.classList.contains('q-btn--loading'),loading_seen:loadingSeen,past_deadline:Date.now()>=deadline});observer.disconnect();loadingObserver.disconnect();}
 }catch(error){if(globalThis.__centralSearchJob===jobGuard)globalThis.__centralBaekjeReady=false;return fail(error==='CANCELLED'?'CANCELLED':error==='DEADLINE'?'TIMEOUT':'FETCH_FAILED',error==='CANCELLED'?'CANCELLED':error==='DEADLINE'?'DEADLINE':error==='QUERY_CHANGED'?'QUERY_CHANGED':error==='NOTICE_BLOCKED'?'READY_MISSING':'INJECTION_ERROR');}
}
async function getTab(fresh=false){
 return getSupplierTab('BAEKJE',fresh);
}
async function resetTab(id){await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{chrome.tabs.onUpdated.removeListener(listener);reject(Error('load'));},10000);function listener(tabId,info){if(tabId===id&&info.status==='complete'){clearTimeout(timer);chrome.tabs.onUpdated.removeListener(listener);resolve();}}chrome.tabs.onUpdated.addListener(listener);chrome.tabs.reload(id).catch(err=>{clearTimeout(timer);chrome.tabs.onUpdated.removeListener(listener);reject(err);});});}

const openingTabs=new Map();
const protectedPage=path=>/cart|basket|checkout|payment|settlement|mypage|register|signup|password|verify|otp|captcha/i.test(path);
async function selectSupplierTab(id,fresh,windowId){
 const config=suppliers[id];
 const stored=(await chrome.storage.local.get(config.key))[config.key];
 const patterns=[config.origin+'/*'];
 if(id==='THESHOP')patterns.push('https://www.shop.co.kr/front/intro/login*');
 const tabs=await chrome.tabs.query({url:patterns});
 const eligible=tabs.filter(tab=>{
  const url=new URL(tab.url);
  if(protectedPage(url.pathname))return false;
  if(url.origin!==config.origin)return id==='THESHOP'&&url.origin==='https://www.shop.co.kr'&&url.pathname==='/front/intro/login';
  if(id==='BAEKJE')return url.pathname.startsWith('/dist/');
  return true;
 });
 const rank=tab=>(tab.id===stored?8:0)+(tab.windowId===windowId?4:0)+(tab.url===config.url?2:0)+(tab.active?1:0);
 eligible.sort((a,b)=>rank(b)-rank(a)||(b.lastAccessed||0)-(a.lastAccessed||0));
 let tab=eligible[0];
 if(!tab&&tabs.length){
  if(Number.isInteger(windowId))return tabs[0];
  throw failure('SUPPLIER_BUSY');
 }
 if(!tab){
  const blank=fresh&&(id==='BAEKJE'||id==='THESHOP');
  tab=await chrome.tabs.create({url:blank?'about:blank':config.url,active:false});
 }
 await chrome.storage.local.set({[config.key]:tab.id});
 return tab;
}
async function getSupplierTab(id,fresh=false,windowId){
 if(openingTabs.has(id))return openingTabs.get(id);
 const task=selectSupplierTab(id,fresh,windowId);
 openingTabs.set(id,task);
 try{return await task;}finally{openingTabs.delete(id);}
}
function failure(code){const error=Error(code);error.code=code;return error;}
async function quarantineTab(tabId){
 const keys=Object.values(suppliers).map(s=>s.key),stored=await chrome.storage.local.get(keys);
 const owned=keys.filter(key=>stored[key]===tabId);
 if(!owned.length)return;
 await chrome.storage.local.remove(owned);
 // Leave the pharmacy's tab open after a failed navigation.
}
// Register before the action: ASP navigation removes the injected script.
// A script error alone is never proof of a result; only a newly loaded document
// followed by readBoksanPage's search-value/header checks can supply rows.
function navigate(tabId,action,deadline,owner){
 return new Promise((resolve,reject)=>{
  let loading=false,settled=false;
  const cleanup=()=>{clearTimeout(timer);chrome.tabs.onUpdated.removeListener(listener);owner?.aborters?.delete(abort);};
  // Login was detected before any search began. Keep that tab for the user;
  // uncertain or timed-out navigations still require quarantine.
  const done=error=>{if(settled)return;settled=true;cleanup();if(['LOGIN_REQUIRED','CANCELLED'].includes(error?.code))reject(error);else if(error)quarantineTab(tabId).then(()=>reject(error),()=>reject(error));else resolve();};
  const abort=()=>done(failure('CANCELLED'));
  function listener(id,info){if(id!==tabId)return;if(info.status==='loading')loading=true;if(loading&&info.status==='complete')done();}
  const remaining=deadline-Date.now();if(remaining<=0){reject(failure('TIMEOUT'));return;}
  const timer=setTimeout(()=>done(failure('TIMEOUT')),Math.min(10000,remaining));
  owner?.aborters?.add(abort);if(owner?.cancelled){abort();return;}
  chrome.tabs.onUpdated.addListener(listener);
  Promise.resolve().then(()=>{if(owner?.cancelled)throw failure('CANCELLED');return action();}).then(value=>{if(value?.action_status&&value.action_status!=='SEARCH_STARTED')done(failure(value.action_status));}).catch(error=>{if(error?.code==='CANCELLED')abort();/* navigation may destroy script */});
 });
}
async function pageScript(tabId,func,args,immediate=false){try{const [out]=await chrome.scripting.executeScript({target:{tabId},func,args,...(immediate?{injectImmediately:true}:{})});if(!out?.result)throw failure('FETCH_FAILED');return out.result;}catch(error){error.diagnostic_stage='inject';throw error;}}
async function installGuard(tabId,supplier,job=running.get(supplier),requireWarm=false){
 const check=()=>{if(!job||job.cancelled||running.get(supplier)!==job)throw failure('CANCELLED');};
 check();job.tabId=tabId;
 const immediate=job.direct&&['BAEKJE','THESHOP','GEOPHARM'].includes(supplier)?{injectImmediately:true}:{};
 await chrome.scripting.executeScript({target:{tabId},files:['product-core.js'],...immediate});check();
 const [installed]=await chrome.scripting.executeScript({target:{tabId},...immediate,func:(id,warm)=>{
  if(warm&&globalThis.__centralBaekjeReady!==true)return false;
  globalThis.__centralSearchJob={id,cancelled:false};return true;
 },args:[job.id,requireWarm]});
 if(installed?.result!==true)throw failure('FETCH_FAILED');
 check();
}
async function cancelRunning(supplier,expected){const job=running.get(supplier);if(!job||(expected&&job!==expected))return;if(job.cancelled)return job.recovery;job.cancelled=true;job.recovery=Promise.resolve().then(async()=>{if(job.tabId){try{await chrome.scripting.executeScript({target:{tabId:job.tabId},func:id=>{if(globalThis.__centralSearchJob?.id===id)globalThis.__centralSearchJob.cancelled=true;},args:[job.id]});}catch{}await recoverPageTab(supplier,job.tabId);}job.abort?.();});for(const abort of job.aborters||[])abort();await job.recovery;}
// Keep a failed BA document quarantined without discarding its login tab.
async function resetBaekjeTab(tabId,owner,deadline){
 const guard=()=>{if(owner&&(owner.cancelled||running.get('BAEKJE')!==owner))throw failure('CANCELLED');if(deadline!==undefined&&Date.now()>=deadline)throw failure('TIMEOUT');};
 guard();const stored=await chrome.storage.local.get('baekjeTabId');guard();
 if(stored.baekjeTabId!==tabId)throw failure('CANCELLED');
 await chrome.storage.local.set({baekjeResetRequired:true});guard();
 const tab=await chrome.tabs.get(tabId);guard();
 if(new URL(tab.url).origin!==suppliers.BAEKJE.origin)throw failure('FETCH_FAILED');
 await resetTab(tabId);guard();
 const completed=await chrome.tabs.get(tabId);guard();
 const latest=await chrome.storage.local.get('baekjeTabId');guard();
 if(latest.baekjeTabId!==tabId)throw failure('CANCELLED');
 if(completed.status!=='complete'||new URL(completed.url).origin!==suppliers.BAEKJE.origin)throw failure('FETCH_FAILED');
 await chrome.storage.local.set({baekjeResetRequired:false});
}
async function recoverBaekjeTab(tabId){
 const stored=await chrome.storage.local.get('baekjeTabId');if(stored.baekjeTabId!==tabId)return;
 try{await resetBaekjeTab(tabId);}catch{
  let retained=false;try{const tab=await chrome.tabs.get(tabId);retained=new URL(tab.url).origin===suppliers.BAEKJE.origin;}catch{}
  // A transient reload failure does not prove that this logged-in tab is gone.
  if(!retained){const latest=await chrome.storage.local.get('baekjeTabId');if(latest.baekjeTabId===tabId)await chrome.storage.local.remove('baekjeTabId');}
 }
}
async function recoverPageTab(supplier,tabId){
 if(supplier==='BAEKJE')return recoverBaekjeTab(tabId);
 const config=suppliers[supplier],key=config.key,stored=await chrome.storage.local.get(key);
 if(stored[key]!==tabId)return;
 try{
  const tab=await chrome.tabs.get(tabId);
  if(new URL(tab.url).origin!==config.origin){await chrome.storage.local.remove(key);return;}
  // Reload ends the old document's injection without replacing its login tab.
  await resetTab(tabId);
 }catch{await chrome.storage.local.remove(key);}
}
// A suspended page script must not keep this supplier's queue locked forever.
function baekjeQuery(tab,query,deadline){
 return boundedPageQuery(tab,query,deadline,searchPage,'BAEKJE',[false,running.get('BAEKJE')?.id]);
}
function boundedPageQuery(tab,query,deadline,func,supplier,extra=[]){
 const owner=running.get(supplier);
 const diagnosticStart=Date.now();let diagnosticStage='RESET_WAIT';
 if(supplier==='SAMWON'&&owner){owner.samwonExpiresAt=deadline;owner.samwonTraceRound=(owner.samwonTraceRound||0)+1;owner.samwonTrace={stage:'RESET_WAIT',mask:0,count:0};}
 return new Promise((resolve,reject)=>{
  let settled=false,timeout;
  const finish=(error,value)=>{
   if(settled)return;settled=true;clearTimeout(timeout);owner?.aborters?.delete(abort);
   if(supplier==='BAEKJE'&&error)Object.assign(error,baekjeDiagnostic(error,diagnosticStage,Date.now()>=deadline||error.code==='TIMEOUT'?'DEADLINE':diagnosticStage==='RESET_WAIT'?'RESET_FAILED':'INJECTION_ERROR',Date.now()-diagnosticStart));
   if(supplier==='SAMWON'){const diagnostic=samwonDiagnostic(owner,Date.now()-diagnosticStart);if(error)Object.assign(error,diagnostic);else value={...value,...diagnostic};}
   if(error?.code==='CANCELLED'||owner?.cancelled)reject(failure('CANCELLED'));
   else if(error?.code==='LOGIN_REQUIRED')reject(error);
   else if(error)recoverPageTab(supplier,tab.id).then(()=>reject(error),()=>reject(error));else resolve(value);
  };
  const abort=()=>finish(failure('CANCELLED'));owner?.aborters?.add(abort);if(owner?.cancelled){abort();return;}
  const remaining=deadline-Date.now();
  if(remaining<=0){finish(failure('TIMEOUT'));return;}
  timeout=setTimeout(()=>finish(failure('TIMEOUT')),remaining);
  Promise.resolve().then(async()=>{
   // BAEKJE reuses only a completed dedicated document, revalidated when
   // its job guard is installed. A navigation clears that document proof.
   // GEOPHARM independently requires new list/detail documents after each
   // search. Avoid waiting on a redundant whole-page reload of its order page.
   if(supplier==='SAMWON'){owner.samwonTrace={stage:'TAB_COMMIT_WAIT',mask:0,count:0};tab=await waitSamwonCommittedTab(tab,deadline,owner);if(settled)throw failure('TIMEOUT');owner.samwonTrace={stage:'RESET_WAIT',mask:0,count:0};}
   if(supplier==='GEOPHARM')tab=await prepareGeopharmTab(tab,deadline,()=>!settled&&!!owner&&!owner.cancelled&&running.get(supplier)===owner);
   const keepGeopharm=supplier==='GEOPHARM';
   // SAMWON validates its initial list and requires new row identities itself.
   // Do not restart the whole document while that search surface is preparing.
   const keepSamwon=supplier==='SAMWON'&&new URL(tab.url).origin==='https://www.pharmbox.co.kr'&&new URL(tab.url).pathname==='/';
   let keepBaekje=false;
   if(supplier==='BAEKJE'&&tab.status==='complete'&&new URL(tab.url).origin==='https://ibjp.co.kr'&&new URL(tab.url).pathname==='/dist/comOrd'){
    if(!owner||owner.cancelled||running.get(supplier)!==owner)throw failure('CANCELLED');
    if(Date.now()>=deadline)throw failure('TIMEOUT');
    const state=await chrome.storage.local.get(['baekjeTabId','baekjeResetRequired']);
    if(owner.cancelled||running.get(supplier)!==owner||state.baekjeTabId!==tab.id)throw failure('CANCELLED');
    if(Date.now()>=deadline)throw failure('TIMEOUT');
    const [ready]=state.baekjeResetRequired?[{result:false}]:await chrome.scripting.executeScript({target:{tabId:tab.id},func:()=>globalThis.__centralBaekjeReady===true});
    if(owner.cancelled||running.get(supplier)!==owner)throw failure('CANCELLED');
    if(Date.now()>=deadline)throw failure('TIMEOUT');
    if(ready?.result===true){const currentTab=await chrome.tabs.get(tab.id);keepBaekje=currentTab.status==='complete'&&new URL(currentTab.url).origin==='https://ibjp.co.kr'&&new URL(currentTab.url).pathname==='/dist/comOrd';}
    if(owner.cancelled||running.get(supplier)!==owner)throw failure('CANCELLED');
    if(Date.now()>=deadline)throw failure('TIMEOUT');
   }
   const keepSehwa=supplier==='SEHWA'&&tab.status==='complete'&&new URL(tab.url).origin===suppliers.SEHWA.origin&&new URL(tab.url).pathname==='/contents/order/order.asp';
   if(supplier==='SEHWA'&&new URL(tab.url).origin===suppliers.SEHWA.origin&&new URL(tab.url).pathname==='/contents/main/main.asp'){
    const current=await chrome.tabs.get(tab.id);
    if(settled||owner?.cancelled||running.get(supplier)!==owner||current.url!==tab.url)throw failure('CANCELLED');
    await navigate(tab.id,()=>chrome.tabs.update(tab.id,{url:suppliers.SEHWA.url}),deadline,owner);
   }else if(!keepGeopharm&&!keepBaekje&&!keepSamwon&&!keepSehwa){if(supplier==='BAEKJE')await resetBaekjeTab(tab.id,owner,deadline);else await resetTab(tab.id);}
   if(settled||Date.now()>=deadline)throw failure('TIMEOUT');
   diagnosticStage='INJECT';
   if(supplier==='SAMWON'&&owner)owner.samwonTrace={stage:'INJECT',mask:0,count:0};
   await installGuard(tab.id,supplier,owner,keepBaekje);if(settled||owner?.cancelled||running.get(supplier)!==owner)throw failure('CANCELLED');
   return pageScript(tab.id,func,[query,deadline,...extra,...(supplier==='SAMWON'?[owner?.samwonTraceRound,owner?.id]:supplier==='GEOPHARM'?[owner?.id]:[])]);
  }).then(value=>{
   diagnosticStage='RESULT_WAIT';
   const error=Date.now()>=deadline?failure('TIMEOUT'):supplier==='BAEKJE'&&['TIMEOUT','FETCH_FAILED'].includes(value?.status)?failure(value.status):null;
   if(supplier==='BAEKJE'){
    const diagnostic=baekjeDiagnostic(value,diagnosticStage,Date.now()>=deadline?'DEADLINE':error?'NOT_STABLE':'COMPLETE',Date.now()-diagnosticStart);
    if(error)Object.assign(error,diagnostic);else value={...value,...diagnostic};
   }
   finish(error,value);
  },error=>finish(error));
 });
}
async function boksanQuery(tab,query,deadline){
 const config=suppliers.BOKSAN,owner=running.get('BOKSAN');
 await navigate(tab.id,()=>chrome.tabs.update(tab.id,{url:config.url}),deadline,owner);
 await installGuard(tab.id,'BOKSAN',owner);
 await navigate(tab.id,async()=>({action_status:(await pageScript(tab.id,prepareBoksanSearch,[query,deadline])).status}),deadline,owner);
 const collected=[],visited=new Set(),pending=new Map();let expected=1;
 do{
  if(owner?.cancelled)throw failure('CANCELLED');if(Date.now()>=deadline)throw failure('TIMEOUT');
  const result=await pageScript(tab.id,readBoksanPage,[query]);
  if(!['OK','NO_RESULT'].includes(result.status))return {status:result.status,rows:[]};
  if(result.page!==expected||visited.has(expected)||!Array.isArray(result.rows)||!Array.isArray(result.links))throw failure('FETCH_FAILED');
  visited.add(expected);collected.push(...result.rows);
  if(visited.size>=20||collected.length>=200)return {status:'OK',rows:collected.slice(0,200),source_complete:false,has_more:true};
  for(const link of result.links){
   const url=new URL(link.url),page=Number([...url.searchParams].find(([key])=>key.toLowerCase()==='page')?.[1]);
   if(url.origin!==config.origin||url.pathname!=='/Service/Order/Order.asp'||url.searchParams.get('tx_physic')!==query||page!==link.page||!Number.isInteger(page)||page<1||page>20)throw failure('FETCH_FAILED');
   if(!visited.has(page))pending.set(page,url.href);
  }
  const next=[...pending.keys()].sort((a,b)=>a-b)[0];if(next===undefined)break;
  if(next!==visited.size+1)throw failure('FETCH_FAILED');
  const url=pending.get(next);pending.delete(next);expected=next;
  await navigate(tab.id,()=>chrome.tabs.update(tab.id,{url}),deadline,owner);
 }while(true);
 return {status:collected.length?'OK':'NO_RESULT',rows:collected,source_complete:true,has_more:false,total_count:collected.length};
}
async function newOrderDocument(id,tab,url,deadline,owner){
 const check=()=>{if(owner.cancelled||running.get(id)!==owner)throw failure('CANCELLED');if(Date.now()>=deadline)throw failure('TIMEOUT');};
 const target=new URL(url);
 const matches=value=>{
  try{
   const actual=new URL(value);
   if(actual.origin!==target.origin||actual.pathname!==target.pathname)return false;
   if(id!=='THESHOP')return actual.search===target.search;
   return ['searchKey','searchVal'].every(key=>actual.searchParams.getAll(key).length===1&&actual.searchParams.get(key)===target.searchParams.get(key));
  }catch{return false;}
 };
 check();const current=await chrome.tabs.get(tab.id);
 const marker=crypto.randomUUID();
 let previous;
 try{[previous]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:value=>{globalThis.__onnuriPreviousDocument=value;return true;},args:[marker],injectImmediately:true});}catch{/* Initial tab may not have committed yet. */}
 check();
 let loading=false,committed=false;
 const updated=(tabId,info)=>{
  if(tabId!==tab.id)return;
  if(info.status==='loading'){loading=true;committed=false;}
  if(loading&&info.status==='complete')committed=true;
 };
 chrome.tabs.onUpdated.addListener(updated);
 try{
 if(matches(current.url))await chrome.tabs.reload(tab.id,{bypassCache:true});
 else await chrome.tabs.update(tab.id,{url});
 for(;;){
  check();let probe;
  try{[probe]=await chrome.scripting.executeScript({target:{tabId:tab.id},injectImmediately:true,func:value=>({href:location.href,old:globalThis.__onnuriPreviousDocument===value,ready:document.readyState!=='loading',login:!!document.querySelector('input[type=password]')}),args:[marker]});}catch{/* A navigation can briefly remove the document. */}
  check();
  const newDocument=previous?.result===true?probe?.result?.old===false:
    !!probe?.documentId&&!!previous?.documentId&&probe.documentId!==previous.documentId;
  // If old-document injection was unavailable, require either an empty
  // starting address or the actual loading/complete sequence we initiated.
  const initialDocument=!previous&&(!current.url||current.url==='about:blank'||committed)&&!!probe?.documentId;
  if((newDocument||initialDocument)&&probe?.result?.ready){
   const here=new URL(probe.result.href);
   if((id==='THESHOP'&&here.origin==='https://www.shop.co.kr'&&here.pathname==='/front/intro/login')||
      (here.origin===suppliers[id].origin&&probe.result.login))return 'LOGIN_REQUIRED';
   if(matches(probe.result.href))return 'READY';
  }
  await new Promise(resolve=>setTimeout(resolve,100));
 }
 }finally{chrome.tabs.onUpdated.removeListener(updated);}
}
async function marketplaceQuery(id,tab,query,request,deadline,owner){
 const check=()=>{if(!owner||running.get(id)!==owner||owner.cancelled)throw failure('CANCELLED');if(Date.now()>=deadline)throw failure('TIMEOUT');};
 const byCode=request.kind==='DISPENSE'&&/^\d{9}$/.test(query);
 const target=new URL(suppliers[id].url);
 if(id==='THESHOP'){target.pathname='/contents/search';target.searchParams.set('searchKey','all');target.searchParams.set('searchVal',query);}
 check();
 if(id==='THESHOP'&&owner.direct){
  if(await newOrderDocument(id,tab,target.href,deadline,owner)==='LOGIN_REQUIRED')return {status:'LOGIN_REQUIRED',rows:[]};
 }else await navigate(tab.id,()=>chrome.tabs.update(tab.id,{url:target.href}),deadline,owner);
 check();
 let current=new URL((await chrome.tabs.get(tab.id)).url);
 if((id==='THESHOP' && current.origin==='https://www.shop.co.kr' && current.pathname==='/front/intro/login') ||
    (id==='HMP' && current.origin===target.origin && current.pathname==='/login.do'))return {status:'LOGIN_REQUIRED',rows:[]};
 if(current.origin!==target.origin||current.pathname!==target.pathname)return {status:'FETCH_FAILED',rows:[]};
 await installGuard(tab.id,id,owner);
 if(id==='HMP'){
  await navigate(tab.id,async()=>({action_status:(await pageScript(tab.id,prepareHmpSearch,[query,byCode,deadline])).status}),deadline,owner);
  check();
  current=new URL((await chrome.tabs.get(tab.id)).url);
  if(current.origin!==target.origin)return {status:'FETCH_FAILED',rows:[]};
  if(current.pathname==='/login.do')return {status:'LOGIN_REQUIRED',rows:[]};
  if(current.pathname!=='/search/searchTwoStepList.do')return {status:'FETCH_FAILED',rows:[]};
  await installGuard(tab.id,id,owner);
 }
 check();
 if(id==='THESHOP')owner.searchStage='OPTIONS';
 const response=await pageScript(tab.id,id==='HMP'?readHmpResults:readTheShopResults,[query,request,deadline],id==='THESHOP'&&owner.direct);
 if(owner.cancelled||running.get(id)!==owner)throw failure('CANCELLED');
 if(Date.now()>=deadline)return {status:'TIMEOUT',rows:[],search_stage:response.search_stage||owner.searchStage};
 return response;
}
async function collectSupplier(id,job){
 const owner=running.get(id);
 const diagnosticStart=Date.now();
 const deadline=Number.isFinite(job.expires_at)?job.expires_at:Date.now()+25000;
 let response={status:'FETCH_FAILED',rows:[]},stage='supplier-tab';
 if(id==='SAMWON'&&owner){owner.samwonExpiresAt=deadline;owner.samwonTrace={stage:'SUPPLIER_TAB',mask:0,count:0};}
 try{
  if(job.wholesale_id!==id)throw failure('FETCH_FAILED');
  const tab=owner?.preparedTab||await getSupplierTab(id,!!owner?.direct);
  if(owner)owner.preparedTab=null;
  if(owner?.cancelled||running.get(id)!==owner)throw failure('CANCELLED');if(owner)owner.tabId=tab.id;
  const queries=id==='BAEKJE'&&job.request.kind==='SALE'&&/^타이레놀정500mg/i.test(job.request.context?.name||'')?['타이레놀',...job.queries.filter(q=>q!=='타이레놀')]:job.queries;
  for(const query of queries){
   stage='query';
   if(owner?.cancelled||running.get(id)!==owner)throw failure('CANCELLED');if(Date.now()>=deadline)throw failure('TIMEOUT');
   if(id==='BAEKJE'&&owner?.direct){
    // A fresh order document starts with an empty search. Its first real response
    // can be observed directly, without searching a random nonexistent product.
    stage='order-document';owner.searchStage=stage;
    const current=await newOrderDocument(id,tab,suppliers.BAEKJE.url,deadline,owner);
    if(current==='LOGIN_REQUIRED')return {status:current,rows:[]};
    await installGuard(tab.id,id,owner);
    stage='result-table';owner.searchStage=stage;
    response=await pageScript(tab.id,searchPage,[query,deadline,false,owner.id,true],true);
   }else if(id==='BAEKJE')response=await baekjeQuery(tab,query,deadline);
   else if(id==='BOKSAN')response=await boksanQuery(tab,query,deadline);
   else if(id==='HMP'||id==='THESHOP'){stage='search-document';if(owner)owner.searchStage=stage;response=await marketplaceQuery(id,tab,query,job.request,deadline,owner);}
   else {
    const collector={GEOYOUNG:searchGeoyoungPage,SEHWA:searchSehwaPage,SAMWON:searchSamwonPage,GEOPHARM:searchGeopharmPage}[id];
    if(id==='GEOPHARM'&&owner)owner.searchStage='order-document';
    response=await boundedPageQuery(tab,query,deadline,collector,id,[job.request]);
   }   response={...response,query};if(response.status!=='NO_RESULT')break;
  }
  if(Date.now()>=deadline)response={status:'TIMEOUT',rows:[],search_stage:response.search_stage||response.diagnostic_stage||owner?.searchStage||stage};
 }catch(error){response={status:['LOGIN_REQUIRED','TIMEOUT'].includes(error.code)?error.code:'FETCH_FAILED',rows:[]};if(id==='BAEKJE')Object.assign(response,baekjeDiagnostic(error,'INJECT',error.code==='CANCELLED'?'CANCELLED':error.code==='TIMEOUT'?'DEADLINE':'INJECTION_ERROR',Date.now()-diagnosticStart));if(id==='GEOPHARM'){
  const message=String(error?.message||'');
  const reason=/permission|Cannot access contents|not allowed to access/i.test(message)?'SITE_ACCESS_DENIED':/frame.*(?:removed|not found)|No frame/i.test(message)?'FRAME_UNAVAILABLE':error?.name==='TypeError'?'TYPE_ERROR':error?.name==='ReferenceError'?'REFERENCE_ERROR':'OTHER_ERROR';
  response.diagnostic_stage=error.diagnostic_stage||stage;response.diagnostic_reason=reason;
 }if(id==='SAMWON')Object.assign(response,samwonDiagnostic(owner,Date.now()-diagnosticStart));}
 return {...response,search_stage:response.search_stage||response.diagnostic_stage||owner?.searchStage||stage};
}
async function handleSupplier(id,job,token){
 const diagnosticStart=Date.now(),owner=running.get(id),deadline=job.expires_at||Date.now()+25000;
 let response=await collectSupplier(id,job);
 if(response.status==='LOGIN_REQUIRED' && !owner?.cancelled && deadline-Date.now()>7500 && await tryDeviceLogin(id) && Date.now()<deadline)response=await collectSupplier(id,job);
 if(response.status==='OK'||response.status==='NO_RESULT')await chrome.storage.local.remove('loginPending/'+id);
 if(running.get(id)?.id!==job.id||running.get(id)?.cancelled){
  // Expired jobs can finish recovery after their owner was cancelled. Preserve
  // only a static diagnostic under that old UUID; never forward its result.
  if(id==='BAEKJE'&&validBaekjeDiagnostic(response))try{
   const current=await chrome.storage.local.get('token');
   if(current.token===token)await api('/api/bridge/result',token,{id:job.id,wholesale_id:id,status:response.status==='TIMEOUT'||Date.now()>=deadline?'TIMEOUT':'CANCELLED',rows:[],...baekjeDiagnostic(response,'INJECT','INJECTION_ERROR',0)});
  }catch{/* Optional diagnostic delivery cannot affect cancellation or its queue. */}
  if(id==='SAMWON')try{const current=await chrome.storage.local.get('token');if(current.token===token)await api('/api/bridge/result',token,{id:job.id,wholesale_id:id,status:Date.now()>=deadline?'TIMEOUT':'CANCELLED',rows:[],...samwonDiagnostic(owner,Date.now()-diagnosticStart)});}catch{/* Static late diagnostics never forward prices. */}
  return;
 }
 const current=await chrome.storage.local.get('token');
 if(current.token===token)await api('/api/bridge/result',token,{id:job.id,wholesale_id:id,...boundResponse(response)});
}
async function pollSupplier(id){
 try{
  const config=suppliers[id];if(!config)return;
  const {token}=await chrome.storage.local.get('token');if(!token)return;
  if(!await chrome.permissions.contains({origins:[config.origin+'/*']}))return;
  const active=running.get(id);if(active?.direct)return;const heartbeat=await api('/api/bridge/heartbeat?supplier='+id+(active?'&job='+encodeURIComponent(active.id):''),token);if(active&&heartbeat.current===false)await cancelRunning(id,active);
  if(busy.has(id)||cartInFlight.has(id))return;busy.add(id);
  try{const job=await api('/api/bridge/next?supplier='+id,token);if(job&&!running.get(id)?.direct){const active={id:job.id,cancelled:false,aborters:new Set()};running.set(id,active);const abort=new Promise(resolve=>{active.abort=resolve;});try{await Promise.race([handleSupplier(id,job,token),abort]);}finally{if(active.recovery)await active.recovery;if(running.get(id)===active)running.delete(id);}}}finally{busy.delete(id);}
 }catch{/* No cached response on local connection failure. */}
}
function poll(){for(const id of Object.keys(suppliers))pollSupplier(id);}
let lastSearchSignal=-Infinity, lastHeartbeatRepair=-Infinity;
function wakeForSearch(sender){
 if(sender?.id!==chrome.runtime.id||sender.frameId!==0||!Number.isInteger(sender.tab?.id)||sender.url!==BASE+'/'||Date.now()-lastSearchSignal<100)return false;
 lastSearchSignal=Date.now();
 // A suspended MV3 worker is woken by the local page as soon as the server enqueues the lookup.
 // start the normal periodic heartbeat once and run the first poll immediately.
 if(Date.now()-lastHeartbeatRepair>=12000 || !timer){lastHeartbeatRepair=Date.now();wake();}else poll();
 return true;
}
async function openStaffSearch(message,sender){
 if(!staffOrigin(sender)||
    !Object.hasOwn(suppliers,message.id)||typeof message.query!=='string'||!message.query.trim()||message.query.length>120||
    /[\x00-\x1f\x7f]/.test(message.query)||typeof message.byCode!=='boolean'||(message.byCode&&!/^\d{9}$/.test(message.query))||
    (message.sourceId&&!/^\d{1,18}$/.test(message.sourceId))||
    (message.offer && (message.id!=='HMP'||!message.sourceId||typeof message.offer!=='string'||message.offer.length>1000||/[\x00-\x1f]/.test(message.offer))))return {status:'FETCH_FAILED'};
 const id=message.id,deadline=Date.now()+25000;
 const {tab,focusOnly}=await staffTab(id,sender.tab.windowId);
 if(focusOnly)return {status:'FOCUSED'};
 if(await hasLoginForm(id,tab.id)&&!await tryDeviceLogin(id))return {status:'LOGIN_REQUIRED'};
 if(id==='THESHOP'){
  const url=new URL('/contents/search',suppliers.THESHOP.origin);
  url.searchParams.set('searchKey','all');url.searchParams.set('searchVal',message.query);
  await chrome.tabs.update(tab.id,{url:url.href,active:true});
  return {status:'OK'};
 }
 await navigate(tab.id,()=>chrome.tabs.update(tab.id,{url:suppliers[id].url}),deadline);
 if(!['HMP','BOKSAN'].includes(id)){
  const current=new URL((await chrome.tabs.get(tab.id)).url);
  if(current.origin!==suppliers[id].origin)return {status:'FETCH_FAILED'};
  if(/(?:login|sign-in)/i.test(current.pathname))return {status:'LOGIN_REQUIRED'};
  const staffId=crypto.randomUUID();
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['product-core.js']});
  await chrome.scripting.executeScript({target:{tabId:tab.id},func:id=>{globalThis.__centralSearchJob={id,cancelled:false};},args:[staffId]});
  const collect={BAEKJE:searchPage,GEOYOUNG:searchGeoyoungPage,SEHWA:searchSehwaPage,SAMWON:searchSamwonPage,GEOPHARM:searchGeopharmPage}[id];
  const request={query_text:message.query,kind:message.byCode?'DISPENSE':'QUERY'};
  const args=id==='BAEKJE'?[false,staffId]:id==='SAMWON'?[request,0,staffId]:id==='GEOPHARM'?[request,staffId]:[request];
  const response=await pageScript(tab.id,collect,[message.query,deadline,...args]);
  return {status:response.status};
 }
 const prepare=id==='HMP'?prepareHmpSearch:prepareBoksanSearch;
 const args=id==='HMP'?[message.query,message.byCode,deadline]:[message.query,deadline];
 await navigate(tab.id,async()=>({action_status:(await pageScript(tab.id,prepare,args)).status}),deadline);
 if(id==='HMP'){
  const request={kind:message.byCode?'DISPENSE':'QUERY',...(message.sourceId?{candidate_filter:{supplier:'HMP',source_id:message.sourceId,...(message.offer?{row_fingerprint:message.offer}:{})}}:{})};
  await chrome.scripting.executeScript({target:{tabId:tab.id},files:['product-core.js']});
  const result=await pageScript(tab.id,readHmpResults,[message.query,request,deadline,true]);
  if(result.status!=='OK'||(message.sourceId&&!result.rows.some(r=>r.source_product_id===message.sourceId&&r.evidence?.detail_confirmed)))return {status:'FETCH_FAILED'};
 }else{
  const result=await pageScript(tab.id,readBoksanPage,[message.query]);
  if(!['OK','NO_RESULT'].includes(result.status))return {status:result.status};
 }
 return {status:'OK'};
}
function wake(){clearInterval(timer);timer=setInterval(poll,1800);poll();}
importScripts('device-worker.js');
chrome.runtime.onMessage.addListener((message,sender)=>{
 if(message?.kind!=='supplier-search-stage'||sender.id!==chrome.runtime.id||sender.frameId!==0)return;
 const {supplier,job,stage}=message;
 const allowed=supplier==='THESHOP'?['OFFER']:supplier==='GEOPHARM'?['controls','initial-frames','list','detail']:[];
 if(!allowed.includes(stage))return;
 const owner=running.get(supplier);
 if(!owner?.direct||owner.cancelled||owner.id!==job||owner.tabId!==sender.tab?.id)return;
 let url;try{url=new URL(sender.url);}catch{return;}
 if(url.origin===suppliers[supplier].origin&&url.pathname===(supplier==='THESHOP'?'/contents/search':'/pharmorder/order.php'))owner.searchStage=stage;
});
chrome.runtime.onMessage.addListener((m,sender,reply)=>{if(m?.kind==='search-start'){reply({accepted:wakeForSearch(sender)});return;}if(m?.kind==='open-supplier-search'){openStaffSearch(m,sender).then(reply,error=>reply({status:error?.code==='LOGIN_REQUIRED'?'LOGIN_REQUIRED':'FETCH_FAILED'}));return true;}if(m.kind==='samwon-progress'){recordSamwonProgress(m,sender);return;}if(m.kind==='wake')wake();if(m.kind==='pair'&&sender.url?.startsWith(BASE+'/connect')&&/^[a-f0-9]{64}$/.test(m.token||'')){chrome.storage.local.set({token:m.token}).then(()=>{wake();reply({paired:true});});return true;}});chrome.alarms.create('bridge',{periodInMinutes:.5});chrome.alarms.onAlarm.addListener(()=>{wake();});wake();






