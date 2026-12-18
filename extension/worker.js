const host='local.reelcatch',ports=new Map(),db=chrome.storage.local
db.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
const native=m=>chrome.runtime.sendNativeMessage(host,m)
let chain=Promise.resolve()
function serial(fn){
  const next=chain.then(fn,fn)
  chain=next.catch(console.error)
  return next
}
const model=()=>db.get({jobs:[],held:false})
const write=({jobs,held})=>db.set({jobs,held})
const running=j=>['running','pausing','canceling'].includes(j.state)
function launch(j){
  const port=chrome.runtime.connectNative(host)
  ports.set(j.id,port)
  function event(r){
    serial(async()=>{
      if(ports.get(j.id)!==port)return
      const m=await model(),x=m.jobs.find(a=>a.id===j.id)
      if(!x)return
      if(!r.done&&!r.error&&!r.stopped){
        if(x.state==='running'){x.status=r.status;await write(m)}
        return
      }
      ports.delete(j.id)
      if(r.done){
        Object.assign(x,{state:'done',file:r.status,status:'Saved',date:Date.now()})
        delete x.url;delete x.ref
        if(!x.episode)x.title=x.file
      }else if(x.state==='canceling'){
        await discard(m,x)
      }else if(x.state==='pausing'){
        Object.assign(x,{state:'paused',status:'Paused'})
      }else{
        x.state='error'
        x.status=r.error||'Interrupted. Resume when ready.'
        if(/internet|connection|timed? out|network|unreachable|temporar|resolve|incomplete|bytes read|downloaded .* bytes|disconnect|host name|native messaging|native host/i.test(x.status))m.held=true
      }
      await pump(m)
    })
  }
  port.onMessage.addListener(event)
  port.onDisconnect.addListener(()=>event({error:chrome.runtime.lastError?.message||'Helper disconnected'}))
  port.postMessage({...j,action:'start',rate:j.rate||0})
}
async function discard(m,x){
  if(x.started&&x.state!=='done'){
    try{
      const r=await native({action:'discard',id:x.id})
      if(!r.done)throw Error(r.error)
    }catch(e){x.state='error';x.status='Cannot clear partial file. '+e.message;return}
  }
  m.jobs=m.jobs.filter(j=>j!==x)
}
// Stagger process creation, with no slot count or shared speed limit.
let launchTimer
async function pump(m){
  const j=!m.held&&!launchTimer&&m.jobs.find(x=>x.state==='queued')
  if(j){j.started=true;j.state='running';j.status='Connecting…'}
  await write(m)
  if(j){
    launch(j)
    launchTimer=setTimeout(()=>serial(async()=>{
      launchTimer=null
      const current=await model()
      if(current.jobs.some(x=>x.state==='queued'))await pump(current)
    }),350)
  }
}
async function handle(a){
  const m=await model(),x=m.jobs.find(j=>j.id===a.id)
  if(a.action==='add'){
    let count=0
    const signature=j=>JSON.stringify([j.url,j.quality,j.format,!!j.subs])
    const existing=new Set(m.jobs.filter(j=>j.url).map(signature))
    for(const i of a.items){
      const u=new URL(i.url)
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.href.length>12000)throw Error('Use an HTTP or HTTPS video link.')
      if(existing.has(signature(i)))continue
      existing.add(signature(i))
      m.jobs.push({...i,id:crypto.randomUUID(),state:'queued',status:'Waiting'})
      count++
    }
    await pump(m)
    return {count}
  }
  if(a.action==='hold')m.held=!!a.value
  if(a.action==='check'){
    const done=m.jobs.filter(j=>j.state==='done')
    const missing=new Set()
    for(let i=0;i<done.length;i+=40){
      const block=done.slice(i,i+40)
      const r=await native({action:'check',files:block.map(j=>j.file)})
      if(!Array.isArray(r.present))throw Error('Could not check files.')
      block.forEach((j,n)=>{if(!r.present.includes(n))missing.add(j)})
    }
    if(!missing.size)return {}
    m.jobs=m.jobs.filter(j=>!missing.has(j))
  }
  if(x){
    if(a.action==='rate'&&x.state!=='done'){
      if(!Number.isSafeInteger(a.rate)||a.rate<0)throw Error('Enter a positive speed or 0 for unlimited.')
      x.rate=a.rate
      ports.get(x.id)?.postMessage({action:'rate',rate:x.rate})
    }
    if(a.action==='remove'&&x.state==='done')m.jobs=m.jobs.filter(j=>j!==x)
    if(a.action==='resume'&&['error','paused'].includes(x.state)){
      x.state='queued';x.status='Waiting';m.held=false
      m.jobs=[x,...m.jobs.filter(j=>j!==x)]
    }
    if(['cancel','pause'].includes(a.action)&&x.state!=='done'){
      if(ports.has(x.id)){
        x.state=a.action==='pause'?'pausing':'canceling'
        x.status=a.action==='pause'?'Pausing…':'Canceling…'
        await write(m)
        try{ports.get(x.id).postMessage({action:a.action})}catch{}
        return {}
      }
      if(a.action==='cancel')await discard(m,x)
      else{x.state='paused';x.status='Paused'}
    }
  }
  await pump(m)
  return {}
}
serial(async()=>{
  const m=await model()
  for(const j of m.jobs)if(running(j)){j.state='paused';j.status='Interrupted · Resume when ready'}
  await pump(m)
})
chrome.runtime.onMessage.addListener((a,s,reply)=>{
  if(s.url!==chrome.runtime.getURL('popup.html'))return
  serial(()=>handle(a)).then(reply,e=>reply({error:e.message}))
  return true
})

// Only remember playlist manifests. They are offered for a playing blob in the same document.
chrome.webRequest.onResponseStarted.addListener(d=>{
  if(!d.documentId||d.tabId<0||d.method!=='GET'||d.statusCode!==200||
    /^https?:\/\/(?:[\w-]+\.)*(instagram\.com|youtube\.com)(:|$)/i.test(d.initiator))return
  const type=d.responseHeaders.find(h=>h.name.toLowerCase()==='content-type')?.value||''
  if(!/mpegurl|dash\+xml/i.test(type)&&!/\.(m3u8|mpd)(\?|$)/i.test(d.url))return
  chrome.tabs.sendMessage(d.tabId,{action:'playlist',url:d.url},{documentId:d.documentId}).catch(()=>{})
},{urls:['https://*/*','http://*/*'],types:['media','xmlhttprequest']},['responseHeaders'])
