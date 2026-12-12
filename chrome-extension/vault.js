'use strict';
// IndexedDB stores non-extractable keys in this extension's local Chrome profile.
const DeviceVault=(()=>{
 let opening;
 function db(){
  if(!opening)opening=new Promise((resolve,reject)=>{
   const req=indexedDB.open('onnuri-device',1);
   req.onupgradeneeded=()=>req.result.createObjectStore('vault');
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>{opening=null;reject(req.error);};
  });
  return opening;
 }
 async function store(key,method,value){
  const database=await db();
  return new Promise((resolve,reject)=>{
   const tx=database.transaction('vault',method==='get'?'readonly':'readwrite'),table=tx.objectStore('vault');
   const req=method==='get'?table.get(key):method==='delete'?table.delete(key):table[method](value,key);
   tx.oncomplete=()=>resolve(req.result);
   tx.onabort=()=>reject(tx.error||Error('storage'));
  });
 }
 async function deviceKey(){
  const old=await store('device-key','get');if(old)return old;
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  try{await store('device-key','add',key);return key;}catch{const other=await store('device-key','get');if(other)return other;throw Error('device key');}
 }
 async function wrap(pin,salt){
  const input=await crypto.subtle.importKey('raw',new TextEncoder().encode(pin),'PBKDF2',false,['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},input,256));
 }
 async function admin(pin){
  if(typeof pin!=='string'||pin.length<8||pin.length>200)throw Error('관리자 암호를 8자 이상 입력하세요.');
  const record=await store('admin','get');
  if(!record){
   const salt=crypto.getRandomValues(new Uint8Array(16)),hash=await wrap(pin,salt);
   try{await store('admin','add',{salt,hash});return;}catch{return admin(pin);}
  }
  const test=await wrap(pin,record.salt);
  if(!test.every((b,i)=>b===record.hash[i]))throw Error('이 PC의 관리자 암호를 확인하세요.');
 }
 const alg=(id,iv)=>({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(id)});
 async function save(id,value,pin){
  if(!ProductCore.SUPPLIERS.includes(id)||!value.user||!value.password||value.user.length>240||value.password.length>1000)throw Error('아이디와 비밀번호를 확인하세요.');
  await admin(pin);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const sealed=await crypto.subtle.encrypt(alg(id,iv),await deviceKey(),new TextEncoder().encode(JSON.stringify({user:value.user,password:value.password})));
  await store('account/'+id,'put',{iv,sealed});
 }
 async function read(id){
  if(!ProductCore.SUPPLIERS.includes(id))return null;
  const item=await store('account/'+id,'get');if(!item)return null;
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt(alg(id,item.iv),await deviceKey(),item.sealed)));
 }
 async function remove(id,pin){if(!ProductCore.SUPPLIERS.includes(id))throw Error('도매 선택');await admin(pin);await store('account/'+id,'delete');}
 async function registered(id){return Boolean(await store('account/'+id,'get'));}
 return {save,remove,read,registered,hasAdmin:async()=>Boolean(await store('admin','get'))};
})();
