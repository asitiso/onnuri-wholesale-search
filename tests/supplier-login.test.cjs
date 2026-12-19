const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const code=require('node:fs').readFileSync('chrome-extension/login.js','utf8');
for(const [id,path,formId,pw,user,button,label] of [
 ['SAMWON','/',null,'P_H_PWD','#P_H_USER_ID','div[onclick="pb_login();"]','로그인'],
 ['GEOPHARM','/login.php','form','user_pwd','#user_id','input[type=submit]','로그인'],
 ['HMP','/login.do','loginForm','memPw','#memId','a[href="javascript:login.login();"]','로그인 하기'],
 ['BAEKJE','/dist/login',null,'','input[placeholder*="아이디"]','button','로그인']
]){
 test(id+' official control and verification challenge',()=>{
  let clicks=0,enters=0,otp=false;
  class Input{
   getClientRects(){return [1]}
   dispatchEvent(event){
    if(event.type==='keypress'){
     assert.equal(this,pass);
     assert.equal(event.keyCode,13);
     assert.equal(event.bubbles,true);
     enters++;
    }
   }
   set value(v){this.v=v}
   get value(){return this.v}
  }
  const name=new Input(),pass=new Input();
  const submit=Object.assign(new Input(),{innerText:label,getAttribute:()=>null,click(){clicks++}});
  const document={readyState:"complete",querySelectorAll(s){
   if(s==='input[type=password]')return [pass];
   if(s.includes('one-time-code'))return otp?[new Input()]:[];
   return s===user?[name]:s===button?[submit]:[];
  }};
  pass.id=pw;
  if(formId)pass.form={id:formId,...document};
  const top={},location={pathname:path};
  const ctx=vm.createContext({top,self:top,location,document,HTMLInputElement:Input,Event:class{},KeyboardEvent:class{constructor(type,data){this.type=type;Object.assign(this,data)}}});
  vm.runInContext(code,ctx);
  const origin=location.origin=vm.runInContext('loginOrigins.'+id,ctx);
  assert.equal(ctx.officialLogin(origin,null),'ready');
  assert.equal(clicks,0);
  const account={user:'testId',password:'synthetic'};
  otp=true;
  assert.equal(ctx.officialLogin(origin,account),'manual');
  assert.equal(pass.value,undefined);
  otp=false;
  assert.equal(ctx.officialLogin(origin,account),'submitted');
  assert.equal(name.value,id==='GEOPHARM'?'TESTID':'testId');
  assert.equal(pass.value,'synthetic');
  assert.equal(clicks,id==='HMP'?0:1);
  assert.equal(enters,id==='HMP'?1:0);
 });
}
test('delayed login, navigation, then cooldown',async()=>{
 const storage={key:1,'loginPending/HMP':true};
 let probes=0,submitted=0,checks=0;
 const chrome={storage:{local:{get:async()=>storage,set:async obj=>Object.assign(storage,obj)}},
  tabs:{get:async()=>({url:'https://www.hmpmall.co.kr/login.do'})},
  scripting:{executeScript:async({target,args})=>{
   if(!args){if(!checks++)throw Error('navigation');return [{result:true}]}
   if(!args[1])return [{result:++probes===2?'ready':'manual',documentId:'page'}];
   assert.equal(target.documentIds[0],'page');
   submitted++;
   return [{result:'submitted'}];
  }}};
 const ctx=vm.createContext({chrome,URL,running:new Map(),suppliers:{HMP:{key:'key'}},
  DeviceVault:{registered:async()=>true,read:async()=>({})},setTimeout:fn=>fn()});
 vm.runInContext(code,ctx);
 assert.equal(await ctx.tryDeviceLogin('HMP'),true);
 assert.equal(await ctx.tryDeviceLogin('HMP'),false);
 assert.equal(submitted,1);
});
