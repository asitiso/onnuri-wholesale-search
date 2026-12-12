// Ordinary navigation of the existing owned GEO tab only. No product or
// account data is collected here; the page collector validates fresh results.
async function prepareGeopharmTab(tab,deadline,isCurrent){
 const origin='https://orderpharm.geo-pharm.com',path='/pharmorder/order.php',url=origin+path,id=tab?.id;
 const fail=(code,reason)=>{const error=Error(reason||code);error.code=code;if(reason)error.reason=reason;throw error;};
 const guard=()=>{let current=false;try{current=typeof isCurrent==='function'&&isCurrent()===true;}catch{}if(!current)fail('CANCELLED');if(!Number.isFinite(deadline)||Date.now()>=deadline)fail('TIMEOUT');};
 const binding=async()=>{guard();let stored;try{stored=await chrome.storage.local.get('geopharmTabId');}catch{guard();fail('FETCH_FAILED','BINDING_UNAVAILABLE');}guard();if(stored?.geopharmTabId!==id)fail('CANCELLED');};
 const readOwned=async()=>{await binding();guard();let fresh;try{fresh=await chrome.tabs.get(id);}catch{guard();fail('FETCH_FAILED','TAB_UNAVAILABLE');}guard();await binding();guard();return fresh;};
 const wait=async()=>{guard();await new Promise(resolve=>setTimeout(resolve,Math.min(150,deadline-Date.now())));guard();};
 guard();if(!Number.isInteger(id))fail('FETCH_FAILED','TAB_UNAVAILABLE');
 let allowed;try{allowed=await chrome.permissions.contains({origins:[origin+'/*']});}catch{guard();fail('FETCH_FAILED','SITE_ACCESS_DENIED');}guard();if(!allowed)fail('FETCH_FAILED','SITE_ACCESS_DENIED');
 let navigated=false;
 while(true){
  const current=await readOwned();guard();
  // pendingUrl describes an intention, not the committed document. Initial
  // blank tabs and in-flight navigations must finish naturally first.
  if(current.pendingUrl||!current.url||current.url==='about:blank'||current.status!=='complete'){await wait();continue;}
  let committed;try{committed=new URL(current.url);}catch{fail('FETCH_FAILED','ORIGIN_MISMATCH');}
  if(committed.origin!==origin)fail('FETCH_FAILED','ORIGIN_MISMATCH');
  if(committed.pathname===path)return current;
  // Check visible login UI on a noncanonical committed page. The boolean is
  // the only page value returned, and login tabs stay attached for the user.
  let check;try{[check]=await chrome.scripting.executeScript({target:{tabId:id},func:()=>[...document.querySelectorAll('input[type="password"]')].some(node=>{
   if(!node.getClientRects().length)return false;
   if(typeof getComputedStyle!=='function')return true;
   const style=getComputedStyle(node);return style.display!=='none'&&style.visibility!=='hidden';
  })});}catch{guard();fail('FETCH_FAILED','LOGIN_CHECK_FAILED');}
  guard();const latest=await readOwned();guard();
  if(typeof check?.result!=='boolean')fail('FETCH_FAILED','LOGIN_CHECK_FAILED');
  if(latest.pendingUrl||latest.status!=='complete'||latest.url!==current.url)continue;
  if(check.result)fail('LOGIN_REQUIRED');
  if(navigated)fail('FETCH_FAILED','NONCANONICAL_REDIRECT');
  if(committed.pathname!=='/')fail('FETCH_FAILED','UNEXPECTED_PATH');
  guard();navigated=true;
  try{await chrome.tabs.update(id,{url});}catch{guard();fail('FETCH_FAILED','NAVIGATION_FAILED');}
  guard();
 }
}
