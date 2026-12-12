'use strict';
const field=id=>document.getElementById(id);
const names=['백제','복산','지오영','세화','삼원','지오팜','HMP','더샵'];
for(const [i,id] of ProductCore.SUPPLIERS.entries())field('supplier').add(new Option(names[i],id));
async function info(){
 const id=field('supplier').value;
 const [saved,admin]=await Promise.all([DeviceVault.registered(id),DeviceVault.hasAdmin()]);
 if(id!==field('supplier').value)return;
 field('registered').textContent=saved?'이 PC에 저장됨':'등록된 계정 없음';
 field('remove').disabled=!saved;field('confirm-wrap').hidden=admin;
 field('admin-label').textContent=admin?'이 PC의 관리자 암호':'이 PC의 관리자 암호 설정 (8자 이상)';
}
field('supplier').onchange=()=>{field('user').value=field('password').value=field('message').textContent='';info();};
async function change(remove){
 const id=field('supplier').value;
 try{
  if(!field('confirm-wrap').hidden&&field('pin').value!==field('confirm').value)throw Error('관리자 암호 확인이 일치하지 않습니다.');
  if(remove)await DeviceVault.remove(id,field('pin').value);
  else await DeviceVault.save(id,{user:field('user').value.trim(),password:field('password').value},field('pin').value);
  await chrome.storage.local.remove('loginPending/'+id);
  field('user').value=field('password').value=field('pin').value=field('confirm').value='';
  field('message').textContent=remove?'이 도매의 계정을 삭제했습니다.':'이 PC에 저장했습니다.';
  await info();
 }catch(e){field('message').textContent=e.message||'저장 상태를 확인해 주세요.';}
}
field('accounts').onsubmit=e=>{e.preventDefault();change(false);};
field('remove').onclick=()=>change(true);
info();
