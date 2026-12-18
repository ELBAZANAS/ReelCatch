let playlist='',seenAt='',lastPlay=0
document.addEventListener('playing',e=>{
  if(e.target instanceof HTMLVideoElement)lastPlay=Date.now()
},true)
function visible(v){
  const s=getComputedStyle(v)
  return v.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})&&s.visibility==='visible'&&visibleArea(v)>16000
}
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(m.action==='playlist'){
    playlist=m.url;seenAt=location.href
    return
  }
  if(m.action!=='inspect')return
  const page=route(location.href)
  const topLevel=window===top
  const frames=topLevel?[...document.querySelectorAll('iframe')].filter(visible).map(f=>f.src):[]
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
  const candidates=[...document.querySelectorAll('video')].filter(v=>v.videoWidth&&v.readyState>=2&&!v.ended&&visible(v)&&
    (v.played.length||v.currentTime>0)&&!v.closest('ytd-video-preview,ytd-moving-thumbnail-renderer,[inert],[aria-hidden="true"]'))
  const v=candidates.sort((a,b)=>Number(a.paused)-Number(b.paused)||visibleArea(b)-visibleArea(a))[0]
  const info={frames,links,href:location.href,recording:!!recording}
  if(v&&page&&!v.mediaKeys&&!(page.kind==='Video'&&(v.muted||v.defaultMuted)&&!v.controls&&(v.loop||v.autoplay)&&!document.fullscreenElement)){
    const source=/^https?:/.test(v.currentSrc)?v.currentSrc:''
    Object.assign(info,{area:visibleArea(v),paused:v.paused,height:v.videoHeight,duration:v.duration,source,
      manifest:!source&&seenAt===location.href&&lastPlay?playlist:''})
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


