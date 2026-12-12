const suppliers = [
  ['BAEKJE', '백제', 'https://ibjp.co.kr/dist/comOrd'],
  ['BOKSAN', '복산', 'https://wos.nicepharm.com/Service/Order/Order.asp?mn=1'],
  ['GEOYOUNG', '지오영', 'https://bpm.geoweb.kr/'],
  ['SEHWA', '세화', 'https://esehwa.co.kr/contents/order/order.asp'],
  ['SAMWON', '삼원', 'https://www.pharmbox.co.kr/'],
  ['GEOPHARM', '지오팜', 'https://orderpharm.geo-pharm.com/pharmorder/order.php'],
  ['HMP', 'HMP', 'https://www.hmpmall.co.kr/home.do'],
  ['THESHOP', '더샵', 'https://the.shop.co.kr/contents/search?searchKey=all']
].map(([id,name,site_url])=>({id,name,site_url}));
module.exports=suppliers;
