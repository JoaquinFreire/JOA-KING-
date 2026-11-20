const memoryStorageScript = `(()=>{const values=new Map();globalThis.appStorage={get length(){return values.size},key(index){return [...values.keys()][index]??null},getItem(key){key=String(key);return values.has(key)?values.get(key):null},setItem(key,value){values.set(String(key),String(value))},removeItem(key){values.delete(String(key))},clear(){values.clear()}}})();`

const memoryIndexedDbScript = `(()=>{const databases=new Map();const request=(operation,upgrade=false)=>{const item={};setTimeout(()=>{try{item.result=operation();if(upgrade)item.onupgradeneeded?.();item.onsuccess?.()}catch(error){item.error=error;item.onerror?.({target:{error}})}},0);return item};globalThis.appDatabase={open(name){let stores=databases.get(name);const upgrade=!stores;if(!stores){stores=new Map();databases.set(name,stores)}const db={createObjectStore(store){if(stores.has(store))throw new Error('Object store already exists');stores.set(store,new Map())},transaction(store){return{objectStore(){const values=stores.get(store);if(!values)throw new Error('Object store does not exist');return{put(value,key){values.set(key,value)},get(key){return request(()=>values.get(key))}}}}}};return request(()=>db,upgrade)}}})();`

const visibilitySchedulerScript = `(()=>{const nativeRequestAnimationFrame=globalThis.requestAnimationFrame.bind(globalThis);const nativeCancelAnimationFrame=globalThis.cancelAnimationFrame.bind(globalThis);const nativeSetInterval=globalThis.setInterval.bind(globalThis);const nativeClearInterval=globalThis.clearInterval.bind(globalThis);let nextFrame=0;let nextInterval=0;const activeFrames=new Map();const deferredFrames=new Map();const intervals=new Map();const scheduleFrame=(id,callback)=>{if(document.hidden){deferredFrames.set(id,callback);return}const nativeId=nativeRequestAnimationFrame(timestamp=>{activeFrames.delete(id);if(document.hidden){deferredFrames.set(id,callback);return}callback(timestamp)});activeFrames.set(id,{nativeId,callback})};const startInterval=timer=>{if(document.hidden||timer.nativeId!==null)return;timer.nativeId=nativeSetInterval(()=>{if(!document.hidden)timer.callback(...timer.args)},timer.delay)};globalThis.requestAnimationFrame=callback=>{const id=++nextFrame;scheduleFrame(id,callback);return id};globalThis.cancelAnimationFrame=id=>{deferredFrames.delete(id);const frame=activeFrames.get(id);if(frame){nativeCancelAnimationFrame(frame.nativeId);activeFrames.delete(id)}};globalThis.setInterval=(callback,delay,...args)=>{const id=++nextInterval;const timer={callback,delay,args,nativeId:null};intervals.set(id,timer);startInterval(timer);return id};globalThis.clearInterval=id=>{const timer=intervals.get(id);if(!timer)return;if(timer.nativeId!==null)nativeClearInterval(timer.nativeId);intervals.delete(id)};document.addEventListener('visibilitychange',()=>{if(document.hidden){for(const [id,frame] of activeFrames){nativeCancelAnimationFrame(frame.nativeId);activeFrames.delete(id);deferredFrames.set(id,frame.callback)}for(const timer of intervals.values()){if(timer.nativeId!==null){nativeClearInterval(timer.nativeId);timer.nativeId=null}}return}for(const [id,callback] of deferredFrames){deferredFrames.delete(id);scheduleFrame(id,callback)}for(const timer of intervals.values())startInterval(timer)})})();`

const injectBootstrap = (source, scripts) => {
  const bootstrap = `<script>${scripts.join(';')}</script>`
  const scriptStart = source.search(/<script\b/i)
  if (scriptStart >= 0) return `${source.slice(0, scriptStart)}${bootstrap}${source.slice(scriptStart)}`
  const bodyEnd = source.search(/<\/body\s*>/i)
  if (bodyEnd >= 0) return `${source.slice(0, bodyEnd)}${bootstrap}${source.slice(bodyEnd)}`
  return `${bootstrap}${source}`
}

export const prepareHtmlApp = (source) => {
  let html = String(source || '')
  const usesMemoryStorage = /\b(?:localStorage|sessionStorage)\b/.test(html)
  const usesIndexedDb = /\b(?:window\.)?indexedDB\b/.test(html)
  const usesCookies = /\bdocument\.cookie\b/.test(html)
  const usesAnimationLoop = /\brequestAnimationFrame\s*\(|\bsetInterval\s*\(/.test(html)
  const hasVisibilityGuard = /document\.(?:hidden|visibilityState)|visibilitychange|IntersectionObserver/.test(html)
  const bootstrap = []

  if (usesMemoryStorage) {
    html = html.replace(/\b(?:(?:window|globalThis)\.)?(?:localStorage|sessionStorage)\b/g, 'appStorage')
    bootstrap.push(memoryStorageScript)
  }
  if (usesIndexedDb) {
    html = html.replace(/\b(?:window\.)?indexedDB\b/g, 'appDatabase')
    bootstrap.push(memoryIndexedDbScript)
  }
  if (usesCookies) {
    html = html.replace(/\bdocument\.cookie\b/g, 'appCookie')
    bootstrap.push('globalThis.appCookie=""')
  }
  if (usesAnimationLoop && !hasVisibilityGuard) bootstrap.push(visibilitySchedulerScript)
  return bootstrap.length ? injectBootstrap(html, bootstrap) : html
}
