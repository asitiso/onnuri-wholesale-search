async function searchSamwonPage(query,deadline,request={},traceRound,expectedJobId){
 const job=globalThis.__centralSearchJob;
 const stopped=()=>job?.cancelled||globalThis.__centralSearchJob!==job?'CANCELLED':Date.now()>=deadline?'TIMEOUT':null;
 const fail=status=>({status,rows:[],source_complete:false,has_more:false}),sleep=ms=>new Promise(r=>setTimeout(r,ms));
 if(!job||(expectedJobId!==undefined&&job.id!==expectedJobId))return fail('CANCELLED');
 if(stopped())return fail(stopped());
 if(location.origin!=='https://www.pharmbox.co.kr'||location.pathname!=='/')return fail('FETCH_FAILED');
 if(Date.now()>=deadline)return fail('TIMEOUT');
 // Static phase/boolean diagnostics only; never product or account values.
 let traceStage='',traceMask=0;
 const progress=(stage,bits=0)=>{const mask=traceMask|bits;if(stage===traceStage&&mask===traceMask)return;traceStage=stage;traceMask=mask;try{const sent=chrome.runtime.sendMessage({kind:'samwon-progress',job_id:job?.id,round:traceRound,stage,mask});sent?.catch?.(()=>{});}catch{/* Diagnostics cannot change search. */}};
 progress('READY_CONTROLS',document.visibilityState==='visible'?1:0);
 let field,button,list;const ready=Date.now();
 do{if(stopped())return fail(stopped());if(document.querySelector('#P_H_PWD')?.getClientRects?.().length)return fail('LOGIN_REQUIRED');field=document.querySelector('#P_SRH_KEY');button=document.querySelector('#f_srh_pharm button.search-btn');list=document.querySelector('#PD_PRODUCT_LIST');if(field&&button&&list)break;if(document.querySelector('input[type="password"]'))return fail('LOGIN_REQUIRED');await sleep(150);}while(Date.now()<deadline&&Date.now()-ready<3000);
 if(stopped())return fail(stopped());if(!field||!button||button.disabled||!list)return fail('FETCH_FAILED');
 // A complete top-level document can still be fetching its default products.
 // Wait for that initial list before taking the baseline for our own search.
 progress('INITIAL_LIST');
 let initialSignature='',initialSince=Date.now(),initialReady=false;
 while(Date.now()<deadline){
  if(stopped())return fail(stopped());
  const indicator=document.querySelector('img[alt="Loading indicator"]');
  list=document.querySelector('#PD_PRODUCT_LIST');const scope=list?.closest('.main-left-mid');
  const text=scope?.innerText||'';
  progress('INITIAL_LIST',(indicator?4:0)|(indicator?.getClientRects().length?8:0)|(/총\s*([\d,]+)\s*개의\s*상품이\s*검색/.test(text)?16:0));
  if(!indicator||indicator.getClientRects().length||!text.match(/총\s*([\d,]+)\s*개의\s*상품이\s*검색/)){initialSince=Date.now();initialSignature='';}
  else{const current=text+'|'+field.value;if(current!==initialSignature){initialSignature=current;initialSince=Date.now();}else if(Date.now()-initialSince>=450){initialReady=true;break;}}
  await sleep(150);
 }
 if(stopped())return fail(stopped());if(!initialReady)return fail('TIMEOUT');
 progress('INITIAL_LIST',32);
 const oldRows=[...list.querySelectorAll('tr')];
 if(stopped())return fail(stopped());Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,query);
 if(stopped())return fail(stopped());field.dispatchEvent(new Event('input',{bubbles:true}));
 if(stopped())return fail(stopped());button.click();
 progress('RESULT_WAIT',64|(document.visibilityState==='visible'?2:0));
 let signature='',since=Date.now();
 while(Date.now()<deadline){if(stopped())return fail(stopped());await sleep(150);if(stopped())return fail(stopped());if(field.value!==query)return fail('FETCH_FAILED');
  const indicator=document.querySelector('img[alt="Loading indicator"]');
  if(!indicator)return fail('FETCH_FAILED');
  if(indicator.getClientRects().length){progress('RESULT_WAIT',128);since=Date.now();signature='';continue;}
  const current=document.querySelector('#PD_PRODUCT_LIST');if(!current)return fail('FETCH_FAILED');
  const trs=[...current.querySelectorAll('tr')],scope=current.closest('.main-left-mid');
  const count=scope?.innerText.match(/총\s*([\d,]+)\s*개의\s*상품이\s*검색/),total=count?Number(count[1].replaceAll(',','')):null;
  // A new row identity (or removal of all old rows) is required even on retry.
  if(trs.some(tr=>oldRows.includes(tr))||(!trs.length&&!oldRows.length&&current===list))continue;
  progress('RESULT_WAIT',256|(Number.isSafeInteger(total)&&total>=0?512:0));
  const rows=trs.map(tr=>{
   const c=[...tr.children];if(c.length!==12)return null;
   const text=i=>c[i].innerText.trim(),add=c[10].querySelector('button'),stock=text(6);
   const available=/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(stock)&&Number(stock.replaceAll(',',''))>0&&!!add&&!add.disabled;
   const sold=/^(?:품절|재고\s*없음)$/.test(stock);
   return {code:text(0),manufacturer:text(1),name:text(2),pack:text(3),price:text(5),price_unit:'PACK',
    cart_ready:available,orderable:available?true:null,explicit_sold_out:sold,...(stock==='0'?{stock_signal:'ZERO'}:{}),
    evidence:{fresh_list:true,detail_confirmed:false,source_consistent:true}};
  }).filter(Boolean).slice(0,200);
  const next=JSON.stringify(rows);if(next!==signature){signature=next;since=Date.now();continue;}if(Date.now()-since<450)continue;
  if(!Number.isSafeInteger(total)||total<0||total<rows.length)return fail('FETCH_FAILED');
  const header=scope?.querySelector('tr')?.innerText||'';if(!['보험코드','제조사','제품명','규격','단가','재고'].every(t=>header.includes(t)))return fail('FETCH_FAILED');
  return {status:total===0?'NO_RESULT':'OK',rows,source_complete:total===rows.length,has_more:total>rows.length,total_count:total};
 }
 return fail('TIMEOUT');
}

