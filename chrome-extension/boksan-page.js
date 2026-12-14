// Standalone functions: chrome.scripting serializes each function into the page.
// Only search UI and the product result region are accessed.
async function prepareBoksanSearch(query,deadline=Date.now()+25000){
 const guard=globalThis.__centralSearchJob;const cancelled=()=>guard?.cancelled||globalThis.__centralSearchJob!==guard;
 if(location.origin!=='https://wos.nicepharm.com')return {status:'FETCH_FAILED'};
 const start=Date.now();
 do{
  if(cancelled())return {status:'CANCELLED'};if(Date.now()>=deadline)return {status:'TIMEOUT'};
  const field=document.querySelector('#tx_physic'),button=document.querySelector('#btn_search2');
  if(!field&&document.querySelector('input[type="password"]'))return {status:'LOGIN_REQUIRED'};
  if(location.pathname==='/Service/Order/Order.asp'&&field&&button&&!button.disabled){
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,query);
   field.dispatchEvent(new Event('input',{bubbles:true}));
   if(cancelled())return {status:'CANCELLED'};if(Date.now()>=deadline)return {status:'TIMEOUT'};
   button.click();return {status:'SEARCH_STARTED'};
  }
  await new Promise(resolve=>setTimeout(resolve,150));
 }while(Date.now()-start<3000);
 return {status:'FETCH_FAILED'};
}
function readBoksanPage(query){
 const fail=status=>({status,rows:[],links:[]});
 if(location.origin!=='https://wos.nicepharm.com')return fail('FETCH_FAILED');
 const field=document.querySelector('#tx_physic');
 if(!field&&document.querySelector('input[type="password"]'))return fail('LOGIN_REQUIRED');
 const region=document.querySelector('#physic_list');
 if(location.pathname!=='/Service/Order/Order.asp'||!field||field.value!==query||!region)return fail('FETCH_FAILED');
 const text=element=>element.innerText.trim();
 const headers=['KD코드','제조사','제품명','규격','구분','단가','박스입수','재고','수량','선택'];
 const trs=[...region.querySelectorAll('tr')];
 const header=trs.find(tr=>tr.cells.length===10&&headers.every((h,i)=>text(tr.cells[i])===h));
 if(!header)return fail('FETCH_FAILED');
 const rows=[];
 for(const tr of trs){
  if(tr===header)continue;
  const cells=[...tr.cells];
  if(!cells.length||cells.every(c=>!text(c)))continue;
  if(cells.length!==10)return fail('FETCH_FAILED');
  if(!text(cells[2]))return fail('FETCH_FAILED');
  const quantity=[...cells[8].querySelectorAll('input[type="text"]')].find(x=>!x.disabled&&!x.readOnly);
  const stock=text(cells[7]),positive=/^(?:\d+|[1-9]\d{0,2}(?:,\d{3})+)$/.test(stock)&&Number(stock.replaceAll(',',''))>0;
  const sold=stock==='품절';
  // Only the local product number is returned. Customer parameters in the
  // observed detail link are never copied into the bridge response.
  const productIds=new Set();
  for(const link of cells[2].querySelectorAll('a')){
   const href=link.getAttribute('href');if(!href)continue;
   try{const url=new URL(href,location.href),ids=url.searchParams.getAll('pc');if(url.origin===location.origin&&url.pathname==='/Service/Order/PhysicInfo.asp'&&ids.length===1&&/^\d{7}$/.test(ids[0]))productIds.add(ids[0]);}catch{}
  }
  const source_product_id=productIds.size===1?[...productIds][0]:'';
  rows.push({code:text(cells[0]),source_product_id,manufacturer:text(cells[1]),name:text(cells[2]),pack:text(cells[3]),price:text(cells[5]),price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true},
   ...(stock==='0'?{stock_signal:'ZERO'}:{}),
   quantity_enabled:!!quantity,orderable:quantity&&positive&&!sold?true:null,explicit_sold_out:sold});
 }
 const current=new URL(location.href);
 const value=[...current.searchParams].find(([key])=>key.toLowerCase()==='page')?.[1]||'1';
 if(!/^[1-9]\d*$/.test(value))return fail('FETCH_FAILED');
 const page=Number(value),links=[];
 for(const link of region.querySelectorAll('a')){
  const label=text(link);
  const href=link.getAttribute('href');if(!href)continue;
  try{
   const url=new URL(href,location.href);
   const linkPage=[...url.searchParams].find(([key])=>key.toLowerCase()==='page')?.[1];
   if(linkPage===undefined)continue;
   if(!/^[1-9]\d*$/.test(linkPage)||url.origin!==location.origin||url.pathname!==location.pathname||url.searchParams.get('tx_physic')!==query||(/^[1-9]\d*$/.test(label)&&Number(linkPage)!==Number(label)))return fail('FETCH_FAILED');
   links.push({page:Number(linkPage),url:url.href});
  }catch{return fail('FETCH_FAILED');}
 }
 return {status:rows.length?'OK':'NO_RESULT',rows,links,page};
}

