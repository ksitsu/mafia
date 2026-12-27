import {token} from './network.js'

export const limit = 60
export const playerCount = r => Object.values(r.people).filter(p=>p.kind==='player').length
export const moderator = r => Object.keys(r.people).find(id=>r.people[id].kind==='host')
export const ready = r => !!moderator(r) && playerCount(r)>0 &&
  playerCount(r)===r.deck.length && Object.values(r.people).every(p=>p.kind)

export function create(id) {
  return {
    code: String(1000 + crypto.getRandomValues(new Uint32Array(1))[0]%9000),
    rid:token(), round:1, rev:0, stage:'lobby', deck:[], error:'',
    people:{[id]:{kind:'', seen:Date.now(), seq:0}}
  }
}

// Не передаём другим участникам ни список распределения, ни чужие роли.
export function view(r,id) {
  const who = r.people[id]
  const data = {rid:r.rid,code:r.code,round:r.round,rev:r.rev,stage:r.stage,kind:who.kind,ack:who.seq}
  if(r.stage==='game') return {...data,card:who.card}
  return {...data,total:Object.keys(r.people).length,players:playerCount(r),
    hasHost:!!moderator(r),count:r.deck.length,ready:ready(r),error:r.error,
    deck:who.kind==='host'?r.deck:undefined}
}

export function change(r,id,a) {
  const p = r.people[id]
  if (!p || a.round!==r.round) return false
  if (a.action==='end' && r.stage==='game' && p.kind==='host') {
    for(const person of Object.values(r.people)) {
      person.kind=''
      person.seen=Date.now()
      delete person.card
    }
    r.round++
    r.stage='lobby'
    return true
  }
  if(r.stage!=='lobby') return false
  if(a.action==='choose' && (a.value==='player' || (a.value==='host' && !moderator(r)))) {
    p.kind=a.value
    r.error=''
    return true
  }
  if(p.kind!=='host') return false
  if(a.action==='deck' && Array.isArray(a.value) && a.value.length<=limit &&
    a.value.every(x=>typeof x==='string' && x.length<=48 && x.trim())) {
    r.deck=a.value.map(x=>x.trim())
    r.error=''
    return true
  }
  if (a.action==='start' && ready(r)) {
    r.error=''
    r.stage='dealing'
    return true
  }
  return false
}

// Независимые 16-битные числа из атмосферного шума, без передачи названий ролей.
// Отбрасывание неполного диапазона устраняет смещение при взятии остатка.
async function shuffled(deck) {
  const cards=[...deck]
  if (cards.length<2) return cards
  const n=cards.length+4
  const url='https://www.random.org/integers/?num='+n+'&min=0&max=65535&col=1&base=10&format=plain&rnd=new'
  const controller = new AbortController()
  const timer = setTimeout(()=>controller.abort(),30000)
  try {
    const res=await fetch(url,{cache:'no-store',signal:controller.signal,referrerPolicy:'no-referrer'})
    if (!res.ok) throw Error()
    const nums=(await res.text()).trim().split(/\s+/).map(Number)
    if(nums.length!==n || !nums.every(v=>Number.isInteger(v)&&v>=0&&v<65536)) throw Error()
    for(let i=cards.length-1;i>0;i--) {
      let x
      do {
        x=nums.pop()
        if(x===undefined) throw Error()
      } while(x>=65536-65536%(i+1))
      const j=x%(i+1)
      ;[cards[i],cards[j]]=[cards[j],cards[i]]
    }
    return cards
  } finally {clearTimeout(timer)}
}

export async function deal(r) {
  try {
    const cards=await shuffled(r.deck)
    for (const p of Object.values(r.people)) {
      if(p.kind==='player') p.card=cards.pop()
    }
    r.stage='game'
  } catch {
    r.stage='lobby'
    r.error='Не удалось получить числа от RANDOM.ORG. Проверьте интернет или VPN на устройстве создателя и повторите раздачу.'
  }
}
