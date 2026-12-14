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
  const actual=title(r.ingredient?name.replace('('+r.ingredient+')',''):name,unit);let note='';
  // Additional parenthesized ingredient text may be a different product.
  // Offer a labelled preview only, never silently delete it to match.
  if(actual!==expected&&actual.startsWith(expected)&&/^\([^()]*(?:산(?:나트륨|염)?|추출물|염산염|수화물)\)$/.test(actual.slice(expected.length)))note='성분 표기 확인';
  else if(c.supplier==='BOKSAN'&&/\(20\d{2}\)$/.test(name)&&title(name.slice(0,-6),unit)===expected)note='상품 표기 확인';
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
 // Some master entries use "brand capsule (count) ingredient". A shorter
 // query can find the list, but the ingredient must still be proved in it.
 const ingredientTail=/^(.{2,}?(?:연질|경질)?캡슐)\(\d+캡슐\)([가-힣]{3,20})$/;
 function liquidStem(r){
  if(r?.kind!=='SALE'||r.candidate_filter||r.package_filter||r.context?.pack?.unit!=='ml')return '';
  return r.query_text.match(/^([가-힣]{3,})큐액$/)?.[1]||'';
 }
 // A dated retail label or a differently named case needs a verified
 // single bottle from two other suppliers in this search, including a detail.
 function liquidContext(r,rows,eligible){
  const ctx=r.context,wanted=ctx.pack;
  if(!ctx.manufacturer||wanted.content||wanted.unit!=='ml'||!ctx.name||
     key(ctx.name)!==key(r.query_text)+unitKey(wanted)||strengths(ctx.name)||ctx.strength)return r;
  const suppliers=new Set();
  let detail=false;
  for(const {id,c} of observations(rows,eligible)){
   if(['BOKSAN','SAMWON','SEHWA'].includes(id)||!trusted(c,id)||check(r,c)?.note!=='')continue;
   if(c.list_name&&check(r,{...c,list_name:''})?.note!=='')continue;
   suppliers.add(id);
   if(c.evidence.detail_confirmed)detail=true;
  }
  return suppliers.size>=2&&detail?{...r,singleBottleConfirmed:true}:r;
 }
 function liquidCase(r,row,wanted){
  if(!r.singleBottleConfirmed||!liquidStem(r)||row.candidates.length!==1)return null;
  const id=row.wholesale_id,c=row.candidates[0];
  if(!['SAMWON','SEHWA'].includes(id)||!trusted(c,id)||!priced(c)||
     Core.saleMaker(c.raw_manufacturer)!==Core.saleMaker(r.context.manufacturer))return null;
  const stem=liquidStem(r),name=key(c.raw_name),pack=key(c.raw_pack);
  const label=name.slice(stem.length);
  if(!name.startsWith(stem)||!(/^-?(?:큐|q)(?:액)?(?:\(뉴\))?(?:\(otc\))?$/.test(label)||
     id==='SAMWON'&&/^q\d{1,3}$/.test(label)))return null;
  const group=pack.match(/^(?:(\d+(?:\.\d+)?)ml[*×x])?([1-9]\d{0,3})(?:개|병)$/);
  if(!group||Number(group[2])<2||group[1]&&Number(group[1])!==wanted.quantity)return null;
  // A count without a bottle size is not proof of the requested volume.
  if(!group[1]&&id!=='SEHWA')return null;
  const reason=group[1]?'다른 포장 · 묶음':group[2]+'개 묶음 · 낱병 용량 미표기';
  const item={name:c.raw_name,pack:c.raw_pack,price:c.price,missing_fill:!group[1],
   available:c.orderable===true&&!c.explicit_sold_out,sold:c.explicit_sold_out===true&&!c.orderable};
  return {...review(row,reason),different_pack:true,alternatives:[item]};
 }
 function liquidPreview(r,row,wanted){
  const stem=liquidStem(r),id=row.wholesale_id;
  if(!stem||!r.context.manufacturer||!['SAMWON','SEHWA'].includes(id))return null;
  const preview=[];
  for(const c of row.candidates){
   if(!trusted(c,id)||Core.saleMaker(c.raw_manufacturer)!==Core.saleMaker(r.context.manufacturer))continue;
   const label=key(c.raw_name),raw=key(c.raw_pack),prefix=stem+'q';
   const parts=raw.match(/^(\d+(?:\.\d+)?)ml(?:[*×x]([1-9]\d{0,3})(?:개|병)?)?$/);
   if(!label.startsWith(prefix)||!/^\d{0,3}$/.test(label.slice(prefix.length))||!parts||Number(parts[1])!==wanted.quantity)continue;
   preview.push({name:c.raw_name,pack:c.raw_pack,price:priced(c)?c.price:null,
    available:c.orderable===true&&!c.explicit_sold_out,sold:c.explicit_sold_out&&!c.orderable});
  }
  if(!preview.length)return null;
  const label=preview.length===1&&preview[0].available?'후보 주문 가능':preview.length===1&&preview[0].sold?'후보 품절':'미확인';
  return {...review(row,label+' · 상품명·포장 확인'),preview};
 }
 function lookup(r,id){
  const stemQ=liquidStem(r);
  if(stemQ&&['SAMWON','SEHWA'].includes(id))return {...r,query_text:stemQ};
  if(r?.kind!=='SALE'||r.candidate_filter||!ingredientTail.test(key(r.context?.name))||
    !['BOKSAN','BAEKJE','SEHWA','SAMWON','GEOPHARM'].includes(id))return r;
  const stem=r.query_text.replace(/(?:연질|경질)?캡슐$/,'');
  return stem.length>=2?{...r,query_text:stem}:r;
 }
 function observations(rows,eligible){
  const out=[];
  for(const row of rows){
   const id=row.wholesale_id;
   if(row.mode!=='LIVE'||row.selected_candidate||row.candidate_offer||!eligible(id)||
      !['MATCH_REVIEW','AVAILABLE','SOLD_OUT','PRICE_ONLY'].includes(row.status))continue;
   for(const c of row.candidates||[])if(c.supplier===id&&c.evidence?.fresh_list)out.push({row,c,id});
  }
  return out;
 }
 // If only other counts were listed, use an explicit ingredient and a
 // second supplier's verified detail to link the pack selector. Never
 // use these observations to set the status or price of the requested pack.
 function capsuleListings(r,rows,eligible,tail){
  if(!tail||!r.context.manufacturer||r.context.pack.unit!=='캡슐')return r;
  const listed=new Map(),doses=new Set(),names=new Set(),details=new Set();
  for(const row of rows){
   const id=row.wholesale_id;
   if(row.mode!=='LIVE'||!eligible(id)||row.status!=='MATCH_REVIEW'||row.selected_candidate||row.candidate_offer)continue;
   for(const c of row.candidates||[]){
    const hmpList=id==='HMP'&&/^\d{1,18}$/.test(c.source_id||'')&&!c.orderable&&!c.explicit_sold_out&&
     c.price==null&&c.price_unit==='UNKNOWN'&&!c.seller&&!c.cart_ready;
    if(c.supplier!==id||(!c.evidence?.fresh_list&&!hmpList)||isBundle(c))continue;
    const pack=Core.parsePack(key(c.raw_pack)),{found}=dosage(r,c);
    if(pack.unit!=='캡슐'||!Number.isInteger(pack.quantity)||pack.quantity<1||pack.content||same(pack,r.context.pack)||
       !/^\d+(?:\.\d+)?(?:mg|mcg)$/.test(found)||!key(c.raw_name).startsWith(tail[1]))continue;
    const alternate={...r,package_filter:pack,ingredient:tail[2],context:{...r.context,name:tail[1],strength:found}};
    if(check(alternate,c)?.note!=='')continue;
    doses.add(found);
    const verified=trusted(c,id);
    if(key(c.raw_name).includes('('+tail[2]+')'))names.add(id);
    if(verified&&c.evidence.detail_confirmed)details.add(id);
    listed.set(c,{pack:unitKey(pack),price:verified&&priced(c)?c.price:null,listed:!verified,
     zero:verified&&c.stock_signal==='ZERO',available:verified&&c.orderable===true&&!c.explicit_sold_out,
     sold:verified&&c.explicit_sold_out===true&&c.orderable!==true});
   }
  }
  if(doses.size!==1||![...names].some(id=>[...details].some(other=>other!==id)))return r;
  return {...r,otherCapsules:listed};
 }
 function liveContext(r,rows,eligible=()=>true,selected=false){
  const ctx=r.context;
  if(!selected||r.kind!=='SALE'||!ctx?.name||r.package_filter||r.candidate_filter)return r;
  if(ctx.pack?.unit==='ml')return liquidContext(r,rows,eligible);
  if(!countUnit(ctx.pack?.unit)||ctx.pack.content)return r;
  const tail=key(ctx.name).match(ingredientTail);
  if(ctx.manufacturer&&!tail)return r;
  const sources=new Set(),makers=new Set(),doses=new Set();
  let detail=false,ingredient=false;
  const test=tail?{...r,context:{...ctx,name:tail[1]},ingredient:tail[2]}:r;
  for(const {id,c} of observations(rows,eligible)){
   const maker=Core.saleMaker(c.raw_manufacturer);
   if(!maker||maker.length<2||!/[가-힣a-z]/i.test(maker))continue;
   const candidate={...test,context:{...test.context,manufacturer:ctx.manufacturer||c.raw_manufacturer}};
   const {found}=dosage(candidate,c);
   if(found&&!ctx.strength&&!strengths(ctx.name))candidate.context.strength=found;
   if(check(candidate,c)?.note!=='')continue;
   makers.add(maker);
   if(found)doses.add(found);
   if(!trusted(c,id))continue;
   if(c.evidence.detail_confirmed){
    detail=true;
    if(tail&&key(c.raw_name).includes('('+tail[2]+')'))ingredient=true;
   }
   if(!tail||found&&c.evidence.detail_confirmed)sources.add(id);
  }
  if(!sources.size&&tail)return capsuleListings(r,rows,eligible,tail);
  if(!detail||makers.size!==1||doses.size>1)return r;
  if(tail)return ctx.manufacturer&&ingredient&&sources.size>=2&&doses.size===1?test:r;
  if(sources.size<3)return r;
  return {...r,context:{...ctx,manufacturer:[...makers][0]}};
 }
 // Rebuild evidence on every render. Sellers in one marketplace count once.
 function corroborateStrength(r,rows,eligible=()=>true){
  const ctx=r?.context,pack=r?.package_filter||ctx?.pack;
  if(r?.kind!=='SALE'||r.candidate_filter||!ctx?.manufacturer||!ctx.name||pack?.content||
     !['정','캡슐'].includes(pack?.unit)||strengths(ctx.name)||ctx.strength)return rows;
  const sources=new Set(),values=new Set(),usable=new Set();
  for(const {row,id,c} of observations(rows,eligible)){
   const {found}=dosage(r,c);
   if(!found||check(r,c)?.note!=='함량 확인')continue;
   values.add(found);
   if(!trusted(c,id)||!c.evidence.detail_confirmed||!/^\d+(?:\.\d+)?(?:mg|mcg)$/.test(found))continue;
   const test={...r,context:{...ctx,strength:found}};
   if(check(test,c)?.note!==''||c.list_name&&check(test,{...c,list_name:''})?.note!=='')continue;
   sources.add(id);usable.add(row);
  }
  if(values.size!==1||sources.size<2)return rows;
  const [strength]=values;
  return rows.map(row=>{
   if(!usable.has(row)||row.status!=='MATCH_REVIEW')return row;
   const checked=resolve({...r,context:{...ctx,strength}},row);
   if(checked.status!=='SOLD_OUT'&&(!['AVAILABLE','PRICE_ONLY'].includes(checked.status)||!checked.price))return row;
   return {...checked,corroborated_strength:strength};
  });
 }
 const countUnit=u=>u==='정'||u==='캡슐';
 function packFamily(p){
  const unit=p?.pack?.unit;
  if(p?.type!=='SALE'||!countUnit(unit)||!p.manufacturer||p.pack.content||parseLabel(p.name).blocked)return '';
  const name=text(p.name);
  return [title(name,unit),Core.saleMaker(p.manufacturer),strengths(name)||p.strength||'',unit,
   edition(name),container(name),name.match(/연질|경질/)?.[0]||''].join('|');
 }
 function brandChoices(query,products){
  if(!products.length||products.some(p=>p.type!=='SALE'))return false;
  const seen=new Map();
  for(const p of products){
   const family=packFamily(p);
   if(!family||title(key(p.name).match(ingredientTail)?.[1]||p.name,p.pack.unit)!==key(query))continue;
   if(seen.has(family)&&seen.get(family)!==p.pack.quantity)return true;
   seen.set(family,p.pack.quantity);
  }
  return false;
 }
 function sibling(p,label,products){
  const family=packFamily(p);
  if(!family)return null;
  const matches=products.filter(item=>item.type==='SALE'&&item.pack&&unitKey(item.pack)===label&&
    item.id!==p.id&&packFamily(item)===family);
  return matches.length===1?matches[0]:null;
 }
 // A total printed in parentheses is never a single retail pack.
 const multi=/^([1-9]\d{0,4})(정|캡슐)[*×x]([1-9]\d{0,3})(?:개)?(?:\((\d+)(정|캡슐)\))?$/;
 function isBundle(c){return hasBundle(key(c.raw_pack))||hasBundle(key(c.raw_name));}
 function otherCount(r,c,wanted){
  if(!c.evidence?.fresh_list)return null;
  const raw=key(c.raw_pack),bundle=raw.match(multi);
  let candidate=c,pack,label;
  if(bundle){
   const [,inner,unit,outer,total,totalUnit]=bundle;
   if(unit!==wanted.unit||Number(outer)<2||total&&(totalUnit!==unit||Number(total)!==Number(inner)*Number(outer)))return null;
   let {name,maker}=supplierName(c,r.context.manufacturer);
   if(!maker)return null;
   if(key(name).endsWith(raw))name=key(name).slice(0,-raw.length);
   pack={unit,quantity:Number(inner)};
   candidate={...c,raw_pack:unitKey(pack),raw_name:name,list_name:''};
   label=unitKey(pack)+'×'+outer+'개';
  }else{
   pack=Core.parsePack(raw);
   if(!pack.quantity||pack.unit!==wanted.unit||pack.content||same(pack,wanted)||isBundle(c))return null;
   label=unitKey(pack);
  }
  const match=check({...r,package_filter:pack},candidate);
  if(match?.note!=='')return null;
  const known=trusted(c,c.supplier);
  return {pack:label,price:known&&priced(c)?c.price:null,available:known&&c.orderable===true&&!c.explicit_sold_out,
   sold:known&&c.explicit_sold_out===true&&!c.orderable};
 }
 function otherCounts(r,row,wanted){
  if(!countUnit(wanted.unit)||wanted.content||!r.context.manufacturer)return null;
  const found=new Map();
  for(const c of row.candidates){
   const item=otherCount(r,c,wanted);
   if(!item)continue;
   const prior=found.get(item.pack);
   if(!prior||!prior.available&&item.available||prior.available===item.available&&item.price&&(!prior.price||item.price<prior.price))
    found.set(item.pack,item);
  }
  if(!found.size)return null;
  const alternatives=Array.from(found.values()).sort((a,b)=>Number(a.pack.includes('×'))-Number(b.pack.includes('×')));
  return {...review(row,unitKey(wanted)+' 미조회 · 다른 포장'),different_pack:true,alternatives};
 }
 function missingBundle(r,row){
  if(row.wholesale_id!=='GEOPHARM'||r.kind!=='SALE'||r.candidate_filter||r.package_filter)return null;
  const shown=resolve(r,row);
  if(!shown.different_pack)return null;
  const missing=shown.alternatives.filter(a=>!a.price&&a.pack.includes('×'));
  if(missing.length!==1)return null;
  const choices=row.candidates.filter(c=>otherCount(r,c,r.context.pack)?.pack===missing[0].pack);
  const targets=choices.length===1?choices:choices.filter(c=>edition(text(c.raw_name))==='신');
  const c=targets[0];
  if(targets.length!==1||!/^\d{1,18}$/.test(c.source_id)||c.evidence.detail_confirmed||!c.row_fingerprint)return null;
  return {candidate:c,label:missing[0].pack};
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
  // Do not infer a negative result from a partial list.
  const complete=row.source_complete===true&&!row.has_more&&
   (!Number.isInteger(row.total_count)||row.total_count===row.candidates.length);
  if(id==='BOKSAN'&&r.singleBottleConfirmed&&complete&&row.candidates.length===1&&related.length===1){
   const m=related[0],c=m.c;
   if(m.note==='상품 표기 확인'&&trusted(c,id)&&key(c.raw_pack)===unitKey(r.context.pack)&&
      key(c.raw_name).replace(/\(20\d{2}\)$/,'')===key(r.query_text)&&Core.saleMaker(c.raw_manufacturer)===Core.saleMaker(r.context.manufacturer))
    m.note='';
  }
  const matches=related.filter(m=>!m.note);
  const valid=matches.filter(m=>trusted(m.c,id));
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
    if(r.otherCapsules&&row.candidates.every(c=>r.otherCapsules.has(c))){
     const alternatives=row.candidates.map(c=>r.otherCapsules.get(c));
     const reason=complete?unitKey(wanted)+' 미조회 · 다른 포장':'일부 목록 · 다른 포장';
     return {...review(row,reason),different_pack:true,other_capsule_counts:true,alternatives};
    }
    const liquid=(complete&&liquidCase(r,row,wanted))||liquidPreview(r,row,wanted);
    if(liquid)return liquid;
    const other=row.candidates.map(c=>listedFill(r,c));
    if(other.every(Boolean)){
     const labels=[...new Set(other.map(unitKey))];
     return {...row,review_reason:'요청 '+unitKey(wanted)+' 미확인 · 조회된 포장 '+labels.slice(0,3).join(', ')};
    }
    if(!row.candidates.every(c=>c.evidence?.fresh_list))return row;
    if(complete){
     const otherPacks=otherCounts(r,row,wanted);
     if(otherPacks)return otherPacks;
    }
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
 return {prepare,request,resolve,fallback,typed,legacyLookup,shopDetailRequest,listedFill,alternativeProduct,corroborateStrength,brandChoices,sibling,isBundle,missingBundle,liveContext,lookup};
});
