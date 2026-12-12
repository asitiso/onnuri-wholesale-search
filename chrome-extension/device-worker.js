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
  if(running.has(id)||busy.has(id))return {status:'FETCH_FAILED',error_category:'SUPPLIER_BUSY'};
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
  return {ok:true,enabled,channels:Object.fromEntries(entries)};
 }
 if(message.kind==='pc-search'&&enabled&&new URL(sender.url).origin===publicSite)
  return {ok:true,result:await directSearch(message.supplier,message.request)};
 return {ok:false};
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
 if(!['pc-status','pc-connect','pc-options','pc-search'].includes(message?.kind))return;
 deviceMessage(message,sender).then(reply,()=>reply({ok:false}));return true;
});
importScripts('vault.js');
importScripts('login.js');
