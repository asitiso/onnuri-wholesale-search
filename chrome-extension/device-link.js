'use strict';
if(top===self && location.pathname==='/' && !globalThis.__onnuriDeviceLink){
 globalThis.__onnuriDeviceLink=true;
 const call=message=>chrome.runtime.sendMessage(message).catch(()=>({ok:false}));
 const report=(event,data)=>document.dispatchEvent(new CustomEvent(event,{detail:JSON.stringify(data)}));
 document.documentElement.dataset.onnuriExtension=chrome.runtime.getManifest().version;
 document.addEventListener('onnuri-status',async()=>report('onnuri-channel',await call({kind:'pc-status'})));
 document.addEventListener('onnuri-resume-install',async()=>{
  if(location.origin==='https://onnuri-wholesale-search.vercel.app')report('onnuri-channel',await call({kind:'pc-connect'}));
 });
 document.addEventListener('click',async event=>{
  if(!event.isTrusted)return;
  const target=event.target.closest?.('button');
  if(target?.dataset.cartSupplier && !target.disabled){
   const quantity=Number(target.parentElement.querySelector('input[type=number]')?.value);
   if(!Number.isInteger(quantity)||quantity<1||quantity>999){report('onnuri-cart-message',{message:'수량을 1~999포장 사이의 정수로 입력하세요.'});return;}
   const item=JSON.parse(target.dataset.cartItem),supplier=target.dataset.cartSupplier,actionId=target.dataset.actionId;
   target.disabled=true;
   report('onnuri-cart-message',{actionId,state:'pending',message:'백제 장바구니 반영 확인 중…'});
   const result=await call({kind:'pc-cart',supplier,item,quantity,actionId});
   const added=result.status==='ADDED',unsent=result.status==='NOT_SUBMITTED';
   report('onnuri-cart-message',{actionId,state:unsent?'unsent':added?'added':'uncertain',message:added?'백제 장바구니 · '+item.name+' '+item.pack+' · '+result.before+' → '+result.after+'포장':unsent?'전송 전 중단 · '+(result.reason||'상품을 다시 조회하세요.'):'반영 여부 미확인 · 추가로 담기 전에 백제 장바구니 수량을 확인하세요.'});
  }
  if(target?.id==='device-connect'){
   try{
    let token;
    if(location.origin==='http://127.0.0.1:4318'){
     const reply=await fetch('/api/local-connection',{cache:'no-store'});if(!reply.ok)throw Error();
     token=(await reply.json()).token;
    }
    report('onnuri-channel',await call({kind:'pc-connect',token,interactive:true}));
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
