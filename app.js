import {identity,network} from './network.js'
import {create,view,change,deal,limit} from './game.js'
import {render,notice} from './ui.js'

const rooms = new Map()
const saved = JSON.parse(sessionStorage.getItem('mafia-session') || '{}')
let room=saved.room, target=saved.target, state=saved.state, seq=saved.seq||0
let connected=false, lastResponse=0, pending, lastDiscovery=0, wake, me, net
const departed = new Set()
if(room?.stage==='dealing') room.stage='lobby'
const now = Date.now
const persist = () => sessionStorage.setItem('mafia-session',JSON.stringify({room,target,state,seq}))

function display() {
  const lag=target && now()-lastResponse>14000
  render({state,connecting:!!target&&!state,owner:!!room,rooms,connected,lag,busy:!!pending},action)
}
function update() {
  room.rev++
  state=view(room,me.id)
  persist()
  display()
}
function ad(closed=false) {
  if(!room) return
  net.announce({type:'listing',rid:room.rid,code:room.code,rev:room.rev,
    n:Object.keys(room.people).length, closed:closed||room.stage!=='lobby'})
}
function directory(msg) {
  if(room) {
    if(msg.type==='ask' && now()-lastDiscovery>500) {lastDiscovery=now();ad()}
    return
  }
  if(target || msg.type!=='listing' || !/^\d{4}$/.test(msg.code) ||
    !/^[\w-]{16}$/.test(msg.rid) || !Number.isInteger(msg.n) || msg.n<1 || msg.n>limit+1) return
  const prev=rooms.get(msg.src)
  if(prev?.rid===msg.rid && prev.rev>msg.rev) return
  if(msg.closed) rooms.delete(msg.src)
  else if(rooms.size<80 || prev) rooms.set(msg.src,{...msg,at:now()})
  display()
}
function send(id,data) {
  net.direct(id,data).catch(()=>{})
}
function sync(id) {
  if(id!==me.id) send(id,{type:'sync',data:view(room,id)})
}
function broadcast() {
  update()
  for (const id of Object.keys(room.people)) sync(id)
  ad()
}
function apply(id,cmd) {
  if(!change(room,id,cmd)) {sync(id);return}
  broadcast()
  if(room.stage==='dealing') {
    const current=room
    deal(current).then(()=>{if(room===current) broadcast()})
  }
}
function incoming(id,msg) {
  if(room && msg.type==='request') {
    if(msg.rid!==room.rid) return
    const person=room.people[id]
    if(!person) {
      if(msg.action==='leave' || (departed.has(id) && !msg.joining)) return
      departed.delete(id)
      if(room.stage!=='lobby' || Object.keys(room.people).length>=limit+1) {
        send(id,{type:'closed',rid:room.rid})
        return
      }
      room.people[id]={kind:'',seen:now(),seq:msg.seq||0}
      broadcast()
      return
    }
    person.seen=now()
    if(!msg.action || !Number.isSafeInteger(msg.seq) || msg.seq<=person.seq) {
      sync(id)
      return
    }
    person.seq=msg.seq
    if(msg.action==='leave' && room.stage==='lobby') {
      departed.add(id)
      delete room.people[id]
      broadcast()
    } else apply(id,msg)
  } else if(target?.id===id) {
    if(msg.type==='closed' && msg.rid===target.rid) {
      reset()
      notice('Лобби закрыто или игра уже началась.')
    } else if(msg.type==='sync' && msg.data.rid===target.rid && (!state || msg.data.rev>=state.rev)) {
      lastResponse=now()
      if (pending && msg.data.ack>=pending.seq) pending=null
      state=msg.data
      persist()
      display()
    }
  }
}
function request(cmd={}) {
  if(target) send(target.id,{type:'request',rid:target.rid,joining:!state,...cmd})
}
function refresh() {
  if(room) ad()
  else if(target) request(pending || {})
  else net.announce({type:'ask'})
}
function reset() {
  if(wake) wake.release().catch(()=>{})
  room=target=state=pending=null
  departed.clear()
  rooms.clear()
  persist()
  display()
  refresh()
}
async function awake() {
  if(!room || !navigator.wakeLock || document.hidden || (wake && !wake.released)) return
  try {wake=await navigator.wakeLock.request('screen')} catch {}
}
function action(name,value) {
  if(name==='exit') {
    if(room) {
      ad(true)
      for (const id of Object.keys(room.people)) {
        if(id!==me.id) send(id,{type:'closed',rid:room.rid})
      }
    }
    if(target) request({action:'leave',seq:++seq})
    reset()
    return
  }
  if(!connected) return notice('Нет связи. Подождите подключения.')
  if(name==='create') {
    room=create(me.id)
    rooms.clear()
    broadcast()
    awake()
  } else if(name==='join') {
    const entry=rooms.get(value)
    if(!entry) return
    target={id:value,rid:entry.rid}
    rooms.clear()
    lastResponse=now()
    persist()
    request()
    display()
  } else if(state && !pending) {
    const cmd={action:name,value,seq:++seq,round:state.round}
    if(room) apply(me.id,cmd)
    else {
      pending=cmd
      request(cmd)
      persist()
      display()
    }
  }
}

async function init() {
  me=await identity()
  if(room && room.people[me.id]) {
    for (const p of Object.values(room.people)) p.seen=now()
    update()
    awake()
  }
  else if(room) {room=state=null}
  net=network(me,online=>{
    if(room && online && !connected) {
      for (const p of Object.values(room.people)) p.seen=now()
    }
    connected=online
    if(online) refresh()
    display()
  }, directory,incoming)
  display()
  setInterval(()=>{
    if(room?.stage==='lobby' && connected) {
      let changed=false
      for(const [id,p] of Object.entries(room.people)) {
        if(id!==me.id && now()-p.seen>45000) {
          delete room.people[id]
          changed=true
        }
      }
      if(changed) broadcast()
    }
    if(!room && !target) {
      for(const [id,r] of rooms) if(now()-r.at>17000) rooms.delete(id)
      display()
    }
    if(connected && (room || target)) refresh()
    if(target) display()
  },5000)
  setInterval(()=>{if(connected && target && (pending||!state)) request(pending||{})},1600)
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden) {awake();refresh();display()}
  })
  window.addEventListener('online',refresh)
}
init().catch(()=>{document.querySelector('main').textContent='Не удалось запустить игру. Разрешите хранение данных сайта и откройте ссылку в обычной вкладке браузера.'})

