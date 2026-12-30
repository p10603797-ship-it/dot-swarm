// Full snapshots live on this device. Session IDs can reconnect while the service retains them.
const ephemeral=!!window.dotPrivate
const memory=new Map()
let store
try{if(!ephemeral)store=window.localStorage}catch{}
// Only the tab that started a search may resume it automatically.
const storage=k=>!ephemeral&&k==='active'?window.sessionStorage:store
export const get=(k,fallback)=>{try{return JSON.parse(storage(k)?.getItem('dot-swarm.'+k)??'null')??fallback}catch{return fallback}}
export const save=(k,v)=>{try{storage(k)?.setItem('dot-swarm.'+k,JSON.stringify(v));return !!storage(k)}catch{return false}}
export const unset=k=>{try{storage(k)?.removeItem('dot-swarm.'+k)}catch{}}
const database=new Promise(resolve=>{
  if(ephemeral)return resolve(null)
  try{
    const request=indexedDB.open('dot-swarm',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('sessions')
    request.onerror=request.onblocked=()=>resolve(null)
    request.onsuccess=()=>resolve(request.result)
  }catch{resolve(null)}
})
async function access(method,...params){
  const db=await database
  if(!db)throw Error('No local storage')
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('sessions',method==='get'?'readonly':'readwrite')
    const r=tx.objectStore('sessions')[method](...params)
    tx.oncomplete=()=>resolve(r.result)
    tx.onerror=tx.onabort=()=>reject(tx.error)
  })
}
export const list=get('index',[])
window.addEventListener('storage',e=>{
  if(!ephemeral&&e.key==='dot-swarm.index'){
    list.splice(0,list.length,...get('index',[]))
    memory.clear()
  }
})
export async function read(id){
  return memory.get(id)||await access('get',id).catch(()=>null)||get('record.'+id,null)
}
export async function remember(state,pinned){
  if(ephemeral)return false
  const item={id:state.id,question:state.question,startedAt:state.startedAt,stats:state.stats,pinned,status:state.status,device:!!state.device}
  const prev=list.findIndex(x=>x.id===state.id)
  if(prev>=0)list.splice(prev,1)
  list.unshift(item)
  const old=list.filter(x=>!x.pinned).slice(25)
  for(const entry of old)await drop(entry.id)
  memory.set(state.id,state)
  if(memory.size>4)memory.delete(memory.keys().next().value)
  const saved=save('index',list)
  try{await access('put',state,state.id);return saved}catch{return saved&&save('record.'+state.id,state)}
}
export async function drop(id){
  memory.delete(id);unset('record.'+id)
  const i=list.findIndex(x=>x.id===id)
  if(i>=0)list.splice(i,1)
  save('index',list)
  await access('delete',id).catch(()=>{})
}
export async function clear(){
  memory.clear()
  for(const entry of list)unset('record.'+entry.id)
  list.length=0;unset('index');unset('active')
  await access('clear').catch(()=>{})
}
