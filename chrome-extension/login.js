'use strict';
const loginOrigins={BAEKJE:'https://ibjp.co.kr',BOKSAN:'https://wos.nicepharm.com',GEOYOUNG:'https://bpm.geoweb.kr',SEHWA:'https://esehwa.co.kr',SAMWON:'https://www.pharmbox.co.kr',GEOPHARM:'https://orderpharm.geo-pharm.com',HMP:'https://www.hmpmall.co.kr',THESHOP:'https://www.shop.co.kr'};
// Runs in Chrome's isolated world, in the dedicated supplier tab only.
function officialLogin(origin,account){
 if(top!==self||location.origin!==origin)return 'manual';
 const visible=e=>e&&e.getClientRects().length&&!e.disabled&&!e.readOnly;
 const passwords=[...document.querySelectorAll('input[type=password]')].filter(visible);
 if(passwords.length!==1||passwords[0].autocomplete==='new-password')return 'manual';
 const password=passwords[0], form=password.form,root=form||password.closest('[role=form],section,main,.login_box,.login-box,.loginWrap')||password.parentElement?.parentElement?.parentElement;
 if(!root||form?.action&&new URL(form.action,location.href).origin!==origin)return 'manual';
 if([...root.querySelectorAll('[autocomplete=one-time-code],iframe[src*="captcha"],input[name*="captcha" i],input[name*="otp" i]')].some(visible))return 'manual';
 const fields=[...root.querySelectorAll('input:not([type]),input[type=text],input[type=email],input[type=tel]')].filter(visible);
 const controls=[...root.querySelectorAll('button,input[type=submit],input[type=image],a')].filter(e=>visible(e)&&/^(로그인|log\s*in|sign\s*in)$/i.test((e.innerText||e.value||e.alt||e.title||e.getAttribute('aria-label')||'').trim()));
 if(fields.length!==1||controls.length!==1)return 'manual';
 const action=controls[0].getAttribute('formaction');if(action&&new URL(action,location.href).origin!==origin)return 'manual';
 if(!account)return 'ready';
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 for(const [node,value] of [[fields[0],account.user],[password,account.password]]){
  set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));node.dispatchEvent(new Event('change',{bubbles:true}));
 }
 controls[0].click();return 'submitted';
}
async function tryDeviceLogin(id){
 const origin=loginOrigins[id],config=suppliers[id],tabId=(await chrome.storage.local.get(config.key))[config.key];
 const marker='loginPending/'+id;
 if(!Number.isInteger(tabId)||(await chrome.storage.local.get(marker))[marker])return false;
 try{
  const tab=await chrome.tabs.get(tabId);if(new URL(tab.url).origin!==origin)return false;
  const target={tabId,frameIds:[0]};
  const [check]=await chrome.scripting.executeScript({target,func:officialLogin,args:[origin,null]});
  if(check.result!=='ready'||!check.documentId)return false;
  const account=await DeviceVault.read(id);if(!account)return false;
  await chrome.storage.local.set({[marker]:true});
  await chrome.scripting.executeScript({target:{tabId,documentIds:[check.documentId]},func:officialLogin,args:[origin,account]});
  // A rejected login or OTP is left for the employee; never repeat saved passwords in a loop.
  for(let i=0;i<14;i++){
   await new Promise(resolve=>setTimeout(resolve,400));
   const [state]=await chrome.scripting.executeScript({target,func:()=>({loaded:document.readyState==='complete',login:!![...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code]')].find(e=>e.getClientRects().length),path:location.pathname})});
   if(state?.result?.loaded&&!state.result.login&&!/login|verify|captcha|authenticat|(?:^|\/)otp/i.test(state.result.path))return true;
  }
 }catch{/* The portal can navigate or require manual authentication. */}
 return false;
}
