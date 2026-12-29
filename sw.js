// Opens the files of this build in memory. Nothing opened here is stored.
const scope=self.registration.scope
let ready=null,open=null
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0))
async function unlock(key,data){
 return new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:data.subarray(0,12)},key,data.subarray(12)))
}
async function take(id,cache){
 const res=await fetch(scope+'d/'+id,{cache})
 if(!res.ok)throw Error('HTTP '+res.status)
 return new Uint8Array(await res.arrayBuffer())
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
self.addEventListener('fetch',e=>{
 const {request:req}=e,url=new URL(req.url)
 if(!url.href.startsWith(scope)||!['GET','HEAD'].includes(req.method))return
 const name=decodeURIComponent(url.origin+url.pathname).slice(scope.length)||'index.html'
 if(name.startsWith('d/')||name==='sw.js')return
 // Without the key every page is the public one, which asks for the full link.
 if(req.mode==='navigate'&&!open){e.respondWith(fetch(scope,{cache:'no-cache'}));return}
 e.respondWith((req.mode==='navigate'?renew():Promise.resolve()).then(()=>serve(req,name)).catch(x=>new Response(String(x?.message||x),{status:503})))
})
