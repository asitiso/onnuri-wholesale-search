'use strict';
const origins=chrome.runtime.getManifest().host_permissions.filter(pattern=>
 pattern.startsWith('https://')&&new URL(pattern).hostname!=='onnuri-wholesale-search.vercel.app');
const allow=document.getElementById('allow'),feedback=document.getElementById('feedback');
allow.addEventListener('click',async()=>{
 try{
  const granted=await chrome.permissions.request({origins});
  if(granted){window.close();return;}
  feedback.textContent='접근이 보류되었습니다. 허용된 도매는 검색 화면에서 조회할 수 있습니다.';
 }catch{
  feedback.textContent='Chrome에서 접근 권한을 변경할 수 없습니다. 이 확장의 세부정보에서 사이트 액세스 또는 이 PC의 관리 설정을 확인해 주세요.';
 }
});
