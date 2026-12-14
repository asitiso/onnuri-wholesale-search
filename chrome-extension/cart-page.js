'use strict';
// A returned SUBMIT_UNVERIFIED is never retried. The portal may already have accepted it.
async function addBaekjeCart(target, quantity, actionId){
 const blocked=reason=>({status:'NOT_SUBMITTED',reason});
 if(location.origin!=='https://ibjp.co.kr'||location.pathname!=='/dist/comOrd'||!Number.isInteger(quantity)||quantity<1||quantity>999||!target?.name||!target.pack||!target.manufacturer||!Number.isFinite(target.price)||!/^[\w-]{8,80}$/.test(actionId))return blocked('입력 확인');
 if(globalThis.__onnuriCartLast?.id===actionId)return globalThis.__onnuriCartLast.result;
 const norm=x=>String(x||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 const text=n=>n?.innerText?.trim()||'';
 const visible=n=>!!n?.getClientRects().length;
 const money=v=>Number(String(v||'').replaceAll(',','').replace(/원$/,'').trim());
 const tables=[...document.querySelectorAll('table')].filter(t=>visible(t)&&t.querySelector('th')?.innerText.includes('보험코드')&&t.querySelector('tr')?.innerText.includes('담기'));
 if(tables.length!==1)return blocked('검색 화면 확인');
 const layout=()=>globalThis.ProductCore?.baekjeColumns?.(tables[0].querySelector('tr'));
 const cols=layout();if(!cols)return blocked('상품표 열 확인');
 const sameItem=r=>r.cells.length===11&&norm(text(r.cells[1]))===norm(target.name)&&norm(text(r.cells[2]))===norm(target.pack)&&
  norm(text(r.cells[cols.maker]))===norm(target.manufacturer)&&money(text(r.cells[cols.price]))===target.price;
 const matches=[...tables[0].querySelectorAll('tbody tr')].filter(sameItem);
 if(matches.length!==1)return blocked('같은 상품·포장·현재 단가를 확인하지 못했습니다.');
 const row=matches[0],field=row.cells[cols.quantity].querySelector('input[type=text],input[type=number]');
 const buttons=[...row.cells[cols.add].querySelectorAll('button')].filter(b=>text(b)==='담기'&&visible(b)&&!b.disabled);
 if(!visible(field)||field.disabled||field.readOnly||buttons.length!==1||text(row.cells[5])==='품절')return blocked('도매 수량 또는 담기 버튼 확인');
 function basketQuantity(){
  const cart=document.querySelector('.tbl_cart table');if(!visible(cart))return null;
  const head=[...cart.querySelectorAll('th')].map(e=>norm(text(e)));
  if(!head[1]?.includes('품목및규격')||head[2]!=='제약회사'||head[4]!=='수량'||head[6]!=='삭제')return null;
  const raw=[...cart.querySelectorAll('tbody tr')], lines=raw.filter(r=>r.cells.length===7);
  if(!lines.length)return raw.some(r=>/검색된 결과가 없습니다|담긴 상품이 없습니다/.test(text(r)))?0:null;
  // A virtualized basket can establish a delta only if the matching line is visible.
  const short=norm(target.name),pack=norm(target.pack),match=[];
  for(const tr of lines){
   const label=norm(text(tr.cells[1]));
   if(!label.includes(short)||!label.includes(pack)||norm(text(tr.cells[2]))!==norm(target.manufacturer))continue;
   if(![short+pack,short+'('+pack+')',short+'/'+pack,short+'['+pack+']',short+'·'+pack,short+'-'+pack].includes(label))return null;
   const input=tr.cells[4].querySelector('input[type=text],input[type=number]');
   const value=(input?.value||text(tr.cells[4])).replaceAll(',','');
   if(!/^\d{1,7}$/.test(value))return null;match.push(Number(value));
  }
  if(match.length===1)return match[0];
  if(match.length>1)return null;
  const scroll=cart.closest('.q-table__middle');
  if(scroll&&scroll.scrollHeight>scroll.clientHeight+2)return null;
  return 0;
 }
 const before=basketQuantity();if(before===null)return blocked('기존 장바구니 수량을 확인하지 못했습니다.');
 const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;
 field.focus();set.call(field,String(quantity));field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));
 await Promise.resolve();
 if(!row.isConnected||layout()?.price!==cols.price||!sameItem(row)||text(row.cells[5])==='품절'||
    row.cells[cols.quantity].querySelector('input[type=text],input[type=number]')!==field||
    !buttons[0].isConnected||buttons[0].disabled||Number(field.value)!==quantity||basketQuantity()!==before)return blocked('도매 화면이 바뀌었습니다.');
 const receipt={id:actionId,result:{status:'SUBMIT_UNVERIFIED',before,expected:before+quantity}};
 globalThis.__onnuriCartLast=receipt;
 buttons[0].click();
 const until=Date.now()+6500;
 while(Date.now()<until){
  const after=basketQuantity();if(after===before+quantity){
   receipt.result={status:'ADDED',before,after,quantity};return receipt.result;
  }
  await new Promise(resolve=>setTimeout(resolve,160));
 }
 return receipt.result;
}
if(typeof module!=='undefined')module.exports={addBaekjeCart};
