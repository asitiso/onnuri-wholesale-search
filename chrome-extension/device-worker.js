'use strict';
const publicSite='https://onnuri-wholesale-search.vercel.app';

function staffOrigin(sender){
 if(sender?.id!==chrome.runtime.id||sender.frameId!==0||!Number.isInteger(sender.tab?.id))return false;
 try{const url=new URL(sender.url);return [publicSite,BASE].includes(url.origin)&&url.pathname==='/'&&!url.search;}catch{return false;}
}

async function staffTab(id,windowId){
 const config=suppliers[id], patterns=[config.origin+'/*'];
 if(id==='THESHOP')patterns.push('https://www.shop.co.kr/*');
 const tabs=await chrome.tabs.query({url:patterns});
 const stored=(await chrome.storage.local.get(config.key))[config.key];
 const score=t=>(t.windowId===windowId?8:0)+(t.id!==stored?4:0)+(t.active?2:0);
 tabs.sort((a,b)=>score(b)-score(a)||(b.lastAccessed||0)-(a.lastAccessed||0));
 if(!tabs.length)return {tab:await chrome.tabs.create({url:'about:blank',active:true,...(Number.isInteger(windowId)?{windowId}:{})})};
 const tab=tabs[0];
 await chrome.tabs.update(tab.id,{active:true});
 if(tab.windowId!==windowId && Number.isInteger(tab.windowId))await chrome.windows.update(tab.windowId,{focused:true});
 // Preserve a form in progress and an in-flight product search in a reused tab.
 const focusOnly=!!running.get(id)||/(?:cart|basket|checkout|payment|\/login|comOrdCart)/i.test(new URL(tab.url).pathname);
 if(!focusOnly && tab.id===stored)await chrome.storage.local.remove(config.key);
 return {tab,focusOnly};
}

const directQueues=new Map();
const newestDirect=new Map();
async function directSearch(id,request){
 if(!Object.hasOwn(suppliers,id))throw Error('supplier');
 request=ProductCore.normalizeRequest(request);
 const previous=directQueues.get(id);
 const owner={id:crypto.randomUUID(),direct:true,cancelled:false,aborters:new Set()};
 newestDirect.set(id,owner);
 const cancelPrevious=running.get(id);
 if(cancelPrevious?.direct&&!cancelPrevious.cancelled)await cancelRunning(id,cancelPrevious);
 const run=(previous||Promise.resolve()).catch(()=>{}).then(async()=>{
  if(newestDirect.get(id)!==owner)return {status:'CANCELLED'};
  if(!await chrome.permissions.contains({origins:[suppliers[id].origin+'/*']}))return {status:'UNVERIFIED',error_category:'CHROME_BRIDGE_NOT_CONNECTED'};
  if(running.has(id)||busy.has(id)||cartInFlight.has(id))return {status:'FETCH_FAILED',error_category:'SUPPLIER_BUSY'};
  const job={id:owner.id,wholesale_id:id,request,queries:ProductCore.planQueries(request),expires_at:Date.now()+28000};
  running.set(id,owner);
  try{
   let raw=await collectSupplier(id,job);
   if(raw.status==='LOGIN_REQUIRED' && !owner.cancelled && await tryDeviceLogin(id)){
    job.expires_at=Date.now()+24000;
    raw=await collectSupplier(id,job);
   }
   if(owner.cancelled)return {status:'CANCELLED'};
   if(raw.status==='OK'||raw.status==='NO_RESULT')await chrome.storage.local.remove('loginPending/'+id);
   return ProductCore.selectResult(request,id,boundResponse(raw));
  }finally{if(running.get(id)===owner)running.delete(id);}
 });
 directQueues.set(id,run);
 try{return await run;}finally{if(directQueues.get(id)===run)directQueues.delete(id);if(newestDirect.get(id)===owner)newestDirect.delete(id);}
}

async function deviceMessage(message,sender){
 if(!staffOrigin(sender))throw Error('origin');
 if(message.kind==='pc-connect'){
  if(sender.url===BASE+'/'){
   if(!/^[a-f0-9]{64}$/.test(message.token||''))throw Error('server');
   await chrome.storage.local.set({token:message.token});wake();
  }
  await chrome.storage.local.set({deviceEnabled:true});
 }
 if(message.kind==='pc-options'){await chrome.runtime.openOptionsPage();return {ok:true};}
 const enabled=(await chrome.storage.local.get('deviceEnabled')).deviceEnabled===true;
 if(message.kind==='pc-status'||message.kind==='pc-connect'){
  const entries=await Promise.all(Object.entries(suppliers).map(async([id,s])=>[id.toLowerCase(),enabled&&await chrome.permissions.contains({origins:[s.origin+'/*']})?'CHROME_CONNECTED':'DISCONNECTED']));
  if(message.kind==='pc-connect'&&message.interactive===true&&new URL(sender.url).origin===publicSite&&entries.some(([,status])=>status==='DISCONNECTED')){
   const accessUrl=chrome.runtime.getURL('access.html');
   const [existing]=await chrome.tabs.query({url:accessUrl});
   if(existing?.id)await chrome.tabs.update(existing.id,{active:true});
   else await chrome.tabs.create({url:accessUrl,windowId:sender.tab.windowId,index:sender.tab.index+1});
  }
  return {ok:true,enabled,channels:Object.fromEntries(entries)};
 }
 if(message.kind==='pc-search'&&enabled&&new URL(sender.url).origin===publicSite){
  try{return {ok:true,result:await directSearch(message.supplier,message.request)};}
  catch{return {ok:true,result:{status:'FETCH_FAILED',error_category:'SUPPLIER_READ_FAILED'}};}
 }
 return {ok:false};
}
const basketActions=new Map(),cartInFlight=new Set();
async function addStaffCart(message,sender){
 if(!staffOrigin(sender)||message.supplier!=='BAEKJE'||!Number.isInteger(message.quantity)||message.quantity<1||message.quantity>999||typeof message.actionId!=='string'||!/^[\w-]{8,100}$/.test(message.actionId))return {status:'NOT_SUBMITTED'};
 const key=sender.tab.id+'/'+message.actionId;
 if(basketActions.has(key))return basketActions.get(key);
 if(cartInFlight.has(message.supplier)||running.has(message.supplier))return {status:'NOT_SUBMITTED',reason:'도매 조회가 끝난 후 다시 누르세요.'};
 const task=(async()=>{
  cartInFlight.add(message.supplier);
  try{
   const config=suppliers.BAEKJE,settings=await chrome.storage.local.get([config.key,'deviceEnabled','token']);
   if(!settings.deviceEnabled&&!settings.token)return {status:'NOT_SUBMITTED',reason:'먼저 이 PC의 도매를 연결하세요.'};
   const tabId=settings[config.key];
   if(!Number.isInteger(tabId))return {status:'NOT_SUBMITTED',reason:'현재 상품을 다시 조회하세요.'};
   const tab=await chrome.tabs.get(tabId);
   if(new URL(tab.url).origin!==config.origin)return {status:'NOT_SUBMITTED',reason:'백제 로그인을 확인하세요.'};
   const [res]=await chrome.scripting.executeScript({target:{tabId},func:addBaekjeCart,args:[message.item,message.quantity,message.actionId]});
   return res?.result||{status:'SUBMIT_UNVERIFIED'};
  }catch{return {status:'SUBMIT_UNVERIFIED'};}finally{cartInFlight.delete(message.supplier);}
 })();
 basketActions.set(key,task);
 if(basketActions.size>128)basketActions.delete(basketActions.keys().next().value);
 const result=await task;if(result.status==='NOT_SUBMITTED')basketActions.delete(key);return result;
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(message?.kind==='pc-cart'){
  addStaffCart(message,sender).then(reply,()=>reply({status:'SUBMIT_UNVERIFIED'}));return true;
 }
 if(!['pc-status','pc-connect','pc-options','pc-search'].includes(message?.kind))return;
 deviceMessage(message,sender).then(reply,()=>reply({ok:false}));return true;
});
importScripts('vault.js');
importScripts('login.js');
importScripts('cart-page.js');
chrome.runtime.onInstalled?.addListener(async()=>{
 // Content scripts normally start on a new navigation; attach to the setup tab already open.
 const tabs=await chrome.tabs.query({url:publicSite+'/*'});
 for(const tab of tabs){
  if(new URL(tab.url).pathname!=='/')continue;
  try{await chrome.scripting.executeScript({target:{tabId:tab.id},files:['local-open.js','device-link.js']});}catch{/* The tab may have closed during installation. */}
 }
});
