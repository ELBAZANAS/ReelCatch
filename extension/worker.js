importScripts('detect.js')
const host='local.reelcatch',ports=new Map(),db=chrome.storage.local
db.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'})
// A stalled helper must never own the queue's write lock indefinitely.
async function native(m){
  let timer
  try{
    return await Promise.race([chrome.runtime.sendNativeMessage(host,m),new Promise((_,reject)=>{
      timer=setTimeout(()=>reject(Error('Helper timed out. Try again.')),10000)
    })])
  }finally{clearTimeout(timer)}
}
let chain=Promise.resolve()
function serial(fn){
  const next=chain.then(fn,fn)
  chain=next.catch(console.error)
  return next
}
const model=()=>db.get({jobs:[],manualHold:false,held:false})
const write=({jobs,held})=>db.set({jobs,held,manualHold:held})
const running=j=>['running','pausing','canceling'].includes(j.state)
// Only resolve explicitly selected episode links. Never reuse or close a user's own tab.
let resolving=null
async function resolveEpisode(job){
  let tab,source,reason
  try{
    tab=await chrome.tabs.create({active:false,url:'about:blank'})
    await chrome.tabs.update(tab.id,{muted:true,url:job.url})
    const end=Date.now()+45000
    while(Date.now()<end&&!resolving.stop){
      await new Promise(r=>setTimeout(r,850))
      const current=await chrome.tabs.get(tab.id)
      if(current.active)throw Error('Player tab opened. Download from that tab instead.')
      if(current.url!==job.url)continue
      const {player}=await findPlayer(current,false,true)
      const url=player?.source||player?.manifest
      if(url){source={pageUrl:job.url,url,ref:player.href};break}
    }
  }catch(e){reason=e.message}
  finally{
    if(tab){
      const current=await chrome.tabs.get(tab.id).catch(()=>null)
      if(current&&!current.active&&(current.url===job.url||current.url==='about:blank'))await chrome.tabs.remove(tab.id).catch(()=>{})
    }
  }
  await serial(async()=>{
    const m=await model(),x=m.jobs.find(a=>a.id===job.id)
    const stopped=resolving.stop
    resolving=null
    if(x&&x.state==='running'&&!stopped){
      if(source){Object.assign(x,source,{status:'Connecting…'});await write(m);launch(x)}
      else Object.assign(x,{state:'error',status:reason||'Player needs interaction. Open this episode and press Play.'})
    }
    await pump(m)
  })
}
// Persist progress together so a large batch doesn't rewrite the full queue for each packet.
const progress=new Map()
let flushTimer
function report(id,port,status){
  progress.set(id,{port,status})
  if(!flushTimer)flushTimer=setTimeout(()=>serial(async()=>{
    flushTimer=null
    const pending=new Map(progress)
    progress.clear()
    const m=await model()
    let changed=false
    for(const x of m.jobs){
      const r=pending.get(x.id)
      if(!r||ports.get(x.id)!==r.port||x.state!=='running')continue
      if(!x.hasBytes||x.status!==r.status){x.hasBytes=true;x.status=r.status;changed=true}
    }
    if(changed)await write(m)
  }),150)
}
function launch(j){
  let port,watchdog,timeoutReason,settled=false
  function monitor(ms,message){
    clearTimeout(watchdog)
    watchdog=setTimeout(()=>{
      timeoutReason=message
      try{port.postMessage({action:'pause'})}catch{}
      watchdog=setTimeout(()=>{port.disconnect();event({error:message})},5000)
    },ms)
  }
  function event(r){
    if(settled)return
    const final=r.done||r.error||r.stopped
    if(final){settled=true;clearTimeout(watchdog)}
    else if(!timeoutReason){
      if(r.phase==='processing')clearTimeout(watchdog)
      else if(r.phase==='transfer')monitor(Math.max(120000,Math.ceil(262144/(j.rate||10))),'Transfer stalled. Resume to continue from the saved data.')
      else monitor(65000,'The site did not return a video. Retry or play the video and try Record playback.')
    }
    if(!final&&r.phase==='transfer'&&j.hasBytes){report(j.id,port,r.status);return}
    progress.delete(j.id)
    if(r.phase==='transfer')j.hasBytes=true
    serial(async()=>{
      if(port&&ports.get(j.id)!==port)return
      const m=await model(),x=m.jobs.find(a=>a.id===j.id)
      if(!x)return
      if(!final){
        if(r.phase==='transfer')x.hasBytes=true
        if(x.state==='running'&&x.status!==r.status){x.status=r.status;await write(m)}
        return
      }
      ports.delete(j.id)
      if(r.done){
        Object.assign(x,{state:'done',file:r.status,status:'Saved',date:Date.now()})
        delete x.url;delete x.ref;delete x.pageUrl
        if(!x.episode)x.title=x.file
      }else if(x.state==='canceling'){
        await discard(m,x)
      }else if(x.state==='pausing'){
        Object.assign(x,{state:'paused',status:'Paused'})
      }else{
        x.state='error'
        x.status=timeoutReason||r.error||'Interrupted. Resume when ready.'
      }
      await pump(m)
    })
  }
  try{
    port=chrome.runtime.connectNative(host)
    ports.set(j.id,port)
    port.onMessage.addListener(event)
    port.onDisconnect.addListener(()=>event({error:chrome.runtime.lastError?.message||'Helper disconnected'}))
    monitor(15000,'The local helper did not start. Try Resume.')
    port.postMessage({...j,action:'start',rate:j.rate||0})
  }catch(e){
    event({error:e.message})
    port?.disconnect()
  }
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
  const needsTab=x=>x.resolve&&!x.pageUrl
  const j=!m.held&&!launchTimer&&m.jobs.find(x=>x.state==='queued'&&(!resolving||!needsTab(x)))
  if(j){j.started=true;j.state='running';j.status=needsTab(j)?'Loading episode player…':'Connecting…'}
  await write(m)
  if(j){
    if(needsTab(j)){resolving={id:j.id};resolveEpisode(j).catch(console.error)}
    else launch(j)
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
    const signature=j=>JSON.stringify([j.resolve?j.pageUrl||j.url:j.url,j.quality,j.format,!!j.subs,!!j.small,!!j.resolve])
    const existing=new Map(m.jobs.filter(j=>j.url).map(j=>[signature(j),j]))
    for(const i of a.items){
      const u=new URL(i.url)
      if(!/^https?:$/.test(u.protocol)||u.username||u.password||u.href.length>12000)throw Error('Use an HTTP or HTTPS video link.')
      const prior=existing.get(signature(i))
      if(prior){
        if(a.items.length===1&&['error','paused'].includes(prior.state)){
          prior.state='queued';prior.status='Queued';count++
        }
        continue
      }
      const job={...i,id:crypto.randomUUID(),state:'queued',status:'Queued'}
      existing.set(signature(i),job)
      m.jobs.push(job)
      count++
    }
    await pump(m)
    return {count}
  }
  if(a.action==='hold')m.held=!!a.value
  if(x){
    if(a.action==='rate'&&x.state!=='done'){
      if(!Number.isSafeInteger(a.rate)||a.rate<0)throw Error('Enter a positive speed or 0 for unlimited.')
      x.rate=a.rate
      ports.get(x.id)?.postMessage({action:'rate',rate:x.rate})
    }
    if(a.action==='remove'&&x.state==='done')m.jobs=m.jobs.filter(j=>j!==x)
    if(a.action==='resume'&&['error','paused'].includes(x.state)){
      if(x.resolve&&x.pageUrl&&!x.hasBytes){x.url=x.pageUrl;delete x.pageUrl;delete x.ref}
      if(a.source&&!x.hasBytes&&/^https?:\/\//.test(a.source.url)){
        x.url=a.source.url;x.ref=a.source.ref;x.pageUrl=a.source.pageUrl
      }
      x.state='queued';x.status='Queued'
      m.jobs=[x,...m.jobs.filter(j=>j!==x)]
    }
    if(['cancel','pause'].includes(a.action)&&x.state!=='done'){
      if(resolving?.id===x.id)resolving.stop=true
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
  // Earlier versions used one bit for both connection failures and user holds.
  // Keep old pending requests individually paused until the user confirms them.
  if(m.held&&!m.manualHold){
    m.held=false
    for(const j of m.jobs)if(j.state==='queued'){
      j.state='paused';j.status='Previously on hold · Resume to start'
    }
  }
  for(const j of m.jobs)if(running(j)){j.state='paused';j.status='Interrupted · Resume when ready'}
  await pump(m)
})
// History checks run outside the queue lock. Only prune the exact rows checked.
let checking
async function checkHistory(){
  const done=(await model()).jobs.filter(j=>j.state==='done')
  const missing=new Set()
  for(let i=0;i<done.length;i+=40){
    const block=done.slice(i,i+40)
    const r=await native({action:'check',files:block.map(j=>j.file)})
    if(!Array.isArray(r.present))throw Error('Could not check files.')
    block.forEach((j,n)=>{if(!r.present.includes(n))missing.add(j.id)})
  }
  if(missing.size)await serial(async()=>{
    const m=await model()
    m.jobs=m.jobs.filter(j=>!missing.has(j.id))
    await write(m)
  })
  return {}
}
chrome.runtime.onMessage.addListener((a,s,reply)=>{
  if(s.url!==chrome.runtime.getURL('popup.html'))return
  const result=a.action==='check'
    ?(checking??=checkHistory().finally(()=>{checking=null}))
    :serial(()=>handle(a))
  result.then(reply,e=>reply({error:e.message}))
  return true
})

// Only remember playlist manifests. They are offered for a playing blob in the same document.
chrome.webRequest.onResponseStarted.addListener(d=>{
  if(!d.documentId||d.tabId<0||d.method!=='GET'||![200,206].includes(d.statusCode)||
    /^https?:\/\/(?:[\w-]+\.)*(instagram\.com|youtube\.com)(:|$)/i.test(d.initiator))return
  const type=d.responseHeaders.find(h=>h.name.toLowerCase()==='content-type')?.value||''
  const file=d.type==='media'&&/^video\/(mp4|webm)/i.test(type)&&!/(?:\.m4s|\.ts|segment[-_]?[0-9]+)(?:[?#]|$)/i.test(d.url)
  if(!file&&!/mpegurl|dash\+xml/i.test(type)&&!/\.(m3u8|mpd)(\?|$)/i.test(d.url))return
  chrome.tabs.sendMessage(d.tabId,{action:'playlist',url:d.url,kind:file?'file':'playlist'},{documentId:d.documentId}).catch(()=>{})
},{urls:['https://*/*','http://*/*'],types:['media','xmlhttprequest']},['responseHeaders'])
