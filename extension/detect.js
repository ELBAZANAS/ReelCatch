function route(url){
  let u
  try{u=new URL(url)}catch{return null}
  if(!/^https?:$/.test(u.protocol)||u.username||u.password)return null
  const path=u.pathname
  if(/^(?:www\.)?youtu\.be$/i.test(u.hostname)&&/^\/[\w-]+\/?$/.test(path))return {kind:'YouTube',url:'https://www.youtube.com/watch?v='+path.split('/')[1]}
  if(/(^|\.)(youtube\.com|youtube-nocookie\.com)$/i.test(u.hostname)){
    if(path==='/watch'&&u.searchParams.get('v'))return {kind:'YouTube',url:'https://www.youtube.com/watch?v='+encodeURIComponent(u.searchParams.get('v'))}
    const match=path.match(/^\/(?:shorts|live|embed)\/([\w-]+)/)
    return match?{kind:'YouTube',url:'https://www.youtube.com/watch?v='+match[1]}:null
  }
  if(/(^|\.)instagram\.com$/i.test(u.hostname)){
    const code=path.match(/^\/(?:[\w.]+\/)?(reels?|p)\/([\w-]+)/)
    return code?{kind:code[1]==='p'?'Post':'Reel',url:'https://www.instagram.com/'+(code[1]==='p'?'p':'reel')+'/'+code[2]+'/'}:null
  }
  if(/\.(mp4|mkv|mov|m4v|webm|m3u8|mpd|mp3|m4a|wav)$/i.test(path))return {kind:'Media',url:u.href}
  if(/(?:^|[.\-_/])(?:ep(?:isode)?[-_/]?\d+|s\d+e\d+)(?:[.\-_/]|$)/i.test(path)||/[?&](?:ep|episode)=\d+(&|$)/i.test(u.search))return {kind:'Episode',url:u.href}
  return {kind:'Video',url:u.href}
}
function episode(url){
  if(!url)return null
  const template=url.match(/\{ep\}/i)
  const match=template||url.match(/(?:[?&#](?:ep|episode|episode_number|episode_id|episodenumber|e)=|(?:episode|ep|e)[-_/=. ]*)(\d+)(?=[/?&#._-]|$)/i)||
    url.match(/\/(\d+)(?=(?:\.[a-z0-9]+)?\/?(?:[?#]|$))/i)
  if(!match)return null
  const digits=match[1]||'',pos=match.index+match[0].length-(digits.length||4)
  const prefix=url.slice(0,pos),suffix=url.slice(pos+(digits.length||4)),width=digits.startsWith('0')?digits.length:1
  return {pattern:prefix+'{ep}'+suffix,n:Number(digits||1),link:i=>prefix+String(i).padStart(width,'0')+suffix}
}

async function findPlayer(t,collect=false,forceEpisode=false){
  const r=route(t.url)
  let info=[],topInfo
  if(r){
    const frames=await chrome.webNavigation.getAllFrames({tabId:t.id}).catch(()=>[])||[]
    info=(await Promise.all(frames.map(async f=>{
      try{return {...await chrome.tabs.sendMessage(t.id,{action:'inspect',collect},{frameId:f.frameId}),id:f.frameId,parent:f.parentFrameId}}catch{return null}
    }))).filter(Boolean)
    topInfo=info.find(f=>!f.id)
  }
  const episodePage=forceEpisode||r?.kind==='Episode'
  function visibleChain(f){
    const visited=new Set()
    while(f.id){
      if(visited.has(f.id))return false
      visited.add(f.id)
      const parent=info.find(x=>x.id===f.parent)
      if(!parent?.frames?.some(src=>{
        try{return src===f.href||new URL(src).origin===new URL(f.href).origin}catch{return false}
      }))return false
      f=parent
    }
    return true
  }
  const eligible=info.filter(f=>f.area&&(f.started||episodePage)&&visibleChain(f))
  const player=eligible.sort((a,b)=>Number(a.paused)-Number(b.paused)||b.area-a.area)[0]
  return {info,topInfo,player,episodePage}
}
