'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Core=require('../chrome-extension/product-core.js');
const Otc=require('../public/otc.js');
const Engine=require('../public/engine.js');
const product=(name,opts={})=>Otc.prepare(Engine.product({name,manufacturer:'가상제약(주)',code:'987654321',...opts},'SALE',name));
const req=(name,opts)=>Otc.request(product(name,opts),{client_id:'qa',attempt:'test'});
const fresh={fresh_list:true,source_consistent:true,detail_confirmed:true};
const sale=(name,pack,opts={})=>({name,pack,manufacturer:'가상제약',price:1234,price_unit:'PACK',orderable:true,cart_ready:true,evidence:fresh,...opts});
function assess(name,rows,id='SEHWA',complete=true){
 const q=req(name);
 const answer=Core.selectResult(q,id,{status:'OK',rows,source_complete:complete});
 return Otc.resolve(q,{...answer,wholesale_id:id,mode:'LIVE'});
}
test('튜브 개수와 한 튜브의 용량을 분리해 다른 포장을 설명한다',()=>{
 const raw=sale('가상겔(튜브) 10g','1EA',{seller:'예시'});
 const r=assess('가상겔 20g',[raw],'HMP',false);
 assert.equal(r.status,'MATCH_REVIEW');assert.match(r.review_reason,/조회된 포장 10g/);assert.ok(!r.price&&!r.cart_item);
 const wanted={quantity:10,unit:'g'},item={name:'가상겔',spec:'10그램',pack:'1겔 (튜브)'};
 assert.equal(Core.salePackMatches(wanted,item),true);
 for(const delta of [{name:'가상연고'},{spec:'20그램'},{pack:'2겔 (튜브)'},{spec:''}]){
  assert.equal(Core.salePackMatches(wanted,{...item,...delta}),false);
 }
});
test('다른 용량 안내는 동일 브랜드·제조사로 확실히 구분되는 마스터 상품 한 건만 연결한다',()=>{
 const q=req('가상겔 20g'),item=product('가상겔 10g'),raw={name:'가상겔(튜브) 10g',pack:'1EA',manufacturer:'가상제약',source_product_id:'32'};
 const c=Core.candidate('HMP',raw);
 assert.equal(Otc.alternativeProduct(q,c,[item]),item);
 for(const entries of [[item,item],[product('가상겔 10g',{manufacturer:'다른제약'})],[product('가상겔플러스 10g')],[product('가상겔 10g(구포장)')]]){
  assert.equal(Otc.alternativeProduct(q,c,entries),null);
 }
 for(const change of [{name:'가상겔 10g*2'},{source_product_id:''},{name:'가상겔플러스 10g'},{manufacturer:'다른제약'},{pack:'2EA'},{name:'가상겔 10mg'},{name:'가상겔 20g'},{price:1234,price_unit:'PACK'}]){
  assert.equal(Otc.listedFill(q,Core.candidate('HMP',{...raw,...change})),null);
 }
});
test('일반약의 포장어를 표준화하고 검색에는 브랜드 숫자와 제형을 남긴다',()=>{
 for(const [name,quantity,unit,query,content] of [
  ['시험연고10그람',10,'g','시험연고'],['시험크림0.1% 5그램',5,'g','시험크림'],
  ['시험6프로 연질캅셀(30CP)',30,'캡슐','시험6프로연질캡슐'],['시험정(20T)',20,'정','시험정'],
  ['시험6키즈시럽(10mL × 6포)',6,'포','시험6키즈시럽','10ml'],['시험산 2g*20포',20,'포','시험산','2g'],
  ['시험액75밀리리터',75,'ml','시험액'],['시험패치 7매입',7,'매','시험패치']
 ]){
  const p=product(name),q=req(name);
  assert.deepEqual([p.pack?.quantity,p.pack?.unit,p.pack?.content],[quantity,unit,content],name);
  assert.equal(q.query_text,query);assert.equal(q.context.name,name);
  assert.ok(!JSON.stringify(q).includes('987654321'));assert.equal(p.id,name);
 }
 for(const name of ['시험정500mg','시험비타6','시험정60정*2','시험정_(0.5g/1정)','시험연고10g+5g','시험액5mg/5mL','시험시럽 10ml*10포*5개','시험패치 5+1매','시험연고 10g*2','시험정 0T'])assert.ok(!product(name).pack,name);
 const dp=Engine.product({name:'시험정5밀리그램_(5mg/1정)',code:'012345678'},'DISPENSE','rx');
 assert.equal(Otc.prepare(dp),dp);assert.equal(Otc.request(dp,{attempt:'x',client_id:'y'}).query_text,dp.code);
});
test('한글·영문 포장 약어는 같은 검색 결과를 내고 5g과 15g을 섞지 않는다',()=>{
 const items=['시험연고5그람','시험연고15G','시험6프로 10C','시험6프로 30캡슐','시험정 10T','시험시럽(10ml*6포)'].map(n=>product(n));
 for(const [query,n] of [['시험연고 5g',0],['시험연고15그램',1],['시험6프로 10캡슐',2],['시험6프로 30C',3],['시험정10정',4],['시험시럽 6포',5]]){
  assert.deepEqual(Engine.search(items,query).map(m=>m.product.name),[items[n].name],query);
 }
});
test('g 표기는 제형과 실제 한 관의 용량으로 판정하고 담기 원문은 변형하지 않는다',()=>{
 for(const [id,row] of [
  ['SAMWON',sale('시험연고','10G')],['BOKSAN',sale('시험연고(신)','10g')],
  ['GEOYOUNG',sale('시험연고(신포장) 10G 가상제약 행사','10G')],
  ['GEOPHARM',sale('시험연고 10g 가상제약','10g')],
  ['THESHOP',sale('시험연고','1개 (튜브)',{spec:'10그램',seller:'시험 판매처'})],
  ['BAEKJE',sale('시험연고10G','1EA')]
 ]){
  const result=assess('시험연고10그람',[sale('시험연고5g','1EA'),row],id,id!=='THESHOP');
  assert.equal(result.status,'AVAILABLE',id);assert.equal(result.price,row.price);
  assert.equal(result.cart_item.name,row.name);assert.equal(result.cart_item.pack,row.pack);
  assert.match(result.confirmed_pack,/10\s*(?:g|그램)/i);
 }
 for(const row of [sale('시험크림','10g'),sale('시험연고5g','10g'),sale('시험연고','0.5g*20EA'),sale('시험연고','5g*2'),sale('시험연고10g','1EA(10개입)'),sale('시험연고10g','2EA'),sale('시험연고','10g',{manufacturer:'가상제약바이오'}),sale('시험연고(구)','10g'),sale('시험연고','10g',{evidence:{fresh_list:false,source_consistent:true}})]){
  const res=assess('시험연고10그람',[row]);assert.ok(!res.price&&!res.cart_item,row.name+row.pack);
 }
});
test('시럽의 1포 용량과 외부 판매 단위를 독립 대조하고 묶음가를 환산하지 않는다',()=>{
 const target='시험키즈시럽(10ml*6포)';
 for(const [name,pack] of [['시험키즈시럽','10mL/6P'],['시험키즈시럽(OTC) 10ml','6P'],['시험키즈시럽10ml 6P 가상제약','6P'],['시험키즈시럽 10ml*6P 가상제약','10ml*6P']]){
  assert.equal(assess(target,[sale(name,pack)]).price,1234,name);
 }
 for(const [name,pack] of [['시험키즈시럽','6P'],['시험키즈시럽','20ml/6P'],['시험키즈시럽 20ml','10ml/6P'],['시험키즈시럽','10ml/60P'],['시험키즈시럽','10ml/6P*5EA'],['시험키즈에스시럽','10ml/6P'],['시험시럽','10ml/6P']]){
  const r=assess(target,[sale(name,pack)]);assert.ok(!r.price&&!r.cart_item,name+pack);
 }
});
test('공급사 옵션 선택 전에 낱포 용량과 포 수를 서로 다른 필드에서 확인한다',()=>{
 const wanted={quantity:6,unit:'포',content:'10ml'};
 assert.ok(Core.salePackMatches(wanted,{name:'가상시럽 10mL',pack:'6P'}));
 assert.ok(Core.salePackMatches(wanted,{name:'가상시럽',spec:'10밀리리터',pack:'6시럽 (포)'}));
 for(const row of [{pack:'6시럽 (포)'},{pack:'6P',name:'가상시럽 20ml'},{pack:'6P',spec:'5밀리리터'},{pack:'10ml*6P',name:'가상시럽20ml'},{pack:'6P*2EA',name:'가상시럽10ml'}])assert.ok(!Core.salePackMatches(wanted,row));
});
test('표시 차이를 허용해도 브랜드·함량·판본·제조사와 목록 근거는 보존한다',()=>{
 const target='시험6프로 10정';
 for(const label of ['시험6프로정(RENEWAL)','시험6프로(안전캡)(PTP)','시험6프로안전캡','시험6프로(신포장) 10T 가상제약']){
  assert.equal(assess(target,[sale(label,'10T'),sale('시험6브이정','10T')]).status,'AVAILABLE',label);
 }
 for(const label of ['시험프로정','시험60프로정','시험6프로이알서방정','시험6프로브이정','시험6프로(어린이)','시험6프로골드정','시험6프로(구)','시험6프로장용정','시험6프로(다른맛)']){
  assert.ok(!assess(target,[sale(label,'10T')]).price,label);
 }
 for(const row of [sale('시험정650mg','10T'),sale('시험정500mg','650mg/10T'),sale('시험정','10T'),sale('시험정500mg','10T*10EA')])assert.ok(!assess('시험정500mg10정',[row]).price,row.pack);
 assert.equal(assess('시험정500mg10정',[sale('시험정','500mg/10T')]).price,1234);
 assert.ok(!assess('시험정10정(신포장)',[sale('시험정','10T')]).price);
 assert.ok(!assess('시험정10정(신포장)',[sale('시험정(구)','10T')]).price);
 assert.ok(!assess('시험정10정',[sale('시험정','10T'),sale('시험정','10T',{price:2222})]).price);
});
test('일부 목록과 제조사 불일치 후보는 미확인으로 남기고 신뢰한 표시가만 미리 보인다',()=>{
 const sold={orderable:null,explicit_sold_out:true,cart_ready:false},q='시험에프액75ml';
 const partial=assess(q,[sale('시험에프액75ML(규격변경)','1EA',sold)],'BAEKJE',false);
 assert.equal(partial.status,'MATCH_REVIEW');assert.equal(partial.preview[0].price,1234);assert.match(partial.review_reason,/일부/);
 const hmp=assess(q,[sale('시험에프액(병) 75ml','1EA',{...sold,manufacturer:'가상에스티',price:null})],'HMP');
 assert.equal(hmp.status,'MATCH_REVIEW');assert.match(hmp.review_reason,/제조사/);
 const title='시험에프액 75ML/병 가상제약(OTC)';
 const gp=assess(q,[sale(title,'75ML/병',{manufacturer:'가상제약(O',orderable:null,cart_ready:false})],'GEOPHARM');
 assert.equal(gp.status,'PRICE_ONLY');assert.equal(gp.price,1234);assert.ok(!gp.cart_item);
 for(const c of [sale('시험에프액 75ML/병','75ML/병',{manufacturer:'가상제약(O'}),sale(title,'75ML/병',{manufacturer:'가상제약(O',evidence:{fresh_list:true,source_consistent:false}}),sale('시험에프액','75ml/10EA')]){
  const res=assess(q,[c],'GEOPHARM');assert.ok(!res.cart_item&&!res.price);
 }
});
test('포장 미상은 확정 없이 실제 도매 포장을 제시하고 내부코드는 검색에서 제외한다',()=>{
 const found=assess('시험연고',[sale('시험연고','5G'),sale('시험연고','10G'),sale('시험연고플러스','5G')]);
 assert.equal(found.status,'MATCH_REVIEW');assert.equal(found.price,null);
 assert.deepEqual(found.preview.map(x=>x.pack),['5G','10G']);assert.ok(!found.cart_item);
 assert.equal(Otc.fallback(req('시험브랜드6이브30캡슐')),'시험브랜드');
 assert.equal(Otc.fallback({kind:'DISPENSE',query_text:'012345678'}),'');
});
test('목록 밖 입력은 포장만 단서로 쓰고 입력하지 않은 제조사를 만들지 않는다',()=>{
 const meta={attempt:'unknown',client_id:'pc'};
 const q=Otc.typed('가상연고 12그람',meta);
 assert.equal(q.query_text,'가상연고');assert.equal(q.context.manufacturer,undefined);
 const c=Core.candidate('SAMWON',sale('가상연고','12g'));
 const r=Otc.resolve(q,{mode:'LIVE',wholesale_id:'SAMWON',status:'MATCH_REVIEW',candidates:[c],source_complete:true});
 assert.equal(r.status,'MATCH_REVIEW');assert.equal(r.preview[0].price,1234);assert.ok(!r.cart_item);
 for(const input of ['건강기능식품 6개월분','검사정 _(10mg/1정)','123456789','정체불명','시험정 200mg'])assert.equal(Otc.typed(input,meta),null);
});
test('포장이 없는 마스터 상품명과 정확히 일치할 때만 직접 입력한 용량을 적용한다',()=>{
 const meta={client_id:'qa',attempt:'typed'};
 const products=[product('가상겔'),product('가상겔 20g'),product('가상겔플러스')];
 for(const name of ['가상겔 10g','가상겔(10그램)']){
  const q=Otc.typed(name,meta,products);
  assert.equal(q.context.manufacturer,'가상제약(주)');
  assert.equal(q.context.pack.quantity,10);assert.equal(q.context.pack.unit,'g');
  assert.equal(q.context.name,name);assert.equal(q.query_text,'가상겔');
  assert.ok(!q.context.code);
 }
 for(const rows of [[product('가상겔 20g')],[product('가상겔플러스')],[product('가상겔 2%')],
  [...products,product('가상겔',{manufacturer:'타사'})],[...products,product('가상겔 30g',{manufacturer:'타사'})]]){
  assert.equal(Otc.typed('가상겔 10g',meta,rows).context.manufacturer,undefined);
 }
});
test('공개 목록 전체를 판매·조제 구분과 ID를 유지하며 검색 요청으로 바꾼다',()=>{
 const catalog=require('../catalog/public.json').products;
 const meta={client_id:'qa',attempt:'test'};
 for(const item of catalog){
  const p=Otc.prepare(item),r=Otc.request(p,meta);
  assert.equal(p.id,item.id);assert.equal(r.kind,p.type);
  assert.doesNotThrow(()=>Core.normalizeRequest(r),p.name);
  if(p.type==='DISPENSE')assert.deepEqual(r,Core.fromProduct(item,meta));
  else {assert.equal(r.context.name,item.name);assert.ok(!('internal_code' in r.context));}
 }
});
test('기존 확장에 분리 표기를 요청해도 원래 내용량으로 최종 검증한다',()=>{
 const r=req('시험키즈시럽(10ml*6포)'),id='HMP',lookup=Otc.legacyLookup(r,id);
 assert.equal(r.context.pack.content,'10ml');assert.equal(lookup.context.pack.content,undefined);
 assert.equal(Otc.legacyLookup(r,'THESHOP').context.pack,undefined);
 assert.equal(Otc.legacyLookup(r,'BOKSAN'),r);
 for(const n of [5,10]){
  const c=sale('시험키즈시럽 '+n+'ml','6P',{seller:'예시',source_product_id:'501'});
  const out=Core.selectResult(lookup,id,{status:'OK',source_complete:true,rows:[c]});
  const result=Otc.resolve(r,{...out,wholesale_id:id,mode:'LIVE'});
  assert.equal(!!result.cart_item,n===10);
 }
 const matches=[sale('시험키즈시럽','6시럽 (포)',{spec:'10밀리리터',seller:'가상 판매처',min_order:3})];
 const found=assess(r.context.name,matches,'THESHOP',false);
 assert.equal(found.status,'AVAILABLE');assert.equal(found.cart_item.spec,'10밀리리터');
 assert.equal(found.cart_item.min_order,3);assert.equal(found.confirmed_pack,'10밀리리터 · 6시럽 (포)');
});
test('일부 목록의 명시적 품절과 판매처 재고 불명은 분리한다',()=>{
 const q=req('시험키즈시럽(10ml*6포)');
 const c=Core.candidate('THESHOP',sale('시험키즈시럽','6시럽 (포)',{spec:'10밀리리터',orderable:null,explicit_sold_out:true,seller:'판매처'}));
 const row={status:'MATCH_REVIEW',mode:'LIVE',wholesale_id:'THESHOP',candidates:[c],source_complete:false,has_more:true};
 assert.equal(Otc.resolve(q,row).status,'MATCH_REVIEW');
 const sold=Otc.resolve(q,{...row,availability_basis:'ALL_LISTED_OPTIONS_SOLD'});
 assert.equal(sold.status,'SOLD_OUT');assert.equal(sold.price,null);assert.equal(sold.cart_item,null);
 const stale={...c,evidence:{...fresh,source_consistent:false}};
 const review=Otc.resolve(q,{...row,candidates:[stale]});
 assert.ok(!review.price&&!review.cart_item&&!review.preview?.length);
});
test('잘린 목록, 중복 후보, 포장·제조사가 모호한 품목은 자동 확정하지 않는다',()=>{
 const q=req('검사정 10정');
 const c=Core.candidate('BAEKJE',sale('검사정(안전캡)','10T'));
 const row={status:'MATCH_REVIEW',mode:'LIVE',wholesale_id:'BAEKJE',candidates:[c],source_complete:false,has_more:true,total_count:2};
 for(const r of [row,{...row,source_complete:true,has_more:false},{...row,candidates:[c,c]}]){
  const out=Otc.resolve(q,r);assert.ok(!out.cart_item&&!out.price);
 }
 const noPack=assess('가상연고',[sale('가상연고','1EA'),sale('가상연고','15g',{manufacturer:'다른회사'})]);
 assert.ok(!noPack.pack_choices?.length);
});
test('마스터 제조사가 빠져도 도매 제조사까지 검증된 기존 판정만 유지한다',()=>{
 const q=req('타이레놀정500mg10정',{manufacturer:''});
 const base=sale('타이레놀정(존슨)','500/10T',{manufacturer:'켄뷰코리아판'});
 const run=(id,c)=>{
  const result=Core.selectResult(q,id,{status:'OK',rows:[c],source_complete:true});
  return Otc.resolve(q,{...result,mode:'LIVE',wholesale_id:id});
 };
 for(const [id,name,pack] of [
  ['BOKSAN',base.name,base.pack],['SAMWON','타이레놀정(PTP)','500mg/10T'],
  ['BAEKJE','타이레놀정500MG(존슨)(성인용)','10T'],['THESHOP','타이레놀정500밀리그람','10정 (PTP)']
 ]){
  const c={...base,name,pack,seller:'예시'};
  assert.equal(run(id,c).price,1234,id);
  for(const bad of [{manufacturer:'다른회사'},{name:'우먼스타이레놀정500mg'},{pack:'110T'},{name:'타이레놀정650mg'}]){
   const r=run(id,{...c,...bad});assert.ok(!r.cart_item&&!r.price,id);
  }
 }
 const synthetic=Core.candidate('BOKSAN',{...base,manufacturer:'다른회사'});
 const fake={candidates:[synthetic],status:'AVAILABLE',mode:'LIVE',match_grade:'EXACT',price:1234,wholesale_id:'BOKSAN'};
 assert.ok(!Otc.resolve(q,fake).price);
});
test('더샵에서 제형을 단위로 쓰는 한 관은 규격, 단위, 상품명이 맞아야 한다',()=>{
 const gel=sale('가상겔','1겔 (튜브)',{spec:'10그램',seller:'예시'});
 const run=c=>assess('가상겔10g',[c],'THESHOP',false);
 const r=run(gel);assert.equal(r.price,1234);assert.equal(r.confirmed_pack,'10그램 · 1겔 (튜브)');
 assert.equal(r.cart_item.pack,gel.pack);assert.equal(r.cart_item.spec,gel.spec);
 for(const bad of [{name:'가상크림'},{pack:'2겔 (튜브)'},{pack:'1크림 (튜브)'},{spec:'20그램'},{spec:''},{pack:'1겔 (튜브)×2'}]){
  const out=run({...gel,...bad});assert.ok(!out.price&&!out.cart_item);
 }
 assert.equal(assess('가상겔',[gel],'THESHOP',false).pack_choices[0].quantity,10);
});
test('성분 표기가 있는 낱개는 직접 확인한 동일 도매 후보만 별도로 표시한다',()=>{
 const q=req('가상겔10g'),raw=sale('가상겔(가상추출물)(튜브) 10g','1EA',{seller:'예시',source_product_id:'123'});
 const initial=assess(q.context.name,[raw],'HMP',false);
 assert.equal(initial.status,'MATCH_REVIEW');assert.equal(initial.preview[0].price,1234);assert.ok(!initial.cart_item);
 assert.deepEqual(initial.preview[0].verify,{supplier:'HMP',source_id:'123',row_fingerprint:Core.rowFingerprint(raw)});
 assert.equal(assess('가상겔',[raw],'HMP',false).preview[0].verify,null);
 const chosen={...q,candidate_filter:{supplier:'HMP',source_id:'123',row_fingerprint:Core.rowFingerprint(raw)}};
 const run=rows=>Otc.resolve(chosen,{...Core.selectResult(chosen,'HMP',{status:'OK',rows,source_complete:false}),mode:'LIVE',wholesale_id:'HMP'});
 const r=run([{...raw,price:1235}]);
 assert.equal(r.status,'CANDIDATE_CONFIRMED');assert.equal(r.candidate_offer.price,1235);assert.equal(r.price,null);
 assert.equal(r.cart_item.pack,'1EA');assert.equal(r.cart_item.source_id,'123');
 for(const list of [[raw,raw],[{...raw,seller:'타사'}],[{...raw,pack:'2EA'}],[{...raw,name:'가상겔(가상추출물) 20g'}],[{...raw,evidence:{fresh_list:true}}]]){
  const out=run(list);assert.ok(!out.price&&!out.cart_item&&!out.candidate_offer);
 }
});
test('정확한 제조사 뒤의 지점 표시와 복산 앞 기호는 허용하고 다른 법인과 묶음은 제외한다',()=>{
 const q='가상겔 10g';
 for(const [id,name,manufacturer] of [
  ['BOKSAN','*가상겔','가상제약'],
  ['GEOYOUNG','가상겔 10G 가상제약','가상제약(OTC)서울지점'],
  ['SEHWA','가상겔(OTC)','가상제약(주) 부산지점']
 ]){
  const raw=sale(name,'10g',{manufacturer});
  const r=assess(q,[raw],id);assert.equal(r.price,1234,id);
  assert.equal(r.cart_item.manufacturer,manufacturer);assert.equal(r.cart_item.name,name);
  for(const change of [{name:'가상겔플러스'},{manufacturer:'가상제약바이오(주) 부산지점'},{manufacturer:'가상제약서울지점'},{pack:'20g'},{pack:'10g*2EA'},{name:'2*가상겔'},{name:'가상겔*2'}]){
   const other=assess(q,[{...raw,...change}],id);assert.ok(!other.price&&!other.cart_item,JSON.stringify(change));
  }
 }
});
test('같은 정수의 파생 상품을 제외하고 본품의 다른 포장과 묶음 총액을 따로 안내한다',()=>{
 const other=sale('가상진브이정','10T',{price:999});
 const size=sale('가상진정','30T',{price:4321});
 const bundle=sale('가상진정(신포장)','10T*10(100T)',{price:15432});
 const r=assess('가상진10정',[other,size,bundle],'BOKSAN');
 assert.equal(r.status,'MATCH_REVIEW');assert.equal(r.different_pack,true);
 assert.deepEqual(r.alternatives.map(a=>[a.pack,a.price,a.available]),[['30정',4321,true],['10정×10개',15432,true]]);
 assert.ok(!r.price&&!r.cart_item);assert.match(r.review_reason,/10정.*미조회/);
 const list={price:null,price_unit:'UNKNOWN',orderable:null,evidence:{fresh_list:true,source_consistent:false}};
 const gp=assess('가상진10정',[other,sale('가상진정(PTP) 30T 가상제약','30T'),sale('가상진정(구.이중캡) 10T*10EA 가상제약','10T*10EA'),
  sale('가상진정(신.이중캡) 10T*10EA 가상제약','10T*10EA',list),sale('가상진정(이중캡) 10T*10EA 가상제약','10T*10EA',list)],'GEOPHARM');
 assert.deepEqual(gp.alternatives.map(a=>[a.pack,a.price]),[['30정',1234],['10정×10개',null]]);
 for(const result of [assess('가상진10정',[other,size],'BOKSAN',false),
  assess('가상진10정',[other,size,sale('가상진정 300mg','10T')],'BOKSAN'),
  assess('가상진10정',[other,sale('가상진서방정','30T'),sale('가상진정','10T*10(110T)'),sale('가상진정','30T',{manufacturer:'타사'})],'BOKSAN')]){
  assert.ok(!result.different_pack);
 }
});
test('서로 다른 도매의 이번 상세에서 동일한 함량을 확인할 때만 판매처별 포장가를 확정한다',()=>{
 const q=req('가상진10정');
 const live=(id,rows)=>({...Core.selectResult(q,id,{status:'OK',source_complete:true,rows}),wholesale_id:id,mode:'LIVE'});
 const row=sale('가상진정(PTP) 300mg','10T',{seller:'가판매',hmp_item_code:'123456'});
 const h=live('HMP',[row,{...row,seller:'나판매',price:1210,hmp_item_code:'654321'}]);
 const shop=sale('가상진정','10정 (PTP)',{seller:'다판매',spec:'300밀리그램'});
 const t=live('THESHOP',[shop]);
 const resolve=(rows,eligible)=>Otc.corroborateStrength(q,rows,eligible).map(x=>Otc.resolve(q,x)).find(x=>x.wholesale_id==='HMP');
 assert.match(Otc.resolve(q,h).review_reason,/함량/);
 for(const rows of [[h,t],[t,h]]){
  const r=resolve(rows);
  assert.equal(r.status,'AVAILABLE');assert.equal(r.price,1210);assert.equal(r.cart_item.seller,'나판매');
  assert.equal(r.corroborated_strength,'300mg');assert.deepEqual(r.cart_offers.map(a=>a.price),[1210,1234]);
 }
 for(const bad of [{mode:'MOCK'},{selected_candidate:true},{status:'FETCH_FAILED'}])
  assert.equal(resolve([h,{...t,...bad}]).status,'MATCH_REVIEW');
 for(const change of [{pack:'30정'},{pack:'10정*10개'},{spec:'500밀리그램'},{name:'가상진브이정'},{name:'가상진정(구포장)'},{manufacturer:'다른제약'},{evidence:{...fresh,detail_confirmed:false}}])
  assert.equal(resolve([h,live('THESHOP',[{...shop,...change}])]).status,'MATCH_REVIEW');
 for(const list of [[h],[h,h],[h,t,live('SEHWA',[sale('가상진정 500mg','10T')])]])
  assert.equal(resolve(list).status,'MATCH_REVIEW');
 assert.equal(resolve([h,t],id=>id!=='THESHOP').status,'MATCH_REVIEW');
 assert.equal(h.status,'MATCH_REVIEW');
});
const freshResult=(q,id,rows,complete=true)=>({...Core.selectResult(q,id,{status:'OK',source_complete:complete,has_more:!complete,rows}),mode:'LIVE',wholesale_id:id});
test('제조사가 빈 판매 마스터는 세 도매와 상세의 제조사가 일치해야 보완하고 충돌 시 철회한다',()=>{
 const q=req('검사용큐10정',{manufacturer:''});
 const site=(id,name='검사용큐정',opts={})=>freshResult(q,id,[sale(name,'10T',opts)]);
 const rows=[site('BAEKJE'),site('SAMWON','검사용큐(PTP)'),site('GEOPHARM','검사용큐정 10T 가상제약'),site('HMP','검사용큐정(PTP) 200mg',{seller:'가'}),site('THESHOP','검사용큐정',{spec:'200밀리그램',seller:'나'})];
 const recover=(v,ok=()=>true)=>Otc.liveContext(q,v,ok,true);
 const r=recover(rows);
 assert.equal(Core.saleMaker(r.context.manufacturer),'가상제약');
 assert.equal(q.context.manufacturer,undefined);
 assert.deepEqual(Otc.corroborateStrength(r,rows).map(a=>Otc.resolve(r,a).status),Array(5).fill('AVAILABLE'));
 for(const s of [rows.slice(0,2),[rows[0],rows[0],rows[2]],rows.concat(site('BOKSAN','검사용큐정',{manufacturer:'다른회사'})),
  [rows[0],rows[1],site('SEHWA','검사용큐브이정')],[rows[0],rows[1],{...rows[2],mode:'MOCK'}]])
  assert.ok(!recover(s).context.manufacturer);
 assert.ok(!recover(rows.slice(0,3),id=>id!=='GEOPHARM').context.manufacturer);
 assert.ok(!Otc.liveContext(q,rows,()=>true,false).context.manufacturer);
});
test('포장 뒤 성분은 같은 성분이 명시된 상세와 별도 도매의 같은 함량이 있을 때 연결한다',()=>{
 const q=req('시험 연질캡슐(10C)시험성분');
 const make=(id,name,changes={})=>freshResult(q,id,[sale(name,'10C',changes)]);
 const h=make('HMP','시험연질캡슐(시험성분)(PTP) 250mg',{orderable:null,cart_ready:false,explicit_sold_out:true,price:null});
 const g=make('GEOYOUNG','시험연질캡슐250mg(PTP) 10C 가상제약',{orderable:null,cart_ready:false,stock_signal:'ZERO'});
 const shop=make('THESHOP','시험연질캡슐',{spec:'250밀리그램',seller:'예시'});
 const r=Otc.liveContext(q,[h,g,shop],()=>true,true);
 const rows=Otc.corroborateStrength(r,[h,g,shop]).map(row=>Otc.resolve(r,row));
 assert.deepEqual(rows.map(a=>a.status),['SOLD_OUT','PRICE_ONLY','AVAILABLE']);
 assert.equal(rows[1].price,1234);assert.equal(rows[2].cart_item.name,'시험연질캡슐');
 assert.equal(Otc.lookup(q,'BOKSAN').query_text,'시험');assert.equal(Otc.lookup(q,'HMP').query_text,'시험연질캡슐');
 for(const list of [[h],[g,shop],[h,make('SEHWA','시험연질캡슐500mg')],[h,make('SEHWA','시험경질캡슐250mg')],[g,make('HMP','시험연질캡슐(다른성분)250mg')]])
  assert.equal(Otc.liveContext(q,list,()=>true,true),q);
});
test('함량이 확인돼도 품절 판정은 전체 명시 품절만 허용한다',()=>{
 const q=req('가상진10정'),c=sale('가상진정(PTP) 300mg','10T',{orderable:null,cart_ready:false,explicit_sold_out:true,price:null});
 const t=freshResult(q,'THESHOP',[sale('가상진정','10정 (PTP)',{spec:'300밀리그램',seller:'나'})],false);
 for(const complete of [true,false]){
  const h=freshResult(q,'HMP',[c],complete);
  assert.equal(Otc.corroborateStrength(q,[h,t])[0].status,complete?'SOLD_OUT':'MATCH_REVIEW');
 }
});
test('연도 표시는 가격 확인 후보로 두고 다른 제조사·복합 규격은 자동 비교하지 않는다',()=>{
 const row=sale('검사용큐액(2023)','75ml');
 const seen=assess('검사용큐액75ml',[row],'BOKSAN');
 assert.equal(seen.status,'MATCH_REVIEW');assert.equal(seen.preview[0].price,1234);
 assert.match(seen.preview[0].name,/2023/);assert.ok(!seen.price&&!seen.cart_item);
 for(const edit of [{name:'검사용큐액(2023)플러스'},{name:'검사용큐액(2023)(기획)'},{pack:'75ml*10EA'}])
  assert.ok(!assess('검사용큐액75ml',[{...row,...edit}],'BOKSAN').preview?.length);
});
test('성분 메모가 붙은 10캡슐과 30캡슐도 브랜드로 고르고 다른 성분은 자동 연결하지 않는다',()=>{
 const pair=[product('시험 연질캡슐(10C)시험성분'),product('시험 연질캡슐(30C)시험성분')];
 assert.equal(Otc.brandChoices('시험',pair),true);
 assert.equal(Otc.brandChoices('시험',[pair[0],product('시험 연질캡슐(30C)다른성분')]),false);
});
test('큐액은 표기가 다른 도매만 짧게 검색하고 Q 뒤 번호와 묶음은 후보로 남긴다',()=>{
 const q=req('시험소화큐액75ml');
 assert.equal(Otc.lookup(q,'SAMWON').query_text,'시험소화');
 assert.equal(Otc.lookup(q,'SEHWA').query_text,'시험소화');
 assert.equal(Otc.lookup(q,'HMP'),q);
 const row=sale('시험소화Q50','75ml*10EA');
 const r=assess('시험소화큐액75ml',[row],'SAMWON');
 assert.equal(r.status,'MATCH_REVIEW');assert.ok(!r.cart_item&&!r.price&&!r.different_pack);
 assert.equal(r.preview[0].name,row.name);assert.equal(r.preview[0].pack,row.pack);assert.equal(r.preview[0].price,1234);
 for(const changes of [{name:'시험소화Q브이'},{manufacturer:'타사'},{pack:'50ml*10EA'},{pack:'75ml*10EA+1'},{evidence:{fresh_list:true}}])
  assert.ok(!assess('시험소화큐액75ml',[{...row,...changes}],'SAMWON').preview?.length);
});
test('연도만 덧붙인 단병은 같은 검색의 정확한 두 도매와 상세가 있을 때만 가격을 비교한다',()=>{
 const q=req('예시소화큐액75ml');
 const plain=freshResult(q,'BAEKJE',[sale('예시소화큐액75ml','1EA')]);
 const detail=freshResult(q,'GEOPHARM',[sale('예시소화큐액(신) 75ml 가상제약','75ml')]);
 const dated=sale('예시소화큐액(2023)','75ml',{price:1450,cart_ready:false});
 const b=freshResult(q,'BOKSAN',[dated]);
 const run=(row=b,others=[plain,detail],eligible=()=>true,selected=true)=>Otc.resolve(Otc.liveContext(q,[...others,row],eligible,selected),row);
 const ok=run();
 assert.equal(ok.status,'AVAILABLE');assert.equal(ok.price,1450);assert.equal(ok.match_grade,'EXACT');
 assert.equal(ok.cart_item.name,dated.name);assert.equal(ok.cart_item.pack,'75ml');
 for(const others of [[plain],[detail,detail],[plain,{...detail,mode:'MOCK'}],[plain,{...detail,selected_candidate:true}],
  [plain,freshResult(q,'SEHWA',[sale('예시소화큐액','75ml',{manufacturer:'타사'})])],
  [plain,freshResult(q,'SEHWA',[sale('예시소화큐액','75ml*10EA')])],
  [plain,freshResult(q,'SEHWA',[sale('예시소화큐액','75ml',{evidence:{...fresh,detail_confirmed:false}})])]]){
  assert.equal(run(b,others).status,'MATCH_REVIEW');
 }
 assert.ok(!run(b,undefined,id=>id!=='GEOPHARM').price);
 assert.ok(!run(b,undefined,undefined,false).price);
 for(const bad of [{name:'예시소화큐액브이(2023)'},{name:'예시소화큐액(구)(2023)'},{pack:'75ml*10EA'},{manufacturer:'타사'},{pack:'100ml'},{evidence:{fresh_list:true}}]){
  const result=run(freshResult(q,'BOKSAN',[{...dated,...bad}]));
  assert.ok(!result.price&&!result.cart_item);
 }
 assert.ok(!run(freshResult(q,'BOKSAN',[dated,{...dated,name:'예시소화큐액(2024)'}])).price);
 assert.ok(!run(freshResult(q,'BOKSAN',[dated],false)).price);
});
test('단병 검색에서 다른 판매 포장의 원문과 총액을 표시하고 낱병 용량은 추정하지 않는다',()=>{
 const q=req('예시소화큐액75ml');
 const a=freshResult(q,'BAEKJE',[sale('예시소화큐액75ml','1EA')]);
 const b=freshResult(q,'GEOPHARM',[sale('예시소화큐액(신) 75ml 가상제약','75ml')]);
 const run=(id,c,complete=true)=>{
  const row=freshResult(q,id,[c],complete);
  return Otc.resolve(Otc.liveContext(q,[a,b,row],()=>true,true),row);
 };
 for(const [id,item,missing] of [['SAMWON',sale('예시소화Q50','75ml*10EA'),false],['SEHWA',sale('예시소화-큐(뉴)(OTC)','10EA'),true]]){
  const r=run(id,item);
  assert.equal(r.different_pack,true);
  assert.equal(r.alternatives[0].name,item.name);assert.equal(r.alternatives[0].pack,item.pack);
  assert.equal(r.alternatives[0].price,item.price);assert.equal(r.alternatives[0].available,true);
  assert.equal(r.alternatives[0].missing_fill,missing);assert.ok(!r.cart_item&&!r.price);
  assert.ok(!run(id,item,false).different_pack);
  for(const bad of [{name:'예시소화-큐브이(뉴)(OTC)'},{manufacturer:'다른회사'},{pack:'1EA'},{pack:'75ml*10EA+1'},{pack:'50ml*10EA'},{evidence:{fresh_list:true}}]){
   const broken=run(id,{...item,...bad});
   assert.ok(!broken.different_pack&&!broken.price&&!broken.cart_item);
  }
 }
});
test('요청 캡슐 수와 다른 목록은 같은 제형·제조사·함량만 안내하고 판매처 정보는 복원하지 않는다',()=>{
 const q=req('검사 연질캡슐(30C)시험성분');
 const hmp=sale('검사연질캡슐(시험성분)(PTP) 250mg','10C',{source_product_id:'67890',orderable:null,cart_ready:false,price:null,price_unit:'UNKNOWN',evidence:{}});
 const shop=sale('검사연질캡슐','10캡슐 (PTP)',{spec:'250밀리그램',orderable:null,cart_ready:false,price:null,price_unit:'UNKNOWN',evidence:{fresh_list:true}});
 const geo=sale('검사연질캡슐250mg(PTP) 10C 가상제약','10C',{orderable:null,cart_ready:false,stock_signal:'ZERO'});
 const h=freshResult(q,'HMP',[hmp]),g=freshResult(q,'GEOYOUNG',[geo]);
 const t=freshResult(q,'THESHOP',[shop,{...shop,pack:'20캡슐 (PTP)'}],false);
 const resolve=(rows,selected=true)=>rows.map(row=>Otc.resolve(Otc.liveContext(q,rows,()=>true,selected),row));
 const [hInfo,gInfo,tInfo]=resolve([h,g,t]);
 for(const row of [hInfo,gInfo,tInfo]){
  assert.equal(row.different_pack,true);assert.equal(row.status,'MATCH_REVIEW');
  assert.ok(!row.cart_item&&!row.price&&!row.cart_offers.length);
  assert.equal(row.alternatives[0].pack,'10캡슐');
 }
 assert.equal(hInfo.alternatives[0].price,null);assert.equal(gInfo.alternatives[0].price,1234);assert.equal(gInfo.alternatives[0].zero,true);
 assert.deepEqual(tInfo.alternatives.map(a=>[a.pack,a.price]),[['10캡슐',null],['20캡슐',null]]);
 assert.match(tInfo.review_reason,/일부/);
 assert.ok(!resolve([h,g],false)[0].different_pack);
 for(const change of [{name:'검사연질캡슐(다른성분)(PTP) 250mg'},{pack:'30C'},{manufacturer:'타사'},{source_product_id:''},{name:'검사경질캡슐(시험성분) 250mg'}]){
  const row=freshResult(q,'HMP',[{...hmp,...change}]);
  assert.ok(!resolve([row,g,t])[0].different_pack);
 }
 const conflict=freshResult(q,'THESHOP',[{...shop,spec:'500밀리그램'}],false);
 assert.ok(resolve([h,g,conflict]).every(r=>!r.different_pack));
 const mix=freshResult(q,'THESHOP',[shop,{...shop,pack:'30캡슐 (PTP)'}],false);
 assert.ok(!resolve([h,g,mix])[2].different_pack);
 assert.ok(!resolve([h,{...g,mode:'MOCK'},t])[0].different_pack);
});
