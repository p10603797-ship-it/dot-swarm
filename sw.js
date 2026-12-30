// Build-time list, scoped to this release. No search requests or results enter this cache.
const prefix='dot-swarm-shell-'
const version=prefix+'52e900fa98c14c'
const paths=["./","./manifest.webmanifest","./style.css","./app.js","./device.js","./archive.js","./brain.js","./evidence.js","./assets/cortex.bin","./assets/agents.png","./assets/apple-touch-icon.png","./assets/arrow.png","./assets/book.png","./assets/delete.png","./assets/energy.jpg","./assets/expand.png","./assets/file.png","./assets/filter.png","./assets/gear.png","./assets/history.png","./assets/icon-192.png","./assets/icon-512.png","./assets/manrope-500.woff2","./assets/manrope-600.woff2","./assets/manrope-700.woff2","./assets/manrope-800.woff2","./assets/mark.png","./assets/mic.png","./assets/neural.jpg","./assets/rotate.png","./assets/save.png","./assets/search.png","./assets/space.jpg","./assets/speaker.png","./assets/time.png","./assets/web.png"]
const urls=new Set(paths.map(path=>new URL(path,self.registration.scope).href))
self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(version)
    // Limit concurrent requests on mobile. Activation waits for the previous app to close.
    for(let i=0;i<paths.length;i+=6){
      await cache.addAll(paths.slice(i,i+6).map(url=>new Request(url,{cache:'reload'})))
    }
  })())
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const name of await caches.keys())if(name.startsWith(prefix)&&name!==version)await caches.delete(name)
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event=>{
  const r=event.request
  if(r.method!=='GET'||!urls.has(r.url))return
  event.respondWith((async()=>{
    const cache=await caches.open(version)
    return (await cache.match(r,{ignoreVary:true})) || fetch(r)
  })())
})

