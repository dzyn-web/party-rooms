// Сайт Party Rooms: студии, посуточная бронь, анонимная статистика посещений
const $ = (id) => document.getElementById(id);

// При открытии и перезагрузке — всегда с самого верха. Браузер сам «возвращает» прокрутку туда, где был человек,
// и из-за плавно появляющихся блоков промахивается в середину. Ссылку на раздел (#halls и т.п.) уважаем
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
if (!location.hash) window.scrollTo({ top: 0, behavior: 'instant' });
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const MONTHS_TITLE = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const DAYS_SHOWN = 60;   // в какие ближайшие дни ищем свободную дату

let data = null;        // студии, правила брони и занятые даты с сервера
let clockDelta = 0;     // разница между часами телефона и временем Иркутска, в минутах
let sel = null;         // что выбрано в форме брони
let overflowTracked = false;

// ---------- Даты (минуты по местному времени, как на сервере) ----------
const nowMin = () => Math.floor(Date.now() / 60000) + clockDelta;
const dayStart = (key) => { const [y, m, d] = key.split('-').map(Number); return Date.UTC(y, m - 1, d) / 60000; };
const keyOf = (min) => new Date(min * 60000).toISOString().slice(0, 10);
const addDays = (key, n) => keyOf(dayStart(key) + n * 1440);
const weekday = (key) => new Date(dayStart(key) * 60000).getUTCDay();
const dateText = (key) => { const d = new Date(dayStart(key) * 60000); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`; };
const pad = (h) => String(h).padStart(2, '0') + ':00';
const rub = (n) => n.toLocaleString('ru-RU') + ' ₽';
const hallById = (id) => data.halls.find((h) => h.id === id);
const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);
const nightsText = (n) => `${n} ${plural(n, 'сутки', 'суток', 'суток')}`;
const guestsText = (n) => `${n} ${plural(n, 'гость', 'гостя', 'гостей')}`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Ночь с даты key: заезд в этот день, выезд на следующий
const nightStart = (key) => dayStart(key) + data.checkinHour * 60;
const nightEnd = (key) => dayStart(addDays(key, 1)) + data.checkoutHour * 60;
const isFree = (hallId, start, end) => !data.busy.some((b) => b.hallId === hallId && start < b.end && end > b.start);
const ratesOf = id => roomRates(data,hallById(id));
const nightFree = (id,key) => !ratesOf(id).closed(key) && isFree(id,nightStart(key),nightEnd(key));
const hasNY = (date,nights) => Array.from({length:nights},(_,i)=>ratesOf(sel.hallId).holiday(addDays(date,i))).some(Boolean);
function canCheckIn(id,key) {
  if(key<keyOf(nowMin()) || !nightFree(id,key)) return false;
  const p = ratesOf(id).holiday(key);
  if (!p) return true;
  if (key !== p.start) return false;
  for(let k=p.start; k<p.end; k=addDays(k,1)) if(!nightFree(id,k)) return false;
  return true;
}
const nightPrice = (hall,key) => roomRates(data,hall).price(key);
function nextSeason(h) {
  const today=keyOf(nowMin()), y=Number(today.slice(0,4)), r=roomRates(data,h);
  return r.season(r.season(y-1).end>today ? y-1 : y);
}
const seasonText = p => dateText(p.start)+' — '+dateText(p.end)+' · '+rub(p.total)+' за весь период';
const baseRate = (h,k='priceWeekday') => roomRates(data,h).rate(keyOf(nowMin()),k);
const daysBetween = (a, b) => Math.round((dayStart(b) - dayStart(a)) / 1440);
function stayTotal(hall, date, nights, guests) {
  let sum = 0;
  for (let i = 0; i < nights; i++) {
    const key=addDays(date,i);
    sum+=nightPrice(hall,key)+Math.max(0,guests-hall.baseGuests)*roomRates(data,hall).rate(key,'extraGuestPrice');
  }
  return sum;
}
// Ближайшие свободные даты заезда для студии
function freeDates(hallId, count) {
  const list = [];
  for (let i = 0, key = keyOf(nowMin()); i < DAYS_SHOWN && list.length < count; i++, key = addDays(key, 1)) if (canCheckIn(hallId, key)) list.push(key);
  return list;
}
function hallState(h) {
  const today = keyOf(nowMin());
  if (canCheckIn(h.id, today)) return { cls: 'free', text: 'Свободна сегодня' };
  const next = freeDates(h.id, 1)[0];
  return { cls: 'busy', text: next ? `Сегодня занята, свободна с ${dateText(next)}` : 'Занята на ближайшие два месяца' };
}

// ---------- Статистика: анонимный номер браузера, без имени и телефона ----------
const vid = (() => {
  try {
    let v = localStorage.getItem('vid');
    if (!v) { v = Math.random().toString(36).slice(2, 12) + Date.now().toString(36); localStorage.setItem('vid', v); }
    return v;
  } catch { return 'anon' + Math.random().toString(36).slice(2, 10); }
})();
// ---------- Куда стучится сайт ----------
// Свой сервер (server.js на Amvera) — адреса /api/…; бесплатная версия (GitHub Pages) — «мозг» на Google Apps Script,
// его адрес задаёт config.js (window.API_URL). Ответ приводим к одному виду: { status, data }
const API_URL = window.API_URL || '';
const defaultMax = document.querySelector('[data-max]')?.href || '';
const maxContact = url => /^https:\/\/max\.ru\/[A-Za-z0-9_/-]+$/.test(url) ? url : defaultMax;
async function apiGet() {
  const r = await fetch(API_URL ? API_URL + '?action=halls' : '/api/halls');
  if (!r.ok) throw new Error();
  return r.json();
}
async function apiBook(body) {
  if (!API_URL) {
    const r = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: r.status, data: await r.json().catch(() => ({})) };
  }
  // Без заголовка Content-Type браузер шлёт «простой» запрос — Google принимает его без лишних проверок
  const r = await fetch(API_URL, { method: 'POST', body: JSON.stringify({ action: 'book', ...body }) });
  const data = await r.json().catch(() => ({}));
  return { status: data.ok ? 201 : (data.status || 400), data };
}

function track(type, extra = {}) {
  if (API_URL) return; // в бесплатной версии метрики нет
  fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type, vid, ...extra }), keepalive: true }).catch(() => {});
}

// ---------- Загрузка ----------
let photoIndex = {};     // какое фото показано у каждой студии
async function load() {
  try {
    data = await apiGet();
    const maxUrl = maxContact(data.pay?.max);
    for (const link of document.querySelectorAll('[data-max]')) {
      link.hidden = !maxUrl;
      if (link.hidden) link.removeAttribute('href');
      else link.href = maxUrl;
    }
    clockDelta = data.now - Math.floor(Date.now() / 60000);
    $('load-error').hidden = true;
    // Первый раз рисуем студии целиком (и подключаем к плавному появлению), дальше раз в минуту — только статус
    if (!document.querySelector('.bath')) { renderCards(); renderBaths(); reveal(); }
    else {
      // Студии уже нарисованы из файла сайта. Если владелец поменял цены в админке — перерисовываем с новыми
      if (shownPrices !== priceKey(data)) { renderCards(); renderBaths(); }
      updateStates();
    }
    shownPrices = priceKey(data);
    for (const a of document.querySelectorAll('.phone-link')) a.href = 'tel:+' + data.phone.replace(/\D/g, '');
    if (sel && !$('sheet').hidden && $('done').hidden) renderForm();
  } catch {
    if (!data) { $('load-error').hidden = false; $('bath-list').innerHTML = ''; }
  }
}

// Отпечаток цен: по нему видно, поменялись ли цены с момента отрисовки
let shownPrices = null;
const priceKey = (d) => JSON.stringify([d.halls.map((h) => [h.id, h.priceWeekday, h.priceFriday, h.priceSaturday, h.extraGuestPrice, h.priceNewYear]), d.prices,d.months]);

// ---------- Три студии карточками: фото, площадь, сколько гостей, цена «от» ----------
function renderCards() {
  $('studio-cards').innerHTML = data.halls.map((h) => `<article class="studio-card">
      <img src="${h.photos[0]}" alt="Студия ${esc(h.name)}" width="1600" height="1066" loading="lazy">
      <div class="studio-card-text">
        <h3>${esc(h.name)}</h3>
        <p>${h.area} м² · комфортно до ${h.capacity} гостей</p>
        <p class="studio-price">от ${rub(baseRate(h,'priceWeekday'))} за сутки</p>
        <div class="actions">
          <button class="btn btn-primary btn-sm" type="button" data-book="${h.id}">Выбрать дату</button>
          <a class="link-action" href="#bath-${h.id}">Подробнее</a>
        </div>
      </div>
    </article>`).join('');
}

// ---------- Студии подробно: фото, описание, удобства пунктами, цены ----------
function photoHtml(h) {
  const i = photoIndex[h.id] || 0;
  const photo = esc(h.photos[i]);
  const count = h.photos.length;
  return `<div class="photo-frame">
    <img class="photo-glow" src="${photo}" alt="" aria-hidden="true" loading="lazy">
    <img class="photo-full" src="${photo}" alt="${esc(h.name)}, фотография ${i+1} из ${count}" loading="lazy">
    </div>
    ${count>1 ? `<div class="photo-nav">
      <button type="button" data-photo="${h.id}:${(i+count-1)%count}" aria-label="Предыдущее фото">‹</button>
      <div class="dots">${h.photos.map((_,k)=>`<button type="button" data-photo="${h.id}:${k}" aria-label="Фото ${k+1}" aria-current="${k===i}"></button>`).join('')}</div>
      <span>${String(i+1).padStart(2,'0')} / ${count}</span>
      <button type="button" data-photo="${h.id}:${(i+1)%count}" aria-label="Следующее фото">›</button>
    </div>` : ''}`;
}

// Удобства: сначала 5 главных, остальные — по кнопке «Показать все удобства»
const TOP_FEATURES = 5;
const moreCount = (h) => Math.max(0, h.features.length - TOP_FEATURES) + (h.extras || []).length;
function renderBaths() {
  renderNYPrices();
  $('bath-list').innerHTML = data.halls.map((h, n) => {
    const st = hallState(h);
    return `<article class="bath${n % 2 ? ' flip' : ''}" aria-labelledby="bath-${h.id}">
      <div class="bath-media" data-media="${h.id}">${photoHtml(h)}</div>
      <div class="bath-text">
        <h3 id="bath-${h.id}">${esc(h.name)}</h3>
        <p class="bath-about">${esc(h.about)}</p>
        <ul class="bath-features" id="feat-${h.id}">${h.features.map((f, i) => `<li${i >= TOP_FEATURES ? ' class="more"' : ''}>${esc(f)}</li>`).join('')}${
          (h.extras || []).length ? `<li class="more feat-sub">Дополнительные услуги</li>${h.extras.map((f) => `<li class="more extra-li">${esc(f)}</li>`).join('')}` : ''}</ul>
        ${moreCount(h) ? `<button type="button" class="feat-more" data-feat="${h.id}" aria-expanded="false" aria-controls="feat-${h.id}">Показать всё <span>+${moreCount(h)}</span></button>` : ''}
        ${h.note ? `<p class="bath-warn">${esc(h.note)}</p>` : ''}
        <dl class="bath-prices">
          <div><dt>Вс–чт</dt><dd>${rub(baseRate(h,'priceWeekday'))}</dd></div>
          <div><dt>Пятница</dt><dd>${rub(baseRate(h,'priceFriday'))}</dd></div>
          <div><dt>Суббота</dt><dd>${rub(baseRate(h,'priceSaturday'))}</dd></div>
          ${h.priceNewYear ? `<div class="ny-price"><dt>Новый год</dt><dd>${seasonText(nextSeason(h))}</dd></div>` : ''}
        </dl>
        <p class="bath-note">Цена за сутки. В базовый тариф аренды входит до ${h.baseGuests} человек, каждый следующий — ${rub(baseRate(h,'extraGuestPrice'))}. Комфортно до ${h.capacity} гостей.</p>
        <div class="bath-actions">
          <button class="btn btn-primary" type="button" data-book="${h.id}">Выбрать дату</button>
          <span class="state ${st.cls}" data-state="${h.id}">${st.text}</span>
        </div>
      </div>
    </article>`;
  }).join('');
}

// Цены Нового года в «Условиях» — из тех же данных, что и календарь (владелец меняет их в админке)
function renderNYPrices() {
  const text=data.halls.map(h=>h.name+' · '+seasonText(nextSeason(h))).join('. ');
  for (const el of document.querySelectorAll('[data-ny-prices]')) if (text) el.textContent = text;
}

function updateStates() {
  for (const h of data.halls) {
    const el = document.querySelector(`[data-state="${h.id}"]`);
    if (!el) continue;
    const st = hallState(h);
    el.className = `state ${st.cls}`;
    el.textContent = st.text;
  }
}

$('bath-list').addEventListener('click', (e) => {
  const more = e.target.closest('[data-feat]');
  if (more) {
    const list = $('feat-' + more.dataset.feat);
    const open = list.classList.toggle('open');
    more.setAttribute('aria-expanded', open);
    more.innerHTML = open ? 'Свернуть' : `Показать всё <span>+${moreCount(hallById(Number(more.dataset.feat)))}</span>`;
    return;
  }
  const d = e.target.closest('[data-photo]');
  if (!d) return;
  const [id, k] = d.dataset.photo.split(':').map(Number);
  photoIndex[id] = k;
  const box = d.closest('.bath-media');
  const focusIndex = [...box.querySelectorAll('button')].indexOf(d);
  box.innerHTML = photoHtml(hallById(id));
  box.querySelectorAll('button')[focusIndex]?.focus({preventScroll:true});
  track('hall', { hallId: id });
});

// Шапка над фото первого экрана прозрачная, после прокрутки — плотная
const header = $('top');
// Отступ равен высоте раскрытой шапки, даже после загрузки шрифтов.
function sizeHeader() {
  if (!header.classList.contains('solid')) {
    document.documentElement.style.setProperty('--top-height', header.offsetHeight + 'px');
  }
}
if ('ResizeObserver' in window) new ResizeObserver(sizeHeader).observe(header);
window.addEventListener('resize',sizeHeader);
sizeHeader();
const onScroll = () => {
  const compact = window.scrollY > 40;
  if (compact === header.classList.contains('solid')) return;
  header.classList.toggle('solid', compact);
  header.querySelector('.top-contacts').inert = compact;
  if (!compact) sizeHeader();
};
window.addEventListener('scroll', onScroll, { passive: true });
onScroll();

// ---------- Панель брони ----------
let lastFocus = null;
let calMonths = 1;       // сколько месяцев календаря показано (кнопка «Показать следующий месяц» добавляет)
document.addEventListener('click', (e) => {
  const open = e.target.closest('[data-book]');
  if (open) { e.preventDefault(); openSheet(Number(open.dataset.book), open.dataset.date); return; }
  if (e.target.closest('[data-close]')) closeSheet();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('sheet').hidden) closeSheet(); });

function openSheet(hallId, date) {
  if (!data) return;
  lastFocus = document.activeElement;
  const id = hallId || data.halls[0].id;
  sel = { hallId: id, date: date && canCheckIn(id, date) ? date : null, nights: 1, guests: sel?.guests || 8 };
  calMonths = 1;   // сначала только текущий месяц, следующий — по кнопке
  overflowTracked = false;
  $('form').hidden = false;
  $('done').hidden = true;
  $('error').textContent = '';
  renderForm();
  $('sheet').hidden = false;
  document.body.style.overflow = 'hidden';
  document.querySelector('.sheet-body').scrollTop = 0;
  $('hall-pick').querySelector('[aria-checked="true"]')?.focus();
  track('open');
}
function closeSheet() {
  $('sheet').hidden = true;
  document.body.style.overflow = '';
  lastFocus?.focus?.();
}

// Сколько суток подряд свободно, начиная с даты заезда
function maxNightsFrom(hallId, key) {
  let n = 0;
  while (n < data.maxNights && nightFree(hallId, addDays(key, n))) n++;
  return n;
}

// Подгоняем выбор под новогодний пакет: нажали 1 января — заезд 31-го; бронь кончается ночью 31-го — добавляем 1-е.
// Не влезает (занято, слишком долго) — null
function fitNY(hallId, date, nights) {
  const rates=ratesOf(hallId);
  const a=rates.holiday(date), b=rates.holiday(addDays(date,nights-1));
  const end=b ? b.end : addDays(date,nights);
  if(a) date=a.start;
  nights=daysBetween(date,end);
  return canCheckIn(hallId, date) && nights <= maxNightsFrom(hallId, date) ? { date, nights } : null;
}

// Календарь: месяц за месяцем, 7 дней в ряд (пн–вс), под числом — цена ночи.
// Выбранные сутки подсвечены: первая дата — заезд, дальше — следующие ночи
function renderCalendar(hall) {
  const today = keyOf(nowMin());
  const last = addDays(today, data.maxDaysAhead);
  let [y, m] = today.split('-').map(Number);
  const inStay = (key) => sel.date && key >= sel.date && key < addDays(sel.date, sel.nights);
  let html = '';
  let shown = 0;
  for (; shown < calMonths; shown++) {
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    if (first > last) break;
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const offset = (weekday(first) + 6) % 7;   // календарь с понедельника
    let cells = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((w) => `<span class="cal-wd">${w}</span>`).join('') + '<span></span>'.repeat(offset);
    for (let d = 1; d <= days; d++) {
      const key = `${first.slice(0, 8)}${String(d).padStart(2, '0')}`;
      if (key < today || key > last) { cells += `<span class="cal-day past"><b>${d}</b></span>`; continue; }
      // 1 января само по себе не заезд, но нажать можно — выберем пакет 31.12–02.01 или продлим бронь до него
      const pack=roomRates(data,hall).holiday(key);
      const ok=canCheckIn(hall.id,pack ? pack.start : key);
      const on = inStay(key);
      // Значок ₽ в клетке — отдельным span: на самых узких телефонах прячем его, чтобы цена влезала
      const calRub = (n) => `${n.toLocaleString('ru-RU')}<span class="cur"> ₽</span>`;
      const label = !ok ? (ratesOf(hall.id).closed(key)?'закр.':'занято') : pack ? (key===pack.start ? calRub(pack.total) : 'пакет') : calRub(nightPrice(hall,key));
      const ariaPrice = !ok ? label : rub(nightPrice(hall,key));
      const cls = on ? ` on${key === sel.date ? ' first' : ''}${key === addDays(sel.date, sel.nights - 1) ? ' last' : ''}` : '';
      const ny = ok && pack ? ' ny' : '';
      cells += `<button type="button" class="cal-day${cls}${ny}" data-date="${key}" aria-pressed="${on}" ${ok ? '' : 'disabled'}
        aria-label="${dateText(key)}, ${ny ? 'Новый год, ' + seasonText(pack) : ariaPrice}"><b>${d}</b><i>${label}</i></button>`;
    }
    html += `<div class="cal-month"><p class="cal-title">${MONTHS_TITLE[m - 1]} ${y}${ratesOf(hall.id).closed(first)?" · закрыто":""}</p><div class="cal-grid">${cells}</div></div>`;
    if (m === 12 && hall.priceNewYear) html += `<p class="cal-ny">${nyText(hall,y)}</p>`;
    if (++m > 12) { m = 1; y++; }
  }
  if (`${y}-${String(m).padStart(2, '0')}-01` <= last) html += '<button type="button" class="cal-more" data-more>Показать следующий месяц</button>';
  $('dates').innerHTML = html;
}

function nyText(hall,year) {
  const p=roomRates(data,hall).season(year);
  return '<b>Новый год · '+esc(hall.name)+'</b><br>'+seasonText(p)+'. Предоплата '+(data.nyPrepayPercent||50)+'%.';
}

function renderForm() {
  const hall = hallById(sel.hallId);
  $('sheet-title').textContent = hall.name;
  $('sheet-sub').textContent = 'Бронирование студии';
  // Все три студии видны сразу — без выпадающего списка
  $('hall-pick').innerHTML = data.halls.map((h) => `<button type="button" class="hall-opt" role="radio" data-hall="${h.id}" aria-checked="${h.id === hall.id}">
      <b>${esc(h.name)}</b><small>от ${rub(baseRate(h,'priceWeekday'))} за сутки</small></button>`).join('');
  if (sel.date && !canCheckIn(hall.id, sel.date)) { sel.date = null; sel.nights = 1; }
  if (sel.date) {
    sel.nights = Math.max(1, Math.min(sel.nights, maxNightsFrom(hall.id, sel.date)));
    let f = fitNY(hall.id, sel.date, sel.nights);
    while (!f && sel.nights > 1) f = fitNY(hall.id, sel.date, --sel.nights);
    if (f) Object.assign(sel, f); else { sel.date = null; sel.nights = 1; }
  }

  renderCalendar(hall);
  $('dates-hint').textContent = !sel.date
    ? 'Выберите дату заезда. Нужно на двое суток или больше — отметьте и последнюю дату.'
    : `Заезд ${dateText(sel.date)} в ${pad(data.checkinHour)}, выезд ${dateText(addDays(sel.date, sel.nights))} в ${pad(data.checkoutHour)} — ${nightsText(sel.nights)}.` +
      (hasNY(sel.date, sel.nights) ? ` Новый год: предоплата ${data.nyPrepayPercent || 50}% от суммы.` : '') +
      (sel.nights === 1 ? ' Нужно на двое суток — нажмите и следующую дату.' : ' Выбрать заново — нажмите любую дату.');

  $('guests').textContent = sel.guests;
  // Доплата: 500 ₽ за каждого гостя сверх тарифа за сутки. Больше суток — отдельной строкой «× 2 суток = …»
  const extra = Math.max(0, sel.guests - hall.baseGuests);
  const fees=Array.from({length:sel.nights},(_,i)=>roomRates(data,hall).rate(sel.date?addDays(sel.date,i):keyOf(nowMin()),'extraGuestPrice'));
  const perNight = extra * fees[0];
  $('guests-hint').innerHTML = `В базовый тариф аренды входит до ${hall.baseGuests} человек, каждый следующий — ${rub(fees[0])}. Комфортно до ${hall.capacity} гостей.` +
    (extra ? `<span class="extra">Доплата за ${extra} ${extra % 10 === 1 && extra % 100 !== 11 ? 'гостя' : 'гостей'}: +${rub(perNight)}</span>` +
      (sel.nights > 1 ? `<span class="extra">× ${nightsText(sel.nights)} = ${rub(perNight * sel.nights)}</span>` : '') : '');
  if(new Set(fees).size>1) $('guests-hint').textContent='Доплата за гостей сверх '+hall.baseGuests+' за весь период: '+rub(extra*fees.reduce((a,b)=>a+b,0));
  renderOverflow();
  renderSummary();
}

// Компания больше, чем помещается, — подсказываем позвонить
function renderOverflow() {
  const hall = hallById(sel.hallId);
  const box = $('overflow');
  if (sel.guests <= hall.capacity) { box.hidden = true; return; }
  if (!overflowTracked) { track('overflow'); overflowTracked = true; }
  box.innerHTML = `<p>В студии ${esc(hall.name)} комфортно до ${hall.capacity} гостей. Для большой компании позвоните нам — подберём вариант: <a href="tel:+${data.phone.replace(/\D/g, '')}">${esc(data.phone)}</a></p>`;
  box.hidden = false;
}

function missing() {
  const list = [];
  if (!sel.date) list.push('дата заезда');
  if (sel.guests > hallById(sel.hallId).capacity) list.push('гостей меньше');
  if ($('name').value.trim().length < 2) list.push('имя');
  if (phoneDigits().length !== 10) list.push('телефон');
  if (!$('consent').checked) list.push('согласие');
  return list;
}

function renderSummary() {
  const hall = hallById(sel.hallId);
  $('total').textContent = sel.date ? rub(stayTotal(hall, sel.date, sel.nights, sel.guests)) : `от ${rub(baseRate(hall))}`;
  const left = missing();
  $('summary-hint').textContent = left.length ? 'Осталось: ' + left.join(', ') : choiceText();
  $('submit').disabled = left.length > 0;
}
function choiceText() {
  return `${dateText(sel.date)} — ${dateText(addDays(sel.date, sel.nights))}, ${nightsText(sel.nights)}, ${guestsText(sel.guests)}`;
}

$('hall-pick').onclick = (e) => { const b = e.target.closest('[data-hall]'); if (b) { sel.hallId = Number(b.dataset.hall); renderForm(); } };
// Первое нажатие — дата заезда (1 сутки). Нажали дату позже — бронь растягивается до неё включительно
$('dates').onclick = (e) => {
  if (e.target.closest('[data-more]')) { calMonths++; renderForm(); return; }
  const b = e.target.closest('[data-date]');
  if (!b || b.disabled) return;
  const key = b.dataset.date;
  // Продлеваем, если выбрана одна дата или ровно новогодний пакет (31.12 на двое суток)
  const single = sel.date && (sel.nights === 1 || (ratesOf(sel.hallId).holiday(sel.date)?.end === addDays(sel.date,sel.nights)));
  const longer = single && key >= addDays(sel.date, sel.nights) ? fitNY(sel.hallId, sel.date, daysBetween(sel.date, key) + 1) : null;
  const next = longer || fitNY(sel.hallId, key, 1);
  if (!next) return;
  Object.assign(sel, next);
  // Бронь ушла в следующий месяц (Новый год: 31.12 → 02.01) — показываем и его, чтобы было видно выезд
  const [y0, m0] = keyOf(nowMin()).split('-').map(Number);
  const [y1, m1] = addDays(sel.date, sel.nights - 1).split('-').map(Number);
  calMonths = Math.max(calMonths, (y1 - y0) * 12 + m1 - m0 + 1);
  renderForm();
};
$('g-plus').onclick = () => { sel.guests = Math.min(40, sel.guests + 1); renderForm(); };
$('g-minus').onclick = () => { sel.guests = Math.max(1, sel.guests - 1); renderForm(); };
for (const id of ['name', 'consent', 'comment']) $(id).addEventListener('input', renderSummary);
$('consent').addEventListener('change', renderSummary);

// Маска телефона: +7 (9XX) XXX-XX-XX. Возвращает 10 цифр без кода страны
function phoneDigits(raw = $('phone').value) {
  let d = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+7') || /^[78]/.test(d)) d = d.slice(1);
  return d.slice(0, 10);
}
function formatPhone(d) {
  if (!d) return '';
  const p = [d.slice(0, 3), d.slice(3, 6), d.slice(6, 8), d.slice(8, 10)];
  return '+7 (' + p[0] + (d.length > 3 ? ') ' + p[1] : '') + (d.length > 6 ? '-' + p[2] : '') + (d.length > 8 ? '-' + p[3] : '');
}
$('phone').addEventListener('input', () => {
  const input = $('phone');
  const before = phoneDigits(input.value.slice(0, input.selectionStart)).length;
  const formatted = formatPhone(phoneDigits());
  input.value = formatted;
  let pos = formatted ? 4 : 0;
  for (let seen = 0; pos < formatted.length && seen < before; pos++) if (/\d/.test(formatted[pos])) seen++;
  input.setSelectionRange(pos, pos);
  input.classList.remove('invalid');
  renderSummary();
});
$('phone').addEventListener('blur', () => {
  const d = phoneDigits();
  $('phone').classList.toggle('invalid', d.length > 0 && (d.length !== 10 || d[0] !== '9'));
});

// ---------- После брони: итог и оплата ----------
let lastPrepay = 0;
function showDone(hall, res) {
  const photo = $('done-photo');
  photo.src = hall.photos[0];
  photo.alt = 'Студия ' + hall.name;
  $('done-hall').textContent = hall.name;
  const ticket = document.querySelector('.print');
  ticket.replaceWith(ticket.cloneNode(true));   // перезапуск анимации «полароида»
  $('done-title').textContent = `Студия ${hall.name} — бронь принята`;
  $('done-list').innerHTML = [
    ['Заезд', `${dateText(sel.date)} в ${pad(data.checkinHour)}`],
    ['Выезд', `${dateText(addDays(sel.date, sel.nights))} в ${pad(data.checkoutHour)}`],
    ['Гостей', String(sel.guests)],
    ['Сумма', rub(res.total)],
  ].map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  lastPrepay = res.prepay;
  $('done-prepay').innerHTML = `Чтобы забронировать студию, внесите предоплату <b>${rub(res.prepay)}</b> в течение 2 часов — после этого бронь снимается. После предоплаты администратор подтверждает бронь.`;
  $('done-main').hidden = false;
  $('pay').hidden = true;
}

// Способы оплаты задаёт владелец (в настройках сервера). Пока не заданы — честно пишем, что пришлёт администратор
function renderPay() {
  const pay = data.pay || {};
  $('pay-title').textContent = `Предоплата ${rub(lastPrepay)}`;
  $('pay-qr').innerHTML = pay.qr
    ? `<img class="pay-qr-img" src="${esc(pay.qr)}" alt="QR-код для оплаты" width="240" height="240"><p class="hint">Откройте приложение банка → «Оплата по QR» и наведите камеру. Сумма — ${rub(lastPrepay)}.</p>`
    : `<div class="qr-empty">QR-код для оплаты появится здесь</div><p class="hint">${pay.phone ? 'Пока QR-кода нет — оплатите по номеру телефона.' : 'Реквизиты для оплаты пришлёт администратор — он свяжется с вами по указанному телефону.'}</p>`;
  $('pay-phone').innerHTML = pay.phone
    ? `<p class="pay-num">${esc(pay.phone)}</p>
       <button type="button" class="btn btn-secondary btn-sm" id="copy-phone">Скопировать номер</button>
       <dl class="done-list">${pay.bank ? `<div><dt>Банк</dt><dd>${esc(pay.bank)}</dd></div>` : ''}${pay.name ? `<div><dt>Получатель</dt><dd>${esc(pay.name)}</dd></div>` : ''}<div><dt>Сумма</dt><dd>${rub(lastPrepay)}</dd></div></dl>
       <p class="hint">Перевод по СБП. В комментарии укажите имя и дату заезда.</p>`
    : '<p class="hint">Номер для перевода пришлёт администратор — он свяжется с вами по указанному телефону.</p>';
}
$('go-pay').onclick = () => {
  renderPay();
  $('done-main').hidden = true;
  $('pay').hidden = false;
  document.querySelector('.sheet-body').scrollTop = 0;
};
document.querySelector('.pay-tabs').onclick = (e) => {
  const b = e.target.closest('[data-pay]');
  if (!b) return;
  for (const x of document.querySelectorAll('[data-pay]')) x.setAttribute('aria-pressed', x === b);
  $('pay-qr').hidden = b.dataset.pay !== 'qr';
  $('pay-phone').hidden = b.dataset.pay !== 'phone';
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('#copy-phone')) return;
  const btn = e.target.closest('#copy-phone');
  navigator.clipboard?.writeText(data.pay.phone.replace(/[^\d+]/g, '')).then(() => { btn.textContent = 'Номер скопирован'; }).catch(() => {});
});

// ---------- Отправка ----------
let sending = false;
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (sending || missing().length) return;
  if (phoneDigits()[0] !== '9') { $('error').textContent = 'Нужен мобильный номер — администратор свяжется по нему.'; return; }
  sending = true;
  const btn = $('submit');
  btn.disabled = true;
  btn.textContent = 'Бронируем…';
  $('error').textContent = '';
  // Сервер иногда «просыпается» до 10–15 секунд — показываем, что всё идёт, чтобы гость не ушёл
  const slow = [
    setTimeout(() => { btn.textContent = 'Ещё пара секунд…'; }, 4000),
    setTimeout(() => { $('error').textContent = 'Сохраняем бронь — не закрывайте страницу, осталось чуть-чуть.'; }, 9000),
  ];
  const hall = hallById(sel.hallId);
  try {
    const { status, data: res } = await apiBook({
      expectedTotal:stayTotal(hall,sel.date,sel.nights,sel.guests),
      hallId: sel.hallId, date: sel.date, nights: sel.nights, guests: sel.guests,
      name: $('name').value.trim(), phone: '7' + phoneDigits(), comment: $('comment').value.trim(), website: $('website').value,
    });
    slow.forEach(clearTimeout);
    if ($('error').textContent.startsWith('Сохраняем бронь')) $('error').textContent = '';
    if (status === 201) {
      // Бронь окончательная после предоплаты — сразу показываем итог и кнопку «Готов внести предоплату»
      if(res.ticket) followTicket({ticket:res.ticket,id:res.id,until:Date.now()+86400000});
      showDone(hall, res);
      $('form').hidden = true;
      $('done').hidden = false;
      $('form').reset();
      await load();
      return;
    }
    $('error').textContent = res.error || 'Не получилось забронировать. Попробуйте ещё раз.';
    if (status === 409 || res.code === 'capacity') await load(); // даты успели занять — обновляем календарь
  } catch {
    $('error').textContent = `Нет связи с сервером. Проверьте интернет или позвоните: ${data.phone}`;
  } finally {
    slow.forEach(clearTimeout);
    sending = false;
    btn.textContent = 'Забронировать';
    if (!$('form').hidden) renderSummary();
  }
});

// ---------- Плавное появление при прокрутке: всё, кроме шапки и первого экрана ----------
// Берём каждый «кирпичик» страницы: заголовки, абзацы, пункты, фото, кнопки, карту, подвал.
// Если кирпичик уже лежит внутри другого выбранного (абзац внутри пункта меню) — анимируем только внешний, чтобы не было двойного движения
const ATOMS = 'h2, h3, p, li, dl > div, dt, dd, img, iframe, details, .actions, .btn, .bath-media, .state, .kicker, .label, .foot > *';
const SKIP = '.cover, .top, #sheet, .sprite, [hidden]';
const IMGS = '.bath-media, img, iframe';
const revealer = 'IntersectionObserver' in window
  ? new IntersectionObserver((entries) => {
    // Что заехало на экран одновременно — появляется лесенкой сверху вниз с шагом 0.07 с
    const batch = entries.filter((e) => e.isIntersecting).sort((x, y) => x.boundingClientRect.top - y.boundingClientRect.top || x.boundingClientRect.left - y.boundingClientRect.left);
    batch.forEach((e, i) => {
      e.target.style.setProperty('--d', Math.min(i, 8) * 0.07 + 's');
      revealer.unobserve(e.target);
      // Через кадр: браузер сначала «видит» спрятанное состояние, потом плавно показывает
      requestAnimationFrame(() => requestAnimationFrame(() => e.target.classList.add('in')));
    });
  }, { threshold: 0 })
  : null;
function reveal() {
  const picked = [...document.querySelectorAll(ATOMS)].filter((el) => !el.closest(SKIP) && !el.classList.contains('reveal'));
  const set = new Set(picked);
  for (const el of picked) {
    let up = el.parentElement, inside = false;
    while (up && up !== document.body) { if (set.has(up) || up.classList.contains('reveal')) { inside = true; break; } up = up.parentElement; }
    if (inside) continue;
    el.classList.add('reveal');
    if (el.matches(IMGS)) el.classList.add('reveal-img');
    if (revealer) revealer.observe(el); else el.classList.add('in');
  }
}

// Только непрозрачный ключ хранится в текущей вкладке. Статус проверяем после ручного подтверждения.
let pendingTicket, checkingTicket = false;
try { pendingTicket = JSON.parse(sessionStorage.getItem('pr-ticket')); } catch {}
function followTicket(value) {
  pendingTicket = value;
  try {
    if(value) sessionStorage.setItem('pr-ticket',JSON.stringify(value));
    else sessionStorage.removeItem('pr-ticket');
  } catch {}
}
async function checkTicket() {
  const t = pendingTicket;
  if (!API_URL || !t || checkingTicket || document.hidden || sending) return;
  if(Date.now()>t.until) return followTicket(null);
  if(!$('sheet').hidden && !$('form').hidden) return;
  checkingTicket = true;
  try {
    const res = await fetch(API_URL,{method:'POST',body:JSON.stringify({action:'status',id:t.id,ticket:t.ticket})});
    const b = await res.json();
    if(t!==pendingTicket || b.status==='new' || (!$('sheet').hidden && !$('form').hidden)) return;
    if(b.status===404) return followTicket(null);
    if(!b.ok) return;
    if(!$('sheet').hidden) closeSheet();
    showAnswer(b);
    followTicket(null);
  } catch {} finally { checkingTicket=false; }
}
function showAnswer(b) {
  document.querySelectorAll('dialog.answer:not([open])').forEach(el=>el.remove());
  const ok=b.status==='confirmed';
  const dialog=document.createElement('dialog');
  dialog.className='answer';
  dialog.innerHTML=ok ? `<h2>Бронь подтверждена</h2>
    <p id="answer-date"></p><p>Здравствуйте! Спасибо, что выбрали Party Rooms. У вас остались вопросы?</p>
    <form method="dialog"><button class="btn btn-primary">Нет, спасибо, всё понятно</button></form>
    <a class="btn btn-secondary" id="ask-tg" target="_blank" rel="noopener noreferrer">Написать в Telegram</a>
    <a class="btn btn-secondary" id="ask-max" target="_blank" rel="noopener noreferrer" hidden>Написать в MAX</a>
    <p class="hint" id="ask-hint">В Telegram проверьте черновик, допишите вопрос и отправьте сообщение.</p>
    <details><summary>Текст для сообщения</summary><textarea readonly rows="6" aria-label="Ваше сообщение"></textarea><button type="button" class="link" id="copy-draft">Скопировать текст</button></details>`
    : '<h2>Бронь не подтверждена</h2><p>Свяжитесь со студией для уточнения деталей.</p><form method="dialog"><button class="btn btn-primary">Закрыть</button></form>';
  document.body.append(dialog);
  if(ok) {
    const field = id => dialog.querySelector('#'+id);
    const info=b.hall+' · '+b.date.split('-').reverse().join('.')+' — '+b.checkout.split('-').reverse().join('.');
    field('answer-date').textContent=info;
    const draft=[b.name,b.phone,info].filter(Boolean).join(', ')+'\n\nЗдравствуйте! Подскажите, пожалуйста, ';
    const area=dialog.querySelector('textarea');
    area.value=draft;
    field('ask-tg').href='https://t.me/+79996409666?text='+encodeURIComponent(draft);
    async function copyDraft() {
      try { await navigator.clipboard.writeText(draft); field('copy-draft').textContent='Скопировано'; }
      catch { dialog.querySelector('details').open=true;area.select();field('copy-draft').textContent='Выделено — скопируйте вручную'; }
    }
    field('copy-draft').onclick=copyDraft;
    if(maxContact(b.max)) {
      field('ask-max').hidden=false;
      field('ask-max').href=maxContact(b.max);
      field('ask-max').onclick=copyDraft;
      field('ask-hint').textContent+=' Для MAX скопируем текст при переходе. Вставьте его в чат.';
    }
  }
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}
setInterval(checkTicket,20000);
document.addEventListener('visibilitychange',checkTicket);
checkTicket();

track('view');
// Студии и цены из файла сайта рисуем сразу — не ждём сервер (Google отвечает 3–7 секунд).
// Сервер потом только подтянет занятые даты и статусы «свободна сегодня»
if (window.SITE_DATA) {
  data = { ...window.SITE_DATA, now: Math.floor(Date.now() / 60000) + window.SITE_DATA.tz * 60 };
  renderCards();
  renderBaths();
  shownPrices = priceKey(data);
}
reveal();
load();
setInterval(load, 60_000); // занятость обновляется раз в минуту — без перезагрузки страницы
