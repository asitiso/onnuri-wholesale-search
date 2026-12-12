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
