// Opens the files of this build in memory. Nothing opened here is stored.
const scope=self.registration.scope
let ready=null,open=null
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
async function unlock(key,data){
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12)},key,data.subarray(12)))
}
async function take(id,cache){
 // A phone on the move drops a request now and then: ask twice more before giving up.
 for(let i=0;;i++)try{
  const res=await fetch(id==='index'?scope+'d/index':new URL('../d/'+id,scope).href,{cache})
  if(!res.ok)throw Error('HTTP '+res.status)
  return new Uint8Array(await res.arrayBuffer())
 }catch(x){
  if(i>1||id==='index')throw x
  await new Promise(r=>setTimeout(r,500+1000*i))
 }
}
async function start(text){
 const key=await crypto.subtle.importKey('raw',unb64(text),'AES-GCM',false,['decrypt'])
 const files=JSON.parse(new TextDecoder().decode(await unlock(key,await take('index','no-cache'))))
 open={key,files};return open
}
// A new page gets the newest build, even from a worker that opened an older one.
function renew(){
 const {key}=open
 return Promise.race([take('index','no-cache').then(d=>unlock(key,d)).then(d=>{open={key,files:JSON.parse(new TextDecoder().decode(d))}}),new Promise(r=>setTimeout(r,2500))]).catch(()=>{})
}
self.addEventListener('install',()=>self.skipWaiting())
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('message',e=>{
 const text=e.data?.unlock
 if(!text||!e.source?.url?.startsWith(scope))return
 const job=start(text);ready=job;job.catch(()=>{if(ready===job)ready=null})
 e.waitUntil(job.then(()=>e.ports[0]?.postMessage('ok'),x=>e.ports[0]?.postMessage(x?.name==='TypeError'||/HTTP/.test(x?.message)?'net':'no')))
})
// The browser may stop this worker at any time. An open page still has the key.
async function opened(){
 if(open)return open
 if(ready)return ready
 for(let i=0;i<20;i++){
  for(const c of await self.clients.matchAll({type:'window',includeUncontrolled:true}))c.postMessage('locked')
  for(let j=0;j<10;j++){await new Promise(r=>setTimeout(r,25));if(open)return open}
 }
 throw Error('locked')
}
async function serve(req,name){
 const {key,files}=await opened(),item=files[name]
 if(!item)return new Response('',{status:404})
 const [id,type,zipped]=item
 let body=await unlock(key,await take(id,'default'))
 if(zipped)body=new Uint8Array(await new Response(new Blob([body]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
 const headers={'Content-Type':type,'Cache-Control':'no-store','Content-Length':String(body.length),'Accept-Ranges':'bytes'}
 const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.get('Range')||'')
 if(range&&(range[1]||range[2])){
  const n=body.length,from=range[1]?+range[1]:Math.max(0,n-range[2]),to=range[1]&&range[2]?Math.min(+range[2],n-1):n-1
  headers['Content-Range']='bytes '+from+'-'+to+'/'+n;body=body.subarray(from,to+1);headers['Content-Length']=String(body.length)
  return new Response(body,{status:206,headers})
 }
 return new Response(req.method==='HEAD'?null:body,{headers})
}
// A page that could not be fetched says so and offers the way on, instead of a white sheet.
const lost=()=>new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>超实羽毛球</title>
<style>html,body{height:100%;margin:0;background:#0e1c2c;color:#e8f1ff;font:17px/1.7 -apple-system,"PingFang SC",sans-serif;overflow:hidden}#page{position:fixed;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:18px}b{font-size:24px}button{font:inherit;font-weight:700;border:0;border-radius:14px;padding:11px 30px;margin:0 6px;background:#d9ff5a;color:#102122}button+button{background:#22344c;color:#e8f1ff}
@media(orientation:portrait) and (pointer:coarse){#page{inset:auto;left:0;top:0;width:100vh;height:100vw;width:100dvh;transform-origin:0 0;transform:translateX(100vw) rotate(90deg)}}</style>
<div id="page"><div><b>网络断了</b><br>连上网以后，点“重试”接着玩</div><div><button id="again">重试</button><button id="home">回首页</button></div></div>
<script>const again=()=>location.reload();document.getElementById('again').onclick=again;document.getElementById('home').onclick=()=>location.replace('./');addEventListener('online',again);
navigator.serviceWorker?.addEventListener('message',e=>{if(e.data!=='locked')return;const k=sessionStorage.getItem('yujing.link:'+new URL('./',location.href).pathname);if(k)e.source.postMessage({unlock:k},[new MessageChannel().port2])})</script></html>`,{status:503,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})
self.addEventListener('fetch',e=>{
 const {request:req}=e,url=new URL(req.url)
 if(!url.href.startsWith(scope)||!['GET','HEAD'].includes(req.method))return
 const name=decodeURIComponent(url.origin+url.pathname).slice(scope.length)||'index.html'
 if(name.startsWith('d/')||name==='sw.js')return
 // Without the key every page is the public one, which asks for the full link.
 if(req.mode==='navigate'&&!open){e.respondWith(fetch(scope,{cache:'no-cache'}));return}
 e.respondWith((req.mode==='navigate'?renew():Promise.resolve()).then(()=>serve(req,name)).catch(x=>req.mode==='navigate'?lost():new Response(String(x?.message||x),{status:503})))
})
