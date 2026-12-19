'use strict';
const loginOrigins={BAEKJE:'https://ibjp.co.kr',BOKSAN:'https://wos.nicepharm.com',GEOYOUNG:'https://bpm.geoweb.kr',SEHWA:'https://esehwa.co.kr',SAMWON:'https://www.pharmbox.co.kr',GEOPHARM:'https://orderpharm.geo-pharm.com',HMP:'https://www.hmpmall.co.kr',THESHOP:'https://www.shop.co.kr'};
// Runs in Chrome's isolated world, in the dedicated supplier tab only.
function officialLogin(origin,account){
 if(top!==self||location.origin!==origin)return 'manual';
 const visible=e=>e&&e.getClientRects().length&&!e.disabled&&!e.readOnly;
 const passwords=[...document.querySelectorAll('input[type=password]')].filter(visible);
 if(passwords.length!==1||passwords[0].autocomplete==='new-password')return 'manual';
 const password=passwords[0], form=password.form;
 const path=location.pathname;
 const baekje=origin==='https://ibjp.co.kr' && /^\/dist\/login\/?$/.test(path);
 const samwon=origin==='https://www.pharmbox.co.kr' && path==='/';
 const hmp=origin==='https://www.hmpmall.co.kr' && path==='/login.do';
 const geo=origin==='https://orderpharm.geo-pharm.com' && path==='/login.php';
 const root=baekje||samwon ? document :
  form||password.closest('[role=form],section,main,.login_box,.login-box,.loginWrap')||password.parentElement?.parentElement?.parentElement;
 if(!root||form?.action&&new URL(form.action,location.href).origin!==origin)return 'manual';
 const challenge='[autocomplete=one-time-code],iframe[src*="captcha"],input[name*="captcha" i],input[name*="otp" i]';
 if([...document.querySelectorAll(challenge)].some(visible))return 'manual';
 let userSelector='input:not([type]),input[type=text],input[type=email],input[type=tel]';
 let buttonSelector='button,input[type=submit],input[type=image],a';
 if(baekje){
  userSelector='input[placeholder*="아이디"]';
  buttonSelector='button';
 }else if(samwon){
  if(password.id!=='P_H_PWD')return 'manual';
  userSelector='#P_H_USER_ID';
  buttonSelector='div[onclick="pb_login();"]';
 }else if(geo){
  if(password.id!=='user_pwd'||form?.id!=='form')return 'manual';
  userSelector='#user_id';
  buttonSelector='input[type=submit]';
 }else if(hmp){
  if(password.id!=='memPw'||form?.id!=='loginForm')return 'manual';
  userSelector='#memId';
  buttonSelector='a[href="javascript:login.login();"]';
 }
 const fields=[...root.querySelectorAll(userSelector)].filter(visible);
 const controls=[...root.querySelectorAll(buttonSelector)].filter(e=>{
  const label=(e.innerText||e.value||e.alt||e.title||e.getAttribute('aria-label')||'').replace(/\s/g,'');
  return visible(e)&&(/^(로그인|login|signin)$/i.test(label)||hmp&&label==='로그인하기');
 });
 if(fields.length!==1||controls.length!==1)return 'manual';
 const button=controls[0];
 if(button.form&&button.form!==form)return 'manual';
 const action=button.getAttribute('formaction');
 if(action&&new URL(action,location.href).origin!==origin)return 'manual';
 if(!account)return 'ready';
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 const user=geo?account.user.toUpperCase():account.user;
 for(const [node,value] of [[fields[0],user],[password,account.password]]){
  set.call(node,value);
  node.dispatchEvent(new Event('input',{bubbles:true}));
  node.dispatchEvent(new Event('change',{bubbles:true}));
 }
 if(fields[0].value!==user||password.value!==account.password)return 'manual';
 button.click();
 return 'submitted';
}

async function tryDeviceLogin(id){
 const origin=loginOrigins[id],config=suppliers[id];
 const marker='loginPending/'+id;
 const saved=await chrome.storage.local.get([config.key,marker]);
 const tabId=saved[config.key];
 const owner=running.get(id);
 const current=()=>!owner?.cancelled&&running.get(id)===owner;
 if(!Number.isInteger(tabId)||!current())return false;
 // A successful search clears this marker. Only retry a prior failed submission
 // after a cooldown and a new employee search.
 if(typeof saved[marker]==='number'&&Date.now()-saved[marker]<300000)return false;
 const target={tabId,frameIds:[0]};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 try{
  if(!await DeviceVault.registered(id))return false;
  let documentId;
  for(let i=0;i<12&&current();i++){
   const tab=await chrome.tabs.get(tabId);
   if(new URL(tab.url).origin!==origin)return false;
   const [check]=await chrome.scripting.executeScript({target,func:officialLogin,args:[origin,null]});
   if(check?.result==='ready'&&check.documentId){documentId=check.documentId;break;}
   await pause(250);
  }
  if(!documentId||!current())return false;
  const account=await DeviceVault.read(id);
  if(!account||!current())return false;
  await chrome.storage.local.set({[marker]:Date.now()});
  if(!current()){await chrome.storage.local.remove(marker);return false;}
  const [sent]=await chrome.scripting.executeScript({target:{tabId,documentIds:[documentId]},func:officialLogin,args:[origin,account]});
  if(sent?.result==='manual'){await chrome.storage.local.remove(marker);return false;}
  for(let i=0;i<18&&current();i++){
   await pause(400);
   try{
    const [state]=await chrome.scripting.executeScript({target,func:()=>{
     const prompt=[...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha"]')].some(e=>e.getClientRects().length);
     return document.readyState==='complete'&&!prompt&&!/login|verify|captcha|authenticat|(?:^|\/)otp/i.test(location.pathname);
    }});
    if(state?.result===true)return current();
   }catch{/* The old document can disappear during navigation. */}
  }
 }catch{/* Keep the login tab available for manual sign-in. */}
 return false;
}
