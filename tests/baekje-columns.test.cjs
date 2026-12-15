'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const core=require('../chrome-extension/product-core.js');
const worker=fs.readFileSync('chrome-extension/worker.js','utf8');
const search=worker.slice(worker.indexOf('async function searchPage'),worker.indexOf('async function getTab'));
const cart=fs.readFileSync('chrome-extension/cart-page.js','utf8');
const first=['보험코드arrow_upward','품목arrow_upward','규격','제약회사arrow_upward','단가','재고','수량','담기','반품','이력arrow_upward','관심arrow_upward'];
const last=['보험코드','품목','규격','수량','담기','재고','제약회사','단가','반품','이력','관심'];
const target={name:'예시캡슐',manufacturer:'시험제약',pack:'10C',price:1240};
function fixture(labels,{empty=false,stock='150',mutate=false,placeholder='품목명/보험코드 입력'}={}){
 let now=0,rows=[],added=0,clicks=0,onLoading;
 class Input{get value(){return this.v||'';}set value(v){this.v=v;}focus(){}dispatchEvent(){if(mutate)cells[labels.indexOf('단가')].innerText='2,250';}getClientRects(){return [1];}}
 const field=new Input(),quantity=new Input();
 const head={children:labels.map(innerText=>({innerText,tagName:'TH'})),innerText:labels.join(' ')};
 const add={innerText:'담기',disabled:false,isConnected:true,getClientRects:()=>[1],click(){clicks++;added=Number(quantity.value);}};
 const cells=labels.map(label=>{
  const key=label.split('arrow_')[0],innerText=({품목:target.name,규격:target.pack,제약회사:target.manufacturer,단가:'1,240',재고:stock,수량:'',담기:'담기'})[key]||'';
  return {tagName:'TD',innerText,querySelectorAll:()=>key==='담기'?[add]:[],querySelector:()=>key==='수량'?quantity:null};
 });
 const item={children:cells,cells,isConnected:true};
 const table={isConnected:true,innerText:head.innerText,parentElement:{get innerText(){return '총 '+rows.length+' 건';}},
  getClientRects:()=>[1],querySelector:sel=>sel==='th'?head.children[0]:head,
  querySelectorAll:sel=>sel==='tbody tr'?rows:[head,...rows]};
 const basket={getClientRects:()=>[1],closest:()=>null,querySelectorAll:sel=>{
  if(sel==='th')return ['','품목 및 규격','제약회사','단가','수량','','삭제'].map(innerText=>({innerText}));
  if(!added)return [{innerText:'검색된 결과가 없습니다.',cells:[]}];
  return [{cells:['',target.name+target.pack,target.manufacturer,'1,240',String(added),'',''].map(innerText=>({innerText,querySelector:()=>null}))}];
 }};
 const button={innerText:'검색',classList:{contains:()=>false},querySelector:()=>null,click(){
  this.disabled=true;onLoading();rows=empty?[]:[item];table.innerText=head.innerText+(empty?' 검색된 결과가 없습니다.':' 예시캡슐 1,240');
 }};
 const document={querySelector:sel=>sel==='.tbl_cart table'?basket:sel.includes('input[placeholder="'+placeholder+'"]')?field:null,
  querySelectorAll:sel=>sel==='button'?[button]:sel==='table'?[table]:[]};
 const ctx=vm.createContext({document,ProductCore:core,HTMLInputElement:Input,location:{origin:'https://ibjp.co.kr',pathname:'/dist/comOrd'},
  __centralSearchJob:{id:'case'},Date:{now:()=>now},MutationObserver:class{
   constructor(fn){this.fn=fn;}observe(element){if(element===button)onLoading=this.fn;}disconnect(){if(onLoading===this.fn)onLoading=null;}
  },Event:class{},
  setTimeout(fn,ms){now+=ms;button.disabled=false;queueMicrotask(fn);}});
 vm.runInContext(search+'\n'+cart,ctx);
 return {run:()=>ctx.searchPage('예시',8000,false,'case',true),clicks:()=>clicks,
  add:async()=>{rows=[item];return ctx.addBaekjeCart(target,2,'case-test-001');}};
}
test('백제 단가 열이 앞뒤로 바뀌어도 같은 상품·제약회사·가격과 명시 품절을 읽는다',async()=>{
 for(const headers of [first,last]){
  const placeholder=headers===first?'품목명 / 성분명 / 보험코드 입력':'품목명/보험코드 입력';
  const r=await fixture(headers,{placeholder}).run();
  assert.equal(r.status,'OK');assert.equal(r.rows[0].price,'1,240');assert.equal(r.rows[0].manufacturer,'시험제약');
  assert.equal(r.rows[0].name,'예시캡슐');assert.equal(r.rows[0].pack,'10C');assert.equal(r.rows[0].cart_ready,true);
  const sold=await fixture(headers,{stock:'품절'}).run();
  assert.equal(sold.rows[0].explicit_sold_out,true);assert.equal(sold.rows[0].cart_ready,false);
  const blank=await fixture(headers,{empty:true,placeholder}).run();
  assert.equal(blank.status,'NO_RESULT');assert.equal(blank.source_complete,true);assert.equal(blank.rows.length,0);
 }
});
test('백제 단가가 중복되거나 열 제목이 다르면 빈 결과도 확정하지 않는다',async()=>{
 const invalid=[...last];invalid[4]='단가';
 for(const shape of [invalid,first.slice(0,8),last.map(v=>v==='제약회사'?'다른항목':v)]){
  for(const empty of [true,false]){
   const r=await fixture(shape,{empty}).run();
   assert.equal(r.status,shape.length<11&&!empty?'TIMEOUT':'FETCH_FAILED');assert.equal(r.rows.length,0);
  }
  const unsafe=fixture(shape);assert.equal((await unsafe.add()).status,'NOT_SUBMITTED');assert.equal(unsafe.clicks(),0);
 }
});
test('백제 두 상품표에서 수량 필드를 구별하고 입력 중 단가가 바뀌면 담기 전 중단한다',async()=>{
 for(const headers of [first,last]){
  const f=fixture(headers);const receipt=await f.add();
  assert.equal(receipt.status,'ADDED');assert.equal(receipt.after,2);assert.equal(f.clicks(),1);
  for(const options of [{mutate:true},{stock:'품절'}]){
   const invalid=fixture(headers,options);
   assert.equal((await invalid.add()).status,'NOT_SUBMITTED');assert.equal(invalid.clicks(),0);
  }
 }
});
