const connectButton=document.createElement('button');connectButton.textContent='8개 도매 Chrome 연결 시작';connectButton.id='extension-pair';document.querySelector('main').append(connectButton);connectButton.onclick=()=>{const token=document.getElementById('token')?.value;if(!/^[a-f0-9]{64}$/.test(token||''))return;chrome.runtime.sendMessage({kind:'pair',token},reply=>{document.getElementById('status').textContent=reply?.paired?'확장프로그램 연결 요청 완료':'확장프로그램 연결 실패';});};


