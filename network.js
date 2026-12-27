// Два независимых канала. Оба получают одни и те же сообщения с общим идентификатором.
const prefix = 'ksitsu-mafia-49b2/v1/'
const directory = prefix + 'lobby'
const enc = new TextEncoder()
const dec = new TextDecoder()
const format = {name: 'ECDH', namedCurve: 'P-256'}
const encode = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replaceAll('/','_').replaceAll('+','-').replaceAll('=','')
const decode = str => Uint8Array.from(atob(str.replaceAll('_','/').replaceAll('-','+')), c=>c.charCodeAt(0))
export const token = () => encode(crypto.getRandomValues(new Uint8Array(12)))
export const validPeer = id => typeof id === 'string' && /^B[\w-]{86}$/.test(id)

export async function identity() {
  let raw = JSON.parse(sessionStorage.getItem('mafia-key') || 'null')
  if (!raw) {
    const pair = await crypto.subtle.generateKey(format,true,['deriveKey'])
    raw = await crypto.subtle.exportKey('jwk',pair.privateKey)
    sessionStorage.setItem('mafia-key',JSON.stringify(raw))
  }
  const secret = await crypto.subtle.importKey('jwk',raw,format,false,['deriveKey'])
  const id = encode([4,...decode(raw.x),...decode(raw.y)])
  const cache = new Map()
  async function key(other) {
    if (!cache.has(other)) {
      const pub = await crypto.subtle.importKey('raw',decode(other),format,false,[])
      const shared = await crypto.subtle.deriveKey({name:'ECDH', public:pub},secret,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
      if(cache.size>120) cache.clear()
      cache.set(other,shared)
    }
    return cache.get(other)
  }
  return {id,key}
}

export function network(me, onStatus, onDirectory, onPrivate) {
  const links = new Set(), seen = new Set()
  const inbox = prefix + me.id
  function send(topic,data) {
    const msg = JSON.stringify({...data, src:me.id, uid:token()})
    for(const c of links) if (c.connected) c.publish(topic,msg)
  }
  const announce = data => send(directory,data)
  const params = (iv,a,b) => ({name:'AES-GCM', iv, additionalData:enc.encode(a+b)})
  async function direct(to,data) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const bytes = await crypto.subtle.encrypt(params(iv,me.id,to),await me.key(to),enc.encode(JSON.stringify(data)))
    send(prefix+to,{iv:encode(iv), box:encode(bytes)})
  }
  async function incoming(topic,buf) {
    if(buf.length>48000) return
    try {
      const msg = JSON.parse(buf.toString())
      if (!validPeer(msg.src) || msg.src===me.id || typeof msg.uid!=='string' || seen.has(msg.uid)) return
      seen.add(msg.uid)
      if(seen.size>1024) seen.delete(seen.values().next().value)
      if(topic===directory) return onDirectory(msg)
      if(topic!==inbox) return
      const bytes = await crypto.subtle.decrypt(params(decode(msg.iv),msg.src,me.id),await me.key(msg.src),decode(msg.box))
      onPrivate(msg.src,JSON.parse(dec.decode(bytes)))
    } catch { /* Игнорируем посторонние пакеты открытого сервера. */ }
  }
  const servers = [
    ['wss://broker.emqx.io:8084/mqtt',{}],
    ['wss://public.cloud.shiftr.io/mqtt',{username:'public',password:'public'}]
  ]
  for (const [url, options] of servers) {
    const client = mqtt.connect(url,{...options, clientId:'mf-'+token(),keepalive:25, connectTimeout:9000,
      reconnectPeriod:3500,resubscribe:false,queueQoSZero:false})
    client.on('error',()=>{})
    client.on('connect',()=>{
      client.subscribe([directory,inbox],(err,grants)=>{
        if(err || !client.connected || grants?.some(g=>g.qos===128)) return
        links.add(client)
        onStatus(true)
      })
    })
    client.on('message',incoming)
    client.on('close',()=>{links.delete(client);onStatus(links.size>0)})
  }
  return {direct,announce}
}
