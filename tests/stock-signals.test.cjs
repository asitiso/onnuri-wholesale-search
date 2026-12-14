'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const Core=require('../chrome-extension/product-core.js');
const Otc=require('../public/otc.js'),Engine=require('../public/engine.js');
const source=fs.readFileSync(require.resolve('../chrome-extension/samwon-page.js'),'utf8');
async function lookup(stock,disabled=false){
 let now=0,pressed=false;
 class Input{set value(v){this.text=v;} get value(){return this.text||'';}dispatchEvent(){}}
 const old={},fresh={children:['','가상제약','시험정','10T','','1,234',stock,'','','','추가',''].map(innerText=>({innerText,querySelector:()=>({disabled})}))};
 const list={closest:()=>({innerText:'총 1개의 상품이 검색',querySelector:()=>({innerText:'보험코드 제조사 제품명 규격 단가 재고'})}),
  querySelectorAll:()=>[pressed?fresh:old]};
 const controls={'#P_SRH_KEY':new Input(),'#f_srh_pharm button.search-btn':{click(){pressed=true;}},
  '#PD_PRODUCT_LIST':list,'img[alt="Loading indicator"]':{getClientRects:()=>[]}};
 const search=vm.runInNewContext(source+'\nsearchSamwonPage',{
  __centralSearchJob:{id:'qa'},HTMLInputElement:Input,Event:class{},location:{origin:'https://www.pharmbox.co.kr',pathname:'/'},
  document:{querySelector:k=>controls[k]},Date:{now:()=>now},setTimeout:(fn,ms)=>{now+=ms;queueMicrotask(fn);}
 });
 const raw=await search('시험',10000,{},1,'qa');
 assert.equal(raw.status,'OK');assert.equal(raw.source_complete,true);
 const q=Otc.request(Otc.prepare(Engine.product({name:'시험정10정',manufacturer:'가상제약'},'SALE','시험정10정')),{client_id:'qa',attempt:'test'});
 const result=Core.selectResult(q,'SAMWON',raw);
 return {row:raw.rows[0],offer:Otc.resolve(q,{...result,wholesale_id:'SAMWON',mode:'LIVE'})};
}
test('삼원은 전용 재고 칸의 명시적인 품절·재고없음 문구만 품절로 처리한다',async()=>{
 for(const stock of ['품절','재고없음','재고 없음']){
  const {row,offer}=await lookup(stock);
  assert.equal(row.explicit_sold_out,true);assert.equal(row.stock_signal,undefined);
  assert.equal(offer.status,'SOLD_OUT');assert.ok(!offer.cart_item);
 }
 for(const stock of ['0','','-','재고없음 해제','주문 확인']){
  const {row,offer}=await lookup(stock);
  assert.equal(row.explicit_sold_out,false);assert.equal(row.stock_signal,stock==='0'?'ZERO':undefined);
  assert.equal(offer.status,'PRICE_ONLY');assert.equal(offer.price,1234);assert.ok(!offer.cart_item);
  assert.equal(offer.candidates[0].stock_signal,row.stock_signal);
 }
 const {row,offer}=await lookup('87');
 assert.equal(offer.status,'AVAILABLE');assert.ok(row.cart_ready);assert.ok(!JSON.stringify(row).includes('87'));
 assert.equal((await lookup('87',true)).offer.status,'PRICE_ONLY');
});
test('확인하지 않은 행과 주문 가능·품절 행에 재고 없음 표식을 함께 붙이지 않는다',()=>{
 const raw={name:'검증정',pack:'10T',stock_signal:'ZERO',evidence:{fresh_list:true,source_consistent:true}};
 for(const delta of [{evidence:{}},{evidence:{fresh_list:true,source_consistent:false}},{orderable:true},{explicit_sold_out:true},{stock_signal:'22'}]){
  assert.equal(Core.candidate('SAMWON',{...raw,...delta}).stock_signal,undefined);
 }
});
