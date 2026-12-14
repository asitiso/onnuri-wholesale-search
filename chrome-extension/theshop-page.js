async function readTheShopResults(query, request, deadline) {
  const guard=globalThis.__centralSearchJob;
  let phase='OPTIONS';
  const progress=stage=>{
    phase=stage;
    if(guard?.id&&typeof chrome!=='undefined')chrome.runtime.sendMessage({kind:'supplier-search-stage',supplier:'THESHOP',job:guard.id,stage}).catch(()=>{});
  };
  const fail=status=>({status,rows:[],source_complete:false,search_stage:phase});
  const vis=e=>!!e?.getClientRects().length;
  const text=e=>(e?.innerText || '').replace(/\s+/g,' ').trim();
  const part=(root,key)=>root?.querySelector('[class*="'+key+'__"]');
  const all=(root,key)=>[...(root?.querySelectorAll('[class*="'+key+'__"]')||[])].filter(vis);
  const byCode=request.kind==='DISPENSE' && /^\d{9}$/.test(query);
  const check=()=>{if(guard?.cancelled || globalThis.__centralSearchJob!==guard)throw Error('CANCELLED');if(Date.now()>=deadline)throw Error('TIMEOUT');};
  const pause=()=>new Promise(resolve=>{
    let observer;
    const finish=()=>{clearTimeout(timer);observer?.disconnect();resolve();};
    const timer=setTimeout(finish,180);
    if(typeof MutationObserver==='function'&&document.documentElement){
      observer=new MutationObserver(finish);
      observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','disabled','aria-disabled']});
    }
  });
  if(location.origin==='https://www.shop.co.kr' && location.pathname==='/front/intro/login')return fail('LOGIN_REQUIRED');
  const url=new URL(location.href);
  if(url.origin!=='https://the.shop.co.kr' || url.pathname!=='/contents/search' || url.searchParams.get('searchKey')!=='all' || url.searchParams.get('searchVal')!==query)return fail('FETCH_FAILED');
  try {
    let options=[];
    while(!options.length){
      check();
      const heading=[...document.querySelectorAll('h1')].find(e=>vis(e)&&(text(e)===query||text(e).includes(query)&&text(e).includes('검색')));
      if(heading){
        const searchRoot=part(document,'item_result_box');
        options=all(searchRoot?.parentElement,'item_result_opt');
        if(!options.length && [...document.querySelectorAll('p')].some(e=>vis(e)&&/^검색\s*(?:결과|된\s*상품)(?:가|이)?\s*없(?:습니다|어요)[.!]?$/.test(text(e))))return {status:'NO_RESULT',rows:[],source_complete:true,total_count:0};
      }
      if(!options.length)await pause();
    }
    // A visible option includes strength and selling pack. Read canonical fields from the detail.
    const wanted=request.package_filter || (request.kind==='SALE'?request.context?.pack:null);
    const optionTitle=option=>text(part(option.closest('[class*="item_inner__"]'),'item_title')?.querySelector('strong'));
    const optionParts=option=>{
      const shown=text(part(option,'item_name'));
      const tail=shown.match(/(?:^|\s)(\d+(?:\.\d+)?\s*(?:정|캡슐|포|병|매|개|관|T|C|EA|ml|밀리리터|g|그램|시럽(?=\s*\(포\))|(?:겔|젤|연고|크림|로션|액|시럽)(?=\s*\((?:튜브|병|관)\))))\s*(?:\([^()]*\))?$/i);
      return tail?{pack:shown.slice(tail.index).trim(),spec:shown.slice(0,tail.index).trim()}:null;
    };
    const narrow=wanted?options.filter(o=>{
      if(request.kind==='SALE'){
        const parts=optionParts(o);
        return parts&&ProductCore.salePackMatches(wanted,{...parts,name:optionTitle(o)});
      }
      const value=text(part(o,'item_name'));
      const match=value.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*(정|캡슐|포|병|매|개|관)\s*(?:\([^()]*\))?$/);
      return match && ProductCore.packEqual(wanted, ProductCore.parsePack(match[1]+match[2]));
    }):null;
    const active=()=>options.find(o=>[...o.parentElement.classList].some(k=>k.startsWith('item_active__')));
    const previous=active();
    const normalized=s=>s.normalize('NFKC').replace(/밀리그[램람]/g,'mg').replace(/밀리리터/g,'ml').replace(/\s+/g,'').toLowerCase();
    const named=narrow?.filter(option=>{
      const title=text(part(option.closest('[class*="item_inner__"]'),'item_title')?.querySelector('strong'));
      return title && normalized(request.context?.name||query).startsWith(normalized(title));
    });
    const choiceKey=option=>normalized(optionTitle(option))+'|'+normalized(text(part(option,'item_name')));
    const listedSold=option=>/(?:^|\s)품절(?:\s|$)/.test(text(option));
    // A supplier can repeat the very same option for a discontinued listing.
    // Select a sole live option only within one title, spec, pack and maker.
    // The listing price is never used. The changed detail below is authoritative.
    const duplicateChoice=()=>{
      if(request.kind!=='SALE'||!named||named.length<2||new Set(named.map(choiceKey)).size!==1)return null;
      const maker=ProductCore.saleMaker(request.context?.manufacturer);
      if(!maker||named.some(o=>ProductCore.saleMaker(text(part(o.closest('[class*="item_inner__"]'),'item_sub_name')))!==maker))return null;
      const live=named.filter(o=>!listedSold(o));
      return live.length===1?live[0]:null;
    };
    const first=narrow?.length===1?narrow[0]:named?.length===1?named[0]:duplicateChoice()||previous||(!wanted&&options.length===1?options[0]:null);
    if(request.kind==='SALE'&&narrow&&!narrow.length&&options.every(o=>optionParts(o)&&optionTitle(o))){
      const rows=options.slice(0,100).map(o=>({...optionParts(o),name:optionTitle(o),
        manufacturer:text(part(o.closest('[class*="item_inner__"]'),'item_sub_name')),evidence:{fresh_list:true}}));
      return {status:'OK',rows,source_complete:false,has_more:true};
    }
    if(!first || (wanted && !narrow.includes(first)))return fail('FETCH_FAILED');
    const targets=[first],keys=new Set([choiceKey(first)]);
    if(byCode&&!wanted){
      for(const option of options){
        const key=choiceKey(option);
        if(keys.has(key)||normalized(optionTitle(option))!==normalized(optionTitle(first)))continue;
        keys.add(key);targets.push(option);
        if(targets.length===8)break;
      }
    }
    const collected=[];
    for(const target of targets){
      if(collected.length&&Date.now()+1200>=deadline)break;
      const getOffers=()=>all(document,'search-product-item_pro_opt');
      const offerSignature=()=>getOffers().map(o=>[text(part(o,'search-product-item_tit')),text(part(o,'search-product-item_price_box')),text(part(o,'search-product-item_inventory'))].join('|')).join('\n');
      const oldOffer=getOffers()[0],oldSignature=offerSignature();
      const alreadyActive=active()===target;
      let changedOffers=!oldOffer||alreadyActive;
      // Verify the opened option at detail time; a change can replace suppliers asynchronously.
      if(!alreadyActive)target.click();
      const group=target.closest('[class*="item_inner__"]');
      const targetName=text(part(group,'item_title')?.querySelector('strong'));
      const listMaker=text(part(group,'item_sub_name'));
      const targetOption=text(part(target,'item_name')),listCodes=(group?.innerText||'').split(/\s+/).filter(token=>/^\d{9}$/.test(token));
      if(!targetName||!targetOption)return fail('FETCH_FAILED');
      progress('OFFER');
      const until=collected.length?Math.min(deadline-250,Date.now()+3000):deadline;
      while(Date.now()<until){
        check();
        const view=part(document,'search-product_txt_box');
        const data=new Map([...(view?.querySelectorAll('dt')||[])].map(dt=>[text(dt),text(dt.nextElementSibling)]));
        const titles=all(document,'search-product_tit_box').map(e=>e.querySelector('h2')).filter(vis);
        const name=titles.length===1?text(titles[0]):'',pack=data.get('단위'),manufacturer=data.get('제조사'),code=data.get('보험코드');
        const identity=normalized;
        const offers=getOffers(), rows=[];
        const packAtEnd=pack && (identity(targetOption).endsWith(identity(pack))||
          identity(targetOption).replace(/\([^()]*\)$/,'').endsWith(identity(pack)));
        const spec=data.get('규격');
        const namedDetail=name&&identity(targetName)===identity(name);
        // Non-covered OTC products can have the contract manufacturer's name appended only in the detail.
        const contractor=name.match(/\(([^()]*(?:바이오|제약|약품|생명과학))\)$/)?.[0];
        // Match a separately labelled export alias only after checking the
        // full list name, maker, strength and selling pack against this detail.
        const alias=name.match(/\(\s*수출명\s*[:：]\s*[가-힣A-Za-z][가-힣A-Za-z0-9 .-]{1,48}\)$/)?.[0];
        const annotation=alias||contractor;
        const contractName=request.kind==='SALE'&&annotation&&identity(name.slice(0,-annotation.length))===identity(targetName)&&
          ProductCore.saleMaker(listMaker)===ProductCore.saleMaker(manufacturer)&&!!listMaker&&!!spec&&
          identity(targetOption)===identity(spec+pack);
        const separateDose=byCode&&code===query&&listCodes.length===1&&listCodes[0]===query&&name&&spec&&pack&&
          identity(targetName)===identity(name+spec)&&identity(targetOption)===identity(spec+pack);
        if(offers[0]!==oldOffer||offerSignature()!==oldSignature)changedOffers=true;
        const sameSaleSpec=request.kind!=='SALE'||!optionParts(target)?.spec||!!spec&&identity(targetOption)===identity(spec+pack);
        if(active()===target && (namedDetail||separateDose||contractName) && sameSaleSpec && packAtEnd && manufacturer && (!byCode||code===query) &&
            offers.length && changedOffers){
          for(const offer of offers){
            const seller=text(part(offer,'search-product-item_tit'));
            const val=text(part(part(offer,'search-product-item_price_box'),'search-product-item_won'));
            const price=/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(val)&&Number(val.replaceAll(',',''))>0?Number(val.replaceAll(',','')):null;
            const stock=part(offer,'search-product-item_inventory'),stockText=text(stock);
            const sold=/^(?:일시\s*)?품절$/.test(stockText);
            const control=offer.querySelector('[aria-label="담기"]')?.closest('button'),qty=offer.querySelector('input[type=text]');
            const enabled=n=>vis(n)&&!n.disabled&&n.getAttribute('aria-disabled')!=='true';
            const canAdd=ProductCore.shopStock(stockText)>0&&enabled(control)&&enabled(qty)&&!qty.readOnly;
            if(!seller)continue;
            // The vendor name belongs to this offer; the cart control is inspected only.
            const terms=text(offer),numberOf=pattern=>Number(terms.match(pattern)?.[1]?.replaceAll(',',''))||1;
            rows.push({name:contractName?name:targetName,...(contractName?{list_name:targetName}:{}),spec,pack,manufacturer,seller,price,price_unit:'PACK',min_order:numberOf(/최소\s*([\d,]+)\s*개/),order_step:numberOf(/주문단위\s*([\d,]+)\s*개/),insurance_code:/^\d{9}$/.test(code||'')?code:'',
              orderable:canAdd?true:null,cart_ready:canAdd,explicit_sold_out:sold,
              evidence:{fresh_list:true,source_consistent:true,detail_confirmed:true}});
          }
          if(rows.length){collected.push(...rows);break;}
        }
        await pause();
      }
    }
    const allSold=request.kind==='SALE'&&narrow?.length>0&&collected.length>0&&collected.every(row=>row.explicit_sold_out)&&
      narrow.every(option=>choiceKey(option)===choiceKey(first)&&listedSold(option));
    return collected.length?{status:'OK',rows:collected,source_complete:false,has_more:true,
      ...(allSold?{availability_basis:'ALL_LISTED_OPTIONS_SOLD'}:{})}:fail('TIMEOUT');
  }catch(error){return fail(['TIMEOUT','CANCELLED'].includes(error.message)?error.message:'FETCH_FAILED');}
}
if(typeof module!=='undefined')module.exports={readTheShopResults};
