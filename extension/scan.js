// Keep a short list in the player document, never a cross-tab media catalogue.
let streams=[],seenAt=location.href
function remember(url,kind=''){
  if(!/^https?:\/\//i.test(url)||url.length>12000)return
  if(!kind&&!/\.(m3u8|mpd)(?:[?#]|$)/i.test(url))return
  if(location.href!==seenAt){streams=[];seenAt=location.href}
  if(streams.some(s=>s.url===url))return
  streams.push({url,kind:kind||'playlist'})
  if(streams.length>12)streams.shift()
}
if(!/(^|\.)(instagram\.com|youtube\.com)$/i.test(location.hostname)){
  new PerformanceObserver(list=>{
    for(const e of list.getEntries())remember(e.name)
  }).observe({type:'resource',buffered:true})
}
function bestStream(){
  if(seenAt!==location.href)return ''
  const candidates=streams.filter(s=>!/(?:^|[\/_.-])(audio|subtitle|subtitles|text|iframe)(?:[\/_.-]|$)/i.test(new URL(s.url).pathname))
  return (candidates.find(s=>/master|manifest|\.mpd/i.test(new URL(s.url).pathname))||
    candidates.find(s=>s.kind==='playlist')||candidates.at(-1))?.url||''
}
function visible(v){
  return v.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&visibleArea(v)>16000
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(m.action==='playlist'){remember(m.url,m.kind);return}
  if(m.action!=='inspect')return
  const page=route(location.href),topLevel=window===top
  const frames=[...document.querySelectorAll('iframe')].filter(visible).map(f=>f.src)
  const links=[]
  if(m.collect&&topLevel&&['Video','Episode'].includes(page?.kind)){
    const e=episode(page.url)
    for(const a of document.links){
      if(a.origin!==location.origin)continue
      const other=episode(a.href)
      if(e&&other?.pattern===e.pattern)links.push([other.n,a.href])
      else if(a.matches('[class*="episode"],[data-episode], [class*="episode"] a, [id*="episode"] a')||/^(?:ep(?:isode)?)[. #:-]*\d+$/i.test(a.textContent.trim())){
        const n=a.getAttribute('data-episode')||a.textContent.trim().match(/^(?:ep(?:isode)?[. #:-]*)?(\d+)$/i)?.[1]
        if(n&&/^\d+$/.test(n)&&!a.hash)links.push([Number(n),a.href])
      }
    }
  }
  const stream=bestStream()
  const direct=v=>[v.currentSrc,v.src,...Array.from(v.querySelectorAll('source'),s=>s.src)]
    .find(u=>/^https?:\/\//i.test(u||''))||''
  const candidates=[...document.querySelectorAll('video')].filter(v=>visible(v)&&!v.ended&&!v.mediaKeys&&
    !v.closest('ytd-video-preview,ytd-moving-thumbnail-renderer,[inert],[aria-hidden="true"]')&&
    ((v.videoWidth&&v.readyState>=2&&(v.played.length||v.currentTime>0))||
      ((!topLevel||page?.kind==='Episode')&&(direct(v)||stream))))
  const v=candidates.sort((a,b)=>Number(a.paused)-Number(b.paused)||visibleArea(b)-visibleArea(a))[0]
  const info={frames,links,href:location.href,recording:!!recording}
  if(v&&page&&!(page.kind==='Video'&&(v.muted||v.defaultMuted)&&!v.controls&&(v.loop||v.autoplay)&&!document.fullscreenElement)){
    const source=direct(v)
    Object.assign(info,{area:visibleArea(v),paused:v.paused,height:v.videoHeight,duration:v.duration,source,
      manifest:!source?stream:'',started:!!(v.played.length||v.currentTime>0)})
  }
  reply(info)
})
// Capture just the selected HTML video. Never request camera, microphone or desktop access.
let recording
function visibleArea(v){
  const r=v.getBoundingClientRect()
  return Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left))*
         Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top))
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(!['players','record','stop'].includes(m.action))return
  const v=[...document.querySelectorAll('video')].filter(x=>!x.paused&&x.videoWidth&&visibleArea(x))
    .sort((a,b)=>visibleArea(b)-visibleArea(a))[0]
  if(m.action==='players')return void reply({area:v?visibleArea(v):0,active:!!recording})
  if(m.action==='stop'){
    if(recording?.state==='recording')recording.stop()
    reply({});return
  }
  let stream
  try{
    if(recording||!v)throw Error('Play the video first.')
    if(v.mediaKeys)throw Error('Protected player.')
    stream=v.captureStream()
    if(!stream.getVideoTracks().length||stream.getVideoTracks()[0].muted)throw Error('Video unavailable for capture.')
    const rec=new MediaRecorder(stream,{mimeType:'video/webm',videoBitsPerSecond:4000000})
    const chunks=[]
    let bytes=0
    const end=()=>{if(rec.state==='recording')rec.stop()}
    rec.ondataavailable=e=>{
      if(e.data.size){chunks.push(e.data);bytes+=e.data.size}
      if(bytes>=512*1024*1024)end()
    }
    rec.onstop=()=>{
      recording=null
      v.removeEventListener('ended',end)
      stream.getTracks().forEach(t=>t.stop())
      if(!bytes)return
      const a=document.createElement('a')
      a.download=(document.title||'Recording').slice(0,90)+'.webm'
      a.href=URL.createObjectURL(new Blob(chunks,{type:'video/webm'}))
      a.click()
      setTimeout(()=>URL.revokeObjectURL(a.href),60000)
    }
    rec.start(1000)
    recording=rec
    v.addEventListener('ended',end,{once:true})
    reply({audio:stream.getAudioTracks().length>0})
  }catch(e){
    stream?.getTracks().forEach(t=>t.stop())
    reply({error:'This player cannot be recorded. '+e.message})
  }
})


