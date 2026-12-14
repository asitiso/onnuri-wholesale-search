'use strict';
const fs=require('node:fs'),path=require('node:path');
const {zipSync}=require('fflate');
const root=path.join(__dirname,'..'),output=path.join(root,'dist');
fs.mkdirSync(output,{recursive:true});
for(const file of ['index.html','style.css','app.js','engine.js','otc.js'])fs.copyFileSync(path.join(root,'public',file),path.join(output,file));
fs.copyFileSync(path.join(root,'chrome-extension/product-core.js'),path.join(output,'product-core.js'));
fs.copyFileSync(path.join(root,'catalog/public.json'),path.join(output,'catalog.json'));
fs.writeFileSync(path.join(output,'suppliers.json'),JSON.stringify(require('../src/supplier-directory.cjs')));
const files={};
for(const file of fs.readdirSync(path.join(root,'chrome-extension'))){
 if(!/^[\w-]+\.(?:js|html|css|json)$/.test(file))continue;
 files[file]=fs.readFileSync(path.join(root,'chrome-extension',file));
}
fs.writeFileSync(path.join(output,'onnuri-chrome.zip'),zipSync(files,{level:9}));
console.log('직원 검색 화면과 Chrome 확장 '+JSON.parse(files['manifest.json']).version+' 준비 완료');
