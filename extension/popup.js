const $=id=>document.getElementById(id),native=m=>chrome.runtime.sendNativeMessage('local.reelcatch',m)
let ping,tab,page='video',state,player,links=[],ready=false,items=[],lastURL=''
const note=t=>$('notice').textContent=t
function el(tag,text,cls=''){
  const e=document.createElement(tag)
  e.textContent=text;e.className=cls
  return e
}
function action(id,fn){$(id).onclick=()=>Promise.resolve().then(fn).catch(e=>note(e.message))}
async function send(action,data={}){
  const r=await chrome.runtime.sendMessage({action,...data})
  if(r?.error)throw Error(r.error)
  return r
}
function show(name){
  page=name;note('')
  for(const id of ['video','episodes','queue','history'])$(id).hidden=id!==name
  for(const b of document.querySelectorAll('nav button'))b.classList.toggle('on',b.dataset.page===name)
  if(name==='video')$('go').before($('format'))
  if(name==='episodes')$('batch').before($('format'))
  if(name==='history')check()
  if(name==='video')inspect().catch(e=>note(e.message))
  if(name==='episodes'&&(!$('pattern').value||$('pattern').value===lastURL))inspect(true).catch(e=>note(e.message))
  render()
}
async function check(){
  try{await send('check')}catch{note('Could not check the folder. Is the helper running?')}
}
function render(){
  const jobs=state.jobs,waiting=jobs.filter(j=>j.state!=='done')
  $('qtab').textContent='Queue'+(waiting.length?' '+waiting.length:'')
  $('hold').textContent=state.held?'Continue queue':'Hold queue'
  $('holdhint').textContent=state.held?'Queue paused. Select Continue queue to start pending downloads.':''
  $('holdhint').hidden=!state.held
  $('hold').classList.toggle('green',state.held)
  if(!['queue','history'].includes(page))return
  const history=page==='history',box=$(history?'files':'jobs')
  box.replaceChildren()
  const list=history?jobs.filter(j=>j.state==='done').sort((a,b)=>b.date-a.date):waiting
  if(!list.length)box.append(el('p',history?'No saved downloads yet.':'Your queue is empty.'))
  for(const j of list){
    const card=el('div','','card'),name=el('div',j.file||j.episode||j.title,'name')
    name.title=name.textContent
    const status=j.state==='queued'?(state.held?'On hold · Select Continue queue':'Starting soon…'):j.status
    card.append(name,el('div',history?new Date(j.date).toLocaleString():status,'detail'+(j.state==='error'?' error':'')))
    if(!history)card.prepend(el('div',(j.format|| (j.quality==='audio'?'mp3':'original')).toUpperCase()+(j.quality!=='best'&&j.quality!=='audio'?'  ·  ≤ '+j.quality+'p':''),'filetype'))
    const pct=j.status.match(/([\d.]+)%/)
    if(pct&&!history){
      const bar=el('progress','');bar.max=100;bar.value=Number(pct[1]);card.append(bar)
    }
    function btn(label,cmd,danger=false){
      const b=el('button',label,danger?'danger':'')
      b.onclick=async()=>{
        b.disabled=true
        try{
          if(cmd==='continue')await send('hold',{value:false})
          else if(cmd==='speed'){
            $('speed').dataset.job=j.id
            $('which').textContent=j.episode||j.title
            $('rate').value=j.rate||0
            $('unit').value='1'
            $('speed').showModal()
            $('rate').select()
          }else if(cmd==='show')await native({action:'show',file:j.file})
          else if(cmd==='resume'&&!j.hasBytes&&j.state==='error'){
            const t=await chrome.tabs.get(tab.id)
            const same=t.url===(j.pageUrl||j.url)||(!j.pageUrl&&t.title===j.title&&route(t.url)?.kind==='Episode')
            const source=same?await inspect():null
            if(same&&!source&&route(t.url)?.kind==='Episode'){
              show('video');return
            }
            await send(cmd,{id:j.id,source})
          }else await send(cmd,{id:j.id})
        }catch(e){note(e.message)}finally{b.disabled=false}
      }
      card.append(b)
    }
    if(history){btn('Show file','show');btn('Remove','remove',true)}
    else if(!['pausing','canceling'].includes(j.state)){
      if(j.state==='queued'&&state.held)btn('Start queue','continue')
      else if(['running','queued'].includes(j.state))btn('Pause','pause')
      else btn('Resume','resume')
      btn(j.rate?'Speed · '+j.rate+' KiB/s':'Speed · Unlimited','speed')
      btn('Delete','cancel',true)
    }
    box.append(card)
  }
}
const isAudio=()=>['mp3','wav','m4a'].includes($('output').value)
function formatUI(){
  $('qualityLabel').hidden=$('subLabel').hidden=isAudio()
  $('go').textContent=isAudio()?'↓  Download '+$('output').value.toUpperCase():$('go').dataset.label||'↓  Download video'
}
async function add(list){
  if(!ready&&!await ping)throw Error('Local helper offline. Check that ReelCatch is installed.')
  const {count}=await send('add',{items:list.map(i=>({...i,format:$('output').value,quality:isAudio()?'best':$('quality').value,subs:!isAudio()&&$('subs').checked}))})
  show('queue')
  if(!count)note('Already in your queue.')
  else if(count<list.length)note('Skipped duplicate links.')
}
const message=(frameId,action,collect=false)=>chrome.tabs.sendMessage(tab.id,{action,collect},{frameId})
async function inspect(collect=false){
  const t=await chrome.tabs.get(tab.id),r=route(t.url)
  const previous=lastURL
  lastURL=t.url
  let info=[],topInfo
  if(r){
    const frames=await chrome.webNavigation.getAllFrames({tabId:tab.id}).catch(()=>[])||[]
    info=(await Promise.all(frames.map(async f=>{
      try{return {...await message(f.frameId,'inspect',collect),id:f.frameId,parent:f.parentFrameId}}catch{return null}
    }))).filter(Boolean)
    topInfo=info.find(f=>!f.id)
  }
  if(previous!==t.url||collect){
    links=topInfo?.links||[]
    $('pattern').value=['Video','Episode'].includes(r?.kind)&&(episode(t.url)||links.length)?t.url:''
    setupRange()
  }
  const episodePage=r?.kind==='Episode'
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
  player=eligible.sort((a,b)=>Number(a.paused)-Number(b.paused)||b.area-a.area)[0]
  const recording=info.find(f=>f.recording)
  if(recording)player=recording
  $('site').textContent=r?new URL(t.url).hostname.replace(/^www\./,'').toUpperCase():'THIS TAB'
  const known=r&&(r.kind==='YouTube'||r.kind==='Reel'||r.kind==='Media'||r.kind==='Episode')
  $('title').textContent=player||known?(r.kind==='Reel'?'Current Reel':t.title):'No video playing'
  $('meta').textContent=player?[player.height?player.height+'p':'',player.paused?'Paused':'Playing',Number.isFinite(player.duration)?Math.floor(player.duration/60)+':'+String(Math.floor(player.duration%60)).padStart(2,'0'):''].filter(Boolean).join('  ·  '):known?'Video link detected':'Start a video or paste a link below.'
  const waiting=episodePage&&!(player?.source||player?.manifest)
  if(waiting)$('meta').textContent=topInfo?'Waiting for the episode player. Press Play to load the stream.':'Refresh this tab once to connect the player.'
  else if(player?.source||player?.manifest)$('meta').textContent+=(player.source?' · Direct file':' · Stream')
  $('go').hidden=waiting||(!known&&!player?.area)
  $('go').dataset.label=r?.kind==='Reel'?'↓  Download this Reel':'↓  Download video'
  formatUI()
  $('go').disabled=!ready
  $('extra').hidden=!player
  $('record').textContent=recording?'■ Stop and save':'● Record playback'
  $('direct').hidden=!player?.source||!['Video','Episode'].includes(r?.kind)
  if(waiting||!r||(!player&&!known))return null
  const generic=['Video','Episode'].includes(r.kind)
  const url=generic?player?.source||player?.manifest||player?.href||r.url:r.url
  return {url,pageUrl:t.url,ref:generic&&player&&url!==player.href?player.href:'',title:t.title}
}
function setupRange(){
  const url=$('pattern').value.trim(),e=episode(url)
  const found=url===lastURL?new Map(links):new Map()
  if(e&&url===lastURL&&found.size)found.set(e.n,url)
  const nums=[...found.keys()].sort((a,b)=>a-b)
  $('from').value=nums[0]??e?.n??1
  $('to').value=nums.at(-1)??e?.n??1
  $('season').disabled=!nums.length
  $('generate').hidden=!nums.length||!e
  $('guess').checked=false
  $('explain').textContent=nums.length?nums.length+' linked episodes found. Check the list before adding.':e?'Previewing numbered links. Their availability is unverified.':'Paste an episode link. Replace its episode number with {ep} if needed.'
  preview()
}
function preview(){
  const a=$('from').valueAsNumber,b=$('to').valueAsNumber,url=$('pattern').value.trim(),e=episode(url)
  const found=url===lastURL?new Map(links):new Map()
  if(e&&found.size)found.set(e.n,url)
  const box=$('preview');box.replaceChildren();items=[]
  if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<a)box.append(el('p','Enter a valid episode range.'))
  else for(const i of numbers()){
    const real=found.get(i),link=real||((!found.size||$('guess').checked)&&e?e.link(i):null)
    if(!link||!route(link))continue
    const label=el('label',''),check=el('input','')
    check.type='checkbox';check.checked=true;check.onchange=count
    const short=new URL(link),text=el('span',short.pathname+short.search,'link')
    text.title=link
    label.append(check,el('b','Ep '+i+(real?'':' *')),text)
    box.append(label)
    const title=(url===lastURL?tab.title:short.hostname).replace(/(?:episode|ep)[. #:-]*\d+.*/i,'').trim()
    items.push({check,generated:!real,url:link,episode:title.slice(0,56)+' - Episode '+String(i).padStart(2,'0')})
  }
  if(items.some(x=>x.generated))box.append(el('p','* Generated link · Check the pattern first.'))
  count()
  function* numbers(){
    if(found.size&&!$('guess').checked){
      yield* [...found.keys()].filter(n=>n>=a&&n<=b).sort((x,y)=>x-y)
    }else if(e){
      for(let n=a;n<=b;n++)yield n
    }
  }
}
function count(){
  const n=items.filter(i=>i.check.checked).length
  $('batch').disabled=!n
  $('batch').textContent='Queue '+n+' episode'+(n===1?'':'s')
}
async function init(){
  ;[tab]=await chrome.tabs.query({active:true,currentWindow:true})
  state=await chrome.storage.local.get({jobs:[],held:false,quality:'best',output:'mp4',subs:false})
  $('quality').value=state.quality==='audio'?'best':state.quality
  $('output').value=state.quality==='audio'?'mp3':state.output
  $('subs').checked=state.subs
  for(const id of ['quality','output','subs'])$(id).onchange=()=>{
    formatUI()
    chrome.storage.local.set({quality:$('quality').value,output:$('output').value,subs:$('subs').checked})
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return
    for(const [k,v] of Object.entries(changes))state[k]=v.newValue
    render()
  })
  for(const b of document.querySelectorAll('nav button'))b.onclick=()=>show(b.dataset.page)
  action('close',()=>$('speed').close())
  action('unlimit',()=>{$('rate').value=0;$('rateform').requestSubmit()})
  $('rateform').onsubmit=async e=>{
    e.preventDefault()
    try{
      await send('rate',{id:$('speed').dataset.job,rate:$('rate').valueAsNumber*Number($('unit').value)})
      $('speed').close()
    }catch(error){$('which').textContent=error.message}
  }
  action('hold',()=>send('hold',{value:!state.held}))
  action('folder',()=>native({action:'open'}))
  action('chrome',()=>chrome.tabs.create({url:'chrome://downloads/'}))
  action('go',async()=>{
    const old=lastURL,job=await inspect()
    if(old!==lastURL||!job)throw Error('Video changed. Check the current tab.')
    await add([job])
  })
  action('record',async()=>{
    const r=await message(player.id,player.recording?'stop':'record')
    note(r.error||(player.recording?'Check Chrome downloads.':'Recording in real time. Stop before leaving the tab. Limit 512 MB.'))
    await inspect()
  })
  action('direct',async()=>{
    await inspect()
    if(player?.source){await chrome.downloads.download({url:player.source,saveAs:true});note('See Chrome downloads for this file.')}
  })
  $('paste').onsubmit=async e=>{
    e.preventDefault()
    try{
      const u=route($('url').value.trim())
      if(!u)throw Error('Paste a video link, not a feed or homepage.')
      await add([{url:u.url,title:new URL(u.url).hostname}])
      $('url').value=''
    }catch(err){note(err.message)}
  }
  $('pattern').oninput=setupRange
  for(const id of ['from','to','guess'])$(id).oninput=preview
  action('season',setupRange)
  action('batch',()=>add(items.filter(i=>i.check.checked).map(({url,episode})=>({url,episode,title:episode}))))
  ping=native({action:'ping'}).then(r=>!!r.ready).catch(()=>false)
  show('video')
  ready=await ping
  $('badge').textContent=ready?'● Ready':'Offline'
  $('go').disabled=!ready
  if(!ready)note('Local helper unavailable. Try Save in Chrome on a direct video.')
  setInterval(()=>{if(page==='video')inspect().catch(()=>{});},3500)
  setInterval(()=>{if(page==='history')check()},10000)
}
init().catch(e=>note(e.message))
