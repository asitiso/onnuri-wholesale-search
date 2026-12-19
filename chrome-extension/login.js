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
  if(document.readyState!=='complete'||password.id!=='memPw'||form?.id!=='loginForm')return 'manual';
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
 if(fields[0].value&&fields[0].value.toLowerCase()!==account.user.toLowerCase())return 'manual';
 if(password.value&&password.value!==account.password)return 'manual';
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 const user=geo?account.user.toUpperCase():account.user;
 for(const [node,value] of [[fields[0],user],[password,account.password]]){
  set.call(node,value);
  node.dispatchEvent(new Event('input',{bubbles:true}));
  node.dispatchEvent(new Event('change',{bubbles:true}));
 }
 if(fields[0].value!==user||password.value!==account.password)return 'manual';
 if(hmp){
  // HMP binds its login handler to keypress on memPw. Trigger that handler
  // once instead of navigating a javascript: link from the isolated world.
  password.dispatchEvent(new KeyboardEvent('keypress',{
   key:'Enter',code:'Enter',keyCode:13,which:13,charCode:13,bubbles:true,cancelable:true
  }));
 }else button.click();
 return 'submitted';
}

async function hasLoginForm(id,tabId){
 try{
  const [probe]=await chrome.scripting.executeScript({
   target:{tabId,frameIds:[0]},func:officialLogin,args:[loginOrigins[id],null]
  });
  return probe?.result==='ready';
 }catch{return false;}
}

const signingIn=new Map();
async function tryDeviceLogin(id){
 if(signingIn.has(id))return signingIn.get(id);
 const task=submitDeviceLogin(id);
 signingIn.set(id,task);
 try{return await task;}finally{signingIn.delete(id);}
}

async function submitDeviceLogin(id){
 const origin=loginOrigins[id],config=suppliers[id];
 const marker='loginPending/'+id;
 const saved=await chrome.storage.local.get([config.key,marker]);
 const tabId=saved[config.key];
 const owner=running.get(id);
 const stop=reason=>{if(owner)owner.loginReason=reason;return false;};
 const current=()=>!owner?.cancelled&&running.get(id)===owner;
 if(!Number.isInteger(tabId)||!current())return false;
 // A successful search clears this marker. Only retry a prior failed submission
 // after a cooldown and a new employee search.
 if(typeof saved[marker]==='number'&&Date.now()-saved[marker]<300000)return stop("WAIT");
 const target={tabId,frameIds:[0]};
 const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 try{
  if(!await DeviceVault.registered(id))return stop("UNSAVED");
  let documentId;
  for(let i=0;i<12&&current();i++){
   const tab=await chrome.tabs.get(tabId);
   if(new URL(tab.url).origin!==origin)return false;
   const [check]=await chrome.scripting.executeScript({target,func:officialLogin,args:[origin,null]});
   if(check?.result==='ready'&&check.documentId){documentId=check.documentId;break;}
   await pause(250);
  }
  if(!documentId||!current())return stop("FORM");
  const account=await DeviceVault.read(id);
  if(!account||!current())return false;
  await chrome.storage.local.set({[marker]:Date.now()});
  if(!current()){await chrome.storage.local.remove(marker);return false;}
  const [sent]=await chrome.scripting.executeScript({target:{tabId,documentIds:[documentId]},func:officialLogin,args:[origin,account]});
  if(sent?.result==='manual'){await chrome.storage.local.remove(marker);return stop('MANUAL');}
  const polls=id==='HMP'?35:18;
  let lastState;
  for(let i=0;i<polls&&current();i++){
   await pause(400);
   try{
    const [state]=await chrome.scripting.executeScript({target,func:()=>{
     if(location.origin==='https://www.hmpmall.co.kr'){
      if(/changePassword|drmntRelease|memberPolicy|verify|otp|captcha/i.test(location.pathname))return 'VERIFY';
      if([...document.querySelectorAll('input[autocomplete=one-time-code],iframe[src*="captcha"]')].some(e=>e.getClientRects().length))return 'VERIFY';
      if(location.pathname==='/login.do')return 'HMP_LOGIN';
      if(document.readyState!=='complete')return false;
      return location.pathname==='/home.do'||location.pathname==='/newhos_home.do'||document.body.innerText.includes('로그아웃');
     }
     const prompt=[...document.querySelectorAll('input[type=password],input[autocomplete=one-time-code],iframe[src*="captcha"]')].some(e=>e.getClientRects().length);
     return document.readyState==='complete'&&!prompt&&!/login|verify|captcha|authenticat|(?:^|\/)otp/i.test(location.pathname);
    }});
    lastState=state?.result;
    if(lastState==='VERIFY')return stop('VERIFY');
    if(lastState===true)return current();
   }catch{/* The old document can disappear during navigation. */}
  }
  if(lastState==='HMP_LOGIN')return stop('HMP_LOGIN');
 }catch{return stop('ERROR');}
 return stop('VERIFY');
}
