// Retail matching runs on the workstation. All offers come from this search.
// Search terms may be shorter than the item name. Identity checks never use those terms.
(function(root,build){
 if(typeof module!=='undefined'&&module.exports)module.exports=build(require('./engine.js'),require('../chrome-extension/product-core.js'));
 else root.Otc=build(root.Engine,root.ProductCore);
})(globalThis,function(Engine,Core){
 'use strict';
 const text=Engine.saleText;
 const key=s=>text(s).replace(/\s+/g,'');
 const tokens=/(\d+(?:\.\d+)?)\s*(ml|g|캡슐|정|병|개(?!월)|매|포(?!장)|관|통|앰플)(?![a-z])/gi;
 const dose=/\d+(?:\.\d+)?(?:mcg|mg|%)(?:\/(?:\d+(?:\.\d+)?)?(?:ml|g))?/gi;
 const measured=u=>u==='ml'||u==='g';
 const amount=m=>({quantity:Number(m[1]),unit:m[2]});
 const unitKey=p=>p.quantity+p.unit;
 const same=(a,b)=>a&&b&&a.quantity===b.quantity&&a.unit===b.unit;
 const hasBundle=s=>/[\d)]\s*(?:정|캡슐|매|포|병|통|관|개|ml|g)?\s*\(?\s*[×*x+]\s*\d|세트|묶음|증정|증량|[0-9]팩/.test(s);
 const singleFill=/^(\d+(?:\.\d+)?)(ml|g)$/;
 function parseLabel(label){
  const raw=text(label).replace(/(\d(?:ml|g))x(?=\d)/g,'$1×'),s=raw.replace(dose,'#');
  const fields=[...s.matchAll(tokens)],values=fields.map(amount);
  const ambiguous=/_\(|\d\s*\+|\d\s*[-~]\s*\d|(?:\d|mg|ml|g)\s*\/\s*\d+(?:\.\d+)?(?:정|캡슐|매|포|병|통|관|개|ml|g)|세트|묶음|증정|증량/.test(raw);
  if(/\d\s*p(?![a-z])/i.test(label)&&!/(?:시럽|산|액|과립|포|엑스|ml|밀리리터)/i.test(label))return {blocked:true};
  if(ambiguous||values.some(p=>p.quantity<=0||p.quantity>1000000||(!measured(p.unit)&&!Number.isInteger(p.quantity))))return {blocked:true};
  if(fields.length===2&&measured(values[0].unit)&&!measured(values[1].unit)){
   const gap=s.slice(fields[0].index+fields[0][0].length,fields[1].index);
   if(/^\s*[×*x(]?\s*$/.test(gap)&&!hasBundle(s.slice(fields[1].index))&&!/\d\s*[×*x]\s*$/.test(s.slice(0,fields[0].index)))
    return {pack:{...values[1],content:unitKey(values[0])}};
  }
  if(hasBundle(s)||fields.length>1)return {blocked:true};
  if(fields.length===1){
   const p=values[0];
   if(p.unit==='g'&&/(?:캡슐|정|츄정|좌약|좌제|주사액|주사제)\s*$/.test(s.slice(0,fields[0].index)))return {blocked:true};
   return {pack:p};
  }
  return {};
 }
 function prepare(p){
  if(p.type!=='SALE')return p;
  const parsed=parseLabel(p.name),pack=parsed.blocked?null:parsed.pack||p.pack||null;
  const strength=(text(p.name).match(dose)||[]).join('|')||(!parsed.pack?p.strength:'');
  return {...p,pack,strength,review:!pack,saleIndex:Engine.normalize(text(p.name))};
 }
 function termFor(name){
  // Remove packaging and annotations from the search term only. Do not
  // concatenate a trailing ingredient note onto the product's brand.
  const s=text(name).replace(/^\s*\((?:신포장|신|뉴|otc)\)\s*/,'');
  const base=s.split(/[(\[_{]/)[0].replace(dose,'').replace(tokens,'').replace(/[\s*×]+/g,'').replace(/[/-]$/,'');
  return base.length>=2&&/[가-힣a-z]/.test(base)?base:name;
 }
 function request(p,meta){
  const r=Core.fromProduct(p,meta);
  if(r.kind==='SALE')r.query_text=termFor(p.name);
  return r;
 }
 // A typed pack may be absent from the period's PMIT export. Use it to
 // find matching candidates without inventing a manufacturer or SKU.
 function typed(input,meta,products=[]){
  const p=prepare({name:input,type:'SALE'});
  if(!p.pack||!/[가-힣a-z]{2}/i.test(termFor(input))||termFor(input)===input)return null;
  // A user-entered size can complete an unambiguous, unlabelled PMIT item.
  // Retain every other qualifier and require agreement across branded packs.
  const stripSize=s=>key(s).replace(tokens,'').replace(/\([*×x]?\)/g,'').replace(/[×*]$/,'');
  const name=stripSize(input);
  const family=products.filter(item=>item.type==='SALE'&&stripSize(item.name)===name);
  const exact=family.filter(item=>!item.pack&&key(item.name)===name&&item.manufacturer);
  if(exact.length===1&&family.every(item=>Core.saleMaker(item.manufacturer)===Core.saleMaker(exact[0].manufacturer)))
   p.manufacturer=exact[0].manufacturer;
  return request(p,meta);
 }
 function fallback(r){
  if(r.kind!=='SALE'||r.candidate_filter||r.package_filter||!r.context?.name)return '';
  const q=r.query_text,parts=text(r.context.name).trim().split(/\s+/);
  // One extra term after a confirmed empty result. It is never the match key.
  const term=q.match(/^([가-힣]{3,})\d+[가-힣]+$/)?.[1]||
   (parts.length>1&&/^[가-힣]{3,}$/.test(parts[0])?parts[0]:'');
  return term&&!Core.planQueries(r).includes(term)&&q.startsWith(term)?term:'';
 }
 const edition=s=>{const marks=[...s.matchAll(/\((신포장|신|renewal|구포장|구)(?:[. ](?:안전캡|이중캡))?\)/g)].map(m=>m[1].startsWith('구')?'구':'신');
  return new Set(marks).size>1?'충돌':marks[0]||'';};
 const container=s=>s.match(/\((ptp|병|튜브|스틱|포|관|병포장|튜브포장)\)/)?.[1].replace(/포장$/,'')||'';
 const marketing=/\((?:신포장|구포장|신|구|renewal|안전캡|이중안전캡|이중캡|신\.이중캡|구\.이중캡|규격변경|제약사품절|인상|otc|ptp|foil|튜브|병포장|튜브포장|병|포|관|스틱)\)/g;
 function title(s,unit){
  let value=text(s).replace(/^(?:품절|생중)\s+/,'').replace(/\s+행사$/,'').replace(marketing,'')
   .replace(dose,'').replace(tokens,'').replace(/\/(?:병|관|튜브)$/,'')
   .replace(/\(\s*[×*x/]?\s*\)/g,'').replace(/[×*\/]\s*$/,'').replace(/\s+/g,'')
   .replace(/(?:이중)?안전캡$/,'');
  if(unit==='정'&&!/(?:서방|속방|장용|저작|발포|코팅|붕해|필름|츄어블|츄|설하|구강)정$/.test(value))value=value.replace(/정$/,'');
  if(unit==='캡슐')value=value.replace(/(?:연질|경질)?캡슐$/,'');
  if(unit==='ml'&&!/(?:현탁|내복|점안|외용|구강|주사)액$/.test(value))value=value.replace(/액$/,'');
  return value;
 }
 function supplierName(c,manufacturer){
  let original=text(c.list_name||c.raw_name).replace(/\s+행사$/,'').trim();
  if(c.supplier==='BOKSAN')original=original.replace(/^\*\s*(?=[가-힣a-z])/,'');
  const tag=original.match(/\s+([^\s()]+)(?:\(otc\))?$/);
  const shown=Core.saleMaker(c.raw_manufacturer),expected=Core.saleMaker(manufacturer);
  let maker=!!expected&&shown===expected;
  const full=tag&&expected&&Core.saleMaker(tag[1])===expected;
  // Accept a branch only after a complete legal or department boundary.
  // A shared prefix or a city inside the company name is not sufficient.
  if(!maker&&expected&&c.evidence?.detail_confirmed){
   const branch=text(c.raw_manufacturer).trim().match(/^(.+?)(\(주\)|주식회사|\(otc\))\s*([가-힣]{2,5})지점$/);
   if(branch&&Core.saleMaker(branch[1])===expected&&
     (c.supplier==='SEHWA'&&branch[2]!=='(otc)'||c.supplier==='GEOYOUNG'&&full))maker=true;
  }
  // A clipped company field by itself cannot establish the manufacturer.
  if(full&&c.supplier==='GEOPHARM'&&c.evidence?.detail_confirmed&&shown===expected+'(o'&&/\(otc\)$/.test(original))maker=true;
  return {maker,name:full&&maker?original.slice(0,tag.index):original};
 }
 function dimensions(c,name,wanted){
  let raw=key(c.raw_pack).replace(/^(\d+)시럽\(포\)$/,'$1포').replace(/\/(?:병|관|튜브)$/,'');
  // TheShop can put the formulation in the selling unit, separately from
  // the weight. Only consider a single container of the named formulation.
  const tube=c.supplier==='THESHOP'&&raw.match(/^1(겔|젤|연고|크림|로션|액|시럽)\((튜브|병|관)\)$/);
  if(tube){
   if(!key(name).endsWith(tube[1])||!singleFill.test(key(c.raw_spec)))return null;
   raw='1개';
  }
  if(!raw||/\([^()]*(?:\d+\s*(?:개|통|팩|포|병|관|정|캡슐)|묶음|세트|[*×+])/.test(raw)||/세트|묶음|\+|(?:정|캡슐|병|포|개|통|매|관|앰플)[*×x]\d/.test(raw))return null;
  const pack=Core.parsePack(raw);
  if(!pack.quantity)return null;
  const s=text(name).replace(dose,'');
  if(hasBundle(s)&&!(wanted?.content&&parseLabel(s).pack?.content===wanted.content))return null;
  const label=[...s.matchAll(tokens)].map(amount);
  const fills=new Set(label.filter(p=>measured(p.unit)).map(unitKey));
  const spec=key(c.raw_spec).match(singleFill);
  if(spec&&(!wanted||measured(wanted.unit)||wanted.content))fills.add(unitKey(amount(spec)));
  if(pack.content&&singleFill.test(pack.content)&&!/(?:mcg|mg)\//.test(raw))fills.add(pack.content);
  if(measured(pack.unit)){
   if(pack.content||/[*×x]/.test(raw))return null;
   fills.add(unitKey(pack));
  }
  if(fills.size>1)return null;
  const fill=[...fills][0];
  const counts=label.filter(p=>!measured(p.unit));
  if(counts.some(p=>!same(p,pack)))return null;
  if(!wanted){
   const loose=fill&&!measured(pack.unit)&&!pack.content;
   // A package described as 1EA does not identify its contents on its own.
   const single=pack.quantity===1&&['개','관','병'].includes(pack.unit);
   const choice=single?(fill?amount(fill.match(singleFill)):null):
    {quantity:pack.quantity,unit:pack.unit,...(fill&&!measured(pack.unit)?{content:fill}:{})};
   return {actual:pack,choice,display:loose?fill+' · '+c.raw_pack:c.raw_pack};
  }
  if(measured(wanted.unit)){
   const single=pack.quantity===1&&['개','병','관'].includes(pack.unit);
   if(!(single||same(pack,wanted))||fill!==unitKey(wanted))return null;
  }else{
   if(!same(wanted,pack)||wanted.content&&fill!==wanted.content)return null;
   if(fill&&!wanted.content)return {unproven:true,actual:pack};
  }
  const provided=label.find(p=>unitKey(p)===fill);
  const extra=spec?c.raw_spec:provided?unitKey(provided):'';
  const display=extra&&(!measured(pack.unit)&&!pack.content)?extra+' · '+c.raw_pack:c.raw_pack;
  return {display,actual:pack};
 }
 const strengths=s=>[...new Set(key(s).match(dose)||[])].sort().join('|');
 function dosage(r,c){
  const target=strengths(r.context.name)||strengths(r.context.strength);
  const found=strengths([c.raw_name,c.raw_spec,c.raw_pack].join(' '));
  return {target,found};
 }
 function check(r,c){
  const ctx=r.context,p=r.package_filter||ctx.pack,wanted=text(ctx.name);
  const {name,maker}=supplierName(c,ctx.manufacturer);
  const d=dimensions(c,name,p);
  if(!d)return null;
  const unit=p?.unit||d.actual.unit;
  const expected=title(wanted,unit);
  if(expected.length<2)return null;
  const actual=title(name,unit);let note='';
  // Additional parenthesized ingredient text may be a different product.
  // Offer a labelled preview only, never silently delete it to match.
  if(actual!==expected&&actual.startsWith(expected)&&/^\([^()]*(?:산(?:나트륨|염)?|추출물|염산염|수화물)\)$/.test(actual.slice(expected.length)))note='성분 표기 확인';
  else if(actual===expected+'(p)'||actual===expected+'(제품명변경)')note='상품 표기 확인';
  else if(actual!==expected)return null;
  const old=edition(wanted),version=edition(name+' '+text(c.raw_pack));
  if(old==='충돌'||version==='충돌'||old&&version&&old!==version||!old&&version==='구')return null;
  if(old&&!version)note='포장 판본 확인';
  const containerType=container(wanted),got=container(name+' '+text(c.raw_pack));
  if(containerType&&got&&containerType!==got)return null;
  if(containerType&&!got)note='포장 형태 확인';
  const form=s=>key(s).match(/연질|경질/)?.[0];
  if(form(wanted)&&form(name)&&form(wanted)!==form(name))return null;
  if(ctx.form&&Core.identity(ctx.form).form!==Core.identity(name).form)return null;
  const {target,found}=dosage(r,c);
  if(target&&found&&target!==found)return null;
  if(target!==found)note='함량 확인';
  if(d.unproven)note='내용량 확인';
  if(!maker)note='제조사 확인';
  const choice=!p&&!note&&d.choice&&!parseLabel(ctx.name).blocked?d.choice:null;
  if(!p&&!note)note=choice?'포장 선택':'포장 확인 필요';
  return {c,pack:d.display||c.raw_pack,note,choice};
 }
 const priced=c=>c.price_unit==='PACK'&&Number.isFinite(c.price)&&c.price>0;
 function trusted(c,id){
  return c.supplier===id&&c.evidence?.fresh_list===true&&c.evidence.source_consistent===true&&
   (!['HMP','THESHOP','GEOYOUNG','GEOPHARM','SEHWA'].includes(id)||c.evidence.detail_confirmed===true);
 }
 function review(row,reason){
  return {...row,status:'MATCH_REVIEW',review_reason:reason,price:null,match_grade:'REVIEW',cart_item:null,
   cart_offers:[],cart_ready:false,confirmed_pack:null,seller:'',selected_source_id:null,offer_fingerprint:null};
 }
 function offer(c){
  if(!priced(c)||c.orderable!==true||c.explicit_sold_out)return null;
  return {name:c.raw_name,manufacturer:c.raw_manufacturer,pack:c.raw_pack,
   seller:c.seller,price:c.price,source_id:c.source_id||c.code_fields?.local_code||null,
   ...(c.supplier==='HMP'&&c.hmp_item_code?{hmp_item_code:c.hmp_item_code}:{}),
   ...(c.supplier==='THESHOP'&&c.raw_spec&&c.raw_spec!=='-'?{spec:c.raw_spec}:{}),
   ...(c.supplier==='THESHOP'&&c.code_fields?.insurance_code?{insurance_code:c.code_fields.insurance_code}:{}),
   ...(c.list_name?{list_name:c.list_name}:{}),...(c.min_order?{min_order:c.min_order}:{}),...(c.order_step?{order_step:c.order_step}:{})};
 }
 // No manufacturer in PMIT is not a manufacturer match. Require the same
 // exact decision from Core on the original full label and the fresh row.
 function independentlyVerified(r,row){
  const rows=row.candidates.map(c=>({...c,spec:c.raw_spec,source_product_id:c.source_id}));
  const result=Core.selectResult(r,row.wholesale_id,{...row,status:'OK',rows});
  return result.match_grade==='EXACT'&&result.status===row.status&&result.price===row.price&&
   (result.seller||'')===(row.seller||'')&&(result.selected_source_id||'')===(row.selected_source_id||'');
 }
 function validateExisting(r,row){
  const pack=r.package_filter||r.context.pack;
  if(!r.context.manufacturer&&!independentlyVerified(r,row))return review(row,'제조사 확인 필요');
  const selected=row.candidates.filter(c=>
   (!row.selected_source_id||c.source_id===row.selected_source_id)&&(!row.confirmed_pack||c.raw_pack===row.confirmed_pack)&&
   (!row.cart_item||c.raw_name===row.cart_item.name&&c.raw_pack===row.cart_item.pack&&c.raw_manufacturer===row.cart_item.manufacturer)&&
   (!row.seller||row.seller===c.seller)&&(!row.price||c.price===row.price));
  if(!pack||!selected.length)return review(row,'상품과 포장 확인 필요');
  for(const c of selected){
   const {target,found}=dosage(r,c);
   if(target&&found&&target!==found)return review(row,'함량 불일치 · 도매 원문 확인');
   const dims=dimensions(c,c.raw_name,pack);
   if(!dims)return review(row,'포장 불일치 · 도매 원문 확인');
   if(!trusted(c,row.wholesale_id))return review(row,'상세 미확인');
   if(pack.content&&check(r,c)?.note!=='')return review(row,'내용량·상품명 확인 필요');
   const need=edition(text(r.context.name)),got=edition(text(c.raw_name+' '+c.raw_pack));
   if(need&&need!==got||!need&&got==='구'||got==='충돌')return review(row,'포장 판본 확인 필요');
   const required=container(text(r.context.name));
   if(required&&required!==container(text(c.raw_name+' '+c.raw_pack)))return review(row,'포장 형태 확인 필요');
   if(selected.length===1&&dims.display&&dims.display!==c.raw_pack&&!(row.wholesale_id==='THESHOP'&&row.status==='SOLD_OUT'))
    return {...row,confirmed_pack:dims.display};
  }
  return row;
 }
 // A marketplace skips detail reads for other sizes. A listing can explain
 // the mismatch or point to a separate master item, never establish an offer.
 function listedFill(r,c){
  if(r?.kind!=='SALE'||r.candidate_filter||!r.context?.name||!c)return null;
  const wanted=r.package_filter||r.context.pack;
  if(!wanted||!measured(wanted.unit))return null;
  const listing=c.supplier==='HMP'&&/^\d{1,18}$/.test(c.source_id||'')&&/^1(?:ea|개)$/i.test(c.raw_pack)&&
    c.price==null&&c.price_unit==='UNKNOWN'&&!c.orderable&&!c.explicit_sold_out&&!c.cart_ready&&!c.seller;
  if(!c.evidence?.fresh_list&&!listing)return null;
  const item=check({...r,package_filter:undefined,context:{...r.context,pack:undefined}},c)?.choice;
  return item&&item.unit===wanted.unit&&item.quantity>0&&!same(item,wanted)?item:null;
 }
 function alternativeProduct(r,c,products){
  const pack=listedFill(r,c);
  if(!pack||!r.context.manufacturer)return null;
  const base=name=>key(name).replace(tokens,'').replace(/\(\)$/,'');
  const original=base(r.context.name),maker=Core.saleMaker(r.context.manufacturer);
  if(!original||!maker)return null;
  const matches=products.filter(p=>p.type==='SALE'&&same(p.pack,pack)&&!p.pack.content&&
    base(p.name)===original&&Core.saleMaker(p.manufacturer)===maker);
  return matches.length===1?matches[0]:null;
 }
 function resolve(r,row){
  if(r?.kind!=='SALE'||!r.context?.name||row.mode!=='LIVE'||!row.candidates?.length)return row;
  if(r.candidate_filter){
   const candidates=row.candidates.filter(c=>c.supplier===row.wholesale_id&&(!r.candidate_filter.source_id||c.source_id===r.candidate_filter.source_id)&&
    (!r.candidate_filter.row_fingerprint||c.row_fingerprint===r.candidate_filter.row_fingerprint));
   if(candidates.length!==1||r.candidate_filter.supplier!==row.wholesale_id)return row;
   const c=candidates[0],pack=r.package_filter||r.context.pack;
   if(!row.cart_item&&!row.candidate_offer&&!row.selected_candidate){
    // A 10g tube sold as 1EA fails a simple count comparison. Re-check the
    // selected original row, including its seller, after a fresh lookup.
    if(row.status!=='MATCH_REVIEW'||!pack||!measured(pack.unit)||!r.candidate_filter.row_fingerprint||
       !trusted(c,row.wholesale_id)||!c.cart_ready||!offer(c))return row;
    const shown=check(r,c);
    if(!shown||!['','성분 표기 확인','상품 표기 확인'].includes(shown.note))return row;
    return {...row,status:'CANDIDATE_CONFIRMED',review_reason:'',match_grade:'CANDIDATE',price:null,selected_candidate:true,
     confirmed_candidate:{name:c.raw_name,pack:c.raw_pack,manufacturer:c.raw_manufacturer},
     selected_source_id:c.source_id||null,seller:c.seller,cart_ready:true,cart_item:offer(c),cart_offers:[],
     candidate_offer:{status:'AVAILABLE',price:c.price}};
   }
   const {target,found}=dosage(r,c);
   if(target&&found&&target!==found||!dimensions(c,c.raw_name,r.package_filter||r.context.pack))
    return review({...row,selected_candidate:false,candidate_offer:null},'선택 상품 함량·포장 불일치');
   return row;
  }
  if(['AVAILABLE','PRICE_ONLY','SOLD_OUT'].includes(row.status))return validateExisting(r,row);
  if(row.status!=='MATCH_REVIEW')return row;
  const id=row.wholesale_id,market=['HMP','THESHOP'].includes(id);
  const related=row.candidates.filter(c=>c.supplier===id&&c.evidence?.fresh_list).map(c=>check(r,c)).filter(Boolean);
  const matches=related.filter(m=>!m.note);
  const valid=matches.filter(m=>trusted(m.c,id));
  const complete=row.source_complete===true&&!row.has_more&&
   (!Number.isInteger(row.total_count)||row.total_count===row.candidates.length);
  const ordered=valid.filter(({c})=>c.orderable===true&&!c.explicit_sold_out);
  const sameItem=new Set(valid.map(({c})=>[c.raw_name,c.raw_pack,c.raw_manufacturer].join('|'))).size===1;
  const unique=valid.length===1||market&&sameItem&&ordered.length>0;
  const pick=ordered.slice().sort((a,b)=>(priced(a.c)?a.c.price:Infinity)-(priced(b.c)?b.c.price:Infinity))[0]||valid[0];
  // A current, buyable row proves existence even when the site omits
  // its total. Absence or sold-out requires complete evidence.
  const allSold=id==='THESHOP'&&row.availability_basis==='ALL_LISTED_OPTIONS_SOLD'&&sameItem&&valid.every(m=>m.c.explicit_sold_out&&!m.c.orderable);
  const direct=ordered.length&&priced(pick.c)&&pick.c.cart_ready&&
   (market||id==='BAEKJE'&&row.candidates.length<200&&(!row.total_count||row.total_count===row.candidates.length));
  if(pick&&(unique||allSold)&&valid.length===matches.length&&(complete||allSold||direct)){
   const {c,pack}=pick,sold=c.explicit_sold_out&&c.orderable!==true&&(complete||allSold);
   const status=ordered.length?'AVAILABLE':sold?'SOLD_OUT':priced(c)&&!c.explicit_sold_out?'PRICE_ONLY':null;
   if(status){
    const offers=ordered.map(m=>offer(m.c)).filter(Boolean).sort((a,b)=>a.price-b.price);
    const item=offers[0]||null;
    return {...row,status,review_reason:'',match_grade:'EXACT',confirmed_pack:pack,price:priced(c)&&!allSold?c.price:null,
     seller:sold?'':c.seller,selected_source_id:c.source_id||null,cart_ready:!!item&&c.cart_ready,cart_item:item,
     cart_offers:offers.length>1?offers:[],offer_fingerprint:c.row_fingerprint};
   }
  }
  if(!related.length){
   const wanted=r.package_filter||r.context.pack;
   if(wanted&&row.candidates.every(c=>c.supplier===id)){
    const other=row.candidates.map(c=>listedFill(r,c));
    if(other.every(Boolean)){
     const labels=[...new Set(other.map(unitKey))];
     return {...row,review_reason:'요청 '+unitKey(wanted)+' 미확인 · 조회된 포장 '+labels.slice(0,3).join(', ')};
    }
    if(!row.candidates.every(c=>c.evidence?.fresh_list))return row;
    const sameDimensions=row.candidates.filter(c=>dimensions(c,c.raw_name,wanted));
    if(sameDimensions.length)return {...row,review_reason:'같은 포장 · 상품명 확인 필요'};
   }
   return row;
  }
  const shown=(matches.length?matches:related).filter(m=>trusted(m.c,id));
  const preview=shown.map(({c,pack,note})=>({pack:/성분 표기|상품 표기|함량 확인/.test(note)&&!c.raw_spec?c.raw_pack:pack,
   seller:c.seller,stock_signal:c.stock_signal,
   name:/성분 표기|상품 표기|함량 확인/.test(note)?c.raw_name:'',price:priced(c)&&!(market&&c.explicit_sold_out)?c.price:null,
   verify:!!(r.package_filter||r.context.pack)&&shown.length===1&&/성분 표기|상품 표기/.test(note)&&!!offer(c)&&c.cart_ready&&c.row_fingerprint?
    {supplier:id,row_fingerprint:c.row_fingerprint,...(c.source_id?{source_id:c.source_id}:{})}:null,
   sold:c.explicit_sold_out&&c.orderable!==true,available:c.orderable===true&&!c.explicit_sold_out,manufacturer:c.raw_manufacturer}));
  const reason=matches.length?(!complete?'일부 결과':matches.length>1?'동일 포장 여러 후보':'상세 미확인'):shown[0]?.note||'상세 미확인';
  const label=preview.length===1&&preview[0].sold?'후보 품절':preview.length===1&&preview[0].available?'후보 주문 가능':'미확인';
  const choices=shown.map(m=>m.choice).filter(Boolean);
  return {...row,review_reason:label+' · '+reason,preview,pack_choices:choices,price:null,cart_item:null,cart_offers:[]};
 }
 // Old readers only understand a single outer unit. Keep the requested fill
 // in the original request and validate the fresh detail on the page.
 function legacyLookup(r,supplier){
  if(r.kind!=='SALE'||r.candidate_filter||r.package_filter||!r.context?.pack?.content||!['HMP','THESHOP'].includes(supplier))return r;
  const {quantity,unit}=r.context.pack,context={...r.context};
  if(supplier==='HMP')context.pack={quantity,unit};
  else delete context.pack;
  return {...r,context};
 }
 // 0.9.7 cannot narrow certain formulation-specific units (e.g. 1겔) in
 // TheShop's list. Retry a failed lookup once. Keep the original request
 // for the final product, manufacturer, measured fill and pack checks.
 function shopDetailRequest(r){
  if(r?.kind!=='SALE'||r.package_filter||r.candidate_filter||!measured(r.context?.pack?.unit))return null;
  const {pack,...context}=r.context;
  return {...r,context};
 }
 return {prepare,request,resolve,fallback,typed,legacyLookup,shopDetailRequest,listedFill,alternativeProduct};
});
