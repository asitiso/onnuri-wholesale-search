(function(root){
 'use strict';
 const spelling=s=>s.replace(/(?:캅셀|캡셀|캅슐)/g,'캡슐').replace(/밀리그[램람]/g,'mg').replace(/마이크로그[램람]|[μµ]g/g,'mcg').replace(/밀리리터/g,'ml')
  .replace(/((?:\d+(?:\.\d+)?\/)+\d+(?:\.\d+)?)(mcg|mg|g)(?![a-z])/g,(_,amounts,u)=>amounts.split('/').map(n=>n+u).join('/'));
 const normalize=s=>spelling(String(s??'').normalize('NFKC').toLowerCase()).replace(/[\s()_·,]/g,'');
 // Keep digits in the brand (e.g. a series number). Only rewrite a unit
 // following a number. Do not change dispensing codes or the original label.
 function saleText(value){
  const s=String(value??'').normalize('NFKC').toLowerCase().replace(/캅셀|캡셀|캅슐/g,'캡슐')
   .replace(/마이크로그[람램]|[μµ]g/g,'mcg').replace(/밀리그[람램]/g,'mg').replace(/밀리리터/g,'ml')
   .replace(/(\d)\s*그[람램]/g,'$1g').replace(/(\d)\s*(mg|mcg|ml|g|%|캡슐|정|병|개|매|포|관|통|앰플)(?![a-z])(?:입)?/g,'$1$2');
  return s.replace(/(\d)\s*(tab|cap|cp|ea|t|c|p)(?![a-z])(?:입)?/g,(_,n,u)=>n+({tab:'정',t:'정',c:'캡슐',cp:'캡슐',cap:'캡슐',p:'포',ea:'개'})[u]);
 }
 function product(row,type,id){
  const name=String(row.name??'').trim(), n=normalize(name);
  const strengths=[...n.matchAll(/\d+(?:\.\d+)?(?:mcg|mg|g|%)(?:\/\d+(?:\.\d+)?(?:ml|g))?/g)].map(m=>m[0]);
  const packs=[...n.matchAll(/(\d+(?:\.\d+)?)(캡슐|정|포|병|매|ml|g)(?:입)?/g)].filter(m=>!strengths.some(s=>s===m[0]) && !(m[2]==='g'));
  const pack=packs.length===1?{quantity:Number(packs[0][1]),unit:packs[0][2]}:null;
  let base=n;
  for(const s of strengths)base=base.replace(s,'');
  for(const p of packs)base=base.replace(p[0],'');
  const code=String(row.code??'').trim();
  return {id,type,name,normalized:n,base,strength:strengths.join('|'),pack,manufacturer:String(row.manufacturer??''),internal_code:type==='SALE'?code:'',code:type==='DISPENSE'?code:'',minimum_unit:row.minimum_unit||(/정/.test(name)?'정':/캡슐/.test(name)?'캡슐':null),review: type==='SALE'&&!pack};
 }
 function distance(a,b){const row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let prev=row[0];row[0]=i;for(let j=1;j<=b.length;j++){const old=row[j];row[j]=Math.min(row[j]+1,row[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}return row[b.length];}
 function search(products,query){const q=normalize(saleText(query));if(!q)return [];
  // Numeric codes remain exact. Candidate filtering never changes price matching.
  if(/^\d+$/.test(q))return products.filter(p=>p.code===q).slice(0,40).map(product=>({product,rank:0,suggestion:false}));
  const parts=saleText(query).trim().split(/[\s×*]+/).filter(Boolean).flatMap(word=>normalize(word).split(/(?<=[가-힣a-z])(?=\d+(?:\.\d+)?(?:\/\d|mcg|mg|ml|g|%|캡슐|정|포|병|매))/i)),terms=[];
  if(!parts.length)return [];
  for(let i=0;i<parts.length;i++){let term=parts[i];if(/^\d+(?:\.\d+)?$/.test(term)&&/^(?:mcg|mg|g|ml|%|캡슐|정|포|병|매)$/.test(parts[i+1]||''))term+=parts[++i];terms.push(term);}
  const numeric=/^(\d+(?:\.\d+)?)(mcg|mg|g|ml|%|캡슐|정|포|병|매)?$/;
  function contains(name,term){const wanted=term.match(numeric);if(!wanted){
   if(/^\d+(?:\.\d+)?(?:\/\d+(?:\.\d+)?)+$/.test(term)){
    const groups=name.match(/\d+(?:\.\d+)?(?:(?:mcg|mg|g)?\/\d+(?:\.\d+)?)+/g)||[];
    return groups.some(group=>group.replace(/mcg|mg|g/g,'')===term);
   }
   // A slash strength such as 5mg/10mg must not occur inside 15mg/10mg.
   for(let i=name.indexOf(term);i!==-1;i=name.indexOf(term,i+1))
    if((!/^\d/.test(term)||!/[\d.]/.test(name[i-1]||''))&&(!/\d$/.test(term)||!/[\d.]/.test(name[i+term.length]||'')))return true;
   return false;}
   return [...name.matchAll(/(\d+(?:\.\d+)?)(mcg|mg|ml|g|%|캡슐|정|포|병|매)?/g)].some(m=>Number(m[1])===Number(wanted[1])&&(!wanted[2]||m[2]===wanted[2]));}
  const constrained=terms.some(t=>numeric.test(t)||/^\d/.test(t)),direct=[];
  for(const p of products){const name=p.type==='SALE'?p.saleIndex||normalize(saleText(p.name)):p.name.includes('_')?normalize(p.name.split('_')[0]):spelling(p.normalized);
   if(q!==p.normalized&&!terms.every(t=>contains(name,t)))continue;
   let rank=q===p.normalized||name===q?1:name.startsWith(q)?2:name.includes(q)?3:4;
   direct.push({product:p,rank,suggestion:false});
  }
  if(direct.length)return direct.sort((a,b)=>a.rank-b.rank||a.product.name.localeCompare(b.product.name,'ko')).slice(0,40);
  if(q.length<3||constrained)return [];
  return products.map(p=>({product:p,rank:distance(q,spelling(p.base).slice(0,q.length)),suggestion:true})).filter(r=>r.rank<=1).sort((a,b)=>a.rank-b.rank).slice(0,12);
 }
 function match(a,b){
  if(!a||!b||a.type!==b.type)return 'REVIEW';
  if(a.type==='DISPENSE'&&/^\d{9}$/.test(a.code)){
   const core=root.ProductCore||(typeof module!=='undefined'&&require('../chrome-extension/product-core.js'));
   return core?.dispenseIdentity({context:a},{raw_name:b.name,code_fields:{insurance_code:b.code}})?'EXACT':'REVIEW';
  }
  if(!a.base||a.base!==b.base||a.strength!==b.strength)return 'REVIEW';
  if(a.manufacturer&&b.manufacturer&&normalize(a.manufacturer)!==normalize(b.manufacturer))return 'REVIEW';
  if(a.type==='DISPENSE')return a.code&&a.code===b.code?'EXACT':'REVIEW';
  return a.pack&&b.pack&&a.pack.quantity===b.pack.quantity&&a.pack.unit===b.pack.unit?'EXACT':'REVIEW';
 }
 function eligible(r){return r.status==='AVAILABLE'&&r.match_grade==='EXACT'&&Number.isFinite(r.price)&&r.price>0;}
 function minimum(type,rows){if(type!=='SALE')return null;const r=rows.filter(eligible);if(!r.length||r.some(x=>!x.price_basis||x.price_basis==='UNKNOWN')||new Set(r.map(x=>x.price_basis)).size!==1)return null;return Math.min(...r.map(x=>x.price));}
 const api={normalize,saleText,product,search,match,minimum,eligible};if(typeof module!=='undefined')module.exports=api;else root.Engine=api;
})(typeof globalThis!=='undefined'?globalThis:this);
