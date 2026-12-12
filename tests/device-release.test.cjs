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
