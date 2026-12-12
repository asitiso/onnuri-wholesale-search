'use strict';
if(top===self && location.pathname==='/'){
 const call=message=>chrome.runtime.sendMessage(message).catch(()=>({ok:false}));
 const report=(event,data)=>document.dispatchEvent(new CustomEvent(event,{detail:JSON.stringify(data)}));
 document.documentElement.dataset.onnuriExtension=chrome.runtime.getManifest().version;
 document.addEventListener('onnuri-status',async()=>report('onnuri-channel',await call({kind:'pc-status'})));
 document.addEventListener('click',async event=>{
  if(!event.isTrusted)return;
  const target=event.target.closest?.('button');
  if(target?.id==='device-connect'){
   try{
    let token;
    if(location.origin==='http://127.0.0.1:4318'){
     const reply=await fetch('/api/local-connection',{cache:'no-store'});if(!reply.ok)throw Error();
     token=(await reply.json()).token;
    }
    report('onnuri-channel',await call({kind:'pc-connect',token}));
   }catch{report('onnuri-channel',{ok:false});}
  }
  if(target?.id==='device-accounts')await call({kind:'pc-options'});
 });
 document.addEventListener('onnuri-search',async event=>{
  if(location.origin!=='https://onnuri-wholesale-search.vercel.app'||typeof event.detail!=='string'||event.detail.length>6500)return;
  let input;try{input=JSON.parse(event.detail);}catch{return;}
  const result=await call({kind:'pc-search',supplier:input.supplier,request:input.request});
  report('onnuri-result',{supplier:input.supplier,attempt:input.request.attempt,result:result.ok?result.result:{status:'UNVERIFIED',error_category:'CHROME_BRIDGE_NOT_CONNECTED'}});
 });
 report('onnuri-ready',{ready:true});
}
