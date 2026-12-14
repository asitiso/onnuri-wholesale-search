'use strict';
// Only runs inside Chrome's isolated extension world. Each adapter identifies
// the seller's cart and its add control separately from payment or order submission.
var PortalCart=(()=>{
 const routes={
  BOKSAN:['https://wos.nicepharm.com','/Service/Order/Order.asp'],
  GEOYOUNG:['https://bpm.geoweb.kr','/'],SEHWA:['https://esehwa.co.kr','/contents/order/order.asp'],
  SAMWON:['https://www.pharmbox.co.kr','/'],GEOPHARM:['https://orderpharm.geo-pharm.com','/pharmorder/order.php'],
  HMP:['https://www.hmpmall.co.kr','/search/searchTwoStepList.do','/order/shoppingCart.do'],
  THESHOP:['https://the.shop.co.kr','/contents/search','/order/cart']
 };
 const tx=n=>(n?.innerText||'').replace(/\s+/g,' ').trim();
 const norm=v=>String(v||'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
 const same=(a,b)=>!!norm(a)&&norm(a)===norm(b);
 const money=s=>{const n=String(s||'').replace(/원$/,'').trim();return /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(n)?Number(n.replaceAll(',','')):null;};
 const enabled=n=>!!n?.isConnected&&!!n.getClientRects().length&&!n.disabled&&n.getAttribute('aria-disabled')!=='true';
 const all=(el,selector)=>Array.from(el?.querySelectorAll(selector)||[]);
 const only=list=>list.length===1?list[0]:null;
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const reason=s=>({status:'NOT_SUBMITTED',reason:s});
 const frame=id=>{try{const d=document.getElementById(id)?.contentDocument;return d?.location.origin===location.origin&&d.readyState==='complete'?d:null;}catch{return null;}};
 const part=(r,k)=>r?.querySelector('[class*="'+k+'__"]');
 const value=n=>n?.querySelector('input[type=text],input[type=number]')?.value||tx(n);
 const rowMatch=(r,t,name,pack,maker)=>same(tx(r.cells[name]),t.name)&&same(tx(r.cells[pack]),t.pack)&&same(tx(r.cells[maker]),t.manufacturer);
 function scope(id,cart=false){const route=routes[id];return route&&location.origin===route[0]&&location.pathname===((cart&&route[2])||route[1]);}
 function constraints(item,qty){const min=item.min_order||1,step=item.order_step||1;return qty>=min && (qty-min)%step===0;}
 function uniqueEntry(id,t){
  let field,button,row,stock,price,peers=[];
  if(id==='BOKSAN'||id==='SEHWA'||id==='SAMWON'){
   const modes={
    BOKSAN:['#physic_list tr',10,2,3,1,5,7,8],
    SEHWA:['#area-physic-list table.list tr',7,0,1,2,4,3,5],
    SAMWON:['#PD_PRODUCT_LIST tr',12,2,3,1,5,6,7]
   };
   const [selector,count,ni,pi,mi,ci,si,qi]=modes[id],rows=all(document,selector).filter(r=>r.cells.length===count&&r.cells[qi].querySelector('input[type=text]'));
   row=only(rows.filter(r=>rowMatch(r,t,ni,pi,mi)&&money(tx(r.cells[ci]))===t.price));
   if(!row)return null;
   field=row.cells[qi].querySelector('input[type=text]');stock=money(tx(row.cells[si]));price=money(tx(row.cells[ci]));
   if(id==='BOKSAN')button=document.querySelector('input#btn_saveBag[alt="장바구니담기"]');
   if(id==='SEHWA')button=document.querySelector('[title="장바구니담기"][data-ng-click="InsertBag(\'btn\')"]');
   if(id==='SAMWON')button=only(all(row.cells[10],'button').filter(n=>tx(n)==='추가'));
   if(id!=='SAMWON')peers=rows.filter(r=>r!==row).map(r=>r.cells[qi].querySelector('input[type=text]'));
  }else if(id==='GEOYOUNG'){
   row=only(all(document,'#divSearchProductOuter tr').filter(r=>r.cells.length===7&&rowMatch(r,t,3,4,2)));
   const pane=document.querySelector('#div-product-info');
   if(!row||!t.source_id||!same(tx(pane?.querySelector('#product-detail-num')),t.source_id))return null;
   const fieldAt=label=>{const r=all(pane,'tr').find(r=>tx(r.cells[0])===label);return tx(r?.cells[1]);};
   price=money(fieldAt('주문단가'));stock=money(fieldAt('재고수량'));
   if(!same(tx(pane.querySelector('#product-detail-std')).replace(/\s*(?:일비|일급)$/,''),t.pack))return null;
   field=pane.querySelector('#product-detail-qty');button=pane.querySelector('#product-detail-btn-add-product');
   if(tx(button)!=='담기')return null;
  }else if(id==='GEOPHARM'){
   const list=frame('item_list_iframe'),details=frame('order_item_view_iframe');
   if(!list||!details||!t.source_id)return null;
   row=only(all(list,'tr').filter(r=>r.cells.length===6&&same(r.cells[2].querySelector('a')?.title||tx(r.cells[2]),t.name)&&same(tx(r.cells[1]),t.manufacturer)&&same(tx(r.cells[3]),t.pack)));
   const fields=new Map();
   for(const r of all(details,'tr'))for(let i=0;i+1<r.cells.length;i+=2)fields.set(norm(tx(r.cells[i])),tx(r.cells[i+1]));
   if(!row||!same(fields.get('제품코드'),t.source_id)||!same(fields.get('제품명'),t.name)||!same(fields.get('규격구분')?.split(/\s+\/\s+/)[0],t.pack))return null;
   price=money(fields.get('단가'));stock=money(fields.get('재고수량'));
   field=details.querySelector('#item_order_count');button=details.querySelector('#btn_add_cart[value="주문담기"]');
  }else if(id==='HMP'){
   const pane=document.getElementById('area_supply_detail_s');
   const rows=all(document,'#mainListTable tr[id^=mainList]').filter(r=>{
    const link=r.cells[2]?.querySelector('a'),id=link?.getAttribute('href')?.match(/searchSubList\(\s*'\d+'\s*,\s*'(\d+)'/)?.[1];
    return id===t.source_id&&same(tx(link),t.name)&&same(tx(r.cells[1]),t.manufacturer)&&same(tx(r.cells[3]),t.pack);
   });
   const facts=new Map(all(pane,'#pInfo dt').map(dt=>[norm(tx(dt)).replace(':',''),tx(dt.nextElementSibling)]));
   if(t.hmp_item_code&&!same(facts.get('상품코드'),t.hmp_item_code))return null;
   if(rows.length!==1||!same(tx(pane?.querySelector('#subListName')),t.name)||!same(facts.get('단위'),t.pack)||!same(facts.get('제조사'),t.manufacturer)||!same(tx(pane?.querySelector('#selectedSeller')),t.seller))return null;
   price=money(tx(pane.querySelector('#selectedPrice')));stock=money(tx(pane.querySelector('#selectedStock')));
   const terms=tx(pane),min=Number(terms.match(/최소주문수량\s*[:：]?\s*([\d,]+)\s*개/)?.[1]?.replaceAll(',',''))||1,step=Number(terms.match(/포장수량\s*[:：]?\s*([\d,]+)\s*개\s*단위/)?.[1]?.replaceAll(',',''))||1;
   if(min!==(t.min_order||1)||step!==(t.order_step||1))return null;
   field=pane.querySelector('#stockInputBox');button=pane.querySelector('#shoppitnCartBtn');if(!norm(button?.textContent).includes('장바구니담기'))return null;
  }else if(id==='THESHOP'){
   const facts=new Map(all(part(document,'search-product_txt_box'),'dt').map(dt=>[tx(dt),tx(dt.nextElementSibling)]));
   const name=tx(part(document,'search-product_tit_box')?.querySelector('h2')),spec=facts.get('규격');
   if(t.spec&&!same(t.spec,spec))return null;
   const drugCode=t.insurance_code&&t.insurance_code===facts.get('보험코드');
   if(t.insurance_code&&!drugCode||!same(facts.get('단위'),t.pack)||!same(facts.get('제조사'),t.manufacturer))return null;
   if(!same(name,t.name)&&!(drugCode&&name&&spec&&same(name+spec,t.name)))return null;
   row=only(all(document,'[class*="search-product-item_pro_opt__"]').filter(o=>enabled(o)&&same(tx(part(o,'search-product-item_tit')),t.seller)));
   if(!row)return null;
   price=money(tx(part(part(row,'search-product-item_price_box'),'search-product-item_won')));stock=ProductCore.shopStock(tx(part(row,'search-product-item_inventory')));
   field=row.querySelector('input[type=text]');button=row.querySelector('[aria-label="담기"]')?.closest('button');
   const terms=tx(row),min=Number(terms.match(/최소\s*([\d,]+)\s*개/)?.[1]?.replaceAll(',',''))||1,step=Number(terms.match(/주문단위\s*([\d,]+)\s*개/)?.[1]?.replaceAll(',',''))||1;
   if(min!==(t.min_order||1)||step!==(t.order_step||1))return null;
  }
  if(!enabled(field)||field.readOnly||!enabled(button)||stock<=0||price!==t.price)return null;
  if(peers.some(el=>el&&el.value.trim()&&!/^0+$/.test(el.value.trim())))return {blocked:'도매 목록에 다른 품목 수량이 입력돼 있습니다. 함께 담기지 않도록 중단했습니다.'};
  return {field,button,stock};
 }
 async function selectDetail(id,t){
  if(id==='THESHOP'){
   if(uniqueEntry(id,t))return;
   const normal=value=>norm(value).replace(/밀리그[램람]/g,'mg');
   const options=all(document,'[class*="item_result_opt__"]').filter(option=>{
    const group=option.closest('[class*="item_inner__"]');
    if(t.spec&&normal(tx(part(option,'item_name')))!==normal(t.spec+t.pack))return false;
    return enabled(option)&&normal(tx(part(group,'item_title')?.querySelector('strong')))===normal(t.list_name||t.name)&&
     tx(part(option,'item_name')).split(/\s+/).some((_word,i,words)=>normal(words.slice(i).join(' '))===normal(t.pack));
   });
   // TheShop sometimes lists several identical pack labels. Only a fresh
   // matching detail, seller and price can authorize the later cart click.
   for(const option of options.slice(0,4)){
    if(!option.isConnected)return;
    option.click();
    const end=Date.now()+1400;
    while(Date.now()<end){
     if(uniqueEntry(id,t))return;
     await sleep(100);
    }
   }
   return;
  }
  if(id==='HMP'){
   if(uniqueEntry(id,t))return;
   const r=only(all(document,'#mainListTable tr[id^=mainList]').filter(r=>{
    const a=r.cells[2]?.querySelector('a'),code=a?.getAttribute('href')?.match(/searchSubList\(\s*'\d+'\s*,\s*'(\d+)'/)?.[1];
    return code===t.source_id&&same(tx(a),t.name)&&same(tx(r.cells[3]),t.pack)&&same(tx(r.cells[1]),t.manufacturer);
   }));
   if(!r)return;
   if(!ProductCore.selectHmpDetail(document,{rowId:r.id,source_product_id:t.source_id,name:t.name,pack:t.pack,manufacturer:t.manufacturer}))return;
   const end=Date.now()+3200;let selected=false;
   while(Date.now()<end){
    if(uniqueEntry(id,t))return;
    const detail=document.querySelector('#area_supply_detail_s');
    if(!selected&&same(tx(detail?.querySelector('#subListName')),t.name)){
     const offer=only(all(detail,'.tbl_supply tr.subListBody').filter(tr=>tr.cells.length===5&&same(tx(tr.cells[1]),t.seller)));
     const radio=offer?.querySelector('input[type=radio]');
     if(radio&&!radio.disabled&&!radio.checked){radio.click();selected=true;}
    }
    await sleep(120);
   }
   return;
  }
  if(id!=='GEOYOUNG'&&id!=='GEOPHARM')return;
  if(uniqueEntry(id,t))return;
  const doc=id==='GEOPHARM'?frame('item_list_iframe'):document;
  const rows=all(doc,id==='GEOPHARM'?'tr':'#divSearchProductOuter tr');
  const row=only(rows.filter(r=>id==='GEOYOUNG'?r.cells.length===7&&rowMatch(r,t,3,4,2):
   r.cells.length===6&&same(r.cells[2].querySelector('a')?.title||tx(r.cells[2]),t.name)&&same(tx(r.cells[1]),t.manufacturer)&&same(tx(r.cells[3]),t.pack)));
  if(!row||!t.source_id)return;
  row.click(); // Opens product details only. Never selects a different supply offer.
  const stop=Date.now()+3300;
  while(Date.now()<stop){if(uniqueEntry(id,t))return;await sleep(100);}
 }
 function labelEquals(label,item){
  const name=norm(item.name),pack=norm(item.pack),s=norm(label);
  return [name,name+pack,name+'('+pack+')',name+'/'+pack,name+'['+pack+']'].includes(s);
 }
 function totals(lines,t,empty=false){
  if(!lines.length)return empty?0:null;
  let sum=0;
  for(const line of lines){
   if(!line.name)return null;
   if(!labelEquals(line.name,t)){
    if(norm(line.name).includes(norm(t.name)))return null;
    continue;
   }
   if(line.pack && !same(line.pack,t.pack))continue;
   if(t.spec&&'spec' in line){
    if(!line.spec)return null;
    if(!same(line.spec,t.spec))continue;
   }
   if(line.maker && !same(line.maker,t.manufacturer))continue;
   if(line.seller && !same(line.seller,t.seller))continue;
   const qty=money(line.qty);
   if(!Number.isSafeInteger(qty)||qty<1||qty>1000000)return null;
   if(line.total!==undefined){if(money(line.total)!==qty*t.price)return null;}
   else if(money(line.unit)!==t.price)return null;
   sum+=qty;
  }
  return sum;
 }
 function readCart(id,t){
  if(!scope(id,true))return null;
  let table,header,columns,rows;
  if(id==='BOKSAN'){
   table=frame('ifrm_bag')?.querySelector('#bag_view table.bag_list');header=['건별취소','제품명','수량','금액'];columns={name:1,qty:2,total:3};
  }else if(id==='GEOYOUNG'){
   table=document.querySelector('#div-cart-list table');header=['NO.','제품명','주문센터','수량','단가','금액','삭제'];columns={name:1,qty:3,unit:4};
  }else if(id==='SAMWON'){
   table=document.querySelector('#PD_CART_LIST')?.closest('table');header=['','제품명','수량','단가'];columns={name:1,qty:2,unit:3};
  }else if(id==='GEOPHARM'){
   table=frame('order_temp_list_iframe')?.querySelector('table.magt10');header=['순번','제품명','수량','단가','가격','수정','삭제'];columns={name:1,qty:2,unit:3};
  }else if(id==='SEHWA'){
   table=document.querySelector('#area-bag-list table.list');header=['약품명','규격','제조사','판매단가','판매수량','금액'];columns={name:0,pack:1,maker:2,unit:3,qty:4};
  }else if(id==='THESHOP'){
   const sections=all(document,'li[class*="cart_item__"]').filter(enabled);
   const matches=[];
   for(const sec of sections){
    const seller=tx(part(sec,'cart_cart_tit')?.querySelector('h3')).replace(/\s*\([^()]*\)\s*$/,'');
    if(!seller)return null;
    if(!same(seller,t.seller))continue;
    const lines=all(sec,'[class*="cart_table__"] > ul').filter(enabled);
    if(!lines.length)return null;
    for(const line of lines){
     const item=part(line,'cart_item_name'),facts=all(part(item,'cart_txt'),'span');
     const parts=tx(facts[1]).split('/'),pack=parts.pop(),spec=parts.join('/'),qty=part(line,'cart_quantity')?.querySelector('input[type=text]')?.value;
     if(!item||facts.length!==2||!qty)return null;
     matches.push({name:tx(part(item,'cart_tit')),maker:tx(facts[0]),pack,spec,qty,unit:tx(part(part(line,'cart_unitprice'),'cart_tt_md')),seller});
    }
   }
   return totals(matches,t,sections.length>0||/장바구니(?:가|에).{0,20}(?:비어|없습니다)/.test(tx(document.body)));
  }else if(id==='HMP'){
   const form=document.querySelector('#shoppingCartForm');
   const tables=all(form,'table.tbl_pay').filter(x=>x.rows[0]?.innerText.includes('상품정보'));
   const matches=[];
   for(const group of tables){
    const seller=tx(group.previousElementSibling?.querySelector('[id^="cartSellerDataInfo"]')).replace(/\s*\(.*$/,'');
    if(!seller)return null;
    // The HMP cart prints the joint channel name for this verified storefront.
    if(!same(seller,t.seller)&&!(same(t.seller,'티제이팜')&&same(seller,'티제이팜&온라인팜')))continue;
    const lines=Array.from(group.rows).filter(r=>r.cells.length===9&&r.cells[4].classList.contains('num'));
    if(!lines.length)return null;
    for(const r of lines){
     const link=r.cells[2].querySelector('a'),product=link?.getAttribute('href')?.match(/searchProductMasterId\(\s*'(\d+)'/)?.[1];
     if(!product)return null;
     if(product!==t.source_id)continue;
     const name=tx(link),qty=r.cells[4].querySelector('input[type=text]')?.value;
     const facts=tx(r.cells[2].querySelector('span')).match(/^제조사\s*[:：]\s*(.+?)\s*\/\s*단위\s*[:：]\s*(.+)$/);
     if(!same(name,t.name)||!facts||!same(facts[1],t.manufacturer)||!same(facts[2],t.pack))return null;
     matches.push({name:t.name,qty,unit:tx(r.cells[3]),seller:t.seller});
    }
   }
   return totals(matches,t,tables.length>0||form&&/장바구니(?:가|에).{0,20}(?:비어|없습니다)/.test(tx(form)));
  }
  if(!table||!header.every((h,i)=>!h||same(tx(table.rows[0]?.cells[i]),h)))return null;
  rows=Array.from(table.rows).slice(1).filter(r=>r.getClientRects().length);
  const empty=rows.length===1&&rows[0].cells.length===1&&/장바구니.{0,20}(?:비어|없습니다)|주문내역이 없습니다/.test(tx(rows[0]));
  const lines=[];
  for(const r of rows){
   if(empty)break;
   if(r.cells.length<header.length)return null;
   lines.push(Object.fromEntries(Object.entries(columns).map(([key,i])=>[key,key==='qty'?value(r.cells[i]):tx(r.cells[i])])));
  }
  return totals(lines,t,empty);
 }
 async function submit(id,t,quantity,actionId,before,inspectOnly){
  const valid=scope(id)&&t&&t.name&&t.pack&&t.manufacturer&&Number.isSafeInteger(t.price)&&t.price>0&&Number.isInteger(quantity)&&quantity>=1&&quantity<=999&&/^[\w-]{8,100}$/.test(actionId);
  if(!valid)return reason('상품 또는 수량을 확인하세요.');
  if(!constraints(t,quantity))return reason('최소 '+t.min_order+'포장 · 주문 단위 '+t.order_step+'포장입니다.');
  const external=!!routes[id][2],old=globalThis.__onnuriPortalReceipt;
  if(old?.id===actionId)return old.result;
  await selectDetail(id,t);
  const line=uniqueEntry(id,t);
  if(!line||line.blocked)return reason(line?.blocked||'도매 화면의 상품·포장·단가가 바뀌었습니다. 재조회해 주세요.');
  if(line.stock<quantity)return reason('도매에서 해당 수량을 담을 수 없습니다.');
  if(!external)before=readCart(id,t);
  if(!Number.isSafeInteger(before)||before<0)return reason('현재 도매 장바구니의 해당 상품 수량을 확인하지 못했습니다.');
  if(inspectOnly)return {status:'PREPARED',before};
  let {field,button}=line;
  if(id==='THESHOP'){
   // The seller row becomes the active editor only after clicking its quantity
   // box. Typing into its inactive input makes the storefront clear the value.
   field.focus();field.click();await sleep(60);
   const active=uniqueEntry(id,t);if(!active?.field||active.blocked)return reason('판매처 수량 입력을 확인하세요.');
   field=active.field;button=active.button;field.focus();field.select();
   if(!field.ownerDocument.execCommand('insertText',false,String(quantity)))return reason('도매 수량 입력을 확인하세요.');
   await sleep(60);
  }else{
   const view=field.ownerDocument.defaultView;
   Object.getOwnPropertyDescriptor(view.HTMLInputElement.prototype,'value').set.call(field,String(quantity));
   field.dispatchEvent(new view.Event('input',{bubbles:true}));field.dispatchEvent(new view.Event('change',{bubbles:true}));await Promise.resolve();
  }
  const check=uniqueEntry(id,t);
  if(check?.button!==button||check?.field!==field||Number(field.value)!==quantity||check.stock<quantity||(!external&&readCart(id,t)!==before))return reason('수량 또는 도매 화면이 바뀌었습니다.');
  const receipt={id:actionId,result:{status:'SUBMIT_UNVERIFIED',before,expected:before+quantity}};
  globalThis.__onnuriPortalReceipt=receipt;
  button.click();
  if(id==='SEHWA')return {...receipt.result,status:'SUBMITTED'};
  if(external)return {...receipt.result,status:'SUBMITTED'};
  const end=Date.now()+8500;
  do{const after=readCart(id,t);if(after===before+quantity){receipt.result={status:'ADDED',before,after,quantity};return receipt.result;}await sleep(180);}while(Date.now()<end);
  return receipt.result;
 }
 return {readCart,submit};
})();
if(typeof module!=='undefined')module.exports=PortalCart;
