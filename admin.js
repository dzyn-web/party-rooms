// Админка бесплатной версии: брони из Google Таблицы, подтверждение, бронь по звонку / с Авито,
// завершённые брони и календарь по дням. Все запросы идут в «мозг» на Google Apps Script (адрес — в config.js)
const $ = (id) => document.getElementById(id);
const API = window.API_URL;
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_TITLE = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const WEEKDAYS = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
const WEEKDAYS_ACC = ['воскресенье', 'понедельник', 'вторник', 'среду', 'четверг', 'пятницу', 'субботу'];
const STATUS = { new: 'Ждёт ответа', confirmed: 'Подтверждена', rejected: 'Отклонена', cancelled: 'Отменена' };
const SOURCE_TITLE = { site: 'С сайта', phone: 'По звонку', avito: 'С Авито' };

let st = null;          // ответ сервера: студии, брони, правила
let password = '';
let filter = 'upcoming';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const rub = (n) => (Number(n) || 0).toLocaleString('ru-RU') + ' ₽';
const pad = (n) => String(n).padStart(2, '0');
const hhmm = (min) => new Date(min * 60000).toISOString().slice(11, 16);
const keyOf = (min) => new Date(min * 60000).toISOString().slice(0, 10);
const keyToMin = (key) => Date.parse(key + 'T00:00:00Z') / 60000;
const hallById = (id) => st.halls.find((h) => h.id === id);
const fmtPhone = (p) => String(p || '').replace(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/, '+7 $1 $2-$3-$4');
function dayText(min) {
  const d = new Date(min * 60000);
  const diff = Math.round((Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 60000 - Math.floor(st.now / 1440) * 1440) / 1440);
  const label = diff === 0 ? 'Сегодня' : diff === 1 ? 'Завтра' : diff === -1 ? 'Вчера' : WEEKDAYS[d.getUTCDay()][0].toUpperCase() + WEEKDAYS[d.getUTCDay()].slice(1);
  return `${label}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
// «29 декабря (пятница)» и «в четверг, 27 ноября»
function dateParen(min) { const d = new Date(min * 60000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} (${WEEKDAYS[d.getUTCDay()]})`; }
function dateIn(min) { const d = new Date(min * 60000); return `в ${WEEKDAYS_ACC[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; }
function addDays(key, n) { const d = new Date(key + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
// Новый год: ночи с 31.12 и 01.01 — каждая по половине цены пакета (как на сайте и в Google)
// Запрос к «мозгу»: простой POST без заголовков — Google принимает его без предварительной проверки
async function api(action, body = {}) {
  let r;
  try { r = await fetch(API, { method: 'POST', body: JSON.stringify({ action, password, ...body }) }); }
  catch { throw new Error('Нет связи. Проверьте интернет.'); }
  const data = await r.json().catch(() => ({ ok: false, error: 'Ошибка сервера' }));
  if (data.status === 401) { logout(); throw new Error(data.error); }
  if (!data.ok) throw Object.assign(new Error(data.error || 'Ошибка'), { data });
  return data;
}

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { t.hidden = true; }, 3000);
}

// ---------- Вход ----------
// «Сохранить пароль»: localStorage живёт, пока его не стереть; без галочки — только до закрытия вкладки
function logout() {
  password = '';
  try { sessionStorage.removeItem('pr-pass'); localStorage.removeItem('pr-pass'); } catch {}
  $('app').hidden = true;
  $('login').hidden = false;
}
$('logout').onclick = logout;
$('login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  password = $('login-password').value;
  $('login-error').textContent = '';
  $('login-btn').disabled = true;
  try {
    await refresh();
    try { ($('login-remember').checked ? localStorage : sessionStorage).setItem('pr-pass', password); } catch {}
    $('login').hidden = true;
    $('app').hidden = false;
  } catch (err) { $('login-error').textContent = err.message; password = ''; }
  finally { $('login-btn').disabled = false; }
});

// ---------- Брони ----------
async function refresh() {
  st = await api('admin_list');
  render();
}

function render() {
  $('clock').textContent = 'Обновлено: ' + dayText(st.now) + ', ' + hhmm(st.now) + ' по Иркутску';
  const pending = st.bookings.filter((b) => b.status === 'new');
  document.title = (pending.length ? `(${pending.length}) ` : '') + 'Админка — Party Rooms';
  $('inbox').innerHTML = pending.length
    ? `<p class="inbox-title">Новые брони с сайта — позвоните гостю, примите предоплату и подтвердите</p><div class="inbox">${pending.map((b) => card(b, { req: true })).join('')}</div>`
    : '';
  renderHallCal();
  renderList();
}

// Карточка брони: всё отдельными пунктами, студия крупно
function card(b, { req = false } = {}) {
  const now = st.now;
  const actions = [];
  if (b.status === 'new') actions.push(`<button class="btn btn-primary btn-sm" type="button" data-op="confirm" data-id="${b.id}">Подтвердить</button>`, `<button class="btn btn-danger btn-sm" type="button" data-op="reject" data-id="${b.id}">Отклонить</button>`);
  if (!req && b.status === 'confirmed' && b.end > now) actions.push(`<button class="link" type="button" data-op="cancel" data-id="${b.id}">Отменить</button>`);
  if (b.end > now && ['new','confirmed'].includes(b.status)) actions.push(`<button type="button" class="link" data-edit="${b.id}">Редактировать</button>`);
  const phone = b.phoneHidden || !b.phone ? '' : `<a href="tel:${esc(b.phone)}">${esc(fmtPhone(b.phone))}</a>`;
  const guests = b.guestsUnknown ? '' : `${b.guests} чел.`;
  const status = b.end <= now && b.status === 'confirmed' ? 'Завершена' : STATUS[b.status];
  return `<article class="bk2 ${req ? 'req2' : ''}">
    <header><b class="bk-hall">${esc(hallById(b.hallId)?.name)}</b><span class="pill ${b.status}">${status}</span></header>
    <p class="bk-who">${[esc(b.name),phone,guests].filter(Boolean).join(', ')}</p>
    <p>Заезд ${dateParen(b.start)} в ${hhmm(b.start)}</p>
    <p>Выезд ${dateParen(b.end)} в ${hhmm(b.end)}</p>
    <p>Общая сумма: <b>${rub(b.total)}</b></p>
    <p class="bk-src">${SOURCE_TITLE[b.source] || ''}</p>
    ${b.comment ? `<p class="bk-comment">Комментарий: ${esc(b.comment)}</p>` : ''}
    ${actions.length ? `<div class="actions">${actions.join('')}</div>` : ''}
  </article>`;
}
function groupByDay(list) {
  let lastDay = '';
  return list.map((b) => {
    const day = keyOf(b.start);
    const head = day !== lastDay ? `<p class="day-label">${dayText(b.start)}</p>` : '';
    lastDay = day;
    return head + card(b);
  }).join('');
}

// История за период (прошедшие брони и календарь) — кэшируем на минуту
const historyCache = new Map();
async function loadHistory(from, to) {
  const key = from + ':' + to;
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.list;
  const r = await api('admin_history', { from, to });
  historyCache.set(key, { at: Date.now(), list: r.bookings });
  return r.bookings;
}

let calMonth = null, calDay = null, calHall = null;
async function renderList() {
  const box = $('bookings');
  if (filter === 'done') {
    box.innerHTML = '<p class="empty">Загружаем…</p>';
    const today = keyOf(st.now);
    try {
      const list = (await loadHistory(addDays(today, -90), today)).filter((b) => b.end <= st.now).sort((a, b) => b.start - a.start);
      box.innerHTML = list.length ? groupByDay(list) : '<p class="empty">Завершённых броней за последние 3 месяца нет.</p>';
    } catch (err) { box.innerHTML = `<p class="empty">${esc(err.message)}</p>`; }
    return;
  }
  const list = st.bookings.filter((b) => b.status === 'confirmed' && b.end > st.now);
  box.innerHTML = list.length ? groupByDay(list) : '<p class="empty">Подтверждённых броней пока нет.</p>';
}

// Календарь занятости выбранной студии: каждая клетка — ночь с этой даты (заезд 18:00, выезд 12:00).
// Красный — бронь с сайта, зелёный — с Авито или по звонку. Нажали день — бронь или кнопка «Забронировать»
const SRC_SHORT = { site: 'сайт', avito: 'Авито', phone: 'звонок' };
async function renderHallCal() {
  const today = keyOf(st.now);
  if (!calMonth) calMonth = today.slice(0, 7);
  if (!calHall || !hallById(calHall)) calHall = st.halls[0].id;
  $('hall-tabs').innerHTML = st.halls.map((h) => `<button type="button" class="hall-tab" data-cal-hall="${h.id}" aria-pressed="${h.id === calHall}">${esc(h.name)}</button>`).join('');
  const [y, m] = calMonth.split('-').map(Number);
  const first = `${calMonth}-01`;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const box = $('cal');
  const current = st, id = calHall, month = calMonth;
  const closed = roomRates(st,hallById(id)).closed(month);
  let list = [];
  try {
    list = (first >= today ? st.bookings : await loadHistory(first, month+'-'+pad(days))).filter(b=>b.hallId===id);
    if(st!==current || id!==calHall || month!==calMonth) return;
  }
  catch (err) { box.innerHTML = `<p class="empty">${esc(err.message)}</p>`; return; }
  const nightOf = (key) => { const a = keyToMin(key) + st.checkinHour * 60, z = keyToMin(addDays(key, 1)) + st.checkoutHour * 60; return list.find((b) => b.start < z && b.end > a); };
  const offset = (new Date(first + 'T00:00:00Z').getUTCDay() + 6) % 7;
  let cells = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((w) => `<span class="pc-wd">${w}</span>`).join('') + '<span></span>'.repeat(offset);
  for (let d = 1; d <= days; d++) {
    const key = `${calMonth}-${pad(d)}`;
    const b = nightOf(key);
    const cls = b ? (b.source === 'site' ? ' site' : b.source==='avito' ? ' avito' : ' own') + (b.status === 'new' ? ' wait' : '') : '';
    cells += `<button type="button" class="pc-day${cls}${key === today ? ' today' : ''}${key === calDay ? ' on' : ''}${key < today ? ' past' : ''}" data-day="${key}"
      aria-label="${d} ${MONTHS[m - 1]}: ${b ? 'занято, ' + (SOURCE_TITLE[b.source] || '').toLowerCase() : closed ? 'закрыто' : 'свободно'}"><b>${d}</b>${b ? `<i>${SRC_SHORT[b.source] || ''}</i>` : ''}</button>`;
  }
  const hall = hallById(calHall);
  let detail = closed ? '<p class="hint">Месяц закрыт для новых броней.</p>' : '<p class="hint">Нажмите на день — покажем бронь или запишем новую.</p>';
  if (calDay && calDay.slice(0, 7) === calMonth) {
    const b = nightOf(calDay);
    detail = `<p class="day-label">${esc(hall.name)} · ${dayText(keyToMin(calDay))}</p>` + (b ? card(b)
      : closed ? '<p class="hint">Месяц недоступен.</p>' : calDay < today ? '<p class="empty">В этот день студия была свободна.</p>'
      : `<p class="empty">Свободно.</p><button class="btn btn-primary btn-sm" type="button" data-book-day="${calDay}">Забронировать ${esc(hall.name)} с ${dateParen(keyToMin(calDay))}</button>`);
  }
  box.innerHTML = `<div class="pcal">
      <div class="pc-head"><button type="button" class="icon-btn" data-cal="-1" aria-label="Предыдущий месяц">‹</button><b>${MONTHS_TITLE[m - 1]} ${y}</b><button type="button" class="icon-btn" data-cal="1" aria-label="Следующий месяц">›</button></div>
      <div class="pc-grid">${cells}</div>
      ${legend}${lockLabel(closed)}
    </div><div class="pc-detail">${detail}</div>`;
}
$('hall-tabs').addEventListener('click', (e) => {
  const t = e.target.closest('[data-cal-hall]');
  if (t) { calHall = Number(t.dataset.calHall); renderHallCal(); }
});
$('cal').addEventListener('click', (e) => {
  const nav = e.target.closest('[data-cal]');
  if (nav) {
    const [y, m] = calMonth.split('-').map(Number);
    calMonth = new Date(Date.UTC(y, m - 1 + Number(nav.dataset.cal), 1)).toISOString().slice(0, 7);
    calDay = null;
    renderHallCal();
    return;
  }
  const add = e.target.closest('[data-book-day]');
  if (add) { openForm(calHall, { date: add.dataset.bookDay, checkout: addDays(add.dataset.bookDay, 1) }); return; }
  const day = e.target.closest('[data-day]');
  if (day) { calDay = day.dataset.day; renderHallCal(); }
});
$('filters').onclick = (e) => {
  const b = e.target.closest('[data-filter]');
  if (!b) return;
  filter = b.dataset.filter;
  for (const x of $('filters').children) x.setAttribute('aria-pressed', x === b);
  renderList();
};

const ASK = { reject: 'Отклонить бронь? Предупредите гостя по телефону.', cancel: 'Отменить бронь? Даты снова станут свободными на сайте.' };
const DONE = { confirm: 'Бронь подтверждена', reject: 'Бронь отклонена', cancel: 'Бронь отменена' };
document.addEventListener('click', async (e) => {
  const edit = e.target.closest('[data-edit]');
  if (edit) {
    const b = st.bookings.find(x=>x.id===Number(edit.dataset.edit));
    if(!b) return toast('Обновите список броней');
    return openForm(b.hallId,{...b,date:keyOf(b.start),checkout:keyOf(b.end),anonymous:b.name==='Аноним',manualTotal:b.total});
  }
  const b = e.target.closest('[data-op]');
  if (!b) return;
  if (ASK[b.dataset.op] && !confirm(ASK[b.dataset.op])) return;
  b.disabled = true;
  try {
    await api('admin_action', { id: Number(b.dataset.id), op: b.dataset.op });
    toast(DONE[b.dataset.op]);
    historyCache.clear();
    await refresh();
  } catch (err) { toast(err.message); b.disabled = false; }
});

// ---------- Окно: каждый раз открывается с самого верха, крестик закреплён (admin.css) ----------
{
  const modal = $('modal');
  const show = modal.showModal.bind(modal);
  modal.showModal = () => { show(); modal.scrollTop = 0; };
}

// ---------- Бронь по звонку или с Авито: сразу подтверждена, даты закрываются на сайте ----------
$('new-booking').onclick = () => openForm(calHall || st.halls[0].id);

function openForm(hallId, keep = {}) {
  const today = keyOf(st.now);
  const editing = !!keep.id;
  const submitText = editing ? 'Сохранить изменения' : 'Забронировать';
  const src = keep.source || 'phone';
  const date = keep.date || today;
  const checkout = keep.checkout || addDays(date, 1);
  const hr = (h) => pad(h) + ':00';
  const check = (id, label, on) => `<label class="check"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}> <span>${label}</span></label>`;
  $('modal-body').innerHTML = `<h2>${editing?'Редактировать бронь':'Бронь по звонку или с Авито'}</h2>
    <form id="bf" novalidate>
      <div class="chips" ${editing?"hidden":""} id="bf-source" role="group" aria-label="Откуда бронь">
        <button type="button" class="chip" data-src="phone" aria-pressed="${src === 'phone'}">По звонку</button>
        <button type="button" class="chip" data-src="avito" aria-pressed="${src === 'avito'}">С Авито</button>
      </div>
      <div class="field"><span>Студия</span><div class="hall-chips" id="bf-hall" role="radiogroup">${st.halls.map((h) => `<button type="button" class="chip" data-hall="${h.id}" aria-pressed="${h.id === hallId}">${esc(h.name)}</button>`).join('')}</div></div>
      <label class="field"><span>Дата заезда (в ${hr(st.checkinHour)})</span><input id="bf-date" type="date" min="${editing && date<today ? date : today}" value="${date}" required><small class="wd" id="bf-date-wd"></small></label>
      <label class="field"><span>Дата выезда (в ${hr(st.checkoutHour)})</span><input id="bf-checkout" type="date" min="${addDays(date, 1)}" value="${checkout}" required><small class="wd" id="bf-out-wd"></small></label>
      <label class="field"><span>Гостей</span><input id="bf-guests" type="number" min="1" max="50" value="${keep.guests || 8}" required></label>
      ${check('bf-guests-unknown', 'Не известно', keep.guestsUnknown)}
      <label class="field"><span>Имя гостя</span><input id="bf-name" maxlength="60" value="${esc(keep.anonymous ? '' : keep.name || '')}" required></label>
      ${check('bf-anon', 'Аноним', keep.anonymous)}
      <label class="field"><span>Телефон гостя</span><input id="bf-phone" type="tel" inputmode="tel" placeholder="+7 9__ ___-__-__" value="${esc(keep.phone || '')}" required></label>
      ${check('bf-phone-hidden', 'Засекречен', keep.phoneHidden)}
      <label class="field"><span>Комментарий</span><textarea id="bf-comment" rows="2" maxlength="500">${esc(keep.comment || '')}</textarea></label>
      <div class="bf-summary" id="bf-sum"></div>
      <button class="link" type="button" id="bf-custom">Редактировать сумму</button>
      <div id="bf-price" ${keep.manualTotal==null?'hidden':''}>
        <label class="field"><span>Сумма только этой брони, ₽</span><input id="bf-manual" type="number" inputmode="numeric" min="1" max="10000000" value="${Number(keep.manualTotal)||''}"></label>
        <button type="button" class="link" id="bf-auto">Пересчитать по тарифу</button>
      </div>
      <div class="form-foot"><button class="btn btn-primary" type="submit">${submitText}</button></div>
      <p class="error" id="bf-error" role="alert"></p>
      <div class="suggest chips" id="bf-suggest"></div>
    </form>`;
  if (!$('modal').open) $('modal').showModal();
  let source = src;
  let hallSel = hallId;
  const pick = (box, attr, value) => { for (const c of box.children) c.setAttribute('aria-pressed', c.dataset[attr] === String(value)); };
  $('bf-source').onclick = (e) => { const x = e.target.closest('[data-src]'); if (x) { source = x.dataset.src; pick($('bf-source'), 'src', source); } };
  $('bf-hall').onclick = (e) => { const x = e.target.closest('[data-hall]'); if (x) { hallSel = Number(x.dataset.hall); pick($('bf-hall'), 'hall', hallSel); sum(); } };
  // Сменили дату заезда — выезд сдвигается вместе с ней (на те же сутки)
  let nights = Math.max(1, Math.round((keyToMin(checkout) - keyToMin(date)) / 1440));
  $('bf-date').addEventListener('change', () => {
    const d = $('bf-date').value;
    if (!d) return;
    $('bf-checkout').min = addDays(d, 1);
    $('bf-checkout').value = addDays(d, nights);
  });
  $('bf-checkout').addEventListener('change', () => {
    const d = $('bf-date').value, out = $('bf-checkout').value;
    if (d && out > d) nights = Math.round((keyToMin(out) - keyToMin(d)) / 1440);
  });
  const toggles = [['bf-guests-unknown', 'bf-guests'], ['bf-anon', 'bf-name'], ['bf-phone-hidden', 'bf-phone']];
  const syncChecks = () => { for (const [c, f] of toggles) { $(f).disabled = $(c).checked; $(f).closest('.field').classList.toggle('off', $(c).checked); } };
  const sum = () => {
    syncChecks();
    const h = hallById(hallSel);
    const d = $('bf-date').value, out = $('bf-checkout').value;
    $('bf-date-wd').textContent = d ? WEEKDAYS[new Date(d + 'T00:00:00Z').getUTCDay()] : '';
    $('bf-out-wd').textContent = out ? WEEKDAYS[new Date(out + 'T00:00:00Z').getUTCDay()] : '';
    if (!d || !out || out <= d) { $('bf-sum').innerHTML = '<p class="hint">Дата выезда должна быть позже даты заезда.</p>'; return; }
    const n = Math.round((keyToMin(out) - keyToMin(d)) / 1440);
    const unknown = $('bf-guests-unknown').checked;
    const g = unknown ? h.baseGuests : Number($('bf-guests').value);
    if(n>st.maxNights){$('bf-sum').textContent='Максимум '+st.maxNights+' суток';return;}
    const rates=roomRates(st,h);
    let total = 0, ny = false;
    for(let i=0;i<n;i++){
      const k=addDays(d,i);
      total+=rates.price(k)+Math.max(0,g-h.baseGuests)*rates.rate(k,'extraGuestPrice');
      ny ||= !!rates.holiday(k);
    }
    const tariff=total;
    $('bf-custom').hidden=!$('bf-price').hidden;
    if($('bf-price').hidden) $('bf-manual').value=tariff;
    else total=Number($('bf-manual').value);
    const pct = st.nyPrepayPercent || 50;
    $('bf-sum').innerHTML = g > h.capacity
      ? `<p class="error">В студии ${esc(h.name)} комфортно до ${h.capacity} гостей</p>`
      : `<p>Заезд ${dateIn(keyToMin(d))} (${hr(st.checkinHour)})</p><p>Выезд ${dateIn(keyToMin(out))} (${hr(st.checkoutHour)})</p>
         ${unknown?'':'<p>Гостей: '+g+'</p>'}${$('bf-price').hidden?'':'<p class="hint">По тарифу: '+rub(tariff)+'</p>'}<p class="bf-total">Сумма: <b>${rub(total)}</b></p>${ny ? `<p class="hint">Новый год: предоплата ${pct}% — ${rub(Math.ceil(total * pct / 100))}</p>` : ''}`;
  };
  $('bf-custom').onclick=()=>{$('bf-price').hidden=false;sum();$('bf-manual').select();};
  $('bf-auto').onclick=()=>{$('bf-price').hidden=true;sum();};
  const form = $('bf');
  form.addEventListener('input', sum);
  form.addEventListener('change', sum);
  sum();
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = {
      id:keep.id, revision:keep.revision, manualTotal:$('bf-price').hidden?undefined:Number($('bf-manual').value),
      source, hallId: hallSel, date: $('bf-date').value, checkout: $('bf-checkout').value,
      guests: Number($('bf-guests').value), guestsUnknown: $('bf-guests-unknown').checked,
      name: $('bf-name').value, anonymous: $('bf-anon').checked,
      phone: $('bf-phone').value, phoneHidden: $('bf-phone-hidden').checked, comment: $('bf-comment').value,
    };
    $('bf-error').textContent = '';
    $('bf-suggest').innerHTML = '';
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Сохраняем…';
    try {
      const saved = await api(editing?'admin_edit':'admin_book', values);
      calHall=hallSel;calDay=values.date;calMonth=calDay.slice(0,7);
      $('modal').close();
      toast(saved.warning || (editing?'Бронь изменена':'Бронь создана'));
      historyCache.clear();
      await refresh();
    } catch (err) {
      $('bf-error').textContent = err.message;
      const s = err.data?.suggest;
      if (s?.length) {
        $('bf-suggest').innerHTML = '<span class="hint">Свободны на эти даты:</span>' + s.map((h) => `<button type="button" class="chip" data-switch="${h.id}">${esc(h.name)}</button>`).join('');
        $('bf-suggest').onclick = (ev) => { const x = ev.target.closest('[data-switch]'); if (x) openForm(Number(x.dataset.switch), values); };
      }
    } finally { btn.disabled = false; btn.textContent = submitText; }
  });
}

// ---------- Цены: студии по дням недели, доплата за гостя и особые даты (праздники) ----------
// Сохраняются в Google — сайт сразу считает по новым ценам, перезаливать ничего не нужно
const rateFields = [['priceWeekday','Вс–чт'],['priceFriday','Пятница'],['priceSaturday','Суббота'],['extraGuestPrice','Гость сверх 8']];
const legend = '<div class="pc-legend"><span><i class="lg site"></i>С сайта</span><span><i class="lg own"></i>По звонку</span><span><i class="lg avito"></i>Через Авито</span><span><i class="lg"></i>Свободно</span></div>';
const lockLabel = closed => `<label class="month-lock"><input type="checkbox" ${closed?'checked':''}>Месяц недоступен</label>`;
function shiftMonth(m,n) {
  const [year, month] = m.split('-').map(Number);
  return new Date(Date.UTC(year,month-1+n,1)).toISOString().slice(0,7);
}
async function persistMonth(id,month,values) {
  const key = id+':'+month;
  const {row} = await api('admin_month',{hallId:id,month,revision:st.months?.[key]?.revision || 0,...values});
  st.months[key] = row;
  renderHallCal();
}
$('cal').onchange = async e => {
  const input = e.target;
  if (!input.matches('.month-lock input')) return;
  input.disabled = true;
  try {
    await persistMonth(calHall,calMonth,{closed:input.checked});
    toast(input.checked ? 'Месяц закрыт. Текущие брони сохранены' : 'Месяц открыт');
  } catch(err) { input.checked = !input.checked; toast(err.message); }
  finally { input.disabled = false; }
};

$('price-settings').onclick = () => showPrices(calHall,calMonth);
function showPrices(id, month) {
  const h = hallById(id);
  const [year,m] = month.split('-').map(Number);
  const first = month+'-01', last = addDays(shiftMonth(month,1)+'-01',-1);
  const rates = roomRates(st,h);
  const draft = {...rates.month(month),daily:{...rates.month(month).daily}};
  const preview = roomRates({...st,months:{...st.months,[id+':'+month]:draft}},h);
  const season = rates.season(m === 1 ? year-1 : year);
  const modal = $('modal');
  let chosen = '', dirty = false, bookings = st.bookings;
  $('modal-body').innerHTML = `<h2>Цены</h2>
    <form id="rate-form">
      <div class="hall-tabs">${st.halls.map(x=>`<button class="hall-tab" type="button" aria-pressed="${id===x.id}" data-studio="${x.id}">${esc(x.name)}</button>`).join('')}</div>
      <div class="pcal rates">
        <div class="pc-head"><button type="button" class="icon-btn" data-shift="-1" aria-label="Предыдущий месяц">‹</button><b>${MONTHS_TITLE[m-1]} ${year}</b><button type="button" class="icon-btn" data-shift="1" aria-label="Следующий месяц">›</button></div>
        <div class="pc-grid" id="rate-grid"></div>${legend}${lockLabel(rates.closed(month))}
      </div>
      <p class="hint">Цены в рублях за ночь. Нажмите на дату для отдельной цены. Точка отмечает исключение.</p>
      <p class="hint" id="package-info"></p>
      <div id="rate-day" hidden></div>
      <h3>Тарифы на месяц</h3>
      <div class="rate-fields">${rateFields.map(([key,title])=>`<label class="field"><span>${title}</span><input type="number" inputmode="numeric" min="${key==='extraGuestPrice'?0:1}" max="500000" required id="${key}" value="${rates.rate(month,key)}"></label>`).join('')}</div>
      <p class="hint">Меняются только цены ${esc(h.name)} за выбранный месяц. Особые даты и суммы уже созданных броней сохраняются.</p>
      <button type="button" id="clear-days" class="link">Сбросить особые цены месяца</button>
      <details class="season" ${m===12?'open':''}><summary>Новый год · ${rub(season.total)}</summary>
      ${m===12 ? `<div class="rate-fields">
        <label class="field"><span>Заезд</span><input type="date" id="ny-in" required value="${season.start}"></label>
        <label class="field"><span>Выезд</span><input type="date" id="ny-out" required value="${season.end}"></label></div>
        <label class="field"><span>За весь период, ₽ · предоплата 50%</span><input type="number" inputmode="numeric" id="ny-total" min="1" max="500000" required value="${season.total}"></label>`
        : `<button type="button" class="link" data-shift="${m===1?-1:12-m}">Настроить пакет в декабре ${m===1?year-1:year}</button>`}
      </details>
      <div class="save-rate"><p class="error" role="alert" id="rate-error"></p><button class="btn btn-primary" type="submit">Сохранить месяц</button></div>
    </form>`;
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  const form = $('rate-form');
  function grid() {
    if (!form.isConnected) return;
    let html = ['пн','вт','ср','чт','пт','сб','вс'].map(x=>'<span class="pc-wd">'+x+'</span>').join('')+'<span></span>'.repeat((new Date(first).getUTCDay()+6)%7);
    for(let d=1; d<=Number(last.slice(-2)); d++){
      const key = month+'-'+pad(d);
      const b = bookings.find(b=>b.hallId===id && keyOf(b.start)<=key && keyOf(b.end)>key);
      const price = preview.price(key);
      const type = b ? b.source==='phone'?'own':b.source : '';
      const dot = preview.special(key) || preview.holiday(key);
      html += `<button type="button" class="pc-day ${type}${chosen===key?' on':''}${dot?' special':''}" data-price="${key}" aria-label="${d} ${MONTHS[m-1]}, ${rub(price)}, ${b?SOURCE_TITLE[b.source]:'без брони'}"><b>${d}</b><i>${price}</i></button>`;
    }
    $('rate-grid').innerHTML = html;
    const pack=preview.season(m===1?year-1:year);
    $('package-info').textContent=pack.start<=last && pack.end>first ?
      'Новый год · '+pack.start.slice(5).split('-').reverse().join('.')+'–'+pack.end.slice(5).split('-').reverse().join('.')+' · '+rub(pack.total)+' за весь пакет. В сетке указана цена одной ночи.' : '';
  }
  grid();
  if (first < keyOf(st.now)) loadHistory(first,last).then(list=>{bookings=list; grid();}).catch(err=>{if(form.isConnected) $('rate-error').textContent=err.message;});
  function pick(key) {
    chosen = key;
    const day = $('rate-day'), p = preview.holiday(key);
    day.hidden = false;
    day.innerHTML = p ? `<p>Новогодний пакет · ${rub(p.total)} за весь период</p><button type="button" class="link" id="package-edit">Изменить пакет</button>` :
      `<label class="field"><span>${Number(key.slice(-2))} ${MONTHS[m-1]}, ₽ за ночь</span><input type="number" id="one-price" inputmode="numeric" required min="1" max="500000" value="${preview.price(key)}"></label><button class="link" type="button" id="reset-day">По тарифу месяца</button>`;
    if(p) $('package-edit').onclick = () => {
      if(m===1) return navigate(id,shiftMonth(month,-1));
      form.querySelector('details').open=true; $('ny-in').focus();
    };
    else $('reset-day').onclick = () => { draft.daily[key]=null;dirty=true;pick(key); };
    grid();
    day.scrollIntoView({block:'nearest'});
  }
  function navigate(nextId,nextMonth) {
    if (!dirty || confirm('Уйти без сохранения изменений?')) showPrices(nextId,nextMonth);
  }
  form.onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.studio) navigate(+b.dataset.studio,month);
    if (b.dataset.shift) navigate(id,shiftMonth(month,+b.dataset.shift));
    if (b.dataset.price && (!$('one-price') || $('one-price').reportValidity())) pick(b.dataset.price);
    if (b.id==='clear-days' && confirm('Сбросить отдельные цены этой студии за месяц? Новогодний пакет сохранится.')) {
      for(let k=first;k<=last;k=addDays(k,1)) if (preview.special(k)) draft.daily[k]=null;
      dirty=true; if(chosen) pick(chosen); grid();
    }
  };
  form.oninput = e => {
    dirty=true;
    const input=e.target;
    if(input.id==='one-price') draft.daily[chosen]=Number(input.value);
    for (const [k] of rateFields) draft[k]=Number($(k).value);
    if(m===12) draft.holiday={start:$('ny-in').value,end:$('ny-out').value,total:Number($('ny-total').value)};
    if(chosen && $('one-price') && !preview.special(chosen) && input.id!=='one-price') $('one-price').value=preview.price(chosen);
    grid();
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const values={closed:form.querySelector('.month-lock input').checked,daily:draft.daily,rates:Object.fromEntries(rateFields.map(([k])=>[k,Number($(k).value)])),holiday:draft.holiday};
    form.inert = true;
    const btn=form.querySelector('[type=submit]');
    btn.textContent='Сохраняем…';
    try {
      await persistMonth(id,month,values);
      if(form.isConnected) modal.close();
      toast('Тарифы сохранены');
    } catch(err) { form.querySelector('#rate-error').textContent=err.message; }
    finally {form.inert=false;btn.textContent='Сохранить месяц';}
  };
}

// ---------- Реквизиты для предоплаты: номер, банк, получатель и QR-код ----------
// Сохраняются в Google и сразу появляются у гостей на экране оплаты — сайт перезаливать не нужно
$('pay-settings').onclick = async () => {
  $('modal-body').innerHTML = '<h2>Реквизиты для оплаты</h2><p class="hint">Загружаем…</p>';
  if (!$('modal').open) $('modal').showModal();
  let pay;
  try { pay = (await api('admin_settings')).pay; } catch (err) { $('modal-body').innerHTML = `<h2>Реквизиты для оплаты</h2><p class="error">${esc(err.message)}</p>`; return; }
  let qr;   // undefined — QR не трогали, '' — убрать, data:image/… — новая картинка
  $('modal-body').innerHTML = `<h2>Реквизиты для оплаты</h2>
    <p class="hint">Гость видит их после брони, на экране «Готов внести предоплату».</p>
    <form id="pf" novalidate>
      <label class="field"><span>Номер для перевода (СБП)</span><input id="pf-phone" type="tel" inputmode="tel" placeholder="8 (999) 000-00-00" value="${esc(pay.phone)}"></label>
      <label class="field"><span>Ссылка на профиль MAX для вопросов после брони</span><input id="pf-max" type="url" placeholder="https://max.ru/u/…" value="${esc(pay.max||'')}"></label>
      <label class="field"><span>Банк</span><input id="pf-bank" maxlength="60" placeholder="Сбербанк" value="${esc(pay.bank)}"></label>
      <label class="field"><span>Получатель — как его видит отправитель</span><input id="pf-name" maxlength="60" placeholder="Иван И." value="${esc(pay.name)}"></label>
      <div class="field"><span>QR-код для оплаты</span>
        <div class="qr-edit">
          <div class="qr-prev" id="pf-qr-prev">${pay.qr ? `<img src="${esc(pay.qr)}" alt="QR-код">` : '<small>QR-кода нет</small>'}</div>
          <div class="qr-actions">
            <label class="btn btn-secondary btn-sm">Загрузить картинку<input type="file" id="pf-qr" accept="image/*" hidden></label>
            <button class="link" type="button" id="pf-qr-del" ${pay.qr ? '' : 'hidden'}>Убрать QR</button>
          </div>
        </div>
        <small class="hint">Подойдёт скриншот из приложения банка — обрежьте его до самого кода. Нужен постоянный QR, без срока действия.</small>
      </div>
      <div class="form-foot"><button class="btn btn-primary" type="submit">Сохранить</button></div>
      <p class="error" id="pf-error" role="alert"></p>
    </form>`;
  const setPrev = (src) => {
    $('pf-qr-prev').innerHTML = src ? `<img src="${src}" alt="QR-код">` : '<small>QR-кода нет</small>';
    $('pf-qr-del').hidden = !src;
  };
  $('pf-qr').onchange = async () => {
    const file = $('pf-qr').files[0];
    if (!file) return;
    $('pf-error').textContent = '';
    try { qr = await shrinkImage(file); setPrev(qr); }
    catch (err) { $('pf-error').textContent = err.message; }
  };
  $('pf-qr-del').onclick = () => { qr = ''; setPrev(''); };
  $('pf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = $('pf').querySelector('[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Сохраняем…';
    $('pf-error').textContent = '';
    try {
      const body = { save: true, max:$('pf-max').value.trim(), phone: $('pf-phone').value, bank: $('pf-bank').value, name: $('pf-name').value };
      if (qr !== undefined) body.qr = qr;
      await api('admin_settings', body);
      $('modal').close();
      toast('Реквизиты сохранены — гости уже видят новые');
    } catch (err) { $('pf-error').textContent = err.message; }
    finally { btn.disabled = false; btn.textContent = 'Сохранить'; }
  };
};

// Картинку QR уменьшаем прямо в браузере: таблица Google хранит в ячейке не больше ~49 000 символов.
// QR чёрно-белый, поэтому PNG до 360 точек обычно весит в разы меньше и остаётся чётким
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      for (const size of [360, 300, 240]) {
        const k = Math.min(1, size / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * k);
        c.height = Math.round(img.height * k);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.imageSmoothingEnabled = k < 1;
        g.drawImage(img, 0, 0, c.width, c.height);
        for (const url of [c.toDataURL('image/png'), c.toDataURL('image/jpeg', 0.85)]) if (url.length <= 49000) return resolve(url);
      }
      reject(new Error('Картинка слишком большая — обрежьте скриншот до самого QR-кода'));
    };
    img.onerror = () => reject(new Error('Не получилось открыть картинку — нужен PNG или JPG'));
    img.src = URL.createObjectURL(file);
  });
}

// ---------- Старт ----------
try { password = localStorage.getItem('pr-pass') || sessionStorage.getItem('pr-pass') || ''; } catch {}
if (!API) { $('login').hidden = false; $('login-error').textContent = 'Не задан адрес сервера в config.js'; }
else if (password) { $('app').hidden = false; refresh().catch((err) => { if (!password) return; $('cal').innerHTML = `<p class="empty">${esc(err.message)}</p>`; }); }
else $('login').hidden = false;
setInterval(() => { if (password && !$('app').hidden && !$('modal').open) refresh().catch(() => {}); }, 60_000);
