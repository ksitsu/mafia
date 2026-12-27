import {limit} from './game.js'

const main=document.querySelector('main')
const status=document.querySelector('#status')
const dialog=document.querySelector('dialog')
const alert=document.querySelector('#notice')
const escape=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const shapes={
  spade:'M12 1C9 6 2 9 2 14a5 5 0 0 0 9 3c0 2-1 4-3 6h8c-2-2-3-4-3-6a5 5 0 0 0 9-3c0-5-7-8-10-13',
  heart:'M12 22C7 17 1 13 1 8a6 6 0 0 1 11-3A6 6 0 0 1 23 8c0 5-6 9-11 14',
  club:'M9 10a5.2 5.2 0 1 1 6 0a5.3 5.3 0 1 1-2 7q0 3 3 6H8q3-3 3-6a5.3 5.3 0 1 1-2-7',
  diamond:'M12 0 21 12 12 24 3 12Z',
  plus:'M5 12h14M12 5v14', arrow:'M4 12h16m-6-6 6 6-6 6',
  back:'M20 12H4m6-6-6 6 6 6', tick:'m4 12 5 5 11-11',
  edit:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1ZM14 6l4 4',
  trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15m-9 4v7m4-7v7',
  person:'M16.5 7.5a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM4 21a8 7 0 0 1 16 0',
  crown:'m2 6 5 5 5-8 5 8 5-5-2 11H4ZM5 21h14'
}
const icon=k=>`<svg aria-hidden="true" viewBox="0 0 24 24" class="${k}"><path d="${shapes[k]}"/></svg>`
const suitRow=['spade','heart','club','diamond'].map(icon).join('')
document.querySelector('#suits').innerHTML=suitRow
const empty=`<svg class="empty" aria-hidden="true" viewBox="0 0 76 64">
 <rect x="11" y="12" width="34" height="46" rx="4" transform="rotate(-16 28 35)" fill="var(--paper)"/>
 <rect x="29" y="8" width="35" height="48" rx="4" transform="rotate(12 46 32)" fill="var(--paper)"/>
 <path transform="rotate(12 46 32)" d="m46 20 8 12-8 12-8-12Z" fill="var(--red)" stroke="none"/>
</svg>`
const people=n=>n+' '+(n%10===1 && n%100!==11?'участник':[2,3,4].includes(n%10) && ![12,13,14].includes(n%100)?'участника':'участников')
let model,act,last='',timer,edit=-1,draft='',tag=''
export function notice(text) {
  clearTimeout(timer)
  alert.textContent=text
  timer=setTimeout(()=>alert.textContent='',4500)
}

function home(m) {
  const list=Array.from(m.rooms.values())
  return `<section class="hero">
    <img src="city.png" alt="" fetchpriority="high">
    <div class="intro">
      <h1>Мафия</h1>
      <p>Раздача ролей для игры вживую</p>
      <button data-a="create">${icon('plus')}Создать лобби</button>
    </div>
  </section>
  <section class="listing">
    <div class="heading"><h2>Открытые лобби</h2><span class="badge">${list.length}</span></div>
    ${list.length ? list.map(r=>`<div class="item">
      <div><h3>Лобби №${escape(r.code)}</h3><span>${people(r.n)}</span></div>
      <button data-a="join" data-id="${escape(r.src)}">Присоединиться ${icon('arrow')}</button>
    </div>`).join('') :
    `<div class="placeholder">${empty}<div><h3>${m.connected?'Пока нет открытых лобби':'Ищем лобби…'}</h3>
    <p>${m.connected?'Создайте лобби, чтобы друзья могли присоединиться.':'Если связь не появится, проверьте интернет или VPN.'}</p></div></div>`}
  </section>`
}
const exitButton=owner=>`<button class="link" data-a="exit">${icon('back')}${owner?'Закрыть лобби':'Выйти'}</button>`
function game(s) {
  const host=s.kind==='host'
  return `<section class="reveal">
    <div class="card"><span>${icon('spade')}</span><h2>${escape(host?'Ведущий':s.card)}</h2><span>${icon('spade')}</span></div>
    ${host?'<button data-a="end">Завершить игру</button>':''}
    </section>`
}
function lobby(s,m) {
  const host=s.kind==='host', pending=m.busy||s.stage==='dealing'
  const disabled=pending?'disabled':''
  const hints=!s.hasHost?'Выберите ведущего':s.total>s.players+1?'Ждём, пока все выберут, кем играть':
    !s.players?'Ждём игроков':s.count!==s.players?'Нужна одна карточка на каждого игрока':'Можно начинать'
  return `<section class="room">
    <div class="topline">${exitButton(m.owner)}<b>Раунд ${s.round}</b></div>
    <h2 class="room-title">Лобби №${escape(s.code)}</h2>
    <p class="stats">${people(s.total)} <i>·</i> Игроков ${s.players} <i>·</i> Ведущий ${s.hasHost?'1':'0'}</p>
    <div class="heading"><h3>Кем будете?</h3></div>
    <div class="choices">
    ${['player','host'].map(kind=>{
      const active=s.kind===kind, occupied=kind==='host'&&s.hasHost&&!host
      return `<button data-a="choose" data-id="${kind}" aria-pressed="${active}" ${occupied?'disabled':disabled}>
       ${icon(kind==='host'?'crown':'person')}${kind==='host'?'Ведущий':'Игрок'}${active?icon('tick'):occupied?'<small>Занято</small>':''}</button>`
    }).join('')}
    </div>
    ${s.kind?`<div class="heading deck-title"><h3>Карточки ролей</h3><b>${s.count} / ${s.players}</b></div>
    ${host?`<form id="role">
      <input id="title" type="text" autocomplete="off" maxlength="48" required aria-label="Название роли" placeholder="${edit<0?'Название роли':'Изменить роль'}" value="${escape(draft)}">
      <button ${disabled}>${edit<0?icon('plus')+'Добавить':'Сохранить'}</button>
    </form>
    ${edit>=0?'<button class="link cancel" data-a="cancel">Отмена</button>':''}
    <div class="deck">${s.deck.map((name,i)=>`<div class="role">
      ${icon('diamond')}<strong>${escape(name)}</strong>
      <button data-a="edit" data-id="${i}" aria-label="Изменить роль ${i+1}" ${disabled}>${icon('edit')}</button>
      <button data-a="delete" data-id="${i}" aria-label="Удалить роль ${i+1}" ${disabled}>${icon('trash')}</button>
    </div>`).join('')}</div>
    ${s.error?`<p class="error">${escape(s.error)}</p>`:''}
    ${s.ready?`<button class="start" data-a="start" ${disabled||edit>=0?'disabled':''}>${s.stage==='dealing'?'Раздаём роли…':'Старт'}</button>`:
    `<p class="muted">${hints}</p>`}`:
    `<p class="muted">${!s.hasHost?'Ждём ведущего':s.ready?'Ждём старта игры':'Ведущий готовит карточки'}</p>`}`:''}
    ${m.owner?'<p class="note">Вы создали лобби. Держите эту вкладку открытой до конца игры.</p>':''}
  </section>`
}
export function render(m,callback) {
  model=m
  act=callback
  const s=m.state
  const current=s?s.rid+s.round+s.kind:''
  if(tag!==current) {edit=-1;draft='';tag=current}
  const playing=s?.stage==='game'
  document.body.classList.toggle('playing',playing)
  document.body.classList.toggle('inside',!!s||m.connecting)
  status.textContent=m.connected?(m.lag?'Ждём создателя':'В сети'):'Подключение…'
  status.classList.toggle('ok',m.connected&&!m.lag)
  const html=playing?game(s):s?lobby(s,m):m.connecting?
    `<section class="room">${exitButton(false)}<h2>Подключаемся…</h2></section>`:home(m)
  const out=html+(m.lag?'<p class="warning">Попросите создателя снова открыть вкладку игры.</p>':'')
  if(last===out) return
  const input=document.activeElement?.id==='title'?document.activeElement:null
  const start=input?.selectionStart,end=input?.selectionEnd
  last=out
  main.innerHTML=out
  if(input) {
    const field=document.querySelector('#title')
    field?.focus({preventScroll:true})
    field?.setSelectionRange(start,end)
  }
}
function redraw(){render(model,act)}
main.addEventListener('input',e=>{if(e.target.id==='title') draft=e.target.value})
main.addEventListener('submit',e=>{
  e.preventDefault()
  const name=draft.trim()
  if(!name||model.busy) return
  const deck=[...model.state.deck]
  if(edit<0 && deck.length>=limit) return notice('В колоде уже '+limit+' карточек.')
  deck[edit<0?deck.length:edit]=name
  edit=-1
  draft=''
  act('deck',deck)
  document.querySelector('#title')?.focus()
})
main.addEventListener('click',e=>{
  const btn=e.target.closest('button[data-a]')
  if(!btn) return
  const {a,id}=btn.dataset
  if(a==='exit' && model.owner) return dialog.showModal()
  if(a==='edit' || a==='cancel') {
    edit=a==='edit'?Number(id):-1
    draft=model.state.deck[edit]||''
    redraw()
    const field=document.querySelector('#title')
    field.focus()
    field.select()
  } else if(a==='delete') {
    const deck=[...model.state.deck]
    deck.splice(Number(id),1)
    edit=-1
    draft=''
    act('deck',deck)
  } else if(a==='start' && draft.trim()) {
    notice('Сначала добавьте роль или очистите поле.')
  } else if(a!=='choose'||model.state.kind!==id) act(a,id)
})
dialog.addEventListener('close',()=>{if(dialog.returnValue==='close') act('exit')})

