import {Brain} from './brain.js'
import {runDevice,deviceHealth,forget} from './device.js'
import {get,save,unset,remember,read,drop,clear,list} from './archive.js'
const $=selector=>document.querySelector(selector)
const $$=selector=>[...document.querySelectorAll(selector)]
const esc=v=>String(v??'').replace(/[&<>"']/g,k=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[k]))
const time=v=>v?new Date(v).toLocaleString():'—'
const date=v=>v?new Date(v).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'Undated'
const icon=name=>`<i class="ic ${name}" aria-hidden="true"></i>`
const native=!!window.dotNative, priv=!!window.dotPrivate, bundled=location.protocol==='dotswarm:'
const phoneApp=document.querySelector('meta[name="dot-mode"]')?.content==='device'
const showInstall=phoneApp&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches
const offlineMessage='You’re offline. Open Saved or History to read earlier research. Reconnect for new searches.'
const send=(action,data={})=>window.webkit?.messageHandlers?.dot?.postMessage({action,...data})
const types={web:'Web',wiki:'Encyclopedias',science:'Scientific papers',official:'Official sources',news:'News'}
const roles={...types,fact:'Fact checks',conflict:'Contradictions',quality:'Source quality',specialist:'Specialists',synthesis:'Synthesis'}
const counts=[10,25,50,100,200,500],modes=['Quick','Balanced','Deep','Swarm','Ultra','Maximum']
const prefs={count:100,budget:60,depth:'balanced',model:'auto',sources:Object.keys(types),quality:'balanced',color:'cyan',saver:false,language:navigator.language||'en-US',read:false,history:true,...get('prefs',{})}
if(!counts.includes(prefs.count))prefs.count=100
if(priv)prefs.history=false
const savePrefs=()=>save('prefs',prefs)
const presets=[
  ['How do black holes form?','What causes the northern lights?','What makes Earth habitable?','How do exoplanets get discovered?'],
  ['How does sleep affect memory?','How does the brain learn a language?','What is neuroplasticity?','Why do humans dream?'],
  ['How close are we to fusion power?','How do solar flares affect Earth?','What powers the Sun?','How do solar panels work?']
]
let state=null,selected='',filter='',stream=null,localStop=null,health=null,topicIndex=0,pending=false,device=bundled||phoneApp
let modal='',flashTimer,renderFrame,recording=false,recognition=null,speaking=false,skipTimer,retryTimer,launchId=0
let lastCards='',resumeAttempt=0,clearing=false
const running=()=>state?.status==='running'
const pinned=()=>!!list.find(x=>x.id===state?.id)?.pinned
const speakText=()=>[state?.answer?.direct,state?.answer?.inference,...(state?.answer?.findings||[])].map(c=>c?.text).filter(Boolean).join(' ')
function toast(text){
  ($('#sheet').open?$('#sheet'):document.body).append($('#toast'))
  clearTimeout(flashTimer);$('#toast').textContent=text;$('#toast').hidden=false
  flashTimer=setTimeout(()=>$('#toast').hidden=true,3800)
}
function banner(msg=''){$('#notice').textContent=msg;$('#notice').hidden=!msg}
async function api(path,data,method=data?'POST':'GET'){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),12000)
  try{
    const response=await fetch('/api/'+path,{method,cache:'no-store',credentials:'same-origin',signal:controller.signal,
      headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined})
    if(response.status===204)return
    const body=await response.json().catch(()=>({}))
    if(!response.ok)throw Object.assign(Error(body.error||'Service unavailable'),{code:response.status})
    if(path==='health'&&!Array.isArray(body.providers))throw Object.assign(Error('Unknown service'),{code:404})
    return body
  }finally{clearTimeout(timer)}
}
async function check(){
  try{
    health=(bundled||phoneApp)?deviceHealth():await api('health')
    if(phoneApp){
      health.offline=navigator.onLine===false
      if(health.offline)banner(offlineMessage)
      else if($('#notice').textContent===offlineMessage)banner()
    }
    device=!!health.device
  }catch(e){
    if((!health||health.device)&&e.code===404){health=deviceHealth();device=true}
    else{health={models:[],providers:[],...health,offline:true}}
  }
  const model=health.models.find(m=>!['auto','none'].includes(m.id))
  const label=health.offline?'Disconnected':health.authRequired?'Sign in':device&&!model?'Device mode':prefs.model==='none'||!model?'Evidence only':'System ready'
  $('#health span').textContent=label
  $('#health .lamp').className='lamp '+(health.offline||health.authRequired?'warn':'ok')
  $('#version').textContent=phoneApp?'On-device research':(priv?'Private · ':'')+(native?'iOS':'Web companion')+' · '+(device?'On-device research':'Research service')
  if(health.authRequired&&modal!=='login')login()
  return health
}
function slider(index){
  prefs.count=counts[index];$('#count').value=index;$('#count').setAttribute('aria-valuetext',modes[index]+', '+prefs.count+' agents')
  $('#amount').textContent=prefs.count+' agents'
  $('.track').style.setProperty('--pct',index*20+'%')
  $('.ticks').innerHTML=counts.map((v,i)=>`<button type="button" data-count="${i}" title="${modes[i]}" class="${i===index?'chosen':i<index?'past':''}" aria-label="${modes[i]} · ${v} agents"><span>${v}</span></button>`).join('')
}
function options(){
  slider(counts.indexOf(prefs.count))
  $('#sourcesPick span').textContent=prefs.sources.length===5?'All sources':prefs.sources.length===1?types[prefs.sources[0]]:prefs.sources.length+' types'
  $('#timePick span').textContent=prefs.budget+'s'
  refreshBrain()
}
function suggestions(){
  $('#suggestions').innerHTML=['space','neural','energy'].map((img,i)=>`<button class="suggestion ${img}" data-topic="${i}"><span class="category">${['Space','Neuroscience','Energy'][i]}</span><strong>${presets[i][topicIndex]}</strong></button>`).join('')
}
let brain
try{
  brain=new Brain($('#brain'),{onSelect:id=>inspect(id),onError:()=>{$('#brainFallback').hidden=false}})
}catch{$('#brainFallback').hidden=false}
function refreshBrain(){brain?.update(state?.agents||[],selected,{filter,quality:prefs.quality,color:prefs.color,saver:prefs.saver})}
function skip(){
  document.body.classList.remove('launching')
  clearTimeout(skipTimer);brain?.skipIntro();$('#skip').hidden=true
}
function intro(){
  if(!brain||prefs.saver||matchMedia('(prefers-reduced-motion: reduce)').matches)return
  const duration=1400
  document.body.classList.add('launching')
  $('#skip').hidden=false
  brain.intro(duration)
  skipTimer=setTimeout(skip,duration+360)
}
$('#skip').onclick=skip
$('#zoomIn').onclick=()=>brain?.zoomBy(1.2)
$('#zoomOut').onclick=()=>brain?.zoomBy(1/1.2)
$('#reset').onclick=()=>brain?.reset()
function fullscreen(v){
  document.body.classList.toggle('full',v)
  $('#expand').setAttribute('aria-label',v?'Close expanded view':'Expand brain')
}
$('#expand').onclick=()=>fullscreen(!document.body.classList.contains('full'))
$('#shuffle').onclick=()=>{topicIndex=(topicIndex+1)%presets[0].length;suggestions()}
$('#count').oninput=e=>{slider(+e.target.value);savePrefs()}
$('#count').onchange=()=>send('haptic')
$('#question').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){e.preventDefault();$('#ask').requestSubmit()}}
function section(edit){
  $('#ask').hidden=!edit;$('#session').hidden=edit;$('#explore').hidden=!edit;$('#results').hidden=edit
}
function closeStream(){clearTimeout(retryTimer);stream?.close();stream=null}
function updateSession(snapshot,archived=false){
  const changed=state?.id!==snapshot.id
  state=snapshot
  if(changed){
    selected=filter='';section(false);$('#filter span').textContent='All roles'
    $('#title').textContent=state.question
    for(const select of $$('#sorters select'))select.selectedIndex=0
    if(!archived&&!priv&&prefs.history&&!snapshot.device)save('active',snapshot.id)
    if(!archived&&prefs.history&&running())remember(snapshot,pinned())
  }
  const live=running()
  if(!live){
    closeStream();localStop=null;unset('active')
    if(!archived){
      if(prefs.history||pinned())remember(snapshot,pinned()).then(ok=>{if(!ok)toast('Storage unavailable. This session will stay in memory only.')})
      if(prefs.read&&state.answer.direct.sourceIds.length&&state.status==='completed')readAloud()
      send('haptic');check()
    }
  }
  cancelAnimationFrame(renderFrame)
  renderFrame=requestAnimationFrame(render)
}
function connect(id){
  closeStream()
  const s=stream=new EventSource('/api/sessions/'+encodeURIComponent(id)+'/events')
  s.onopen=()=>{if(stream===s)banner()}
  s.onmessage=e=>{
    if(stream!==s)return
    const snapshot=JSON.parse(e.data)
    if(snapshot.id===id)updateSession(snapshot)
  }
  s.onerror=()=>{
    if(stream!==s||!running())return
    banner('Connection lost. Reconnecting to the same research session…')
    closeStream()
    retryTimer=setTimeout(()=>resume(id),1800)
  }
}
async function resume(id){
  if(device||pending||clearing||!id)return
  const epoch=launchId,attempt=++resumeAttempt
  if(running())closeStream()
  try{
    const current=await api('sessions/'+encodeURIComponent(id))
    if(epoch!==launchId||attempt!==resumeAttempt)return
    banner();updateSession(current)
    if(running())connect(id)
  }catch(e){
    if(epoch!==launchId||attempt!==resumeAttempt)return
    if(e.code===401)return login()
    if(e.code===404){
      unset('active');banner('This session has expired. Run the search again for fresh evidence.')
      if(running())interrupted(state)
      else{const old=await read(id);if(old?.status==='running'&&epoch===launchId)interrupted(old)}
    }else{
      banner('Trying to reconnect to the research service…')
      clearTimeout(retryTimer);retryTimer=setTimeout(()=>resume(id),5000)
    }
  }
}
function interrupted(s){
  const copy=JSON.parse(JSON.stringify(s))
  copy.status='stopped'
  for(const a of copy.agents)if(['analysing','researching','queued'].includes(a.status)){a.status='skipped';a.output='Session disconnected.';copy.stats.skipped++}
  copy.stats.active=copy.stats.queued=0
  updateSession(copy)
}
async function start(text){
  if(pending||running()||clearing)return
  if(!text.trim())return $('#question').focus()
  skip();cancelVoice();silence();dismiss();pending=true;banner()
  $('#start').disabled=true;const epoch=++launchId
  try{
    await ready
    if(phoneApp&&navigator.onLine===false){banner(offlineMessage);return}
    if(health.offline){await check();if(health.offline)throw Error('The research service is offline. Reopen the launcher, then try again.')}
    if(health.authRequired)return login()
    const config={question:text.trim().slice(0,600),count:prefs.count,budget:prefs.budget,depth:prefs.depth,model:prefs.model,sources:[...prefs.sources],private:priv||!prefs.history}
    if(!health.models.some(m=>m.id===config.model))config.model='auto'
    closeStream();state=null
    $('#next').value=''
    if(device)localStop=runDevice(config,s=>{if(epoch===launchId)updateSession(s)})
    else{
      const s=await api('sessions',config)
      if(epoch!==launchId)return
      updateSession(s)
      if(running())connect(s.id)
    }
    window.scrollTo(0,0)
  }catch(e){section(true);if(e.code===401)login();else banner(e.message||'Unable to start. Check your connection.')}
  finally{pending=false;$('#start').disabled=false}
}
async function stop(){
  if(!running())return
  ++resumeAttempt
  $('#stop').disabled=true
  try{
    if(state.device)localStop?.()
    else{
      const id=state.id
      const stopped=await api('sessions/'+id+'/stop',{})
      if(state?.id===id)updateSession(stopped)
    }
  }catch{banner('Stop could not be confirmed. Reconnect and try again.');if(!stream)resume(state.id)}finally{$('#stop').disabled=false}
}
function home(){
  if(pending)return
  if(running())return show('Leave research?',`<p>This will stop the active tasks.</p><button class="primary stop" data-action="stopnew">Stop and start over</button>`)
  ++launchId;unset('active');closeStream();silence();cancelVoice();dismiss();skip()
  state=null;selected=filter='';section(true);banner();refreshBrain()
  $('#question').value='';$('#next').value='';lastCards=''
  for(const id of ['#claims','#cards','#stats','#agentStrip','#recent','#title','#panel'])$(id).replaceChildren()
  for(const id of ['#type','#domain']){$(id).length=1;delete $(id).dataset.labels}
  window.scrollTo(0,0)
}
$('#new').onclick=home;$('#brand').onclick=home;$('#home').onclick=()=>{dismiss();window.scrollTo(0,0);if(!state)$('#question').focus()}
$('#ask').onsubmit=e=>{e.preventDefault();start($('#question').value)}
$('#follow').onsubmit=e=>{
  e.preventDefault()
  const text=$('#next').value.trim()
  if(text)start(text+' — Context: '+state.question.slice(0,290))
}
$('#stop').onclick=stop
$('#pin').onclick=async()=>{
  if(!state)return
  const prev=pinned()
  if(prev&&!prefs.history)await drop(state.id)
  else if(!await remember(state,!prev))return toast('Not saved across restarts. Device storage is unavailable.')
  pinState();toast(prev?'Removed from Saved':'Research saved on this device')
}
function pinState(){
  const pin=$('#pin')
  pin.hidden=priv;pin.classList.toggle('active',pinned())
  pin.setAttribute('aria-label',pinned()?'Remove saved research':'Save research')
  pin.setAttribute('aria-pressed',String(pinned()))
}
const shownAgents=()=>state.agents.filter(a=>!filter||a.type===filter)
const detailOrder={researching:0,analysing:1,completed:2,uncertain:3,failed:4,queued:5,skipped:6}
function agentLink(a){
  return `<button class="agentLink" data-agent="${esc(a.id)}"><b class="status ${a.status}"></b><span>${esc(a.name)}</span><small>${a.status}</small></button>`
}
function render(){
  if(!state)return
  pinState();refreshBrain()
  const {stats:s,status,count,answer:a,sources}=state
  $('#phase').textContent=({running:'Dot Swarm active',completed:'Research complete',stopped:'Research stopped',failed:'Research failed',timeout:'Time limit reached'})[status]
  $('.liveinfo .lamp').className='lamp '+(running()||status==='completed'?'ok':'warn')
  $('#elapsed').textContent=(s.elapsedMs/1000).toFixed(1)+' s'
  $('#progress').max=count;$('#progress').value=count-s.queued-s.active
  $('#stats').innerHTML=`<div>${count} requested · ${s.sources} unique sources</div><div><b>${s.active}</b> active · <b>${s.completed}</b> completed · <b>${s.queued}</b> queued</div><small>${s.uncertain} uncertain · ${s.failed} failed · ${s.skipped} skipped</small>`
  $('#stop').hidden=!running();$('#new').hidden=running()
  const agents=shownAgents().sort((a,b)=>detailOrder[a.status]-detailOrder[b.status])
  $('#recent').innerHTML=agents.slice(0,3).map(agentLink).join('')||'<small>No agents match this role.</small>'
  $('#agentStrip').innerHTML=agents.slice(0,12).map(agentLink).join('')
  $('#speak').hidden=!a.direct.sourceIds.length
  $('#follow').hidden=running()
  const direct=running()&&!a.direct.sourceIds.length?'<p>Looking for relevant passages…</p>':claim(a.direct)
  const html=direct+(a.inference?claim(a.inference):'')+(a.findings.length?'<h3>Key findings</h3>'+a.findings.map(claim).join(''):'')+
    (a.disagreements.length?'<h3>Different perspectives</h3>'+a.disagreements.map(comparison).join(''):'')+
    (a.limitations.length?'<h3>Limitations</h3><ul>'+a.limitations.map(l=>'<li>'+esc(l)+'</li>').join('')+'</ul>':'')+
    `<div class="fine provenance">${esc(state.model==='none'?'Evidence only':state.model)} · ${s.requests} requests · ${s.cacheHits} cache hits · Peak ${s.peak} active</div>`
  if($('#claims').innerHTML!==html)$('#claims').innerHTML=html
  $('#ranked').hidden=!sources.length
  for(const field of ['domain','type']){
    const select=$('#'+field),value=select.value,labels=[...new Set(sources.map(s=>s[field]))].sort()
    if(select.dataset.labels===JSON.stringify(labels))continue
    select.dataset.labels=JSON.stringify(labels)
    select.length=1
    for(const label of labels)select.add(new Option(field==='type'?types[label]||label:label,label))
    select.value=labels.includes(value)?value:''
  }
  cards()
  if(modal==='agent')inspect(selected,true)
  if(modal==='agents')roster(true)
}
function comparison(c){
  return claim(c)+(c.passages?.length?'<details class="comparison"><summary>Compare passages</summary>'+c.passages.map(claim).join('')+'</details>':'')
}
function claim(c){
  const matched=c.sourceIds.length&&c.sourceIds.every(id=>state.sources.some(s=>s.id===id&&s.excerpt.includes(c.text)))
  const label=matched?c.label+' · Text matched to source':c.label
  return `<div class="claim"><p>${esc(c.text)} ${c.sourceIds.map(id=>{
    const index=state.sources.findIndex(s=>s.id===id)
    if(index<0)return ''
    const s=state.sources[index]
    return `<a class="cite" href="${esc(s.url)}" target="_blank" rel="noreferrer noopener" title="${esc(s.title)}" aria-label="Open source ${index+1}">${index+1}</a>`
  }).join(' ')}</p><small>${esc(label)}</small></div>`
}
const card=(s,detail=false)=>{
  const idx=state.sources.indexOf(s)+1
  return `<article class="source"><div class="row"><small>#${idx} · ${esc(types[s.type]||s.type)}</small><button class="score" data-action="score" title="Estimated evidence score">${s.score}<span>/100</span></button></div>
    <h3><a href="${esc(s.url)}" target="_blank" rel="noreferrer noopener">${esc(s.title)}</a></h3>
    <small>${esc(s.domain)} · ${date(s.date)} · ${esc(s.kind)}</small>
    <p>${esc(s.excerpt)}</p>
    <div class="fine">Relevance ${s.relevance} · Credibility ${s.credibility} · Support ${s.support}<br>Corroboration ${s.corroboration} · Freshness ${s.freshness}<br>Retrieved ${time(s.retrievedAt)}</div>
    <div class="row"><a class="chip open" target="_blank" rel="noreferrer noopener" href="${esc(s.url)}">Open source ${icon('arrow')}</a>
    ${detail?'':`<button class="chip" data-agent="${esc(s.agentId)}">View agent</button>`}</div></article>`
}
function cards(){
  const f=id=>$('#'+id).value
  const shown=state.sources.filter(s=>(!f('domain')||s.domain===f('domain'))&&(!f('type')||s.type===f('type'))&&s.score>=+f('minscore')&&(!+f('since')||Date.now()-Date.parse(s.date)<=+f('since')*86400000))
  const order=f('order')
  shown.sort((a,b)=>order==='date'?(Date.parse(b.date)||0)-(Date.parse(a.date)||0):order==='score'?b.score-a.score:a[order].localeCompare(b[order]))
  $('#total').textContent=shown.length
  const html=shown.map(s=>card(s)).join('')||'<p class="fine">No sources match these filters.</p>'
  if(lastCards===html)return
  lastCards=html;$('#cards').innerHTML=html
}
$('#sorters').onchange=cards
const dialog=$('#sheet'),panel=$('#panel')
function dismiss(){
  modal='';selected='';refreshBrain()
  if(dialog.contains($('#toast')))document.body.append($('#toast'))
  if(dialog.open)dialog.close()
}
function show(title,html,kind='panel',preserve=false){
  const pos=preserve?panel.scrollTop:0
  modal=kind;$('#sheet h2').textContent=title;panel.innerHTML=html;dialog.dataset.view=kind
  if(!dialog.open)dialog.showModal()
  panel.scrollTop=pos
}
$('.close').onclick=dismiss
dialog.onclick=e=>{if(e.target===dialog&&(e.clientY<dialog.getBoundingClientRect().top||e.clientX<dialog.getBoundingClientRect().left||e.clientX>dialog.getBoundingClientRect().right||e.clientY>dialog.getBoundingClientRect().bottom))dismiss()}
dialog.oncancel=e=>{e.preventDefault();dismiss()}
function inspect(id,preserve=false){
  const a=state?.agents.find(a=>a.id===id)
  if(!a)return
  if(!preserve){selected=id;refreshBrain();send('haptic')}
  const evidence=state.sources.filter(s=>a.sourceIds.includes(s.id))
  show('Agent inspector',`<div class="row inspectNav"><button data-step="-1" aria-label="Previous agent">‹</button><h3>${esc(a.name)}</h3><button data-step="1" aria-label="Next agent">›</button></div>
    <div class="fine serial">${esc(a.id)}</div><div class="row"><b class="status ${a.status}"></b>${a.status} · ${esc(roles[a.type])}</div>
    <h3>Assignment</h3><p>${esc(a.task)}</p><h3>Findings</h3><p>${esc(a.output||'No findings yet.')}</p>
    ${a.uncertainty?`<p class="warnText">${esc(a.uncertainty)}</p>`:''}
    <p class="fine">Started ${time(a.startedAt)}<br>Finished ${time(a.finishedAt)}</p>
    ${evidence.map(s=>card(s,true)).join('')}<button data-action="roster" class="chip">View all agents</button>`,'agent',preserve)
}
function step(dir){
  const all=shownAgents(),pos=all.findIndex(a=>a.id===selected)
  if(all.length)inspect(all[(pos+dir+all.length)%all.length].id)
}
let touch
panel.addEventListener('touchstart',e=>{touch=e.touches[0]},{passive:true})
panel.addEventListener('touchend',e=>{
  if(!touch||modal!=='agent')return
  const {clientX:x,clientY:y}=e.changedTouches[0]
  if(Math.abs(x-touch.clientX)>65&&Math.abs(y-touch.clientY)<42)step(x<touch.clientX?1:-1)
},{passive:true})
function roster(preserve=false){
  show('Research agents',`<div class="statuses">${Object.keys(detailOrder).map(s=>`<span><b class="status ${s}"></b>${s}</span>`).join('')}</div>
    <button class="chip" data-action="filter">${icon('filter')} ${esc(roles[filter]||'All roles')}</button>
    <div class="roster">${shownAgents().map(agentLink).join('')||'No agents match.'}</div>`,'agents',preserve)
}
function filterRoles(){
  const back=modal==='agents'
  show('Filter agents',Object.entries({'':'All roles',...roles}).map(([k,t])=>`<button class="list ${filter===k?'active':''}" data-role="${k}" data-return="${back}">${t}<small>${state.agents.filter(a=>!k||a.type===k).length}</small></button>`).join(''))
}
$('#filter').onclick=filterRoles
$('#showAgents').onclick=()=>roster()
function score(){
  show('Evidence scores',`<p>These estimates describe the quality of the retrieved evidence. They cannot establish the probability that a claim is true.</p>
   <dl>${[['Query relevance','40%'],['Source credibility and origin','25%'],['Supporting detail','20%'],['Independent corroboration','10%'],['Freshness when relevant','5%']].map(([k,v])=>`<div class="row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
   <p>Relevance measures word overlap with the title and passage. Credibility depends on provenance and source type. Longer passages with relevant, complete sentences earn more support.</p>
   <p>Near duplicates are merged. Related wording across different origins can raise a score. Opposing wording removes that credit. Shared originals may escape detection. For timeless questions, every source gets the same freshness points.</p>
   <p class="fine">A source excerpt is a retrieved statement, not a verified fact. Read the original to check its context.</p>`)
}
$('#scoreInfo').onclick=score
function login(){
  show('Connect to Dot Swarm',`<p>Enter the access code from the computer running your research service.</p>
  <form id="login"><input id="token" type="password" autocomplete="current-password" aria-label="Access code" placeholder="Access code" required><button class="primary">Connect</button></form>`,'login')
  $('#login').onsubmit=async e=>{
    e.preventDefault()
    try{await api('login',{token:$('#token').value.trim()});dismiss();await check();resume(get('active',''))}
    catch{toast('Could not sign in. Check the access code.')}
  }
}
async function library(pins){
  if(priv)return show('Private research','<p>History and saved research are unavailable in a private tab.</p>')
  const items=list.filter(i=>!pins||i.pinned)
  show(pins?'Saved research':'Research history',`<div class="library">${items.map(i=>`<div class="row"><button class="list" data-open="${esc(i.id)}"><span>${esc(i.question)}<small>${date(i.startedAt)} · ${i.stats.sources} sources${i.pinned?' · Saved':''}</small></span></button><button class="round" aria-label="Remove session" data-drop="${esc(i.id)}">${icon('delete')}</button></div>`).join('')||`<p class="fine">${pins?'Tap the bookmark on a research session to keep it here.':prefs.history?'Your research sessions will appear here.':'Research history is turned off.'}</p>`}</div>`,pins?'saved':'history')
}
$('#history').onclick=()=>library(false);$('#saved').onclick=()=>library(true)
async function openSession(id){
  if(pending||clearing)return
  if(running()&&state.id!==id)return toast('Stop the current search before opening another.')
  dismiss();if(running()&&state.id===id)return
  const item=await read(id)
  if(!item)return toast('This session is no longer available.')
  ++launchId;closeStream();silence();window.scrollTo(0,0)
  if(item.status!=='running')updateSession(item,true)
  else if(item.device||device)interrupted(item)
  else await resume(item.id)
}
function choice(key,label,options){
  return `<label class="field">${label}<select data-pref="${key}">${Object.entries(options).map(([v,t])=>`<option value="${esc(v)}" ${String(prefs[key])===v?'selected':''}>${esc(t)}</option>`).join('')}</select></label>`
}
const toggle=(key,label)=>`<label class="field">${label}<input type="checkbox" data-pref="${key}" ${prefs[key]?'checked':''}></label>`
const timeFields=()=>choice('depth','Research depth',{quick:'Quick',balanced:'Balanced',deep:'Deep'})+choice('budget','Time budget',{15:'15 seconds',30:'30 seconds',60:'1 minute',120:'2 minutes',180:'3 minutes'})
function sourceMenu(){
  show('Source preferences',`<p class="fine">Choose which kinds of evidence the swarm can look for. Coverage depends on available providers.</p>
  ${Object.entries(types).map(([k,v])=>`<label class="field">${v}<input type="checkbox" data-source="${k}" ${prefs.sources.includes(k)?'checked':''}></label>`).join('')}
  <button class="primary" data-action="done">Done</button>`)
}
$('#sourcesPick').onclick=sourceMenu
$('#timePick').onclick=()=>show('Research settings',timeFields()+'<p class="fine">Depth controls how widely to search. The swarm may stop early if it finds enough evidence.</p><button class="primary" data-action="done">Done</button>')
function providers(){
  if(health?.authRequired)return login()
  show('Provider availability',`<p class="fine">${health?.device?'Direct public API requests on this device.':'Research service connected. Source availability is updated after each request.'} ${health?.concurrency||0} concurrent tasks allowed.</p>
    ${(health?.providers||[]).map(p=>`<div class="provider"><div class="row"><b class="lamp ${p.status==='available'?'ok':p.status==='limited'?'warn':''}"></b><strong>${esc(p.name)}</strong><small>${esc(p.status)}</small></div><small>${esc(p.detail)}</small></div>`).join('')}
  <p class="fine">Queries go to the selected information providers. If no model is available, the swarm ranks and cites extracted sentences. Provider limits and connection failures can reduce coverage.</p>
    <button class="primary" data-action="refresh">Check again</button>`)
}
$('#health').onclick=async()=>{await check();providers()}
function settings(){
  const stats=state?.stats
  const lang={'en-US':'English (US)','en-GB':'English (UK)','es-ES':'Español','fr-FR':'Français','de-DE':'Deutsch','it-IT':'Italiano','pt-BR':'Português','ja-JP':'日本語','zh-CN':'普通话','hi-IN':'हिन्दी','ko-KR':'한국어'}
  if(!lang[prefs.language])lang[prefs.language]=prefs.language
  show('Settings',`${showInstall?'<button class="list" data-action="install">Add to iPhone Home Screen <span>›</span></button>':''}<h3>Research</h3>
  <label class="field block">${modes[counts.indexOf(prefs.count)]} · ${prefs.count} agents<input data-pref="count" type="range" min="0" max="5" value="${counts.indexOf(prefs.count)}" step="1"></label>
  ${timeFields()}
  ${phoneApp?'<p class="fine">Dot Swarm sends search terms to the providers you select. Your device compares the results and assembles cited excerpts without a language model.</p>':choice('model','Model',Object.fromEntries((health?.models||[{id:'auto',name:'Automatic'}]).map(m=>[m.id,m.name])))}
  <button class="list" data-action="providers">Providers <span>›</span></button>
  <button class="list" data-action="sources">Source preferences <span>›</span></button>
  <h3>Voice</h3>${choice('language','Language',lang)}${toggle('read','Read finished answers aloud')}
  <p class="fine">${native?'Speech uses on-device recognition where supported.':'Browser speech recognition may use an external speech service and requires permission. Availability varies by browser.'} Dot Swarm does not save microphone audio. Most search providers return English results.</p>
  <h3>Brain</h3>${choice('color','Colour',{cyan:'Cyan & violet',violet:'Violet',orange:'Amber'})}
  ${choice('quality','Quality',{high:'High',balanced:'Balanced',low:'Low'})}${toggle('saver','Battery saver')}
  <button class="list" data-action="replay">Replay introduction <span>›</span></button>
  <h3>Data</h3>${priv?'<p class="fine">Private session. History is disabled.</p>':toggle('history','Remember research on this device')}
  <p class="fine">${list.length} recent or saved sessions · ${list.reduce((n,x)=>n+x.stats.requests,0)} requests recorded${stats?`<br>Current session used ${stats.requests} requests and ${stats.cacheHits} cache hits. Peak concurrency was ${stats.peak} in ${(stats.elapsedMs/1000).toFixed(1)} seconds.`:''}</p>
  <button class="list danger" data-action="clear">Clear research data ${icon('delete')}</button>
  ${health&&!device?'<button class="list" data-action="logout">Disconnect service session</button>':''}
  <button class="list" data-action="about">About Dot Swarm <span>›</span></button>`,'settings')
}
$('#settings').onclick=settings
function about(){
  show('Dot Swarm',`<p>${phoneApp?'Search terms go directly to public information providers. Your device ranks the sources and assembles cited passages. History and saved sessions stay in this browser or Home Screen app. New research needs an internet connection. Open citations in your browser.':native?'Open citations inside Dot Swarm. Use the browser toolbar for tabs, bookmarks, downloads and navigation.':'This web companion runs research sessions. Links open in a separate browser tab. Website navigation, private tabs, downloads and browser history belong to the native iPhone and iPad app.'}</p>
    ${showInstall?'<button class="chip" data-action="install">Add to iPhone Home Screen</button>':''}
    <p>Choose a question, then select a coloured neuron to inspect the assigned task and its evidence. Before a search, the brain shows anatomical texture only. Skipped tasks have no findings.</p>
    <p>${phoneApp?'This edition works without a PC, API keys or a language model.':'Answers use retrieved passages. A model can plan queries and select excerpts.'} Read the original sources, especially when excerpts conflict or evidence is sparse.</p>
    <button class="chip" data-action="score">How scores work</button>
    <p class="fine">Anatomy adapted from <a target="_blank" rel="noreferrer" href="https://commons.wikimedia.org/wiki/File:Brain_AS.stl">Brain AS by AgnieszkaStarostecka</a> (<a target="_blank" rel="noreferrer" href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>). Reduced mesh with custom shaders. Graphics by ForgeGUI. Manrope under the SIL Open Font License.</p>`)
}
$('#about').onclick=about
panel.onchange=e=>{
  const v=e.target,k=v.dataset.pref
  if(k){
    prefs[k]=v.type==='checkbox'?v.checked:k==='count'?counts[+v.value]:k==='budget'?+v.value:v.value
    if(k==='count'){const y=panel.scrollTop;settings();panel.scrollTop=y}
    if(k==='history'&&!prefs.history)unset('active')
    if(k==='model')check()
  }else if(v.dataset.source){
    const enabled=$$('[data-source]:checked').map(s=>s.dataset.source)
    if(!enabled.length){v.checked=true;return toast('Select at least one source type.')}
    prefs.sources=enabled
  }
  options();savePrefs()
}
document.addEventListener('click',async e=>{
  const a=e.target.closest('a')
  if(a){
    const url=new URL(a.href)
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password){e.preventDefault();return}
    if(native){e.preventDefault();send('open',{url:url.href})}
    return
  }
  const button=e.target.closest('button')
  if(!button)return
  const d=button.dataset
  if(d.count){slider(+d.count);savePrefs();send('haptic')}
  if(d.topic){$('#question').value=presets[+d.topic][topicIndex];start($('#question').value)}
  if(d.agent)inspect(d.agent)
  if(d.step)step(+d.step)
  if(d.open)openSession(d.open)
  if(d.drop){
    if(running()&&state.id===d.drop)return toast('Stop research before removing the active session.')
    const saved=modal==='saved'
    await remove(d.drop);library(saved);pinState()
  }
  if(d.role!==undefined){filter=d.role;$('#filter span').textContent=roles[filter]||'All roles';dismiss();render();if(d.return==='true')roster()}
  switch(d.action){
    case 'stopnew':await stop();if(!running())home();break
    case 'roster':roster();break
    case 'filter':filterRoles();break
    case 'score':score();break
    case 'providers':case 'refresh':await check();providers();break
    case 'sources':sourceMenu();break
    case 'done':dismiss();break
    case 'about':about();break
    case 'install':show('Add to Home Screen',`<p>1. Open this page in Safari on your iPhone.</p><p>2. Tap <b>Share</b> in the toolbar or the More menu. Scroll down and choose <b>Add to Home Screen</b>.</p><p>3. Leave <b>Open as Web App</b> on if shown and tap <b>Add</b>.</p><p class="fine">Launch the new icon while online. Save research there so you can read it later in the app. Safari and the Home Screen app may keep separate histories.</p>`);break
    case 'replay':dismiss();if(running()||state)toast('Return to New research to replay the introduction.');else intro();break
    case 'logout':if(running())return toast('Stop research first.');await api('logout',{}).then(()=>{dismiss();check()}).catch(()=>toast('Unable to disconnect.'));break
    case 'clear':show('Clear research data?',`<p>Remove saved sessions, search history and cached device evidence. Active research will stop. Browser history is managed separately.</p><button class="primary stop" data-action="erase">Clear and stop</button>`);break
    case 'erase':
      if(pending||clearing)return toast('Wait for the current request to finish starting.')
      clearing=true
      ++resumeAttempt;clearTimeout(retryTimer)
      try{
      await stop()
      if(running())return toast('Unable to confirm cancellation. Try again.')
      for(const i of [...list])await remove(i.id)
      if(state&&!state.device)await remove(state.id)
      await clear();forget();home();toast('Research data cleared on this device.')
      }finally{clearing=false}
      break
  }
})
async function remove(id){
  const item=list.find(i=>i.id===id)
  if(!device&&!item?.device)await api('sessions/'+encodeURIComponent(id),null,'DELETE').catch(e=>{if(e.code!==404)toast('Could not delete the temporary service copy.')})
  await drop(id)
}

let preVoice=''
function listenUI(on){
  recording=on
  $('#mic').classList.toggle('listening',on)
  $('#mic').setAttribute('aria-label',on?'Stop dictation':'Dictate a question')
  $('#mic').setAttribute('aria-pressed',String(on))
  $('#question').placeholder=on?'Listening…':'What would you like to research?'
  $('#question').readOnly=on
}
function cancelVoice(){
  if(!recording)return
  if(native)send('stopListening')
  if(recognition){recognition.onresult=null;recognition.onerror=null;recognition.onend=null;recognition.abort();recognition=null}
  listenUI(false)
}
function transcription(text){
  if(recording&&text)$('#question').value=(preVoice+text).slice(0,480)
}
$('#mic').onclick=()=>{
  if(recording){cancelVoice();return}
  silence();preVoice=$('#question').value.trim();if(preVoice)preVoice+=' '
  if(native){listenUI(true);send('listen',{language:prefs.language});return}
  const Speech=window.SpeechRecognition||window.webkitSpeechRecognition
  if(!Speech||!window.isSecureContext)return toast('Voice input requires a supported browser on HTTPS or localhost. You can also use keyboard dictation.')
  const r=recognition=new Speech()
  r.interimResults=true;r.continuous=false;r.lang=prefs.language
  r.onresult=e=>transcription(Array.from(e.results,a=>a[0].transcript).join(' '))
  r.onerror=e=>{if(e.error!=='aborted')toast('Dictation stopped. '+(e.error==='not-allowed'?'Check microphone permissions.':e.error))}
  r.onend=()=>{if(recognition===r){listenUI(false);recognition=null}}
  try{listenUI(true);r.start()}catch{listenUI(false);toast('Unable to start dictation.')}
}
window.addEventListener('dotvoice',({detail:d})=>{
  transcription(d.text)
  if(!d.recording)listenUI(false)
  if(d.error)toast(d.error)
})
function speakingUI(on){
  speaking=on;$('#speak').classList.toggle('listening',on)
  $('#speak').setAttribute('aria-label',on?'Stop reading':'Read answer aloud')
}
function silence(){
  if(!speaking)return
  if(native)send('stopSpeaking')
  else window.speechSynthesis?.cancel()
  speakingUI(false)
}
function readAloud(){
  if(speaking)return silence()
  if(!state||!speakText())return
  const text=speakText()
  if(native){speakingUI(true);send('speak',{text,language:prefs.language});return}
  if(!window.speechSynthesis)return toast('Text to speech is unavailable.')
  const speech=new SpeechSynthesisUtterance(text);speech.lang=prefs.language
  speech.onend=speech.onerror=()=>speakingUI(false)
  speakingUI(true);speechSynthesis.speak(speech)
}
$('#speak').onclick=readAloud
window.addEventListener('dotspeech',({detail})=>speakingUI(detail.speaking))
window.addEventListener('dotask',e=>{
  const q=e.detail?.question
  if(!q)return
  if(running()){
    show('Research is active','<p>Stop the active search before starting a new question.</p><button class="primary stop" id="replaceSearch">Stop and search again</button>')
    $('#replaceSearch').onclick=async()=>{await stop();if(!running())start(q)}
    return
  }
  start(q)
})
async function foreground(){
  if(document.hidden){cancelVoice();return}
  if(running()&&!state.device&&!pending)resume(state.id)
  else{
    await check()
    if(!state&&!health.authRequired&&!device&&!pending)resume(get('active',''))
  }
}
window.addEventListener('dotforeground',foreground)
document.addEventListener('visibilitychange',foreground)
window.addEventListener('online',foreground)
if(phoneApp){
  window.addEventListener('offline',check)
  if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js',{updateViaCache:'none'}).catch(()=>{
    toast('Offline launch unavailable. You can still use Dot Swarm online.')
  })
}
window.addEventListener('storage',e=>{if(e.key==='dot-swarm.index'&&state)pinState()})
window.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!dialog.open){fullscreen(false);skip();cancelVoice();silence()}
  if(modal==='agent'&&['ArrowLeft','ArrowRight'].includes(e.key))step(e.key==='ArrowRight'?1:-1)
})
const ready=check()
options();suggestions()
const active=get('active','')
if(!get('intro',false)&&!active&&brain){
  brain.ready?.then(ok=>{if(ok&&!state){intro();save('intro',true)}})
}
ready.then(()=>{
  if(active&&!health.authRequired&&!device)resume(active)
  send('ready')
})
