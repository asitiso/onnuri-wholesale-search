'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),crypto=require('node:crypto').webcrypto;
const Core=require('../chrome-extension/product-core.js');
const request=Core.fromProduct({type:'SALE',name:'타이레놀정500mg10정',manufacturer:'복산',strength:'500mg',pack:{quantity:10,unit:'정'}},{attempt:'test-round',client_id:'test-pc'});
const observation=(id,rows,complete=true)=>Core.selectResult(request,id,{status:'OK',rows,source_complete:complete,has_more:!complete});
const row={name:'타이레놀정(존슨)',manufacturer:'켄뷰코리아판',pack:'500/10T',orderable:true,price:1234,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true}};
test('PMIT 판매 상품은 도매명·내부코드 대신 검증된 현재 상품·함량·포장으로 확정한다',()=>{
 for(const [supplier,r] of [
  ['BOKSAN',row],['BAEKJE',{...row,name:'타이레놀정500MG(존슨)(성인용)',pack:'10T'}],
  ['GEOYOUNG',{...row,name:'타이레놀정500mg(PTP) 10T 한국존슨앤드존슨',pack:'10T'}],
  ['SAMWON',{...row,name:'타이레놀정',pack:'500mg/10T'}]
 ]){
  assert.equal(observation(supplier,[r]).price,1234);
  assert.equal(observation(supplier,[{...r,price:2345}]).price,2345);
 }
 for(const r of [{...row,pack:'325/10T'},{...row,pack:'500/30T'},{...row,manufacturer:'다른제약'},{...row,name:'타이레놀콜드에스정(존슨)'},{...row,name:'타이레놀이알서방정'},{...row,evidence:{fresh_list:false,source_consistent:true}}])assert.equal(observation('BOKSAN',[r]).price,null);
});
test('부분 목록의 판매처는 현재 상품·포장과 담기 가능을 상세에서 확인해야 가격이 표시된다',()=>{
 const offer={...row,name:'타이레놀정500mg',pack:'10정',seller:'검사 판매처',evidence:{...row.evidence,detail_confirmed:true}};
 const value=observation('THESHOP',[offer,{...offer,price:1000,seller:'두 번째'}],false);
 assert.equal(value.status,'AVAILABLE');assert.equal(value.price,1000);assert.equal(value.seller,'두 번째');
 assert.equal(observation('THESHOP',[{...offer,explicit_sold_out:true}],false).status,'MATCH_REVIEW');
 assert.equal(observation('THESHOP',[{...offer,evidence:row.evidence}],false).status,'MATCH_REVIEW');
});
test('동일 포장의 판매처별 가격과 최소 수량을 보존하고 다른 포장을 담기 대상에서 제외한다',()=>{
 const make=(seller,price,min_order,pack='10정')=>({...row,name:'타이레놀정500mg',pack,seller,price,min_order,order_step:min_order,evidence:{...row.evidence,detail_confirmed:true}});
 for(const supplier of ['THESHOP','HMP']){
  const result=observation(supplier,[make('20포장 업체',2000,20),make('1포장 업체',2010,1),make('다른 포장',1000,1,'30정')],false);
  assert.equal(result.cart_item.min_order,20);
  assert.deepEqual(result.cart_offers.map(c=>[c.seller,c.price,c.min_order||1,c.order_step||1]),[['20포장 업체',2000,20,20],['1포장 업체',2010,1,1]]);
 }
});
test('HMP는 공동 표시된 판매처·상품코드·제조사·포장·단가를 대조해 실제 수량을 읽는다',()=>{
 const text=s=>({innerText:s}),item={seller:'티제이팜',source_id:'123456',name:'검사용정',manufacturer:'검사제약',pack:'10T',price:2500};
 const link={innerText:'검사용정',getAttribute:()=>"Javascript:Util.searchProductMasterId('123456','검사용정','123','');"};
 const description=text('제조사:검사제약 / 단위:10T');
 const cells=[{},{},{querySelector:s=>s==='a'?link:description},text('2,500원'),{classList:{contains:c=>c==='num'},querySelector:()=>({value:'2'})},{},{},{},{}];
 const group={rows:[{innerText:'상품정보 상품금액 수량(재고)',cells:[]},{cells}],previousElementSibling:{querySelector:()=>text('티제이팜&온라인팜 (☎)')}};
 const form={querySelectorAll:()=>[group]},ctx=vm.createContext({location:{origin:'https://www.hmpmall.co.kr',pathname:'/order/shoppingCart.do'},document:{querySelector:()=>form}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../chrome-extension/portal-cart.js'),'utf8'),ctx);
 assert.equal(ctx.PortalCart.readCart('HMP',item),2);
 assert.equal(ctx.PortalCart.readCart('HMP',{...item,manufacturer:'다른 제약'}),null);
 assert.equal(ctx.PortalCart.readCart('HMP',{...item,pack:'30T'}),null);
 assert.equal(ctx.PortalCart.readCart('HMP',{...item,price:2000}),null);
 assert.equal(ctx.PortalCart.readCart('HMP',{...item,seller:'별도판매처'}),0);
});
test('더샵에서 단위와 가격이 같아도 규격이 다른 튜브는 장바구니 수량에 더하지 않는다',()=>{
 const name='검사용연고',seller='검사공급사',manufacturer='가상제약',pack='1개 (튜브)';
 const part=k=>'[class*="'+k+'__"]';
 const el=(innerText='',one={},many={})=>({innerText,querySelector:s=>one[s],querySelectorAll:s=>many[s]||[],isConnected:true,getClientRects:()=>[{}],getAttribute:()=>null});
 const line=(spec,value)=>{
  const txt=el('',{},{span:[el(manufacturer),el(spec?spec+' / '+pack:pack)]});
  return el('',{[part('cart_item_name')]:el('',{[part('cart_tit')]:el(name),[part('cart_txt')]:txt}),
   [part('cart_quantity')]:el('',{'input[type=text]':{value}}),[part('cart_unitprice')]:el('',{[part('cart_tt_md')]:el('123원')})});
 };
 const lines=[line('5그램','2'),line('10그램','3')];
 const sec=el('',{[part('cart_cart_tit')]:el('',{h3:el(seller)})},{'[class*="cart_table__"] > ul':lines});
 const ctx=vm.createContext({location:{origin:'https://the.shop.co.kr',pathname:'/order/cart'},document:el('',{},{'li[class*="cart_item__"]':[sec]})});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../chrome-extension/portal-cart.js'),'utf8'),ctx);
 const read=spec=>ctx.PortalCart.readCart('THESHOP',{name,seller,manufacturer,pack,spec,price:123});
 assert.equal(read('10그램'),3);assert.equal(read('5그램'),2);assert.equal(read('20그램'),0);
 lines.push(line('','1'));assert.equal(read('10그램'),null);
});
test('직원이 고른 후보는 새로 확인한 가격을 상품명과 구분해 표시하고 다른 포장·오래된 응답을 거절한다',()=>{
 const specific={...row,name:'표기차이정 500mg',manufacturer:'검사용 제조사',pack:'10T'};
 const requestFor=c=>({...request,candidate_filter:{supplier:'SAMWON',row_fingerprint:Core.rowFingerprint(c)}});
 const answer=(c,req=requestFor(c))=>Core.selectResult(req,'SAMWON',{status:'OK',rows:[c],source_complete:false});
 const value=answer(specific);
 assert.equal(value.status,'CANDIDATE_CONFIRMED');assert.equal(value.candidate_offer.price,1234);assert.equal(value.price,null);
 assert.equal(answer({...specific,price:3210}).candidate_offer.price,3210);
 assert.match(answer({...specific,pack:'30T'}).review_reason,/포장/);
 assert.match(answer({...specific,evidence:{fresh_list:true}}).review_reason,/상세/);
 assert.match(answer({...specific,seller:'또 다른 판매처'},requestFor(specific)).review_reason,/일치하지/);
});
test('백제 실제 담기는 공식 주문 화면·정수 수량·대상 행 검증 전에는 실행하지 않는다',async()=>{
 const src=fs.readFileSync(path.join(__dirname,'../chrome-extension/cart-page.js'),'utf8');
 const page=vm.createContext({location:{origin:'https://wrong.invalid',pathname:'/dist/comOrd'},document:{querySelectorAll(){return [];}}});
 vm.runInContext(src,page);
 const item={name:'검사상품',pack:'10T',manufacturer:'검사용',price:100};
 assert.equal((await page.addBaekjeCart(item,1,'example-action')).status,'NOT_SUBMITTED');
 page.location.origin='https://ibjp.co.kr';
 assert.equal((await page.addBaekjeCart(item,0,'example-action')).status,'NOT_SUBMITTED');
 assert.equal((await page.addBaekjeCart(item,1,'example-action')).status,'NOT_SUBMITTED');
});
function memoryDB(){
 const values=new Map();
 return {values,open(){const request={};queueMicrotask(()=>{request.result={transaction(){const tx={objectStore(){return Object.fromEntries(['get','add','put','delete'].map(method=>[method,(a,b)=>{
  const result={};queueMicrotask(()=>{const key=b===undefined?a:b;
   if(method==='add'&&values.has(key)){tx.onabort();return;}
   if(method==='put'||method==='add')values.set(key,a);
   if(method==='delete')values.delete(key);
   result.result=values.get(key);tx.oncomplete();});return result;
  }]));}};return tx;}};request.onsuccess();});return request;}};
}
test('PC별 관리자 변경 권한과 암호화 보관·자동 로그인용 복호화를 검사한다',async()=>{
 const indexedDB=memoryDB(),context=vm.createContext({indexedDB,crypto,TextEncoder,TextDecoder,ProductCore:Core});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../chrome-extension/vault.js'),'utf8'),context);
 const vault=vm.runInContext('DeviceVault',context),pin='test-admin-123',value={user:'test-user',password:'synthetic-only'};
 await vault.save('BAEKJE',value,pin);
 assert.equal(indexedDB.values.get('device-key').extractable,false);
 assert.deepEqual(Object.keys(indexedDB.values.get('account/BAEKJE')).sort(),['iv','sealed']);
 assert.equal((await vault.read('BAEKJE')).password,value.password);
 await assert.rejects(()=>vault.remove('BAEKJE','wrong-pin-123'));assert.equal(await vault.registered('BAEKJE'),true);
 await vault.remove('BAEKJE',pin);assert.equal(await vault.read('BAEKJE'),null);
});

function hostedPage(session,fixtureProduct,timers={}){
 const nodes=new Map(),document=new EventTarget(),origin='https://onnuri-wholesale-search.vercel.app';
 function element(tag){
  return {tag,children:[],dataset:{},hidden:false,value:'',textContent:'',classList:{toggle(){}},
   append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
   setAttribute(){},focus(){},closest(){return this;}};
 }
 document.getElementById=id=>{if(!nodes.has(id))nodes.set(id,element('div'));return nodes.get(id);};
 document.createElement=element;document.documentElement=element('html');
 const get=document.getElementById,stations=require('../src/supplier-directory.cjs');
 const product=fixtureProduct||{id:'signup-test-product',type:'SALE',name:'확인용정500mg10정',pack:{quantity:10,unit:'정'}};
 get('mode').value='live';
 class DetailEvent extends Event{constructor(name,options){super(name);this.detail=options.detail;}}
 const send=(type,data)=>document.dispatchEvent(new DetailEvent(type,{detail:JSON.stringify(data)}));
 const context=vm.createContext({location:{origin},document,Event,CustomEvent:DetailEvent,crypto,ProductCore:Core,Otc:require('../public/otc.js'),
  sessionStorage:{getItem:k=>session.get(k)||null,setItem:(k,v)=>session.set(k,v),removeItem:k=>session.delete(k)},
  localStorage:{getItem:()=>null,setItem(){}},Engine:Array.isArray(product)?require('../public/engine.js'):{search:(rows,term)=>term?[{product:rows[0]}]:[]},
  fetch:async url=>({json:async()=>url.includes('catalog')?{products:[product].flat()}:stations}),
  setTimeout(){return 1;},clearTimeout(){},...timers});
 const searches=[];
 document.addEventListener('onnuri-search',e=>searches.push(JSON.parse(e.detail)));
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8'),context);
 return {get,document,send,stations,product,searches,ready:()=>new Promise(resolve=>setImmediate(resolve))};
}
test('미기재 포장은 이번 도매에서 확인된 선택지만 모아 새 시도로 8곳을 조회한다',async()=>{
 const product={type:'SALE',id:'qa-blank',name:'가상연고',manufacturer:'가상제약'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.7';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const first=page.searches[0].request;
 const row=(name,pack,manufacturer=product.manufacturer)=>({name,pack,manufacturer,orderable:true,price:1234,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true}});
 const rows=[row('가상연고5g','1EA'),row('가상연고','5G'),row('가상연고','10g'),row('가상연고','1EA'),row('가상연고플러스','15G'),row('가상연고','20G','다른회사')];
 page.send('onnuri-result',{supplier:'BAEKJE',attempt:first.attempt,result:Core.selectResult(first,'BAEKJE',{status:'OK',source_complete:true,rows})});
 const choices=page.get('pack-choices');
 assert.equal(choices.hidden,false);assert.deepEqual(choices.children.slice(1).map(c=>c.textContent),['5g','10g']);
 assert.match(page.get('summary').textContent,/포장 선택 전.*포장 후보 1곳/);
 choices.children[2].onclick();
 assert.equal(choices.hidden,true);assert.equal(page.searches.length,16);
 for(const {request} of page.searches.slice(8)){
  assert.notEqual(request.attempt,first.attempt);assert.deepEqual(request.context.pack,{quantity:10,unit:'g'});
  assert.equal(request.context.name,product.name);assert.equal(request.context.manufacturer,product.manufacturer);
 }
});
test('짧은 브랜드로 검색해도 같은 화면에서 PMIT 상품과 포장을 바로 선택한다',async()=>{
 const items=['가상연고5그람','가상연고10그람','가상크림'].map((name,i)=>({type:'SALE',id:'qa-'+i,name,manufacturer:'가상제약'}));
 const page=hostedPage(new Map(),items);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.7';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{baekje:'CHROME_CONNECTED'}});
 page.get('query').value='가상';page.get('search-button').onclick();
 assert.equal(page.searches[0].request.kind,'QUERY');
 const box=page.get('pack-choices');assert.equal(box.hidden,false);
 box.children.find(b=>b.textContent===items[1].name).onclick();
 assert.equal(box.hidden,true);assert.equal(page.searches[1].request.context.pack.quantity,10);
 assert.equal(page.searches[1].request.query_text,'가상연고');
});
test('더샵 제형 단위 검색 실패는 목록을 한 번 다시 읽고 최초 포장을 재검증한다',async()=>{
 const page=hostedPage(new Map(),{type:'SALE',id:'qa-gel',name:'가상겔10g',manufacturer:'가상제약'});
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.7';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{theshop:'CHROME_CONNECTED'}});
 const start=()=>{page.get('query').value='가상겔10g';page.get('search-button').onclick();return page.searches.at(-1).request;};
 const send=(r,result)=>page.send('onnuri-result',{supplier:'THESHOP',attempt:r.attempt,result});
 const reply=(request,spec)=>{
  const raw={name:'가상겔',pack:'1겔 (튜브)',spec,manufacturer:'가상제약',orderable:true,cart_ready:true,price:1234,
   price_unit:'PACK',seller:'시험',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
  send(request,Core.selectResult(request,'THESHOP',{status:'OK',source_complete:false,rows:[raw]}));
 };
 const cells=()=>page.get('rows').children.find(e=>e.children[0].textContent==='더샵').children;
 for(const spec of ['20그램','10그램']){
  const initial=start();send(initial,{status:'FETCH_FAILED'});
  const extra=page.searches.at(-1).request;
  assert.equal(initial.context.pack.quantity,10);assert.equal(extra.context.pack,undefined);assert.notEqual(extra.attempt,initial.attempt);
  reply(extra,spec);await page.ready();
  assert.equal(cells()[2].textContent,spec==='10그램'?'1,234원':'—');
 }
 const next=start();send(next,{status:'FETCH_FAILED'});
 const extra=page.searches.at(-1).request,latest=start();
 reply(extra,'10그램');send(latest,{status:'LOGIN_REQUIRED'});await page.ready();
 assert.equal(cells()[1].textContent,'로그인 필요');assert.equal(page.searches.length,7);
});
test('선택한 후보는 미확인에서 빼고 별도 표기하며 원포장을 한 번만 표시한다',async()=>{
 const page=hostedPage(new Map(),{type:'SALE',id:'qa-tube',name:'가상겔 10g',manufacturer:'가상제약'});
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.7';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{hmp:'CHROME_CONNECTED'}});
 page.get('query').value='가상겔 10g';page.get('search-button').onclick();
 const raw={name:'가상겔(가상추출물)(튜브) 10g',pack:'1EA',manufacturer:'가상제약',source_product_id:'123',seller:'시험',
  orderable:true,cart_ready:true,price:1234,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 const cells=()=>page.get('rows').children.find(e=>e.children[0].textContent==='HMP').children;
 const reply=request=>page.send('onnuri-result',{supplier:'HMP',attempt:request.attempt,result:Core.selectResult(request,'HMP',{status:'OK',rows:[raw],source_complete:false})});
 reply(page.searches[0].request);
 assert.equal(cells()[2].children[0].textContent,'후보 · '+raw.name+' · 1EA · 1,234원');
 cells()[4].children.find(b=>b.textContent==='이 상품 확인').onclick();
 const request=page.searches.at(-1).request;
 assert.equal(request.candidate_filter.source_id,'123');reply(request);
 assert.match(cells()[1].textContent,/선택 후보 · 주문 가능/);
 assert.equal(cells()[0].children.at(-1).textContent,raw.name+' · 1EA');
 assert.match(page.get('summary').textContent,/주문 가능 0곳 · 품절 0곳 · 미확인 7곳.*선택 후보 확인 1곳/);
 assert.ok(cells()[4].children.some(el=>el.className==='cart-entry'));
});
test('동일 판매 포장은 실시간 표시가로 차액을 계산하고 동가·세금 미확인·주문 단위를 표시한다',async()=>{
 const page=hostedPage(new Map(),{id:'qa-rank',name:'가상검사정10정',type:'SALE',manufacturer:'가상제약'});
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 const start=()=>{page.get('query').value='가상검사정10정';page.get('search-button').onclick();};
 const send=(id,price,changes={})=>{
  const request=page.searches.findLast(s=>s.supplier===id).request;
  page.send('onnuri-result',{supplier:id,attempt:request.attempt,result:{
   status:'AVAILABLE',match_grade:'EXACT',price,price_basis:'UNKNOWN',...changes}});
 };
 const summary=()=>page.get('summary').textContent;
 const amount=name=>page.get('rows').children.find(r=>r.children[0].textContent===name).children[3].textContent;
 start();send('BAEKJE',1430);send('BOKSAN',1230);
 assert.match(summary(),/현재 확인된 최저가 1,230원/);assert.match(summary(),/부가세 포함 여부 미확인/);
 assert.equal(amount('백제'),'+200원');assert.equal(amount('복산'),'최저가');
 send('SAMWON',1230,{cart_item:{price:1230,min_order:3}});send('GEOPHARM',100,{status:'SOLD_OUT'});
 send('GEOYOUNG',200,{selected_candidate:true});send('HMP',300,{status:'PRICE_ONLY'});
 send('SEHWA',50,{match_grade:'REVIEW'});send('THESHOP',0);
 assert.match(summary(),/최종 조회 최저가 1,230원 · 표시가 3곳 비교/);assert.match(summary(),/최저가 주문 단위 확인/);
 for(const name of ['복산','삼원'])assert.equal(amount(name),'공동 최저가');
 for(const name of ['지오영','세화','지오팜','HMP','더샵'])assert.equal(amount(name),'');
 start();assert.equal(page.get('difference-title').hidden,true);assert.doesNotMatch(summary(),/1,230/);
 send('BAEKJE',1430,{price_basis:'VAT_INCLUDED'});send('BOKSAN',1230,{price_basis:'VAT_EXCLUDED'});
 assert.equal(page.get('difference-title').hidden,true);assert.match(summary(),/부가세 기준이 달라 비교 제외/);
});
test('상세를 열지 않은 HMP 다른 용량은 안내만 하고 1EA를 가격 비교 단위로 선택할 수 없다',async()=>{
 const products=[20,10].map(n=>({type:'SALE',id:'qa-fill'+n,name:'가상겔 '+n+'g',manufacturer:'가상제약(주)'}));
 const page=hostedPage(new Map(),products);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{hmp:'CHROME_CONNECTED'}});
 page.get('query').value=products[0].name;page.get('search-button').onclick();
 const {request}=page.searches[0],raw={name:'가상겔(튜브) 10g',pack:'1EA',manufacturer:'가상제약',source_product_id:'86',price:null,price_unit:'UNKNOWN'};
 const result=Core.selectResult(request,'HMP',{status:'OK',rows:[raw],source_complete:true});
 page.send('onnuri-result',{supplier:'HMP',attempt:request.attempt,result});
 const body=page.get('rows').children,i=body.findIndex(e=>e.children[0].textContent==='HMP');
 assert.equal(body[i].children[1].textContent,'요청 20g 미확인 · 조회된 포장 10g');
 assert.equal(body[i].children[2].textContent,'—');
 assert.equal(body[i+1].hidden,true);
 const toggle=body[i].children[4].children.find(n=>n.className==='candidate-toggle');
 assert.match(toggle.textContent,/후보 1/);toggle.onclick();assert.equal(body[i+1].hidden,false);
 const controls=body[i+1].children[0].children[0].children[1].children[0].children;
 assert.ok(!controls.some(el=>el.textContent.startsWith('1개')));
 toggle.onclick();assert.equal(body[i+1].hidden,true);assert.equal(page.searches.length,1);
 const box=page.get('pack-choices');assert.equal(box.hidden,false);assert.equal(box.children[1].textContent,'10g 새로 검색');
 const select=box.children[1].onclick;select();select();
 assert.equal(page.searches.length,2);assert.notEqual(request.attempt,page.searches[1].request.attempt);
 assert.equal(page.searches[1].request.context.pack.quantity,10);assert.equal(page.searches[1].request.context.name,products[1].name);
 assert.equal(page.get('query').value,products[1].name);
});
test('최근 검색 네 건만 한 줄에 두고 이전 항목을 열거나 접어도 재조회하지 않는다',async()=>{
 const items=Array.from({length:6},(_,i)=>({type:'SALE',name:'가상겔 '+(i+1)+'g',id:'recent-'+i,manufacturer:'가상제약'}));
 const page=hostedPage(new Map(),items);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{hmp:'CHROME_CONNECTED'}});
 for(const p of items){page.get('query').value=p.name;page.get('search-button').onclick();}
 const recent=page.get('recent-items'),last=recent.children.at(-1);
 assert.equal(last.textContent,'전체 6개');assert.equal(recent.children.filter(n=>!n.hidden).length,5);
 last.onclick();assert.equal(last.textContent,'접기');assert.equal(recent.children.filter(n=>!n.hidden).length,7);
 last.onclick();assert.equal(recent.children.filter(n=>!n.hidden).length,5);assert.equal(page.searches.length,6);
 last.onclick();recent.children[5].onclick();assert.equal(page.searches.length,7);
 assert.equal(page.searches.at(-1).request.context.name,items[0].name);assert.equal(recent.children[0].textContent,items[0].name);
});
test('백제의 빠른 조회 실패만 한 번 자동 재조회하며 이전 요청이나 사용 중인 도매에는 재시도하지 않는다',async()=>{
 const page=hostedPage(new Map());await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{baekje:'CHROME_CONNECTED'}});
 const start=()=>{page.get('query').value=page.product.name;page.get('search-button').onclick();return page.searches.at(-1).request;};
 const send=(r,status='FETCH_FAILED',more={})=>page.send('onnuri-result',{supplier:'BAEKJE',attempt:r.attempt,result:{status,...more}});
 const status=()=>page.get('rows').children[0].children[1].textContent;
 const initial=start();send(initial);send(initial);send(initial,'AVAILABLE');
 assert.equal(status(),'자동 재조회 중');assert.equal(page.searches.length,2);
 const extra=page.searches.at(-1).request;
 assert.notEqual(extra.attempt,initial.attempt);assert.deepEqual(extra.context,initial.context);
 send(extra,'AVAILABLE',{price:1234,match_grade:'EXACT'});await page.ready();
 assert.equal(status(),'주문 가능');
 const again=start();send(again);send(page.searches.at(-1).request);await page.ready();
 assert.equal(status(),'조회 실패');assert.equal(page.searches.length,4);
 const before=start();send(before);const retry=page.searches.at(-1).request;
 const latest=start();send(retry,'AVAILABLE');send(latest,'LOGIN_REQUIRED');await page.ready();
 assert.equal(status(),'로그인 필요');assert.equal(page.searches.length,7);
 send(start(),'FETCH_FAILED',{error_category:'SUPPLIER_BUSY'});assert.equal(status(),'조회 실패');
 send(start(),'TIMEOUT');send(start(),'NO_RESULT',{source_complete:true});
 assert.equal(page.searches.length,10);
});
test('일반약은 같은 검색의 빈 응답에서만 1회 축약하고 이전 요청의 지연 응답은 폐기한다',async()=>{
 const product={type:'SALE',id:'qa-series',name:'가상상표6프로 10C',manufacturer:'가상제약'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.6';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{boksan:'CHROME_CONNECTED'}});
 const start=()=>{page.get('query').value=product.name;page.get('search-button').onclick();return page.searches.at(-1).request;};
 const reply=(r,result)=>page.send('onnuri-result',{supplier:'BOKSAN',attempt:r.attempt,result});
 const first=start();
 assert.equal(first.query_text,'가상상표6프로');assert.equal(first.context.pack.unit,'캡슐');
 reply(first,{status:'NO_RESULT',source_complete:true,candidates:[]});
 const extra=page.searches.at(-1).request;
 assert.equal(extra.query_text,'가상상표');assert.deepEqual(extra.context,first.context);
 const latest=start();
 reply(extra,{status:'AVAILABLE',price:999,match_grade:'EXACT'});
 reply(latest,{status:'LOGIN_REQUIRED'});
 await page.ready();
 const get=()=>page.get('rows').children.find(row=>row.children[0].textContent==='복산').children;
 assert.equal(get()[1].textContent,'로그인 필요');assert.equal(get()[2].textContent,'—');
 assert.equal(page.searches.length,3);
 const next=start();reply(next,{status:'NO_RESULT',source_complete:true,candidates:[]});
 reply(page.searches.at(-1).request,{status:'NO_RESULT',source_complete:true,candidates:[]});
 await page.ready();
 assert.equal(page.searches.length,5);assert.equal(get()[1].textContent,'검색 결과 없음');
});
test('일반약은 원문 대조 후 확정과 후보 표시가·수량·요약을 구별한다',async()=>{
 const product={type:'SALE',id:'qa-tube',name:'가상연고10그람',manufacturer:'시험제약'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.6';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{baekje:'CHROME_CONNECTED',boksan:'CHROME_CONNECTED'}});
 page.get('query').value=product.name;page.get('search-button').onclick();
 for(const {supplier,request} of page.searches){
  const sold=supplier==='BAEKJE';
  const raw={name:'가상연고10G',manufacturer:'시험제약',pack:'1EA',explicit_sold_out:sold,orderable:!sold,cart_ready:!sold,
   price:sold?123:456,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true}};
  const result=Core.selectResult(request,supplier,{status:'OK',source_complete:!sold,rows:[raw]});
  page.send('onnuri-result',{supplier,attempt:request.attempt,result});
 }
 const cells=name=>page.get('rows').children.find(row=>row.children[0].textContent===name).children;
 assert.match(cells('백제')[1].textContent,/후보 품절.*일부/);
 assert.match(cells('백제')[2].children[0].textContent,/후보.*10g.*1EA.*123원/);
 assert.ok(!cells('백제')[4].children.some(el=>el.className==='cart-entry'));
 assert.equal(cells('복산')[1].textContent,'주문 가능');assert.equal(cells('복산')[2].textContent,'456원');
 assert.match(page.get('summary').textContent,/주문 가능 1곳 · 품절 0곳/);
});
test('공개판은 설치 중 선택한 포장을 복원하고 허용된 도매만 한 번씩 실조회한다',async()=>{
 const session=new Map(),first=hostedPage(session);await first.ready();
 first.get('query').value='확인용';first.get('query').oninput();first.get('candidates').children[0].onclick();
 assert.equal(first.get('supplier-table').hidden,true);assert.equal(first.searches.length,0);
 first.get('device-install').onclick();
 const page=hostedPage(session);await page.ready();
 assert.equal(page.get('title').textContent,first.product.name);
 assert.match(page.get('identity').textContent,/10정/);
 page.document.documentElement.dataset.onnuriExtension=require('../chrome-extension/manifest.json').version;
 function channel(n,enabled){
  page.send('onnuri-channel',{ok:true,enabled,channels:Object.fromEntries(page.stations.map((s,i)=>[s.id.toLowerCase(),i<n?'CHROME_CONNECTED':'DISCONNECTED']))});
 }
 let paired=0;
 page.document.addEventListener('onnuri-resume-install',()=>{paired++;channel(1,true);});
 channel(0,false);assert.equal(paired,1);assert.equal(page.searches.length,1);
 channel(8,true);channel(8,true);
 assert.equal(new Set(page.searches.map(s=>s.supplier)).size,8);assert.equal(page.searches.length,8);
 assert.ok(page.searches.every(s=>s.request.context.pack.quantity===10));assert.equal(session.size,0);
 assert.equal(page.get('supplier-table').hidden,false);
 const baekje=page.searches.find(s=>s.supplier==='BAEKJE');
 page.send('onnuri-result',{supplier:'BAEKJE',attempt:baekje.request.attempt,result:{status:'AVAILABLE',cart_item:{name:first.product.name}}});
 function quantity(){const row=page.get('rows').children.find(row=>row.children[0].textContent==='백제');return row.children.at(-1).children[0].children[0];}
 quantity().value='3';quantity().oninput();
 const other=page.searches.find(s=>s.supplier!=='BAEKJE');page.send('onnuri-result',{supplier:other.supplier,attempt:other.request.attempt,result:{status:'NO_RESULT'}});
 assert.equal(quantity().value,'3');
});

test('조제약은 8개 도매에서 이름 표기보다 현재 보험코드를 우선하고 포장과 원금액을 보존한다',()=>{
 const product={type:'DISPENSE',name:'검증약연질캡슐0.5밀리그램(성분명)_(0.5mg/1캡슐)',code:'123456789',minimum_unit:'캡슐',pack:{quantity:1,unit:'캡슐'}};
 const req=Core.fromProduct(product,{attempt:'test-pack',client_id:'example-pc'});
 const raw={name:'도매표기연질캅셀0.5mg',manufacturer:'검증제약',insurance_code:product.code,orderable:true,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 for(const supplier of Core.SUPPLIERS){
  const rows=[{...raw,pack:'30C(PTP)',price:12345},{...raw,pack:'0.5mg/90C',price:32123},{...raw,pack:'10C',price:111,insurance_code:'987654321'}];
  const run=(values,request=req,complete=false)=>Core.selectResult(request,supplier,{status:'OK',rows:values,source_complete:complete,has_more:!complete});
  const result=run(rows);assert.equal(result.status,'AVAILABLE');assert.equal(result.price,null);
  assert.deepEqual(result.package_offers.map(o=>[o.pack,o.price]),[['30C(PTP)',12345],['0.5mg/90C',32123]]);
  const narrow=run(rows,{...req,package_filter:{quantity:90,unit:'캡슐'}});assert.equal(narrow.price,32123);assert.equal(narrow.cart_item.pack,'0.5mg/90C');
  assert.equal(run([{...rows[0],price_unit:'MINIMUM'}]).package_offers[0].price,null);
  assert.equal(run([{...rows[0],name:'다른표기캡슐5mg'}]).status,'MATCH_REVIEW');
  const sold={...rows[0],orderable:null,explicit_sold_out:true};
  assert.notEqual(run([sold]).status,'SOLD_OUT');assert.equal(run([sold],req,true).status,'SOLD_OUT');
  assert.notEqual(run([sold,{...rows[1],orderable:null}],req,true).status,'SOLD_OUT');
 }
});

test('공개 PMIT 전체에서 유효한 조제 보험코드를 보존하고 코드 없는 약은 이름으로 조회한다',()=>{
 const catalog=require('../catalog/public.json').products.filter(p=>p.type==='DISPENSE');
 const engine=require('../public/engine.js');
 for(const p of catalog){
  const req=Core.fromProduct(p,{client_id:'master-test',attempt:'test'});
  if(/^\d{9}$/.test(p.code)){
   assert.deepEqual(Core.planQueries(req),[p.code]);
   assert.ok(engine.search(catalog,p.code).some(m=>m.product.id===p.id));
  }else{
   assert.ok(Core.planQueries(req)[0]);assert.equal(req.query_text,p.name);
  }
 }
});

test('다른 약의 캅셀·캡슐, 제형 생략, 복합 함량 표기와 보험코드를 같은 검색 규칙으로 처리한다',()=>{
 const engine=require('../public/engine.js'),catalog=require('../catalog/public.json').products;
 for(const [name,code] of [['데파코트스프링클캡슐','644200100'],['가스모틴5mg','641600030'],['크레스토5mg','650700540'],['로수젯 10mg/5mg','643507280'],['로수젯10/5','643507280'],['아모잘탄5/50mg','643504680']]){
  assert.deepEqual(engine.search(catalog,name).map(x=>x.product.code),[code]);
 }
 assert.ok(engine.search(catalog,'크레스토5.2mg').every(x=>x.product.code!=='650700540'));
 const p=catalog.find(p=>p.code==='643507280'),other={...p,name:'도매의 다른표기정10mg/5mg',manufacturer:'공급사 표기'};
 assert.equal(engine.match(p,other),'EXACT');
 assert.equal(engine.match(p,{...other,name:'복합정20mg/5mg'}),'REVIEW');
 assert.equal(engine.match(p,{...other,name:'복합캡슐10mg/5mg'}),'REVIEW');
 assert.equal(engine.match(p,{...other,code:'000000001'}),'REVIEW');
 assert.equal(engine.match({...p,name:'원제품서방정5mg'},{...other,name:'공급약정5밀리그람'}),'EXACT');
 assert.equal(engine.match({...p,name:'원제품서방정5mg'},{...other,name:'공급약속방정5밀리그람'}),'REVIEW');
});

test('판매약은 독립된 도매 두 곳의 원상품·포장 확인 후 각 도매의 자체 코드·제조사·포장가로 판정한다',()=>{
 const p={name:'시험현탁액20포',manufacturer:'시험제약',type:'SALE',internal_code:'111222333',pack:{quantity:20,unit:'포'}};
 const req=Core.fromProduct(p,{attempt:'sale',client_id:'pc'});
 const raw={name:'시험현탁액',manufacturer:'(주)시험제약',pack:'15ml*20P',insurance_code:'123456789',orderable:true,price:1100,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 const make=(supplier,row={})=>({status:'MATCH_REVIEW',mode:'LIVE',wholesale_id:supplier,candidates:[Core.candidate(supplier,{...raw,...row})]});
 const seed1=make('BAEKJE'),seed2=make('THESHOP',{pack:'20포 (포)'}),target=make('BOKSAN',{name:'시험',pack:'20P',price:1700});
 const resolve=(rows,query=req,allowed)=>Core.corroborateSaleRows(query,rows,allowed).at(-1);
 assert.equal(resolve([seed1,target]).status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,seed2,target]).price,1700);
 assert.equal(resolve([seed1,seed2,target]).confirmed_pack,'20P');
 assert.equal(resolve([seed1,seed2,make('GEOYOUNG',{name:'시험현탁액(스틱) 20P 시험제약',pack:'20P'})]).status,'AVAILABLE');
 assert.equal(resolve([seed1,seed2,make('SEHWA',{name:'시험현탁액 15ml',pack:'15ML/20P'})]).status,'AVAILABLE');
 for(const changes of [{insurance_code:p.internal_code},{pack:'15mL*100P'},{pack:'20P*5EA'},{manufacturer:'다른제약'},{pack:'20ml*20P'},{name:'시험-F'},{name:'시험현탁액20ml'},{evidence:{fresh_list:false,source_consistent:true}}])
  assert.equal(resolve([seed1,seed2,make('BOKSAN',{name:'시험',...changes})]).status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,seed2,target],req,id=>id!=='THESHOP').status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,seed2,{...target,candidates:[...target.candidates,...target.candidates]}]).status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,make('THESHOP',{insurance_code:'999888777'}),target]).status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,seed2,make('HMP',{name:'시험',evidence:{fresh_list:true,source_consistent:true}})]).status,'MATCH_REVIEW');
 assert.equal(resolve([seed1,seed2,make('BOKSAN',{name:'시험',price:null,orderable:null})]).status,'MATCH_REVIEW');
});

test('기존 HMP 확장의 다음 포장은 해당 도매가 같은 코드·품목·포장을 새로 확인한 경우에만 표시한다',async()=>{
 const product={id:'rx',type:'DISPENSE',name:'검사약연질캡슐',code:'012345678'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.1';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const make=(n,id,detail,price=null,code=product.code)=>Core.candidate('HMP',{name:'검사약연질캅셀',pack:'0.5mg/'+n+'C',source_product_id:id,
  insurance_code:detail?code:'',seller:detail?'공급사':'',orderable:detail,price_unit:detail?'PACK':'UNKNOWN',price,evidence:{fresh_list:true,detail_confirmed:detail,source_consistent:detail}});
 page.document.addEventListener('onnuri-search',e=>{
  const {supplier,request}=JSON.parse(e.detail);if(supplier!=='HMP'||!request.candidate_filter)return;
  const id=request.candidate_filter.source_id,confirmed=id==='p90'?make(90,id,true,8400):make(100,id,true,12000,'876543210');
  queueMicrotask(()=>page.send('onnuri-result',{supplier,attempt:request.attempt,result:{status:'MATCH_REVIEW',candidates:[confirmed]}}));
 });
 const initial=page.searches.find(s=>s.supplier==='HMP');
 page.send('onnuri-result',{supplier:'HMP',attempt:initial.request.attempt,result:{status:'MATCH_REVIEW',candidates:[make(30,'p30',true,3300),make(90,'p90',false),make(100,'p100',false)]}});
 await page.ready();await page.ready();
 const row=page.get('rows').children.find(r=>r.children[0].textContent==='HMP');
 assert.deepEqual(row.children[2].children.map(n=>n.textContent),['0.5mg/30C · 3,300원','0.5mg/90C · 8,400원']);
 const detail=page.get('rows').children[page.get('rows').children.indexOf(row)+1].children[0].children[0];
 detail.children[1].children[0].children.find(n=>n.textContent==='0.5mg/30C 포장 보기').onclick();
 assert.ok(page.searches.slice(-8).every(s=>s.request.package_filter.quantity===30&&s.request.package_filter.unit==='캡슐'&&!s.request.package_filter.content));
});

test('HMP의 두 번째 포장은 도매의 상품 상세로 전환하고 새 포장·가격·보험코드를 함께 확인한다',async()=>{
 const {readHmpResults}=require('../chrome-extension/hmp-page.js'),code='123456789',route='https://www.hmpmall.co.kr/search/searchTwoStepList.do';
 const run=(changeOffer,changeCode=false,invalidLink=false,duplicates=null)=>{
  let selected=0,offerIndex=0,now=0;
  const node=label=>({get innerText(){return typeof label==='function'?label():label;},getClientRects:()=>[{}],getAttribute:()=>null,isConnected:true});
  const products=duplicates?[['검사약정 5mg','10T',3010],['검사약정 5mg','10T',3210]]:[['검사약 5mg','30T',3010],['검사약정 5mg','90T',9030]],seller='공급사';
  const events=new EventTarget(),selectCalls=[];
  const rows=products.map(([name,pack],i)=>{
   const href="javascript:searchTwoStepList.searchSubList( '"+i+"','"+(70+i)+"','"+encodeURIComponent(name)+"' ,'"+(invalidLink&&i?'10T':pack)+"');";
   const link={...node(name),getAttribute:k=>k==='href'?href:null,
    // A programmatic click from the isolated reader did not switch the supplier's detail.
    click(){},dispatchEvent:e=>events.dispatchEvent(e)};
   return {...node(name),id:'mainList'+i,cells:[node(''),node('제조사'),{querySelector:()=>link},node(pack),node(String(products[duplicates==='equal'?0:i][2])+'원'),node('')]};
  });
  const searchTwoStepList={searchSubList(index,id,name,pack){
   const i=Number(index);assert.equal(id,String(70+i));assert.equal(products[i][0],decodeURIComponent(name));assert.equal(products[i][1],decodeURIComponent(pack));
   selectCalls.push(i);selected=i;if(changeOffer)offerIndex=i;
  }};
  const headers='이미지|제조사|상품명|단위|일반가|구분'.split('|').map(node);
  const table={...node(''),rows:[{cells:headers}],contains:r=>rows.includes(r),querySelectorAll:()=>rows};
  const heading={...node(''),querySelector:s=>node(s==='.tx'?code:'2개 상품')};
  const facts=[['제조사',()=>'제조사'],['단위',()=>products[selected][1]],['보험코드',()=>selected&&changeCode?'999999999':code]].map(([label,val])=>({...node(label),nextElementSibling:node(val)}));
  if(duplicates&&duplicates!=='missing')facts.push({...node('상품코드'),nextElementSibling:node(()=>String(duplicates==='stale'?3000:3000+selected))});
  const radio=node(''),stock={...node('12'),querySelectorAll:()=>[]};
  const offer=node(()=>seller+' '+products[offerIndex][2]+' 12');
  offer.cells=[node(''),node(seller),node(()=>String(products[offerIndex][2])),node(''),stock];offer.querySelector=()=>radio;
  const parts={'#subListName':node(()=>products[selected][0]),'#selectedSeller':node(seller),'#selectedPrice':node(()=>String(products[offerIndex][2])),'#selectedStock':stock,
   '#shoppitnCartBtn':{...node(''),textContent:'장바구니담기'},'#stockInputBox':node(''),'.tbl_supply .subListBody':offer};
  const detail={...node(''),querySelector:s=>parts[s],querySelectorAll:s=>s==='#pInfo dt'?facts:[offer]};
  const doc={getElementById:s=>s==='mainListTable'?table:s==='area_supply_detail_s'?detail:rows.find(r=>r.id===s),querySelector:()=>heading,
   addEventListener:events.addEventListener.bind(events),dispatchEvent:events.dispatchEvent.bind(events)};
  const main=vm.createContext({document:doc,location:new URL(route),searchTwoStepList});
  const manifest=require('../chrome-extension/manifest.json');
  for(const rule of manifest.content_scripts.filter(r=>r.world==='MAIN'&&r.matches.includes(route))){
   for(const file of rule.js)vm.runInContext(fs.readFileSync(path.join(__dirname,'../chrome-extension',file),'utf8'),main);
  }
  const page=vm.createContext({URL,CustomEvent,ProductCore:Core,document:doc,location:new URL(route),
   Date:{now:()=>now},setTimeout:f=>{now+=100;queueMicrotask(f);return 1;}});
  return vm.runInContext('('+readHmpResults.toString()+')("'+code+'",{kind:"DISPENSE"},10000)',page).then(result=>({result,selectCalls}));
 };
 const valid=await run(true);assert.equal(valid.result.status,'OK');assert.deepEqual(Array.from(valid.result.rows,r=>r.price),[3010,9030]);assert.deepEqual(valid.selectCalls,[1]);
 for(const {result} of [await run(false),await run(true,true)])assert.deepEqual(Array.from(result.rows,r=>r.price),[3010,null]);
 const invalid=await run(true,false,true);assert.deepEqual(invalid.selectCalls,[]);assert.deepEqual(Array.from(invalid.result.rows,r=>r.price),[3010,null]);
 const duplicate=await run(true,false,false,'different');
 assert.deepEqual(Array.from(duplicate.result.rows,r=>[r.source_product_id,r.hmp_item_code,r.price]),[['70','3000',3010],['71','3001',3210]]);
 const data=Core.selectResult({kind:'DISPENSE',query_text:code},'HMP',duplicate.result);
 assert.deepEqual(Array.from(data.cart_offers,c=>[c.source_id,c.hmp_item_code]),[['70','3000'],['71','3001']]);
 for(const mismatch of ['equal','missing','stale']){
  const r=await run(true,false,false,mismatch);assert.ok(!r.result.rows.some(c=>c.price));
 }
 const old=await run(false,false,false,'different');assert.ok(!old.result.rows.some(c=>c.price));
});

test('더샵은 목록의 함량과 상세 규격, 보험코드, 지역·공장 재고를 함께 확인한다',async()=>{
 const {readTheShopResults}=require('../chrome-extension/theshop-page.js'),code='012345678';
 const run=async({dose='5mg',listCode=code,detailCode=code,stock='지역 9,999+ 공장 9,999+',disabled=false,sale=false,liquid=false,
  listMaker='검사제약',detailTitle,optionPack,duplicates=false,syrup=false,gel=false}={})=>{
  const node=(innerText='',one={},many={})=>({innerText,getClientRects:()=>[{}],getAttribute:()=>null,
   querySelector:s=>one[s]||null,querySelectorAll:s=>many[s]||[]});
  const key=k=>'[class*="'+k+'__"]',name=gel?'검사겔':syrup?'검사시럽':liquid?'검사액':sale?'검사연질캡슐':'검사정',pack=gel?'1겔 (튜브)':syrup?'6시럽 (포)':liquid?'1개 (병)':sale?'30캡슐 (병)':'30정 (PTP)',manufacturer='검사제약';
  const listName=sale?name:name+'5밀리그램',term=sale?'검사':code;
  const group=node(listName+'\n'+listCode,{[key('item_title')]:node('',{strong:node(listName)}),[key('item_sub_name')]:node(listMaker)});
  const option=node('',{[key('item_name')]:node((gel?'10그램':syrup?'10밀리리터':liquid?'75밀리리터':'5밀리그램')+' '+(optionPack||pack))});option.parentElement={classList:['item_active__test']};option.closest=()=>group;
  const options=[option];
  if(duplicates){
   option.innerText='75밀리리터 1개 (병) 10,100 원';
   const other={...node('50밀리리터 1개 (병)',{[key('item_name')]:node('50밀리리터 1개 (병)')}),closest:()=>group,parentElement:{classList:[]}};
   const sold={...option,parentElement:{classList:[]},innerText:'75밀리리터 1개 (병) 품절'};
   if(duplicates==='both')sold.innerText=option.innerText;
   if(duplicates==='different')sold.closest=()=>node('다른회사',{[key('item_title')]:node('',{strong:node(listName)}),[key('item_sub_name')]:node('다른회사')});
   options.unshift(other,sold);
   other.parentElement.classList=['item_active__test'];option.parentElement.classList=[];
   option.click=()=>{other.parentElement.classList=[];option.parentElement.classList=['item_active__test'];item.innerText='새 판매처';root.querySelectorAll=sel=>sel===key('search-product-item_pro_opt')?[{...item}]:sel==='h1'?[node(term)]:[node('',{h2:node(name)})];};
  }
  const fields=[['보험코드',detailCode],['규격',dose],['단위',pack],['제조사',manufacturer]].map(([label,value])=>({...node(label),nextElementSibling:node(value)}));
  const button={...node(),disabled},control={...node(),closest:()=>button},item=node('검증 공급사',{[key('search-product-item_tit')]:node('공급사'),
   [key('search-product-item_price_box')]:node('10,100원',{[key('search-product-item_won')]:node('10,100')}),[key('search-product-item_inventory')]:node(stock),
   '[aria-label="담기"]':control,'input[type=text]':node()});
  const root=node('',{[key('item_result_box')]:{parentElement:node('',{},{[key('item_result_opt')]:options})},
   [key('search-product_txt_box')]:node('',{},{dt:fields})},{h1:[node(term)],[key('search-product_tit_box')]:[node('',{h2:node(detailTitle||name)})],[key('search-product-item_pro_opt')]:[item]});
  let now=0;
  const query=sale?{kind:'SALE',context:{name:liquid?'검사액75ml':'검사 30캡슐',manufacturer,pack:liquid?{quantity:75,unit:'ml'}:{quantity:30,unit:'캡슐'}}}:{kind:'DISPENSE'};
  if(syrup)query.context={name:'검사시럽(10ml*6포)',manufacturer,pack:{quantity:6,unit:'포',content:'10ml'}};
  if(gel)query.context={name:'검사겔10g',manufacturer,pack:{quantity:10,unit:'g'}};
  const testPage=vm.createContext({URL,ProductCore:Core,document:root,location:new URL('https://the.shop.co.kr/contents/search?searchKey=all&searchVal='+term),query,term,
   Date:{now:()=>now},setTimeout:f=>{now+=180;queueMicrotask(f);return 1;},clearTimeout(){}});
  return vm.runInContext('('+readTheShopResults.toString()+')(term,query,1000)',testPage);
 };
 const ok=await run();assert.equal(ok.status,'OK');assert.equal(ok.rows[0].name,'검사정5밀리그램');assert.equal(ok.rows[0].price,10100);assert.equal(ok.rows[0].pack,'30정 (PTP)');assert.equal(ok.rows[0].orderable,true);
 for(const edit of [{dose:'50mg'},{listCode:'999999999'},{detailCode:'999999999'}])assert.equal((await run(edit)).rows.length,0);
 for(const edit of [{stock:'지역 0 공장 0'},{stock:'재고 확인중'},{disabled:true}])assert.equal((await run(edit)).rows[0].orderable,null);
 const otc={sale:true,listCode:'-',detailCode:'-',detailTitle:'검사연질캡슐(알피바이오)'};
 const alias={...otc,detailTitle:'검사연질캡슐(수출명:시험캡슐)'};
 const found=await run(alias);assert.equal(found.status,'OK');assert.equal(found.rows[0].list_name,'검사연질캡슐');
 assert.equal(found.rows[0].name,alias.detailTitle);assert.equal(found.rows[0].price,10100);
 for(const change of [{listMaker:'타사'},{dose:'50mg'},{detailTitle:'검사연질캡슐(수출명:)'},{detailTitle:'검사연질캡슐브이(수출명:시험캡슐)'},{detailTitle:'검사연질캡슐(수출명:시험캡슐)서방형'}])
  assert.ok(!(await run({...alias,...change})).rows.some(r=>r.price||r.orderable));
 const same=await run(otc);assert.equal(same.status,'OK');assert.equal(same.rows[0].name,otc.detailTitle);assert.equal(same.rows[0].list_name,'검사연질캡슐');
 for(const changes of [{listMaker:'다른제약'},{detailTitle:'검사연질캡슐(서방형)'},{dose:'10mg'},{optionPack:'10캡슐 (병)'}])assert.ok((await run({...otc,...changes})).rows.every(r=>!r.evidence.detail_confirmed&&!r.orderable&&!r.price));
 const liquid={sale:true,liquid:true,dose:'75밀리리터',listCode:'-',detailCode:'-',stock:'품절'};
 const single=await run({...liquid,stock:'100',duplicates:true});
 assert.equal(single.rows[0]?.orderable,true);assert.equal(single.rows[0]?.spec,'75밀리리터');
 for(const duplicates of ['both','different'])assert.ok(!(await run({...liquid,stock:'100',duplicates})).rows.some(r=>r.price));
 const syrup=await run({sale:true,syrup:true,dose:'10밀리리터',listCode:'-',detailCode:'-'});
 const gel=await run({sale:true,gel:true,dose:'10그램',listCode:'-',detailCode:'-'});
 assert.equal(gel.rows[0]?.price,10100);assert.equal(gel.rows[0]?.pack,'1겔 (튜브)');
 for(const changes of [{dose:'20그램'},{optionPack:'2겔 (튜브)'},{optionPack:'1크림 (튜브)'}]){
  const result=await run({sale:true,gel:true,dose:'10그램',listCode:'-',detailCode:'-',...changes});
  assert.ok(!result.rows.some(r=>r.price));
 }
 assert.equal(syrup.rows[0]?.pack,'6시럽 (포)');assert.equal(syrup.rows[0]?.price,10100);
 assert.ok(!(await run({sale:true,syrup:true,dose:'20밀리리터'})).rows.some(r=>r.price));
 const bottle=await run(liquid);assert.equal(bottle.status,'OK');assert.equal(bottle.rows[0].explicit_sold_out,true);assert.equal(bottle.rows[0].spec,'75밀리리터');
 assert.ok((await run({...liquid,optionPack:'10개 (병)'})).rows.every(r=>!r.evidence.detail_confirmed&&!r.price));
 const req=Core.fromProduct({type:'SALE',name:'검사액75ml',manufacturer:'검사제약',pack:{quantity:75,unit:'ml'}},{client_id:'qa',attempt:'qa'});
 const rows=[{...bottle.rows[0],price:123,seller:'한 공급사'},{...bottle.rows[0],price:456,seller:'다른 공급사'}];
 const sold=Core.selectResult(req,'THESHOP',{...bottle,rows,availability_basis:'ALL_LISTED_OPTIONS_SOLD'});
 assert.equal(sold.status,'SOLD_OUT');assert.equal(sold.price,null);assert.equal(sold.seller,'');assert.deepEqual(sold.candidates.map(c=>c.price),[123,456]);
});

test('마스터에 보험코드가 없으면 직원이 도매 원문 후보를 고른 뒤 그 코드로 8곳을 다시 검색한다',async()=>{
 const product={id:'no-code',type:'DISPENSE',name:'예시연질캡슐',code:''};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.2';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const initial=page.searches.find(s=>s.supplier==='BAEKJE');
 const row=Core.candidate('BAEKJE',{name:'예시연질캅셀',insurance_code:'012345678',pack:'90C',price:9000,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true}});
 page.send('onnuri-result',{supplier:'BAEKJE',attempt:initial.request.attempt,result:{status:'MATCH_REVIEW',candidates:[row]}});
 const details=page.get('rows').children[1].children[0].children[0],actions=details.children[1].children[0].children;
 actions.find(e=>e.textContent==='이 보험코드로 8곳 조회').onclick();
 const again=page.searches.slice(8);assert.equal(again.length,8);assert.ok(again.every(s=>s.request.query_text==='012345678'&&s.request.context.code==='012345678'));
});

test('보험코드가 맞고 상품명과 규격에 나뉜 두 함량이 모두 맞을 때만 복합제로 확정한다',()=>{
 const request=Core.fromProduct({type:'DISPENSE',name:'검증정5/50밀리그램_(1정)',code:'012345678'},{attempt:'split',client_id:'sample'});
 const raw={name:'검증정5mg',pack:'50/30T',insurance_code:'012345678',price:4321,price_unit:'PACK',orderable:true,evidence:{fresh_list:true,source_consistent:true}};
 const read=changes=>Core.selectResult(request,'BOKSAN',{status:'OK',source_complete:true,rows:[{...raw,...changes}]});
 assert.equal(read({}).price,4321);assert.equal(read({}).package_offers[0].pack,'50/30T');
 for(const changes of [{name:'검증정10mg'},{pack:'100/30T'},{pack:'30T'},{pack:'50mcg/30T'},{insurance_code:'012345679'},{name:'검증캡슐5mg'}])assert.equal(read(changes).price,null);
});

test('EA만 적힌 조제 단위는 원상품명의 포장 수도 함께 보이고 담기용 원문은 보존한다',()=>{
 const req=Core.fromProduct({type:'DISPENSE',name:'검증정5/50mg',code:'012345678'},{attempt:'pack',client_id:'sample'});
 const raw={pack:'EA',insurance_code:'012345678',price:4321,price_unit:'PACK',orderable:true,manufacturer:'제조사',seller:'판매처',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 const rows=[{...raw,name:'검증정 5/50mg 30T'},{...raw,name:'검증정 5/50mg 300T'}];
 const result=Core.selectResult(req,'HMP',{status:'OK',source_complete:true,rows});
 assert.deepEqual(result.package_offers.map(x=>x.pack),['30T (EA)','300T (EA)']);
 assert.deepEqual(result.cart_offers.map(x=>x.pack),['EA','EA']);
 assert.equal(Core.selectResult(req,'HMP',{status:'OK',rows:[{...raw,name:'검증정 5/50mg'}]}).package_offers[0].pack,'EA');
});

test('판매약은 제조사와 요청한 포장 판본을 확인하고 다른 판본·다른 수량을 제외한다',()=>{
 const p={type:'SALE',name:'시험플러스10정(신포장)',manufacturer:'한독약품',pack:{quantity:10,unit:'정'}};
 const req=Core.fromProduct(p,{attempt:'edition',client_id:'sample'}),raw={name:'시험플러스정(신포장) 10T 한독',manufacturer:'한독',pack:'10T',price:4321,price_unit:'PACK',orderable:true,evidence:{fresh_list:true,source_consistent:true}};
 const run=rows=>Core.selectResult(req,'GEOYOUNG',{status:'OK',rows,source_complete:true});
 const old={...raw,name:'시험플러스정(구) 10T 한독',price:1234};
 assert.equal(run([raw,old]).price,4321);
 assert.equal(run([{...raw,name:'시험플러스(신)(인상)'}]).price,4321);
 for(const change of [{name:'시험플러스정'},{name:'시험플러스에스(신)'},{name:'시험플러스(신)100T'},{manufacturer:'한독테바'},{pack:'10T*3'},{name:'시험플러스서방정(신)'},{name:'시험플러스캡슐(신)'}])assert.equal(run([{...raw,...change}]).price,null);
 assert.equal(run([old]).price,null);
});

test('판매 액제는 한 병의 표시 용량만 대조하고 묶음 가격을 한 병 가격으로 사용하지 않는다',()=>{
 const req=Core.fromProduct({type:'SALE',name:'검증에프액75ml',manufacturer:'시험제약',pack:{quantity:75,unit:'ml'}},{attempt:'volume',client_id:'sample'});
 const raw={manufacturer:'시험제약',price:4321,price_unit:'PACK',explicit_sold_out:true,evidence:{fresh_list:true,source_consistent:true}};
 const run=(name,pack)=>Core.selectResult(req,'BOKSAN',{status:'OK',source_complete:true,rows:[{...raw,name,pack}]});
 assert.equal(run('검증에프','75ml').status,'SOLD_OUT');
 assert.equal(run('검증에프액75ML(규격변경)','1EA').price,4321);
 assert.equal(run('검증에프액','75ML/병').price,4321);
 for(const [name,pack] of [['검증에프액75ml','10병'],['검증에프액','75ml/10EA'],['검증에프액75ml 10병','75ml'],['검증에프액','1EA'],['검증에프액75ml','100ml'],['검증에프골드액75ml','1EA']])assert.equal(run(name,pack).price,null);
});

test('다른 규격만 검색된 판매약은 발견한 원문 포장을 안내하고 품절로 판정하지 않는다',()=>{
 const req=Core.fromProduct({type:'SALE',name:'시험이브 30캡슐',manufacturer:'시험제약',pack:{quantity:30,unit:'캡슐'}},{attempt:'other-pack',client_id:'sample'});
 const raw={name:'시험이브연질캡슐',manufacturer:'시험제약',pack:'10C',price:1234,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true}};
 const value=Core.selectResult(req,'SEHWA',{status:'OK',rows:[raw],source_complete:true});
 assert.equal(value.status,'MATCH_REVIEW');assert.match(value.review_reason,/30캡슐.*10C/);assert.equal(value.price,null);
});

test('확장 0.9.5가 빈 포장 목록으로 보낸 복합제도 공개 화면에서 당회 도매 원문으로 판정한다',async()=>{
 const product={id:'split-ui',type:'DISPENSE',name:'검증복합정5/50밀리그램',code:'012345678'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.5';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const shot=page.searches.find(s=>s.supplier==='BOKSAN');
 const c=Core.candidate('BOKSAN',{name:'검증복합정5mg',pack:'50/30T',insurance_code:product.code,price:4321,price_unit:'PACK',orderable:true,evidence:{fresh_list:true,source_consistent:true}});
 page.send('onnuri-result',{supplier:'BOKSAN',attempt:shot.request.attempt,result:{status:'MATCH_REVIEW',candidates:[c],package_offers:[]}});
 const row=page.get('rows').children.find(r=>r.children[0].textContent==='복산');
 assert.equal(row.children[1].textContent,'주문 가능');assert.equal(row.children[2].children[0].textContent,'50/30T · 4,321원');
});

test('재고 칸에 0만 있는 도매는 가격을 유지하고 주문 미확인으로 표시한다',async()=>{
 const product={id:'zero',type:'SALE',name:'검증액75ml',pack:{quantity:75,unit:'ml'},manufacturer:'시험제약'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const {request}=page.searches.find(s=>s.supplier==='BOKSAN');
 const raw={name:'검증액',pack:'75ml',manufacturer:'시험제약',price:1234,price_unit:'PACK',stock_signal:'ZERO',
  evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 const result=Core.selectResult(request,'BOKSAN',{status:'OK',source_complete:true,rows:[raw]});
 page.send('onnuri-result',{supplier:'BOKSAN',attempt:request.attempt,result});
 const row=page.get('rows').children.find(r=>r.children[0].textContent==='복산');
 assert.equal(row.children[1].textContent,'현재 재고 없음 · 주문 미확인');
 assert.equal(row.children[2].textContent,'1,234원');assert.ok(!result.cart_item);
});
test('도매의 빈 검색 결과는 직원 화면 요약의 명시적 품절 수에 더하지 않는다',async()=>{
 const product={id:'drops',type:'SALE',name:'검증액75ml',pack:{quantity:75,unit:'ml'},manufacturer:'시험제약'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.5';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=product.name;page.get('search-button').onclick();
 for(const s of page.searches){
  const result=s.supplier==='GEOYOUNG'?{status:'SOLD_OUT',availability_basis:'EMPTY_SEARCH_RULE'}:
   s.supplier==='BOKSAN'?{status:'SOLD_OUT'}:s.supplier==='BAEKJE'?{status:'NO_RESULT'}:{status:'MATCH_REVIEW'};
  page.send('onnuri-result',{supplier:s.supplier,attempt:s.request.attempt,result});
 }
 assert.match(page.get('summary').textContent,/품절 1곳 · 검색 결과 없음 2곳 · 미확인 5곳/);
});

test('더샵이 품절 판매처 한 곳만 먼저 보내면 대표 가격을 비우고 포장과 원문 표시가는 보존한다',async()=>{
 const product={id:'bottle',type:'SALE',name:'검사에프액75ml',pack:{quantity:75,unit:'ml'},manufacturer:'검사제약'};
 const page=hostedPage(new Map(),product);
 await page.ready();
 page.document.documentElement.dataset.onnuriExtension='0.9.6';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{theshop:'CHROME_CONNECTED'}});
 const offer={name:'검사에프액',manufacturer:'검사제약',spec:'75밀리리터',pack:'1개 (병)',seller:'검증 판매처',
  price:123,price_unit:'PACK',explicit_sold_out:true,evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
 const show=rows=>{
  page.get('query').value=product.name;
  page.get('search-button').onclick();
  const search=page.searches.at(-1);
  const response={status:'OK',rows,source_complete:false,has_more:true};
  if(rows.every(r=>r.explicit_sold_out))response.availability_basis='ALL_LISTED_OPTIONS_SOLD';
  const result=Core.selectResult(search.request,'THESHOP',response);
  page.send('onnuri-result',{supplier:'THESHOP',attempt:search.request.attempt,result});
  const table=page.get('rows').children;
  return {cells:table.find(tr=>tr.children[0].textContent==='더샵').children,detail:table.at(-1).children[0].children[0]};
 };
 const sold=show([offer]);
 assert.equal(sold.cells[1].textContent,'품절');
 assert.equal(sold.cells[2].textContent,'—');
 assert.deepEqual(sold.cells[0].children.map(n=>n.textContent),['확인 포장 75밀리리터 · 1개 (병)']);
 const candidate=sold.detail.children[1].children[0];
 assert.match(candidate.children[3].textContent,/품절 표시가 123원/);
 assert.ok(sold.cells[4].children.every(n=>n.textContent!=='담기'&&n.className!=='cart-entry'));
 const available=show([offer,{...offer,price:456,seller:'다른 판매처',explicit_sold_out:false,orderable:true,cart_ready:true}]);
 assert.equal(available.cells[1].textContent,'주문 가능');
 assert.equal(available.cells[2].textContent,'456원');
 assert.equal(available.cells[0].children[0].textContent,'다른 판매처');
 assert.ok(available.cells[4].children.some(n=>n.className==='cart-entry'));
});

test('기존 Chrome 확장에서도 이름 입력 후 같은 시도의 도매 후보만 코드로 판정하고 더샵 포장을 실조회한다',async()=>{
 const product={id:'code-test',type:'DISPENSE',name:'검증약연질캡슐0.5밀리그램(성분명)_(0.5mg/1캡슐)',code:'123456789',minimum_unit:'캡슐'};
 const page=hostedPage(new Map(),product);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.1';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value='검증약연질캡슐';page.get('search-button').onclick();
 assert.equal(page.searches.length,8);assert.ok(page.searches.every(s=>s.request.query_text===product.code&&s.request.kind==='DISPENSE'));
 const make=(id,n,price)=>Core.candidate(id,{name:'다른표기 연질캅셀0.5mg',manufacturer:'시험제약',pack:n+'C',insurance_code:product.code,orderable:true,price_unit:'PACK',price,evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}});
 for(const s of [...page.searches].filter(x=>x.supplier!=='THESHOP'))page.send('onnuri-result',{supplier:s.supplier,attempt:s.request.attempt,result:{status:'MATCH_REVIEW',candidates:[make(s.supplier,30,3000),make(s.supplier,90,8900)],has_more:true}});
 page.document.addEventListener('onnuri-search',event=>{
  const s=JSON.parse(event.detail);if(s.supplier!=='THESHOP'||!s.request.package_filter)return;
  const n=s.request.package_filter.quantity;
  queueMicrotask(()=>page.send('onnuri-result',{supplier:s.supplier,attempt:s.request.attempt,result:{status:'MATCH_REVIEW',candidates:[make(s.supplier,n,n===30?3123:9345)]}}));
 });
 const shop=page.searches.find(x=>x.supplier==='THESHOP');
 page.send('onnuri-result',{supplier:'THESHOP',attempt:shop.request.attempt,result:{status:'FETCH_FAILED'}});
 await page.ready();await page.ready();
 assert.deepEqual(page.searches.slice(8).map(s=>s.request.package_filter.quantity),[30,90]);
 const row=page.get('rows').children.find(r=>r.children[0].textContent==='더샵');
 assert.equal(row.children[1].textContent,'주문 가능');
 assert.deepEqual(row.children[2].children.map(n=>n.textContent),['30C · 3,123원','90C · 9,345원']);
 assert.equal(page.get('price-title').textContent,'도매 포장 · 가격');
});

test('지연 도매만 한 개의 보조 창을 빌리고 직원의 검색 탭 선택과 각 도매 탭을 복원한다',async()=>{
 const {createSearchViewport}=require('../chrome-extension/search-viewport.js');
 const windows=new Map([[1,{id:1,focused:true,type:'normal'}]]);
 const tabs=new Map(),created=[],selected=[],removed=[];
 const anchorUrl='chrome-extension://unit-test/search-standby.html';
 const stops=new Map();
 let nextWindow=2,nextTab=50;
 for(const id of [1,2,3,4,5])tabs.set(id,{id,windowId:1,index:id-1,active:id===1,groupId:-1});
 const chrome={
  runtime:{getURL:()=>anchorUrl},
  storage:{local:{get:async key=>({[key]:Number(key)})}},
  windows:{
   async create(options){
    assert.equal(options.focused,false);assert.equal(options.url,anchorUrl);
    const win={id:nextWindow++,focused:false,type:'normal'};windows.set(win.id,win);created.push(win.id);
    const anchor={id:nextTab++,windowId:win.id,index:0,url:anchorUrl,active:true};tabs.set(anchor.id,anchor);
    return win;
   },
   async get(id){return {...windows.get(id),tabs:[...tabs.values()].filter(t=>t.windowId===id)};}
  },
  tabs:{
   async get(id){if(!tabs.has(id))throw Error('closed');return {...tabs.get(id)};},
   async query({windowId}){return [...tabs.values()].filter(t=>t.windowId===windowId);},
   async move(id,{windowId,index}){
    const tab=tabs.get(id);
    if(windowId===1)assert.equal(tab.active,false,'only an inactive tab may return to the employee window');
    Object.assign(tab,{windowId,index});
   },
   async update(id,properties){
    const item=tabs.get(id);assert.deepEqual(properties,{active:true});assert.notEqual(item.windowId,1);
    for(const tab of tabs.values())if(tab.windowId===item.windowId)tab.active=tab.id===id;
    if(id<50){selected.push(id);setTimeout(()=>stops.get(id)(),5);}
   },
   async remove(id){removed.push(id);const win=tabs.get(id).windowId;tabs.delete(id);windows.delete(win);}
  }
 };
 const watch=createSearchViewport(chrome,{delay:2,slice:35}),deadline=Date.now()+700;
 for(const id of [1,2,3,4,5])stops.set(id,watch({tabId:id},String(id),deadline));
 stops.get(4)(); // A fast supplier never needs this window.
 tabs.get(5).pinned=true;
 try{
  while((selected.length!==2||!removed.length)&&Date.now()<deadline)await new Promise(r=>setTimeout(r,4));
  assert.deepEqual(selected,[2,3]);assert.equal(created.length,1);assert.equal(removed.length,1);
  assert.equal(tabs.get(1).active,true);assert.equal(windows.size,1);
  assert.deepEqual([2,3].map(id=>[tabs.get(id).windowId,tabs.get(id).index]),[[1,1],[1,2]]);
 }finally{for(const stop of stops.values())await stop();}
});

test('더샵은 새 문서와 정확한 검색어를 함께 확인하고 지연·취소 시 리스너를 해제한다',async()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../chrome-extension/worker.js'),'utf8');
 const fn=worker.slice(worker.indexOf('async function newOrderDocument'),worker.indexOf('async function marketplaceQuery'));
 const origin='https://the.shop.co.kr',url=origin+'/contents/search?searchKey=all&searchVal='+encodeURIComponent('확인 정');
 async function run({href=url,old=false,cancel=false,prior=true,emit=true,login=false}={}){
  let now=0,listener,updated=0,removed=0;const owner={cancelled:false};
  const chrome={tabs:{get:async()=>({url}),onUpdated:{addListener:f=>listener=f,removeListener:f=>{assert.equal(f,listener);removed++;}},
   reload:async(id,config)=>{assert.equal(config.bypassCache,true);updated++;if(emit){listener(id,{status:'loading'});listener(id,{status:'complete'});}if(cancel)owner.cancelled=true;}},
   scripting:{executeScript:async()=>{if(!updated){if(!prior)throw Error('initial document unavailable');return [{result:true,documentId:'before'}];}
    return [{documentId:old?'before':'after',result:{href,ready:true,old,login}}];}}};
  const scope=vm.createContext({chrome,URL,crypto,Date:{now:()=>now},running:new Map([['THESHOP',owner]]),
   suppliers:{THESHOP:{origin}},failure:code=>Object.assign(Error(code),{code}),setTimeout:f=>{now+=100;queueMicrotask(f);}});
  vm.runInContext(fn,scope);
  const status=await scope.newOrderDocument('THESHOP',{id:7},url,500,owner).catch(e=>e.code);
  assert.equal(removed,1);return status;
 }
 assert.equal(await run({href:origin+'/contents/search?searchVal='+encodeURIComponent('확인 정')+'&searchKey=all#top'}),'READY');
 assert.equal(await run({old:true}),'TIMEOUT');
 assert.equal(await run({href:url+'&searchVal='+encodeURIComponent('다른약')}),'TIMEOUT');
 assert.equal(await run({prior:false,emit:false}),'TIMEOUT');
 assert.equal(await run({prior:false}),'READY');
 assert.equal(await run({cancel:true}),'CANCELLED');
 assert.equal(await run({href:'https://www.shop.co.kr/front/intro/login',login:true}),'LOGIN_REQUIRED');
});
test('일반약 이름에 여러 포장이 있으면 선택 후 한 번만 조회하고 다른 포장을 비교에서 분리한다',async()=>{
 const items=['가상진10정','가상진소프트연질캡슐','가상진정 30정'].map((name,i)=>({type:'SALE',id:'otc-'+i,name,manufacturer:'가상제약'}));
 const page=hostedPage(new Map(),items);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value='가상진';page.get('search-button').onclick();
 assert.equal(page.searches.length,0);assert.equal(page.get('supplier-table').hidden,true);
 const box=page.get('pack-choices');assert.equal(box.hidden,false);
 box.children.find(b=>b.textContent===items[0].name).onclick();
 assert.equal(page.searches.length,8);
 const first=page.searches[0].request;
 const row=(name,pack,price)=>({name,pack,price,price_unit:'PACK',manufacturer:'가상제약',orderable:true,evidence:{fresh_list:true,source_consistent:true}});
 const emit=(id,rows)=>page.send('onnuri-result',{supplier:id,attempt:first.attempt,result:Core.selectResult(first,id,{status:'OK',source_complete:true,rows})});
 emit('BOKSAN',[row('가상진브이정','10T',888),row('가상진정','30T',1234),row('가상진정(신포장)','10T*10(100T)',12345)]);
 emit('BAEKJE',[row('가상진정','10T',2111)]);emit('SAMWON',[row('가상진정','10T',2123)]);
 assert.match(page.get('summary').textContent,/주문 가능 2곳.*다른 포장 1곳.*2,111원/);
 const cells=page.get('rows').children.find(e=>e.children[0].textContent==='복산').children;
 assert.match(cells[2].children.map(a=>a.textContent).join(' '),/30정.*1,234원.*10정×10개.*12,345원/);
 assert.equal(cells[3].textContent,'');
 box.children.find(b=>b.textContent==='30정 새로 검색').onclick();
 assert.equal(page.searches.length,16);assert.equal(page.searches[8].request.context.pack.quantity,30);
 assert.equal(page.searches[8].request.context.name,items[2].name);
 assert.doesNotMatch(page.get('summary').textContent,/다른 포장 1곳|2,111원/);
});
test('지오팜은 선택 단위가 없을 때 신포장 묶음의 상세만 보완하고 지난 조회 응답은 버린다',async()=>{
 const page=hostedPage(new Map(),[{type:'SALE',id:'qa-tablet',name:'가상진10정',manufacturer:'가상제약'}]);
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.8';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{geopharm:'CHROME_CONNECTED'}});
 const start=()=>{page.get('query').value='가상진10정';page.get('search-button').onclick();return page.searches.at(-1).request;};
 const raw=(tag,id,price)=>({name:'가상진정('+tag+') 10T*10EA 가상제약',manufacturer:'가상제약',pack:'10T*10EA',
  source_product_id:id,price:price||null,price_unit:price?'PACK':'UNKNOWN',orderable:price?true:null,
  evidence:{fresh_list:true,detail_confirmed:!!price,source_consistent:!!price}});
 const emit=(q,price,id='456')=>{
  const rows=[raw('구.이중캡','123'),raw('신.이중캡',id,price),raw('이중캡','789')];
  const result=Core.selectResult(q,'GEOPHARM',{status:'OK',source_complete:true,rows});
  page.send('onnuri-result',{supplier:'GEOPHARM',attempt:q.attempt,result});
 };
 const cell=()=>page.get('rows').children.find(e=>e.children[0].textContent==='지오팜').children[2].children[0].textContent;
 const next=()=>new Promise(resolve=>setImmediate(resolve));
 emit(start());assert.equal(page.searches.length,2);
 const a=page.searches.at(-1).request;assert.equal(a.candidate_filter.source_id,'456');assert.match(cell(),/묶음가 조회 중/);
 emit(start());const b=page.searches.at(-1).request;
 emit(a,12345);await next();assert.doesNotMatch(cell(),/12,345/);
 emit(b,23456,'321');await next();assert.doesNotMatch(cell(),/23,456|조회 중/);
 emit(start());emit(page.searches.at(-1).request,34567);await next();
 assert.match(cell(),/10정×10개.*34,567원/);assert.equal(page.searches.length,6);
 assert.match(page.get('summary').textContent,/주문 가능 0곳.*다른 포장 1곳/);
});
test('지오영과 지오팜의 대조된 재고 0은 별도 집계하며 판매 가능·명시 품절·최저가와 분리한다',async()=>{
 const page=hostedPage(new Map(),[{id:'test-zero',type:'SALE',name:'가상소화10정',manufacturer:'가상제약'}]);
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.9';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 const start=()=>{page.get('query').value='가상소화10정';page.get('search-button').onclick();};
 const evidence={fresh_list:true,detail_confirmed:true,source_consistent:true};
 const send=(id,change={},full=true)=>{
  const request=page.searches.findLast(s=>s.supplier===id).request;
  const raw={name:'가상소화정',manufacturer:'가상제약',pack:'10T',stock_signal:'ZERO',orderable:null,price:1150,price_unit:'PACK',evidence,...change};
  page.send('onnuri-result',{supplier:id,attempt:request.attempt,result:Core.selectResult(request,id,{status:'OK',rows:[raw],source_complete:full,has_more:!full})});
 };
 const cell=name=>page.get('rows').children.find(r=>r.children[0].textContent===name).children;
 start();send('GEOYOUNG');send('GEOPHARM');send('BAEKJE',{price:1500,orderable:true});send('SEHWA',{price:1520,orderable:true});
 assert.match(page.get('summary').textContent,/주문 가능 2곳 · 품절 0곳 · 재고 없음 2곳 · 미확인 0곳.*1,500원/);
 for(const name of ['지오영','지오팜']){
  const cells=cell(name);assert.equal(cells[1].textContent,'현재 재고 없음');
  assert.equal(cells[2].textContent,'1,150원');assert.equal(cells[3].textContent,'');
  assert.ok(!cells[4].children.some(c=>c.className==='cart-entry'));
 }
 start();send('GEOYOUNG',{stock_signal:undefined});send('GEOPHARM',{evidence:{...evidence,detail_confirmed:false}});
 assert.doesNotMatch(page.get('summary').textContent,/재고 없음/);
 assert.match(page.get('summary').textContent,/미확인 2곳/);
 start();send('GEOYOUNG',{explicit_sold_out:true});send('GEOPHARM',{orderable:true});
 assert.match(page.get('summary').textContent,/주문 가능 1곳 · 품절 1곳 · 미확인 0곳/);
});
test('단병 가격과 다른 포장을 분리하고 재검색 중에는 전 회차의 상품 확인 근거를 쓰지 않는다',async()=>{
 const page=hostedPage(new Map(),[{id:'test-drink',type:'SALE',name:'예시소화큐액75ml',manufacturer:'가상제약'}]);
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.9';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 const start=()=>{page.get('query').value='예시소화큐액75ml';page.get('search-button').onclick();};
 const send=(id,name,pack,price)=>{
  const request=page.searches.findLast(s=>s.supplier===id).request;
  const raw={name,pack,price,manufacturer:'가상제약',price_unit:'PACK',orderable:true,evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}};
  page.send('onnuri-result',{supplier:id,attempt:request.attempt,result:Core.selectResult(request,id,{status:'OK',source_complete:true,rows:[raw]})});
 };
 const cell=name=>page.get('rows').children.find(r=>r.children[0].textContent===name).children;
 const first=()=>send('BOKSAN','예시소화큐액(2023)','75ml',1245);
 start();first();assert.notEqual(cell('복산')[1].textContent,'주문 가능');
 send('SEHWA','예시소화-큐(뉴)(OTC)','10EA',11340);
 send('SAMWON','예시소화Q50','75ml*10EA',11560);
 send('BAEKJE','예시소화큐액75ml','1EA',1340);
 send('GEOPHARM','예시소화큐액(신) 75ml 가상제약','75ml',1345);
 assert.match(page.get('summary').textContent,/주문 가능 3곳 · 품절 0곳 · 다른 포장 2곳 · 미확인 0곳.*1,245원/);
 assert.equal(cell('복산')[3].textContent,'최저가');assert.equal(cell('백제')[3].textContent,'+95원');
 assert.match(cell('세화')[1].textContent,/용량 미표기/);
 assert.match(cell('세화')[2].children[0].textContent,/10EA.*11,340원/);
 assert.match(cell('삼원')[2].children[0].textContent,/75ml\*10EA.*11,560원/);
 assert.equal(cell('삼원')[3].textContent,'');assert.equal(cell('세화')[3].textContent,'');
 start();first();assert.notEqual(cell('복산')[1].textContent,'주문 가능');
});
test('캡슐 수가 다른 상품은 확인된 마스터 포장만 새로 검색하고 이전 표시가는 버린다',async()=>{
 const items=[10,30].map(n=>({id:'qa-pack-'+n,name:'검사 연질캡슐('+n+'C)시험성분',type:'SALE',manufacturer:'가상제약'}));
 const page=hostedPage(new Map(),items);await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.9';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 page.get('query').value=items[1].name;page.get('search-button').onclick();
 const send=(id,raw)=>{
  const request=page.searches.find(s=>s.supplier===id).request;
  page.send('onnuri-result',{supplier:id,attempt:request.attempt,result:Core.selectResult(request,id,{status:'OK',source_complete:true,rows:[{manufacturer:'가상제약',pack:'10C',...raw}]})});
 };
 send('HMP',{name:'검사연질캡슐(시험성분)(PTP) 250mg',source_product_id:'12345',price:null,price_unit:'UNKNOWN'});
 send('GEOYOUNG',{name:'검사연질캡슐250mg(PTP) 10C 가상제약',stock_signal:'ZERO',price:1380,price_unit:'PACK',evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}});
 assert.match(page.get('summary').textContent,/다른 포장 2곳 · 미확인 0곳/);
 const row=page.get('rows').children.find(e=>e.children[0].textContent==='지오영');
 assert.match(row.children[2].children[0].textContent,/10캡슐.*재고 없음.*1,380원/);
 const allText=el=>[el.textContent,...el.children.flatMap(allText)];
 const detail=page.get('rows').children[page.get('rows').children.indexOf(row)+1];
 assert.ok(!allText(detail).some(t=>/주문 미확인|이 상품 확인|10캡슐 포장 검색/.test(t)));
 assert.equal(row.children[3].textContent,'');
 const box=page.get('pack-choices');assert.equal(box.hidden,false);
 box.children.find(c=>c.textContent==='10캡슐 새로 검색').onclick();
 assert.equal(page.searches.length,16);assert.equal(page.searches[8].request.context.pack.quantity,10);
 assert.notEqual(page.searches[8].request.attempt,page.searches[0].request.attempt);
 assert.doesNotMatch(page.get('summary').textContent,/다른 포장/);
});
test('삼원 빈 목록 다음 포장 조회가 멈추면 새 시도로 삼원만 한 번 재시작하고 이전 응답을 버린다',async()=>{
 const items=[10,30].map(n=>({id:'qa-again-'+n,name:'검사 연질캡슐('+n+'C)시험성분',type:'SALE',manufacturer:'가상제약'}));
 const timers=new Map();
 const page=hostedPage(new Map(),items,{setTimeout(fn,ms){timers.set(fn,ms);return fn;},clearTimeout(fn){timers.delete(fn);}});
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.9';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:Object.fromEntries(page.stations.map(s=>[s.id.toLowerCase(),'CHROME_CONNECTED']))});
 const tick=ms=>{for(const [fn,delay] of [...timers])if(delay<=ms&&timers.delete(fn))fn();};
 const findSam=()=>page.searches.findLast(s=>s.supplier==='SAMWON').request;
 const start=i=>{page.get('query').value=items[i].name;page.get('search-button').onclick();return findSam();};
 const reply=(r,result)=>page.send('onnuri-result',{supplier:'SAMWON',attempt:r.attempt,result});
 const status=()=>page.get('rows').children.find(row=>row.children[0].textContent==='삼원').children[1].textContent;
 const empty={status:'NO_RESULT',source_complete:true,has_more:false,total_count:0,candidates:[]};
 reply(start(1),empty);tick(9500);assert.equal(page.searches.length,8);
 const pending=start(0);
 for(const {supplier,request} of page.searches.slice(8))if(supplier!=='SAMWON')page.send('onnuri-result',{supplier,attempt:request.attempt,result:empty});
 tick(5000);
 assert.equal(page.searches.length,17);assert.equal(status(),'자동 재조회 중');
 const fresh=findSam();assert.notEqual(fresh.attempt,pending.attempt);
 assert.equal(fresh.query_text,'검사');assert.deepEqual(fresh.context,pending.context);assert.equal(fresh.context.pack.quantity,10);
 reply(pending,empty);reply(pending,{status:'CANCELLED'});tick(10000);
 assert.equal(status(),'자동 재조회 중');assert.equal(page.searches.length,17);
 reply(fresh,empty);assert.equal(status(),'검색 결과 없음');
 assert.match(page.get('summary').textContent,/검색 결과 없음 8곳.*전체 응답 종료/);
 const old=start(1);tick(5000);const stale=findSam();assert.notEqual(old.attempt,stale.attempt);
 const current=start(0);reply(stale,empty);reply(current,{status:'LOGIN_REQUIRED'});tick(10000);
 assert.equal(status(),'로그인 필요');assert.equal(page.searches.length,34);
});
test('삼원 첫 화면이 이미 비어 있어도 재조회하며 실패한 시도를 0건으로 처리하지 않는다',async()=>{
 const jobs=[];
 const page=hostedPage(new Map(),{id:'qa-zero',type:'SALE',name:'검사상품10정',manufacturer:'가상제약',pack:{quantity:10,unit:'정'}},{setTimeout(fn,ms){jobs.push({fn,ms});return fn;}});
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.9';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{samwon:'CHROME_CONNECTED'}});
 const start=()=>{page.get('query').value=page.product.name;page.get('search-button').onclick();};
 const tick=(elapsed=10000)=>{for(const job of jobs.splice(0))if(job.ms<=elapsed)job.fn();else jobs.push(job);};
 const reply=result=>page.send('onnuri-result',{supplier:'SAMWON',attempt:page.searches.at(-1).request.attempt,result});
 const status=()=>page.get('rows').children.find(row=>row.children[0].textContent==='삼원').children[1].textContent;
 start();tick();tick();assert.equal(page.searches.length,2);
 reply({status:'TIMEOUT'});assert.match(status(),/응답 지연/);
 start();reply({status:'FETCH_FAILED',error_category:'SUPPLIER_BUSY'});tick();
 assert.equal(status(),'조회 실패');assert.equal(page.searches.length,3);
 start();reply({status:'NO_RESULT',source_complete:true,total_count:0,has_more:false,candidates:[]});
 start();tick();assert.equal(page.searches.length,6);
 reply(Core.selectResult(page.searches.at(-1).request,'SAMWON',{status:'OK',source_complete:true,total_count:1,rows:[
  {name:'검사상품',pack:'10T',manufacturer:'가상제약',price:1570,price_unit:'PACK',orderable:true,evidence:{fresh_list:true,source_consistent:true}}
 ]}));assert.equal(status(),'주문 가능');
 // A direct portal search may have cleared the list since the preceding
 // successful app search. Allow a normal response before restarting once.
 start();tick(5000);assert.equal(page.searches.length,7);
 const old=page.searches.at(-1).request;
 tick(12000);assert.equal(page.searches.length,8);
 assert.equal(status(),'자동 재조회 중');
 assert.notEqual(page.searches.at(-1).request.attempt,old.attempt);
 page.send('onnuri-result',{supplier:'SAMWON',attempt:old.attempt,result:{status:'CANCELLED'}});
 assert.equal(status(),'자동 재조회 중');
 reply({status:'NO_RESULT',source_complete:true,total_count:0,has_more:false,candidates:[]});
 tick(65000);assert.equal(status(),'검색 결과 없음');assert.equal(page.searches.length,8);
});
test('백제 일시 실패 후에도 첫 조회와 같은 축약어·성분·포장으로 재시도한다',async()=>{
 const product={id:'qa-retry',name:'검사 연질캡슐(10C)시험성분',type:'SALE',manufacturer:'가상제약'};
 const page=hostedPage(new Map(),[product]);
 await page.ready();page.document.documentElement.dataset.onnuriExtension='0.9.10';
 page.send('onnuri-channel',{ok:true,enabled:true,channels:{baekje:'CHROME_CONNECTED'}});
 page.get('query').value=product.name;page.get('search-button').onclick();
 const initial=page.searches[0].request;
 assert.equal(initial.query_text,'검사');
 page.send('onnuri-result',{supplier:'BAEKJE',attempt:initial.attempt,result:{status:'FETCH_FAILED'}});
 const [first,second]=page.searches;assert.equal(second.supplier,'BAEKJE');
 assert.notEqual(second.request.attempt,initial.attempt);assert.equal(second.request.query_text,'검사');
 assert.equal(second.request.context.name,product.name);assert.equal(second.request.context.pack.quantity,10);
 assert.deepEqual(second.request.context,first.request.context);
 page.send('onnuri-result',{supplier:'BAEKJE',attempt:second.request.attempt,result:{status:'NO_RESULT',source_complete:true,total_count:0,has_more:false,candidates:[]}});
 await page.ready();assert.equal(page.get('rows').children[0].children[1].textContent,'검색 결과 없음');assert.equal(page.searches.length,2);
});
