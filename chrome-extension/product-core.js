(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;root.ProductCore=api;})(globalThis,function(){
 'use strict';
 const SUPPLIERS=['BAEKJE','BOKSAN','GEOYOUNG','SEHWA','SAMWON','GEOPHARM','HMP','THESHOP'];
 const string=(v,max=240)=>typeof v==='string'?v.trim().slice(0,max):'';
 const compact=v=>string(v).normalize('NFKC').toLowerCase().replace(/\s+/g,'');
 const unit=v=>({t:'정',정:'정',정입:'정',p:'포',포:'포',포입:'포',c:'캡슐',cap:'캡슐',캡슐:'캡슐',캅셀:'캡슐',ml:'ml',밀리리터:'ml',g:'g',그램:'g',병:'병',개:'개',매:'매',통:'통',앰플:'앰플',관:'관'})[compact(v)]||null;
 function parsePack(raw){
  raw=string(raw);const unknown=()=>({quantity:null,unit:null,content:null,raw}),s=compact(raw).split('(')[0];
  const matches=[...s.matchAll(/(\d+(?:\.\d+)?)(마이크로그램|밀리그램|캡슐|캅셀|밀리리터|그램|앰플|mcg|cap|ea|ml|kg|mg|μg|㎍|㎎|정입|포입|정|포|병|개|매|통|관|t|p|c|g|l)(?![a-z])/g)];
  if(!matches.length)return unknown();
  const groups=[],round=n=>Number(n.toPrecision(12));
  const multiply=text=>{let factor=1;for(const number of text.match(/\d+(?:\.\d+)?/g)||[]){const value=Number(number);if(!Number.isInteger(value)||value<=0||value>1000000)return null;factor*=value;if(factor>1000000)return null;}return factor;};
  for(let index=0;index<matches.length;index++){
   const match=matches[index],prefix=s.slice(index?matches[index-1].index+matches[index-1][0].length:0,match.index);
   let firstFactor=1;
   if(index===0){
    if(prefix&&/^\d+(?:\.\d+)?\/$/.test(prefix)){/* An unlabelled numerator is not a known fill or strength. */}
    else if(prefix){if(!/^(?:\d+(?:\.\d+)?[*x×])+$/.test(prefix)||(firstFactor=multiply(prefix))===null)return unknown();}
   }else if(prefix!=='/'){
    if(!/^(?:[*x×]\d+(?:\.\d+)?)*[*x×]$/.test(prefix))return unknown();
    const factor=multiply(prefix);if(factor===null)return unknown();groups[groups.length-1].quantity=round(groups[groups.length-1].quantity*factor);
   }
   const token=match[2],u=token==='ea'?'개':['mg','㎎','밀리그램','mcg','μg','㎍','마이크로그램','kg'].includes(token)?'g':token==='l'?'ml':unit(token);
   const scale=['mg','㎎','밀리그램'].includes(token)?0.001:['mcg','μg','㎍','마이크로그램'].includes(token)?0.000001:['kg','l'].includes(token)?1000:1;
   const quantity=round(Number(match[1])*scale*firstFactor);
   if(!u||!['g','ml'].includes(u)&&!Number.isInteger(quantity))return unknown();
   groups.push({quantity,unit:u});
  }
  const last=matches[matches.length-1],tail=s.slice(last.index+last[0].length);
  if(!/^(?:[*x×]\d+(?:\.\d+)?)*$/.test(tail))return unknown();
  const factor=multiply(tail);if(factor===null)return unknown();
  const outer=groups[groups.length-1];outer.quantity=round(outer.quantity*factor);
  if(groups.some(group=>!Number.isFinite(group.quantity)||group.quantity<=0||group.quantity>1000000))return unknown();
  const content=groups.length>1?groups.slice(0,-1).map(group=>group.quantity+group.unit).join('/'):null;
  if(content&&content.length>80)return unknown();
  return {quantity:outer.quantity,unit:outer.unit,content,raw};
 }
 function strengthOf(text){const s=compact(text);return [...s.matchAll(/(\d+(?:\.\d+)?)(mcg|μg|㎍|mg|㎎|kg|g|그램|밀리그램|%)(?:\/(\d*(?:\.\d+)?)(ml|mL|밀리리터|g))?/gi)].map(m=>{let n=Number(m[1]),u=m[2].toLowerCase();if(['g','그램'].includes(u)){n*=1000;u='mg';}if(['㎎','밀리그램'].includes(u))u='mg';if(['mcg','μg','㎍'].includes(u)){n/=1000;u='mg';}return n+u+(m[4]?'/'+(m[3]||'1')+m[4].toLowerCase():'');}).join('+');}
 function identity(text){const s=compact(text);const form=s.includes('서방')||s.includes('이알')||s.includes('8시간')?'서방정':s.includes('캡슐')||s.includes('캅셀')?'캡슐':s.includes('시럽')?'시럽':s.includes('현탁')?'현탁액':s.includes('연고')?'연고':s.includes('크림')?'크림':s.includes('산')&&/산(?:\d|\(|$)/.test(s)?'산':s.includes('액')?'액':s.includes('정')?'정':null;
  const strength=strengthOf(s);let key=s.replace(/[()\[\]{}]/g,'').replace(/\d+(?:\.\d+)?(?:mcg|μg|㎍|mg|㎎|kg|g|그램|밀리그램|%)(?:\/\d*(?:\.\d+)?(?:ml|g))?/gi,'').replace(/\d+(?:\.\d+)?(?:정입|포입|캡슐|캅셀|정|포|t|p|c)(?:입)?$/i,'').replace(/[._·\-]/g,'');
  return {name_key:key,strength:strength||null,form,flags:[s.includes('어린이')?'어린이':'',form==='서방정'?'서방':''].filter(Boolean)};
 }
 const company=v=>compact(v).replace(/(?:주식회사|\(주\)|㈜|co\.,?ltd\.?)/g,'');
 // Keep medicinal formulation and strength. These suffixes describe packaging and PMIT's one-tablet notation.
 const matchingName=v=>identity(string(v).replace(/_?\(1(?:정|캡슐|포)\)\s*$/,'').replace(/\((?:PTP|병|포)\)/gi,'').replace(/밀리그[램람]/g,'mg'));
 function rowFingerprint(row){const parts=['name','pack','manufacturer'].map(k=>compact(row[k]??row['raw_'+k]));if(row.seller)parts.push(compact(row.seller));return parts.join('|');}
 function normalizeRequest(input){if(!input||typeof input!=='object'||Array.isArray(input))throw Error('invalid request');const query=string(input.query_text,121);if(!query||query.length>120||/[\x00-\x1f]/.test(query))throw Error('invalid query');
  const kind=input.kind||(/^\d{9}$/.test(query)?'DISPENSE':'QUERY');if(!['SALE','DISPENSE','QUERY'].includes(kind))throw Error('invalid kind');const r={query_text:query,kind,attempt:string(input.attempt,80),client_id:string(input.client_id,80)};
  for(const k of ['attempt','client_id'])if(!/^[\w-]{1,80}$/.test(r[k]))throw Error('invalid identity');
  if(input.context!==undefined){const c=input.context;if(!c||typeof c!=='object'||Object.keys(c).some(k=>!['name','code','strength','form','manufacturer','pack','minimum_unit'].includes(k)))throw Error('invalid context');r.context={};for(const k of ['name','code','strength','form','manufacturer','minimum_unit'])if(c[k]!==undefined){if(typeof c[k]!=='string'||c[k].length>240)throw Error('invalid context field');r.context[k]=c[k];}if(c.pack)r.context.pack=packFilter(c.pack);}
  if(input.package_filter)r.package_filter=packFilter(input.package_filter);
  if(input.candidate_filter){const f=input.candidate_filter;if(!SUPPLIERS.includes(f.supplier)||Object.keys(f).some(k=>!['supplier','source_id','row_fingerprint'].includes(k)))throw Error('invalid filter');r.candidate_filter={supplier:f.supplier};for(const k of ['source_id','row_fingerprint'])if(f[k]!==undefined){if(typeof f[k]!=='string'||f[k].length>1000||!f[k])throw Error('invalid candidate');r.candidate_filter[k]=f[k];}if(!r.candidate_filter.source_id&&!r.candidate_filter.row_fingerprint)throw Error('missing candidate');}
  return r;
 }
 function packFilter(p){if(!p||typeof p!=='object'||Object.keys(p).some(k=>!['quantity','unit','content','raw'].includes(k))||!Number.isFinite(p.quantity)||p.quantity<=0||p.quantity>1000000||!unit(p.unit))throw Error('invalid pack');return {quantity:p.quantity,unit:unit(p.unit),...(p.content?{content:string(p.content,80)}:{})};}
 function fromProduct(p,meta){const context={};for(const k of ['name','code','strength','form','manufacturer','minimum_unit'])if(typeof p[k]==='string'&&p[k])context[k]=p[k];if(Number.isFinite(p.pack?.quantity)&&p.pack.quantity>0&&p.pack.quantity<=1000000&&unit(p.pack.unit))context.pack=packFilter({quantity:p.pack.quantity,unit:p.pack.unit,...(p.pack.content?{content:p.pack.content}:{})});return normalizeRequest({query_text:p.type==='DISPENSE'&&/^\d{9}$/.test(p.code||'')?p.code:p.name,kind:p.type==='DISPENSE'?'DISPENSE':'SALE',context,...meta});}
 function planQueries(r){
  const code=r.context?.code||r.query_text;if(r.kind==='DISPENSE'&&/^\d{9}$/.test(code))return [code];
  const base=string(r.query_text).split(/[([{]/)[0].replace(/\d+(?:\.\d+)?\s*(?:mg|g|mcg|㎎|밀리그램|ml|정|포|캡슐|캅셀|병|매)(?:입)?/gi,'').replace(/\s+/g,' ').trim();
  const first=base.length>=2?base:r.query_text;
  const stem=first.replace(/(?:구강붕해정|필름코팅정|연질캡슐|경질캡슐|츄어블정|현탁액|서방정|장용정|캡슐|캅셀|시럽|연고|크림|정|액|산)$/,'').trim();
  // Ordered fallback queries run only after a fresh NO_RESULT; the original identity stays in the request.
  return [...new Set([first,...(stem.length>=2&&stem!==first?[stem]:[]),r.query_text])].slice(0,3);
 }
 function money(v){if(typeof v==='number')return Number.isFinite(v)&&v>0?v:null;const s=string(v).replace(/원$/,'').trim();return /^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(s)&&Number(s.replaceAll(',',''))>0?Number(s.replaceAll(',','')):null;}
 function shopStock(text){
  const s=string(text),count=value=>Number(value.replace(/[,\s+]/g,''));
  if(/^(?:\d+|\d{1,3}(?:,\d{3})+)\+?$/.test(s))return count(s);
  const warehouses=[...s.matchAll(/(지역|공장)\s*(\d{1,3}(?:,\d{3})+|\d+)\+?/g)];
  if(!warehouses.length||warehouses.map(m=>m[0]).join('').replace(/\s/g,'')!==s.replace(/\s/g,''))return null;
  return Math.max(...warehouses.map(m=>count(m[2])));
 }
 function candidate(supplier,row){
  const raw_name=string(row.name??row.raw_name),raw_manufacturer=string(row.manufacturer??row.raw_manufacturer),raw_pack=string(row.pack??row.raw_pack),code=string(row.code);
  const pkg=parsePack(raw_pack),price=money(row.price),basis=['PACK','MINIMUM'].includes(row.price_unit)?row.price_unit:'UNKNOWN';
  return {supplier,seller:string(row.seller,100),cart_ready:row.cart_ready===true,
   ...(row.stock_signal==='ZERO'&&row.orderable!==true&&!row.explicit_sold_out&&row.evidence?.fresh_list&&row.evidence?.source_consistent?{stock_signal:'ZERO'}:{}),
   ...(supplier==='HMP'&&/^\d{1,18}$/.test(row.hmp_item_code||'')&&row.evidence?.detail_confirmed?{hmp_item_code:row.hmp_item_code}:{}),
   ...(supplier==='THESHOP'&&string(row.spec)?{raw_spec:string(row.spec)}:{}),
   ...(supplier==='THESHOP'&&string(row.list_name)&&row.evidence?.detail_confirmed?{list_name:string(row.list_name)}:{}),
   ...(Number.isSafeInteger(row.min_order)&&row.min_order>1?{min_order:row.min_order}:{}),...(Number.isSafeInteger(row.order_step)&&row.order_step>1?{order_step:row.order_step}:{}),
   ...(row.source_product_id?{source_id:string(row.source_product_id,80)}:{}),row_fingerprint:rowFingerprint({name:raw_name,manufacturer:raw_manufacturer,pack:raw_pack,code,seller:row.seller}),
   raw_name,raw_manufacturer,raw_pack,code_fields:{insurance_code:/^\d{9}$/.test(row.insurance_code||code)?(row.insurance_code||code):null,standard_codes:/^\d{13}$/.test(code)?[code]:[],local_code:string(row.source_product_id||row.detail_code,80)||null},
   identity:{...identity(raw_name),manufacturer_key:company(raw_manufacturer)},package:pkg,price,price_unit:basis,unit_price:null,minimum_unit:null,orderable:row.orderable===true?true:row.orderable===false?false:null,explicit_sold_out:row.explicit_sold_out===true,
   evidence:{fresh_list:row.evidence?.fresh_list===true,detail_confirmed:row.evidence?.detail_confirmed===true,source_consistent:row.evidence?.source_consistent===true}};
 }
 function packEqual(a,b){return !!a?.quantity&&a.quantity===b?.quantity&&unit(a.unit)===unit(b.unit)&&(!a.content||a.content===b.content);}
 // One confirmed company rename. Similar pharmaceutical company names can belong to different firms.
 function saleMaker(value){
  const maker=company(value).replace(/\(대한민국\)$/,'');
  return maker==='한독약품'?'한독':maker;
 }
 function salePackMatches(wanted,row){
  if(!wanted)return false;
  const raw=string(row.raw_pack??row.pack),name=string(row.raw_name??row.name);
  const spec=string(row.raw_spec??row.spec);
  const measured=wanted.unit==='ml'||wanted.unit==='g';
  const labelAmounts=[...name.matchAll(/(\d+(?:\.\d+)?)\s*(밀리리터|ml|그램|g|캡슐|캅셀|정|병|매|개|포|ea|t|c|p)(?![a-z])/gi)];
  const countUnit=u=>u.toLowerCase()==='ea'?'개':unit(u);
  if(labelAmounts.some(([,n,u])=>countUnit(u)===wanted.unit&&Number(n)!==wanted.quantity))return false;
  if(!measured){
   const pkg=/^\s*\d+\s*시럽\s*\(포\)\s*$/.test(raw)?parsePack(raw.replace(/시럽\s*\(포\)/,'포')):row.package||parsePack(raw);
   if(!wanted.content||!/^\d+(?:\.\d+)?(?:ml|g)$/.test(wanted.content))return packEqual(wanted,pkg);
   if(!pkg||pkg.quantity!==wanted.quantity||pkg.unit!==wanted.unit||/묶음|세트|\+/.test(raw))return false;
   const fills=labelAmounts.filter(([,n,u])=>['ml','g'].includes(countUnit(u))).map(([,n,u])=>Number(n)+countUnit(u));
   if(pkg.content)fills.push(pkg.content);
   if(spec&&spec!=='-'){
    const fill=parsePack(spec);
    if(!fill?.quantity||fill.content||!['ml','g'].includes(fill.unit))return false;
    fills.push(fill.quantity+fill.unit);
   }
   return fills.length>0&&fills.every(value=>value===wanted.content);
  }
  if(labelAmounts.some(([,n,u])=>!['g','ml'].includes(countUnit(u))&&Number(n)!==1))return false;
  if(!amountIsSingle(raw))return false;
  let value=compact(raw).replace(/\/(?:병|관)$/,'');
  const container=value.match(/^1(겔|젤|연고|크림|로션|액|시럽)\((?:튜브|병|관)\)$/);
  if(container){
   if(!compact(name).endsWith(container[1])||!/^\d+(?:\.\d+)?(?:그램|g|밀리리터|ml)$/.test(compact(spec)))return false;
   value='1개';
  }
  if(/[*×x]\s*\d|세트|묶음/i.test(name))return false;
  const pkg=parsePack(value);
  const amount=labelAmounts.find(([,n,u])=>countUnit(u)===wanted.unit&&Number(n)===wanted.quantity);
  const fill=spec&&parsePack(spec);
  if(fill?.quantity&&!packEqual(wanted,fill))return false;
  if(packEqual(wanted,pkg)&&!pkg.content)return true;
  return pkg.quantity===1&&['개','병','관'].includes(pkg.unit)&&
   (pkg.content?pkg.content===wanted.quantity+wanted.unit:!!amount||!!fill&&packEqual(wanted,fill));
  function amountIsSingle(label){
   const notes=[...label.matchAll(/\(([^()]*)\)/g)];
   return notes.every(note=>!/\d+\s*(?:병|관|개|ea|팩|세트)|묶음/i.test(note[1]));
  }
 }
 function packVersion(text){
  const marks=[...compact(text).matchAll(/\((신포장|구포장|신|구)\)/g)].map(m=>m[1][0]);
  return new Set(marks).size>1?'혼재':marks[0]||'';
 }
 function saleLabel(name,maker,pack){
  let value=string(name).normalize('NFKC').toLowerCase().replace(/밀리그[램람]/g,'mg').replace(/밀리리터/g,'ml').replace(/(?:캅셀|캡셀)/g,'캡슐');
  if(maker&&value.trim().endsWith(maker))value=value.trim().slice(0,-maker.length);
  value=value.replace(/^(?:품절|생중)\s+/,'').replace(/\((?:신포장|구포장|신|구|인상|규격변경|제약사품절|파랑|otc|ptp|foil|병|포)\)/g,'')
   .replace(/(\d+(?:\.\d+)?)\s*(밀리리터|ml|그램|g|정|캡슐|t|c|포|병|개|매)(?![a-z])/gi,(all,n,u)=>unit(u)===pack.unit&&Number(n)===pack.quantity?'':all)
   .replace(/\s+/g,'');
  return value;
 }
 function saleLabelMatches(r,c){
  const context=r.context,pack=r.package_filter||context?.pack;
  if(r.kind!=='SALE'||!context?.name||!pack||!saleMaker(context.manufacturer)||saleMaker(context.manufacturer)!==saleMaker(c.raw_manufacturer))return false;
  // A request for new packaging cannot be proved by a wholesaler that omits its edition.
  const edition=packVersion(context.name);
  if(edition==='혼재'||(edition||packVersion(c.raw_name))&&edition!==packVersion(c.raw_name))return false;
  const expected=saleLabel(context.name,company(context.manufacturer),pack);
  const supplierLabel=c.list_name||c.raw_name;
  if(context.form&&identity(context.form).form!==identity(supplierLabel).form)return false;
  const actual=saleLabel(supplierLabel,company(c.raw_manufacturer),pack);
  if(!expected||!actual)return false;
  const base=value=>pack.unit==='정'?value.replace(/(?<!서방|속방|장용|저작|발포|코팅|붕해|필름)정$/,''):
   pack.unit==='캡슐'?value.replace(/(?:연질|경질)?캡슐$/,''):pack.unit==='ml'?value.replace(/액$/,''):value;
  if(actual!==expected&&base(actual)!==base(expected))return false;
  if(pack.unit==='캡슐'&&/연질|경질/.test(expected)&&/연질|경질/.test(actual)&&expected!==actual)return false;
  return !context.strength||!strengthOf(context.strength)||strengthOf(context.strength)===strengthOf(c.raw_name+' '+(c.raw_spec||''));
 }
 function supplementSaleResult(request,supplier,result){
  if(request.kind!=='SALE'||request.candidate_filter||result.status!=='MATCH_REVIEW'||result.review_reason||!result.candidates?.length)return result;
  const wanted=request.package_filter||request.context?.pack;
  if(!wanted)return result;
  const market=supplier==='HMP'||supplier==='THESHOP';
  const labelled=result.candidates.filter(c=>c.supplier===supplier&&saleLabelMatches(request,c));
  const matching=labelled.filter(c=>salePackMatches(wanted,c));
  if(!matching.length){
   const seen=[...new Set(result.candidates.map(c=>c.raw_pack).filter(Boolean))];
   if(seen.length&&result.candidates.every(c=>c.package?.quantity&&!salePackMatches(wanted,c)))
    return {...result,review_reason:'요청 '+wanted.quantity+wanted.unit+' 미확인 · 조회된 포장 '+seen.slice(0,3).join(', ')};
   if(packVersion(request.context?.name)&&result.candidates.some(c=>salePackMatches(wanted,c)&&!packVersion(c.raw_name)))
    return {...result,review_reason:'포장 판본 미확인 · '+wanted.quantity+wanted.unit};
   return result;
  }
  const trusted=matching.filter(c=>c.evidence?.fresh_list&&c.evidence.source_consistent&&(!market||c.evidence.detail_confirmed));
  if(!trusted.length||trusted.length!==matching.length)return result;
  const ordered=trusted.filter(c=>c.orderable===true&&!c.explicit_sold_out);
  if(!market&&(trusted.length!==1||!result.source_complete||result.has_more)&&
   !(trusted.length===1&&ordered.length&&packVersion(request.context?.name)))return result;
  if(market&&trusted.length>1&&!trusted.every(c=>c.raw_name===trusted[0].raw_name&&c.raw_pack===trusted[0].raw_pack&&c.raw_manufacturer===trusted[0].raw_manufacturer))return result;
  const priced=c=>c.price_unit==='PACK'&&Number.isFinite(c.price)&&c.price>0;
  const sold=trusted.every(c=>c.explicit_sold_out&&c.orderable!==true)&&(result.source_complete&&!result.has_more||result.availability_basis==='ALL_LISTED_OPTIONS_SOLD');
  // When every offer is sold out there is no purchasable seller to choose for the headline.
  const distinctPrices=new Set(trusted.filter(priced).map(c=>c.price));
  const c=ordered.slice().sort((a,b)=>(priced(a)?a.price:Infinity)-(priced(b)?b.price:Infinity))[0]||trusted[0];
  const status=ordered.length?'AVAILABLE':sold?'SOLD_OUT':priced(c)?'PRICE_ONLY':'MATCH_REVIEW';
  if(status==='MATCH_REVIEW')return result;
  const choices=ordered.map(cartItem).filter(Boolean).sort((a,b)=>a.price-b.price);
  return {...result,status,match_grade:'EXACT',confirmed_pack:c.raw_pack,price:priced(c)&&(!sold||distinctPrices.size===1)?c.price:null,
   seller:!ordered.length&&trusted.length>1?'':c.seller,cart_ready:ordered.length>0&&c.cart_ready,cart_item:ordered.length?cartItem(c):null,
   cart_offers:choices.length>1?choices:[],selected_source_id:c.source_id||null};
 }
 // PMIT sometimes puts the supplying wholesaler in the manufacturer column.
 // Use the verified immediate-release brand and the separate pack/strength fields.
 const tylenolMaker=v=>/^(?:켄뷰코리아(?:판|판매)?(?:\(구[.,]?한국존슨앤드존슨판매\))?|한국존슨앤드존슨(?:판매)?|한국얀센|얀센)(?:유한회사|\(유\))?$/.test(company(v));
 function verifiedBrandPack(r,c){
  const p=r.package_filter||r.context?.pack, n=compact(r.context?.name||r.query_text);
  if(r.kind!=='SALE'||p?.unit!=='정'||p.content||!packEqual(p,c.package)||c.package.unit!=='정'||!tylenolMaker(c.raw_manufacturer))return false;
  if(!/^타이레놀정500mg(?:\d+(?:정|t)(?:입)?)?$/.test(n)||r.context?.strength&&strengthOf(r.context.strength)!=='500mg')return false;
  if(r.context?.pack&&!packEqual(r.context.pack,p))return false;
  let name=compact(c.raw_name).replace(/밀리그[램람]/g,'mg')
    .replace(/(?:한국존슨앤드존슨(?:판매)?|켄뷰코리아판매)$/, '')
    .replace(/\((?:존슨|성인용|otc|ptp|병|대용량|아세트아미노펜)\)/g,'');
  const count=name.match(/(\d+)(?:정|t)(?:입)?$/);
  if(count){if(Number(count[1])!==p.quantity)return false;name=name.slice(0,count.index);}
  const spec=compact(c.raw_pack).match(/^(\d+(?:\.\d+)?)(mg)?\/(\d+)(?:정|t)(?:\([^()]*\))?$/);
  if(spec&&(Number(spec[1])!==500||Number(spec[3])!==p.quantity))return false;
  if(c.package.content && !(spec && c.package.content==='0.5g'))return false;
  if(name==='타이레놀정500mg')return true;
  return name==='타이레놀정' && !!spec && (!!spec[2]||c.supplier==='BOKSAN');
 }
 function saleRowMatches(r,supplier,row){const c=candidate(supplier,row);return r.kind==='SALE'&&(verifiedBrandPack(r,c)||compatible(r,c)||saleLabelMatches(r,c)&&salePackMatches(r.package_filter||r.context?.pack,c));}
 function cartItem(c){
  if(!c?.orderable||c.explicit_sold_out||c.price_unit!=='PACK'||c.price===null||!c.evidence.fresh_list||!c.evidence.source_consistent)return null;
  return {name:c.raw_name,pack:c.raw_pack,manufacturer:c.raw_manufacturer,price:c.price,seller:c.seller,source_id:c.source_id||c.code_fields.local_code||null,
   ...(c.supplier==='HMP'&&c.hmp_item_code?{hmp_item_code:c.hmp_item_code}:{}),
   ...(c.supplier==='THESHOP'&&c.list_name?{list_name:c.list_name}:{}),
   ...(c.supplier==='THESHOP'&&c.raw_spec&&c.raw_spec!=='-'?{spec:c.raw_spec}:{}),
   ...(c.supplier==='THESHOP'&&c.code_fields?.insurance_code?{insurance_code:c.code_fields.insurance_code}:{}),
   ...(c.min_order>1?{min_order:c.min_order}:{}),...(c.order_step>1?{order_step:c.order_step}:{})};
 }
 function dispenseIdentity(request,c){
  const expected=request.context||{},code=expected.code||request.query_text;
  if(!/^\d{9}$/.test(code)||c.code_fields?.insurance_code!==code)return false;
  // PMIT can repeat the dose after "_(". Names and pack labels vary by shop.
  // A product's own insurance code identifies it unless an explicit dose or
  // formulation on the row contradicts the requested medicine.
  function labelledDose(name){
   const label=string(name).split(/_\s*\(/)[0].normalize('NFKC').toLowerCase()
    .replace(/마이크로그[램람]|[μµ]g/g,'mcg').replace(/밀리그[램람]/g,'mg').replace(/밀리리터/g,'ml')
    .replace(/(?:캅셀|캡셀|캅슐)/g,'캡슐');
   const expanded=label.replace(/((?:\d+(?:\.\d+)?\s*\/\s*)+\d+(?:\.\d+)?)\s*(mcg|mg|g)(?![a-z])/g,
    (_,amounts,u)=>amounts.split('/').map(n=>n.trim()+u).join('/'));
   const form=label.replace(/\([^()]*\)/g,' ').match(/(캡슐|시럽|현탁액|연고|크림|과립|정|산|액)(?=$|[\d\s([_/-])/u)?.[1];
   const release=label.includes('서방')?'서방':label.includes('속방')?'속방':null;
   return {strength:strengthOf(expanded),form,release};
  }
  const source=labelledDose(expected.name),actual=labelledDose(c.raw_name);
  if(c.supplier==='BOKSAN'&&source.strength.includes('+')&&actual.strength&&!actual.strength.includes('+')){
   // Boksan splits a two-component dose across the name and the 'dose/count' column.
   const spec=compact(c.raw_pack).match(/^(\d+(?:\.\d+)?)(mg|mcg|g)?\/\d+(?:t|c|정|캡슐)(?:\([^()]*\))?$/);
   const doses=source.strength.split('+'),units=doses.map(d=>d.match(/(mg|mcg|g)$/)?.[0]);
   if(spec&&doses.length===2&&units[0]&&units[0]===units[1]&&doses[0]===actual.strength&&
      (spec[2]||/mg\s*$/i.test(c.raw_name)&&units[0]==='mg')){
    actual.strength+='+'+strengthOf(spec[1]+(spec[2]||'mg'));
   }
  }
  return ['strength','form','release'].every(key=>!source[key]||!actual[key]||source[key]===actual[key]);
 }
 function displayPack(name,raw){
  if(!/^(?:1\s*)?(?:EA|개)$/i.test(string(raw)))return string(raw);
  const counts=[...string(name).matchAll(/(?:^|[\s(])(\d+\s*(?:정|캡슐|T|C|포|병|매))(?=$|[\s)])/gi)];
  return counts.length===1?counts[0][1]+' ('+raw+')':string(raw);
 }
 function dispenseResult(request,supplier,observation){
  if(!['OK','AVAILABLE','MATCH_REVIEW','SOLD_OUT','PRICE_ONLY'].includes(observation.status)||!observation.candidates?.length)return observation;
  const scoped=request.candidate_filter?.supplier===supplier?request.candidate_filter:null;
  const pool=observation.candidates.filter(c=>(!request.package_filter||packEqual(request.package_filter,c.package))&&
   (!scoped||(!scoped.source_id||scoped.source_id===c.source_id)&&(!scoped.row_fingerprint||scoped.row_fingerprint===c.row_fingerprint)));
  let code=request.context?.code||request.query_text;
  const directCode=/^\d{9}$/.test(code);
  if(!directCode&&scoped&&pool.length===1)code=pool[0].code_fields?.insurance_code;
  const coded=/^\d{9}$/.test(code||'')?pool.filter(c=>c.code_fields?.insurance_code===code):[];
  const market=supplier==='HMP'||supplier==='THESHOP';
  const expected=directCode?request:{...request,context:{...request.context,code}};
  const verified=coded.filter(c=>dispenseIdentity(expected,c)&&c.evidence?.fresh_list===true&&c.evidence.source_consistent===true&&(!market||c.evidence.detail_confirmed===true));
  const base={...observation,status:'MATCH_REVIEW',match_grade:'REVIEW',price:null,unit:null,price_unit:null,package_offers:[],
   confirmed_pack:null,seller:'',cart_item:null,cart_offers:[],cart_ready:false,selected_candidate:false,review_reason:undefined};
  if(scoped&&pool.length!==1)return {...base,review_reason:'선택한 포장·판매처가 이번 도매 응답에서 한 건으로 확인되지 않았습니다.'};
  if(!verified.length)return !directCode?{...base,review_reason:'보험코드 확인 필요 · 도매 후보에서 상품을 선택하세요.'}:base;
  const packages=new Map(),purchases=new Map();
  const available=verified.filter(c=>c.orderable===true&&!c.explicit_sold_out);
  for(const c of verified){
   const pack=displayPack(c.raw_name,c.raw_pack),price=c.price_unit==='PACK'&&Number.isFinite(c.price)&&c.price>0?c.price:null;
   const status=c.orderable===true&&!c.explicit_sold_out?'AVAILABLE':c.explicit_sold_out&&c.orderable!==true?'SOLD_OUT':'UNVERIFIED';
   if(pack){
    const key=JSON.stringify([pack,price]);
    const existing=packages.get(key);
    if(!existing)packages.set(key,{pack,price,status,...(status==='UNVERIFIED'&&c.stock_signal==='ZERO'?{stock_signal:'ZERO'}:{})});
    else {
     if(status==='AVAILABLE'||existing.status==='SOLD_OUT'&&status==='UNVERIFIED')existing.status=status;
     if(status!=='UNVERIFIED'||c.stock_signal!=='ZERO')delete existing.stock_signal;
    }
   }
   const item=status==='AVAILABLE'&&pack?cartItem(c):null;
   if(item)purchases.set(JSON.stringify(item),item);
  }
  const offers=[...packages.values()],choices=[...purchases.values()];
  const allSold=verified.every(c=>c.explicit_sold_out&&c.orderable!==true)&&verified.length===coded.length&&
   (scoped||observation.source_complete===true&&!observation.has_more&&pool.every(c=>c.code_fields?.insurance_code));
  const status=available.length?'AVAILABLE':allSold?'SOLD_OUT':offers.some(o=>o.price!==null)?'PRICE_ONLY':'MATCH_REVIEW';
  return {...base,status,match_grade:status==='MATCH_REVIEW'?'REVIEW':'EXACT',package_offers:offers,
   price:offers.length===1?offers[0].price:null,price_unit:offers.length===1&&offers[0].price!==null?'PACK':null,
   confirmed_pack:offers.length===1?offers[0].pack:null,cart_ready:available.some(c=>c.cart_ready),
   cart_item:choices[0]||null,cart_offers:choices.length>1?choices:[],seller:choices.length===1?choices[0].seller:'',
   selected_source_id:scoped?verified[0].source_id:null,selected_candidate:!!scoped,
   ...(scoped?{confirmed_candidate:{name:verified[0].raw_name,pack:verified[0].raw_pack,manufacturer:verified[0].raw_manufacturer}}:{})};
 }
 function compatible(r,c){const expected=r.context||{},wanted=matchingName(expected.name||r.query_text),got=matchingName(c.raw_name),code=expected.code||r.query_text;
  if(verifiedBrandPack(r,c))return true;
  if(r.kind==='DISPENSE'&&/^\d{9}$/.test(code)){
   return dispenseIdentity(r,c)&&(!r.package_filter||packEqual(r.package_filter,c.package));
  }
  else if(wanted.name_key!==got.name_key)return false;
  const wantedStrength=expected.strength?strengthOf(expected.strength):wanted.strength;const wantedForm=expected.form?identity(expected.form).form:wanted.form;if(wantedStrength&&wantedStrength!==got.strength)return false;if(wantedForm&&got.form&&wantedForm!==got.form)return false;
  const pack=r.package_filter||(r.kind==='SALE'?expected.pack:null);if(pack&&!packEqual(pack,c.package))return false;return true;
 }
 function corroborateSaleRows(request,results,allowSeed=()=>true){
  const ctx=request.context||{},pack=request.package_filter||ctx.pack,maker=company(ctx.manufacturer);
  if(request.kind!=='SALE'||!pack||!maker||!ctx.name)return results;
  const seeds=new Map(),contents=new Set();
  if(pack.content)contents.add(pack.content);
  function trustworthy(r,c){
   return c.supplier===r.wholesale_id&&/^\d{9}$/.test(c.code_fields?.insurance_code)&&c.evidence?.fresh_list&&c.evidence.source_consistent&&
    (!['HMP','THESHOP'].includes(r.wholesale_id)||c.evidence.detail_confirmed)&&
    maker===company(c.raw_manufacturer)&&packEqual(pack,c.package);
  }
  for(const r of results){
   if(r.mode!=='LIVE'||r.selected_candidate||!allowSeed(r.wholesale_id)||!['AVAILABLE','MATCH_REVIEW','PRICE_ONLY','SOLD_OUT'].includes(r.status))continue;
   for(const c of r.candidates||[]){
    if(!trustworthy(r,c)||!compatible(request,c))continue;
    const code=c.code_fields.insurance_code;
    if(!seeds.has(code))seeds.set(code,new Set());
    seeds.get(code).add(r.wholesale_id);
    if(c.package.content)contents.add(c.package.content);
   }
  }
  if(seeds.size!==1||contents.size>1)return results;
  const [[code,stations]]=seeds;
  if(stations.size<2)return results;
  const productName=v=>matchingName(string(v).replace(/(?:캅셀|캡셀|캅슐)/g,'캡슐')).name_key;
  const base=productName(ctx.name);
  const brand=base.replace(/(?:구강붕해정|서방정|연질캡슐|경질캡슐|현탁액|내복액|캡슐|시럽|연고|크림|정|액|산)$/,'');
  const name=compact(ctx.name);
  // Numeric amounts without units can be brand variants. Preserve them in the brand.
  function sameLabel(c){
   let label=compact(c.raw_name).replace(/밀리그[램람]/g,'mg').replace(/(?:캅셀|캡셀)/g,'캡슐');
   label=label.replace(/\((?:스틱|병|포|ptp|foil|\d+배수로주문)\)/g,'');
   if(label.endsWith(maker))label=label.slice(0,-maker.length);
   const volume=label.match(/(\d+(?:\.\d+)?)ml(?=$|\d)/);
   if(volume&&!name.includes(volume[0])){
    if(!contents.has(Number(volume[1])+'ml'))return false;
    label=label.replace(volume[0],'');
   }
   const candidateName=productName(label);
   return candidateName===base||brand.length>=2&&candidateName===brand;
  }
  return results.map(r=>{
   if(r.status!=='MATCH_REVIEW'||r.mode!=='LIVE'||r.review_reason||!allowSeed(r.wholesale_id))return r;
   const eligible=(r.candidates||[]).filter(c=>trustworthy(r,c)&&c.code_fields.insurance_code===code&&
    (!c.package.content||contents.has(c.package.content))&&sameLabel(c)&&
    dispenseIdentity({context:{name:ctx.name,code}},c));
   if(eligible.length!==1)return r;
   const c=eligible[0],ordered=c.orderable===true&&!c.explicit_sold_out;
   const price=c.price_unit==='PACK'&&Number.isFinite(c.price)&&c.price>0?c.price:null;
   const sold=c.explicit_sold_out&&c.orderable!==true&&r.source_complete&&!r.has_more;
   if(!ordered&&!sold&&price===null)return r;
   return {...r,status:ordered?'AVAILABLE':sold?'SOLD_OUT':'PRICE_ONLY',match_grade:'EXACT',
    price,confirmed_pack:c.raw_pack,cart_ready:ordered&&c.cart_ready,cart_item:ordered?cartItem(c):null,selected_source_id:c.source_id||null,seller:c.seller};
  });
 }
 function selectResult(r,supplier,result){
  const selected=selectObservation(r,supplier,result);
  return supplementSaleResult(r,supplier,selected);
 }
 function selectObservation(r,supplier,result){const rows=Array.isArray(result.rows)?result.rows.slice(0,200):[],allCandidates=rows.filter(x=>x&&typeof x==='object').map(row=>candidate(supplier,row)),candidates=r.package_filter?allCandidates.filter(c=>r.kind==='SALE'?salePackMatches(r.package_filter,c):packEqual(r.package_filter,c.package)):allCandidates;const full=result.source_complete===true&&!result.has_more&&(result.rows?.length||0)<=200&&(!Number.isInteger(result.total_count)||result.total_count===rows.length),filter=r.candidate_filter?.supplier===supplier?r.candidate_filter:null;
  const out={status:result.status,price:null,match_grade:'NONE',candidates,source_complete:full,has_more:!!result.has_more||!full,total_count:Number.isInteger(result.total_count)?result.total_count:full?rows.length:undefined,price_basis:'UNKNOWN'};
  if(supplier==='THESHOP'&&result.availability_basis==='ALL_LISTED_OPTIONS_SOLD')out.availability_basis=result.availability_basis;
  if(!['OK','NO_RESULT'].includes(result.status))return {...out,candidates:[]};if(result.status==='NO_RESULT'&&rows.length)return {...out,status:'FETCH_FAILED',candidates:[]};
  if(!candidates.length){if(filter)return {...out,status:'MATCH_REVIEW',review_reason:'선택한 후보가 이번 도매 응답에 없습니다.'};out.status=full?(supplier==='GEOYOUNG'&&r.kind!=='QUERY'&&!rows.length?'SOLD_OUT':'NO_RESULT'):'MATCH_REVIEW';if(out.status==='SOLD_OUT')out.availability_basis='EMPTY_SEARCH_RULE';return out;}
  if(r.kind==='DISPENSE')return dispenseResult(r,supplier,out);
  const matching=candidates.filter(c=>filter?((!filter.source_id||c.source_id===filter.source_id)&&(!filter.row_fingerprint||c.row_fingerprint===filter.row_fingerprint)):compatible(r,c));
  out.status='MATCH_REVIEW';out.match_grade='REVIEW';
  const context=r.context||{};
  const market=supplier==='HMP'||supplier==='THESHOP';
  if(market && r.kind==='SALE' && !filter){
   const offers=matching.filter(c=>c.seller && c.orderable && !c.explicit_sold_out && c.evidence.fresh_list && c.evidence.source_consistent && c.evidence.detail_confirmed && (verifiedBrandPack(r,c)||(context.manufacturer&&company(context.manufacturer)===c.identity.manufacturer_key && (r.package_filter||context.pack))));
   if(offers.length){
    const best=offers.reduce((a,b)=>b.price_unit==='PACK'&&b.price!==null&&(a.price_unit!=='PACK'||a.price===null||b.price<a.price)?b:a);
    const alternatives=offers.filter(c=>c.raw_name===best.raw_name&&c.raw_pack===best.raw_pack&&c.raw_manufacturer===best.raw_manufacturer)
      .map(cartItem).filter(Boolean).sort((a,b)=>a.price-b.price);
    return {...out,status:'AVAILABLE',match_grade:'EXACT',seller:best.seller,cart_ready:best.cart_ready,cart_item:cartItem(best),
     ...(alternatives.length>1?{cart_offers:alternatives}:{}),
     price:best.price_unit==='PACK'?best.price:null,confirmed_pack:best.raw_pack,selected_source_id:best.source_id||null,offer_fingerprint:best.row_fingerprint};
   }
  }
  if(matching.length!==1)return filter?{...out,review_reason:matching.length?'같은 식별정보를 가진 후보가 여러 개입니다.':'선택한 후보의 상품·포장·판매처가 새 조회와 일치하지 않습니다.'}:out;
  const c=matching[0],observedSaleOffer=verifiedBrandPack(r,c)&&!market&&c.orderable===true&&!c.explicit_sold_out&&c.price_unit==='PACK'&&c.price!==null;
  if(!full&&!filter&&!observedSaleOffer)return out;
  let enough=!!filter;
  if(filter&&r.kind==='SALE'&&!compatible(r,c)){
   const pack=r.package_filter||context.pack;
   if(!pack||!packEqual(pack,c.package))return {...out,review_reason:'선택한 후보의 포장이 검색한 포장과 다릅니다.'};
   if(!c.evidence.fresh_list||!c.evidence.source_consistent)return {...out,review_reason:'도매의 최신 목록과 상세를 대조하지 못했습니다.'};
   const packPrice=c.price_unit==='PACK'?c.price:null;
   if(!c.orderable&&!c.explicit_sold_out&&packPrice===null)return {...out,review_reason:'도매에서 선택한 후보의 주문 상태와 포장가를 제공하지 않았습니다.'};
  return {...out,status:'CANDIDATE_CONFIRMED',match_grade:'CANDIDATE',selected_candidate:true,selected_source_id:c.source_id||null,seller:c.seller,cart_ready:c.cart_ready,cart_item:cartItem(c),
    confirmed_candidate:{name:c.raw_name,pack:c.raw_pack,manufacturer:c.raw_manufacturer},
    candidate_offer:{status:c.explicit_sold_out?'SOLD_OUT':c.orderable?'AVAILABLE':'PRICE_ONLY',price:packPrice,...(c.stock_signal==='ZERO'?{stock_signal:'ZERO'}:{})}};
  }
  if(!filter&&r.kind==='SALE')enough=verifiedBrandPack(r,c)||(compatible(r,c)&&!!(r.package_filter||context.pack)&&!!context.manufacturer&&company(context.manufacturer)===c.identity.manufacturer_key);
  if(!enough||!c.evidence.fresh_list||!c.evidence.source_consistent)return filter?{...out,review_reason:'도매의 최신 목록과 상세를 대조하지 못했습니다.'}:out;
  const price=c.price_unit==='PACK'?c.price:null;
  if(price===null&&!c.explicit_sold_out&&c.orderable!==true)return filter?{...out,review_reason:'도매에서 선택한 상품의 주문 상태와 단가를 제공하지 않았습니다.'}:out;return {...out,match_grade:'EXACT',seller:c.seller,cart_ready:c.cart_ready,cart_item:cartItem(c),selected_source_id:c.source_id||null,price,status:c.explicit_sold_out?'SOLD_OUT':c.orderable===true?'AVAILABLE':'PRICE_ONLY',unit:null,selected_candidate:!!filter,...(filter?{confirmed_candidate:{name:c.raw_name,pack:c.raw_pack,manufacturer:c.raw_manufacturer}}:{})};
 }
 function selectHmpDetail(target,row){
  return !target.dispatchEvent(new CustomEvent('onnuri-hmp-select-product',{cancelable:true,detail:JSON.stringify({
   rowId:row.rowId,id:row.source_product_id,name:row.name,pack:row.pack,manufacturer:row.manufacturer
  })}));
 }
 // Baekje renders both layouts in the same session. Sort icons can be
 // adjacent to a label. Keep search and cart on the same verified schema.
 function baekjeColumns(header){
  const labels=Array.from(header?.children||[],cell=>compact(cell.innerText).replace(/arrow_(?:upward|downward)$/,''));
  const shape=labels.join('|');
  if(shape!=='보험코드|품목|규격|수량|담기|재고|제약회사|단가|반품|이력|관심'&&
     shape!=='보험코드|품목|규격|제약회사|단가|재고|수량|담기|반품|이력|관심')return null;
  return {maker:labels.indexOf('제약회사'),price:labels.indexOf('단가'),quantity:labels.indexOf('수량'),add:labels.indexOf('담기')};
 }
 return {SUPPLIERS,normalizeRequest,fromProduct,planQueries,parsePack,identity,rowFingerprint,candidate,selectResult,dispenseIdentity,dispenseResult,corroborateSaleRows,packEqual,saleRowMatches,supplementSaleResult,salePackMatches,saleMaker,displayPack,shopStock,selectHmpDetail,baekjeColumns};
});









