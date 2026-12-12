'use strict';
if(!globalThis.__onnuriStaffLinks){
globalThis.__onnuriStaffLinks=true;
document.addEventListener('central-search-start',()=>{
  if(location.pathname==='/' && chrome.runtime.id)chrome.runtime.sendMessage({kind:'search-start'},()=>{void chrome.runtime.lastError;});
});
document.addEventListener('click',event=>{
  const link=event.target.closest?.('a[data-supplier-search]');
  if(!event.isTrusted||event.button!==0||event.ctrlKey||event.shiftKey||event.altKey||event.metaKey||!link||location.pathname!=='/')return;
  const id=link.dataset.supplierSearch,query=link.dataset.query;
  if(!['BAEKJE','BOKSAN','GEOYOUNG','SEHWA','SAMWON','GEOPHARM','HMP','THESHOP'].includes(id)||!query||!chrome.runtime.id)return;
  event.preventDefault();
  const message={kind:'open-supplier-search',id,query,byCode:link.dataset.byCode==='true',sourceId:link.dataset.sourceId||'',offer:link.dataset.offer||''};
  chrome.runtime.sendMessage(message,reply=>{
    const feedback=document.getElementById('site-feedback');
    if(!feedback||!link.isConnected)return;
    const problem=chrome.runtime.lastError;
    feedback.hidden=false;
    if(!problem && reply?.status==='OK')feedback.textContent='도매몰 탭에서 검색했습니다. 포장과 공급처를 확인하세요.';
    else if(reply?.status==='FOCUSED')feedback.textContent='사용 중인 도매몰 탭으로 이동했습니다.';
    else if(reply?.status==='NO_RESULT')feedback.textContent='도매몰에 검색 결과가 없습니다.';
    else if(reply?.status==='LOGIN_REQUIRED')feedback.textContent='도매몰 탭에서 로그인 후 다시 검색하세요.';
    else {feedback.replaceChildren(document.createTextNode('도매몰에서 검색어를 확인하세요. '));const field=document.createElement('input');field.readOnly=true;field.value=query;field.setAttribute('aria-label','도매 검색어');feedback.append(field);}
  });
});
}
