const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const worker=fs.readFileSync('chrome-extension/worker.js','utf8');
const code=worker.slice(worker.indexOf('const openingTabs'),worker.indexOf('async function quarantineTab'));
function fixture(tabs){
 const store={key:123};
 let created=0;
 const chrome={tabs:{query:async()=>tabs,create:async()=>({id:++created})},
 storage:{local:{get:async()=>store,set:async data=>Object.assign(store,data)}}};
 const ctx=vm.createContext({chrome,URL,suppliers:{HMP:{origin:'https://www.hmpmall.co.kr',url:'https://www.hmpmall.co.kr/home.do',key:'key'}}});
 vm.runInContext(code,ctx);
 return {get:()=>ctx.getSupplierTab('HMP'),count:()=>created,store};
}
test('reuse a signed-in tab after Chrome changed its ID',async()=>{
 const f=fixture([{id:7,url:'https://www.hmpmall.co.kr/home.do'}]);
 assert.equal((await f.get()).id,7);
 assert.equal(f.store.key,7);
 assert.equal(f.count(),0);
});
test('concurrent requests open only one missing tab',async()=>{
 const f=fixture([]);
 await Promise.all([f.get(),f.get()]);
 assert.equal(f.count(),1);
});
test('leave an open cart alone',async()=>{
 const f=fixture([{id:123,url:'https://www.hmpmall.co.kr/order/shoppingCart.do'}]);
 await assert.rejects(f.get(),/SUPPLIER_BUSY/);
 assert.equal(f.count(),0);
});
