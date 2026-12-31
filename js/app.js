import { SPECIES, GROUPS, DIETS, CONTINENTS } from '../data/species.js';
import { LAND, SPHERE } from '../data/land.js';
import { SIZES } from '../data/sizes.js';
import { SCENES } from '../data/scenes.js';

const app = document.getElementById('app'), $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const by = Object.fromEntries(SPECIES.map(s => [s.id, s]));
const COL = { prob: '#2b6a86', ung: '#4f7438', carn: '#c1440f', xen: '#7a4f8f', mars: '#15302c' };
const ka = t => t >= 1000 ? `${String(t / 1000).replace('.', ',')} млн` : `${String(t).replace('.', ',')} тыс.`;
const side = id => `img/side/${id}.webp`, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const quant = n => n % 10 === 1 && n % 100 !== 11 ? 'вид' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'вида' : 'видов';
let leave = null; const state = { q: '', g: '', c: '', d: '', s: 'h', cmp: ['mammoth', 'megaloceros', 'smilodon'], map: 'mammoth' };

/* ── каталог ── */
function catalog() {
  const line = [...SPECIES].sort((a, b) => b.h - a.h), m = id => `calc(var(--m)*${SIZES[id].w})`;
  app.innerHTML = `<section class="cover"><picture><source media="(max-aspect-ratio:1/1)" srcset="img/hero-m.webp"><img src="img/hero.webp" alt="Шерстистый мамонт на заснеженном поле у кромки леса, реконструкция" fetchpriority="high"></picture><div class="wrap"><h1>Гиганты ледникового периода</h1><div><p>Двадцать четыре зверя плейстоцена в 3D. Почти всех застали наши предки.</p><button class="btn" type="button" id="go">Смотреть всех</button></div></div></section>
    <section class="hero"><div class="wrap"><div><h2>Все в одном масштабе</h2><p>Полоса — один метр. Выберите любого.</p></div>
    <div class="pbtn"><button aria-label="Листать назад" data-d="-1">←</button><button aria-label="Листать вперёд" data-d="1">→</button></div></div>
    <div class="parade" tabindex="0" aria-label="Животные в едином масштабе"><div class="track"><span class="man" style="width:${m('human')}"><img src="${side('human')}" alt="Человек"><b>Человек</b><i>1,75 м</i></span>
    ${line.map(s => `<a href="#${s.id}" style="width:${m(s.id)}"><img src="${side(s.id)}" alt="" style="aspect-ratio:${SIZES[s.id].w}/${SIZES[s.id].h}"><b>${s.name}</b><i>${String(s.h).replace('.', ',')} м</i></a>`).join('')}</div></div></section>
    <div class="wrap cat"><h2>Каталог</h2><form class="filters" role="search"><label class="q">Поиск<input id="q" type="search" placeholder="Мамонт, Smilodon, Аляска…" value="${state.q.replace(/"/g, '&quot;')}"></label>
    ${sel('g', 'Группа', GROUPS)}${sel('c', 'Континент', CONTINENTS)}${sel('d', 'Питание', DIETS)}
    <label>Порядок<select id="s"><option value="h">По росту</option><option value="mass">По массе</option><option value="to">Кто вымер позже</option><option value="name">По алфавиту</option></select></label><span class="count" role="status"></span></form><div class="grid"></div></div>`;
  $('#s').value = state.s;
  const draw = () => {
    const q = state.q.trim().toLowerCase().replace(/ё/g, 'е');
    const l = SPECIES.filter(s => (!state.g || s.group === state.g) && (!state.c || s.cont.includes(state.c)) && (!state.d || s.diet === state.d) && (!q || [s.name, s.lat, s.lead, s.life, s.humans, s.end, ...s.sites.map(x => x[0])].join(' ').toLowerCase().replace(/ё/g, 'е').includes(q)))
      .sort((a, b) => state.s === 'name' ? a.name.localeCompare(b.name, 'ru') : state.s === 'to' ? a.to - b.to : b[state.s] - a[state.s]);
    $('.count').textContent = `${l.length} ${quant(l.length)}`;
    $('.grid').innerHTML = l.map(s => `<a class="card" href="#${s.id}"><div class="im"><img loading="lazy" decoding="async" width="1200" height="800" src="img/card/${s.id}.webp" srcset="img/card/${s.id}-s.webp 600w,img/card/${s.id}.webp 1200w" sizes="(max-width:800px) 92vw,(max-width:1240px) 46vw,440px" alt=""></div><div class="nm"><h3>${s.name}</h3><em>${s.lat}</em></div><dl><div><dt>Масса</dt><dd>${s.massT}</dd></div><div><dt>${s.to ? 'Исчез' : 'Судьба'}</dt><dd>${s.gone || `≈ ${ka(s.to)} л. н.`}</dd></div></dl></a>`).join('') || '<p class="empty">Никого не нашлось. <button class="btn" type="button" id="reset">Сбросить фильтры</button></p>';
    $('#reset')?.addEventListener('click', () => { Object.assign(state, { q: '', g: '', c: '', d: '' }); for (const k of 'qgcd') $('#' + k).value = ''; draw(); });
  };
  $('.filters').addEventListener('submit', e => e.preventDefault());
  $('.filters').addEventListener('input', e => { state[e.target.id] = e.target.value; draw(); }); draw();
  $('#go').onclick = () => $('.cat').scrollIntoView({ behavior: calm ? 'auto' : 'smooth' });
  $$('.pbtn button').forEach(b => b.onclick = () => $('.parade').scrollBy({ left: b.dataset.d * innerWidth * .7, behavior: calm ? 'auto' : 'smooth' }));
}
const sel = (id, t, o) => `<label>${t}<select id="${id}"><option value="">Любая</option>${Object.entries(o).map(([k, v]) => `<option value="${k}"${state[id] === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`.replace(id === 'g' ? /$^/ : 'Любая', id === 'c' ? 'Любой' : 'Любое');

/* ── страница вида ── */
const scene = s => { const p = SCENES[s.id], a = (u, t) => u ? `<a href="${u}" target="_blank" rel="noopener">${t}</a>` : t; return p ? `<figure class="scene"><img loading="lazy" decoding="async" src="img/scene/${s.id}.webp" width="${p.w}" height="${p.h}" style="max-width:min(100%,${Math.round(p.w * 1.3)}px)" alt="${s.name}: ${p.alt}"><figcaption class="wrap">${p.cap} <small>${a(p.url, p.by)}. ${a(p.licurl, p.lic)}</small></figcaption></figure>` : ''; };
function species(s) {
  const i = SPECIES.indexOf(s), pr = SPECIES.at(i - 1), nx = SPECIES[(i + 1) % SPECIES.length], sec = (t, x) => `<h2>${t}</h2><p>${x}</p>`;
  app.innerHTML = `<section class="stage" aria-label="3D-модель: ${s.name}"><img class="poster" src="img/card/${s.id}.webp" alt="${s.name}, реконструкция"><div class="title"><h1>${s.name}</h1><em>${s.lat}</em></div><div class="load" role="status">Загружаем 3D-модель…</div>
    <div class="tip" hidden></div><div class="tools" hidden><button data-t="face" aria-pressed="false">Морда</button><button data-t="walk" aria-pressed="false">Ходьба</button><button data-t="breath" aria-pressed="${!calm}">Дыхание</button><button data-t="fur" aria-pressed="true">Шерсть</button><button data-t="human" aria-pressed="false">Человек рядом</button><button data-t="spots" aria-pressed="true">Анатомия</button>${s.scan ? `<button data-t="scan" aria-pressed="false">${s.scan.label}: скан</button>` : ''}<button data-t="dusk" aria-pressed="false">Закат</button><button data-t="rot" aria-pressed="${!calm}">Вращение</button></div></section>
    <section class="facts"><dl class="wrap"><div><dt>Высота</dt><dd>${String(s.h).replace('.', ',')} м</dd></div><div><dt>Длина</dt><dd>${s.len}</dd></div><div><dt>Масса</dt><dd>${s.massT}</dd></div><div><dt>Жил</dt><dd>${`${ka(s.from)} ${s.gone ? `л. н. — ${s.to ? s.gone : 'наши дни'}` : `— ${ka(s.to)} л. н.`}`.replace(/ (л\.|н\.|тыс\.|млн|—)/g, '\u00a0$1')}</dd></div><div><dt>Где</dt><dd>${s.cont.map(c => CONTINENTS[c]).join(', ')}</dd></div><div><dt>Ближайшая родня</dt><dd>${s.kin}</dd></div></dl></section>${scene(s)}
    <div class="wrap body"><article><p class="lead">${s.lead}</p>${sec('Как выглядел', s.look)}${sec('Образ жизни', s.life)}${sec('Чем питался', s.food)}${sec('Встречи с людьми', s.humans)}${sec(s.to ? 'Почему исчез' : 'Что с ним стало', s.end)}</article>
    <aside><section class="trust"><h3>Насколько точна модель</h3><p>${s.model}</p></section><section><h3>Любопытное</h3><ul>${s.facts.map(f => `<li>${f}</li>`).join('')}</ul></section><section><h3>Находки</h3><ul>${s.sites.map(x => `<li>${x[0]}</li>`).join('')}</ul><a href="#map" id="tomap">Показать ареал на карте</a></section><section><h3>Источники</h3><ul>${s.src.map(([t, u]) => `<li><a href="${u}" target="_blank" rel="noopener">${t}</a></li>`).join('')}</ul></section></aside></div>
    <nav class="prevnext" aria-label="Соседние виды">${[[pr, "Предыдущий"], [nx, "Следующий"]].map(([x, t]) => `<a href="#${x.id}"><img loading="lazy" src="img/card/${x.id}.webp" alt=""><small>${t}</small><span>${x.name}</span></a>`).join("")}</nav>`;
  $('#tomap').onclick = () => { state.map = s.id; };
  const st = $('.stage'), tip = $('.tip'); let v, gone = false; leave = () => { gone = true; v?.dispose(); };
  (async () => {
    try {
      const { Viewer } = await import('./viewer.js'); if (gone) return; v = new Viewer(st); v.onLost = () => { const again = () => { if (!gone && !document.hidden) { document.removeEventListener('visibilitychange', again); const y = scrollY; route(); scrollTo(0, y); } }; document.addEventListener('visibilitychange', again); setTimeout(again, 300); }; st.prepend(v.r.domElement); await v.show(s.id); if (gone) return;
      const pins = s.spots.map(([x, y, t, d], n) => {
        const b = document.createElement('button'); b.className = 'spot'; b.textContent = n + 1; b.setAttribute('aria-label', t); b.setAttribute('aria-expanded', 'false'); const p = v.anchor([x, y]);
        b.onclick = () => { const was = b.getAttribute('aria-expanded') === 'true'; close(); if (!was) { b.setAttribute('aria-expanded', 'true'); tip.innerHTML = `<h3>${t}</h3><p>${d}</p><button aria-label="Закрыть">×</button>`; tip.hidden = false; $('button', tip).onclick = close; } };
        st.append(b); return { b, p };
      });
      const close = () => { tip.hidden = true; pins.forEach(o => o.b.setAttribute('aria-expanded', 'false')); };
      v.onRender = () => { const back = v.cam.position.z < 0; pins.forEach(({ b, p }) => { const q = v.project(p); b.style.transform = `translate(${q.x}px,${q.y}px)`; b.classList.toggle('off', back); }); };
      const B = k => $(`[data-t=${k}]`), set = (k, on) => { B(k).setAttribute('aria-pressed', on); if (k === 'rot') v.ctl.autoRotate = on; };
      v.onStop = () => set('rot', false); set('rot', !calm && !v.lite); v.setBreath(!calm); if (calm) v.motion.breath = 0;
      $('.tools').onclick = async e => {
        const b = e.target.closest('button'); if (!b) return; const k = b.dataset.t, on = b.getAttribute('aria-pressed') !== 'true'; set(k, on);
        if (k === 'fur') v.setFur(on);
        if (k === 'face') { v.setFace(on, calm); st.classList.toggle('face', on); set('rot', false); }
        if (k === 'walk') v.setWalk(on);
        if (k === 'breath') v.setBreath(on);
        if (k === 'human') { b.disabled = true; await v.setHuman(on); b.disabled = false; }
        if (k === 'spots') { close(); pins.forEach(o => { o.b.hidden = !on; }); }
        if (k === 'dusk') { v.setLight(on ? 'dusk' : 'day'); st.classList.toggle('dusk', on); }
        if (k === 'scan') { b.disabled = true; try { await v.setScan(s.scan, on); } catch { set(k, false); } b.disabled = false; close(); pins.forEach(o => { o.b.hidden = on || B('spots').getAttribute('aria-pressed') !== 'true'; }); if (on) { tip.innerHTML = `<h3>${s.scan.label}</h3><p>${s.scan.text}</p>`; tip.hidden = false; } }
      };
      $('.tools').hidden = false; v.dirty = true; st.classList.add('ready');
    } catch (e) { console.error(e); if (!gone) $('.load').textContent = 'Не удалось показать 3D: нужен браузер с WebGL 2. Вместо модели — её изображение.'; }
  })();
}

/* ── размеры ── */
function size() {
  app.innerHTML = `<section class="band"><div class="wrap"><h1>Кто выше?</h1><p>Выберите до пяти животных и поставьте их рядом с человеком ростом 1,75 м.</p></div></section><div class="wrap"><div class="chips">${SPECIES.map(s => `<button data-id="${s.id}">${s.name}</button>`).join('')}</div></div><div class="cmp"></div><div class="wrap scroll"><table></table></div>`;
  const draw = () => {
    const L = ['human', ...state.cmp], box = $('.cmp'), W = box.clientWidth, H = box.clientHeight, gap = .35, tot = L.reduce((a, k) => a + SIZES[k].w + gap, gap), mx = Math.max(...L.map(k => SIZES[k].h)) + .35, k = Math.min(W / tot, H / mx);
    let x = (W - tot * k) / 2 + gap * k, h = ''; for (let i = 1; i < H / k; i++) h += `<div class="g" style="bottom:${i * k}px">${i} м</div>`;
    for (const id of L) { h += `<img src="${side(id)}" alt="${by[id]?.name || 'Человек'}" style="left:${x}px;width:${SIZES[id].w * k}px">`; x += (SIZES[id].w + gap) * k; }
    box.innerHTML = h; $$('.chips button').forEach(b => b.setAttribute('aria-pressed', state.cmp.includes(b.dataset.id)));
    $('table').innerHTML = `<thead><tr><th>Животное</th><th>Высота</th><th>Длина</th><th>Масса</th><th>Как 70-кг людей</th></tr></thead>${state.cmp.map(i => by[i]).map(s => `<tr><th><a href="#${s.id}">${s.name}</a></th><td>${String(s.h).replace('.', ',')} м</td><td>${s.len}</td><td>${s.massT}</td><td>≈ ${Math.round(s.mass / 70)}</td></tr>`).join('')}`;
  };
  $('.chips').onclick = e => { const id = e.target.dataset.id; if (!id) return; state.cmp = state.cmp.includes(id) ? state.cmp.filter(x => x !== id) : [...state.cmp, id].slice(-5); draw(); };
  const ro = new ResizeObserver(draw); ro.observe($('.cmp')); leave = () => ro.disconnect();
}

/* ── хронология ── */
function time() {
  const A = Math.log(4000), B = Math.log(.3), X = t => (A - Math.log(Math.max(t, .3))) / (A - B) * 100;
  const ev = [[65, 'Люди в Австралии', 'Не позже 50 тыс., а по некоторым датировкам 65 тыс. лет назад. Дипротодон и прокоптодон исчезают в следующие тысячелетия.'], [21, 'Максимум оледенения', '26–19 тыс. лет назад уровень моря был на 120 м ниже, а Чукотку и Аляску соединяла Берингия.'], [12.9, 'Поздний дриас', 'Резкое похолодание 12,9–11,7 тыс. лет назад. Обе Америки за короткое время теряют большую часть крупных зверей.']];
  app.innerHTML = `<section class="band"><div class="wrap"><h1>Почти все исчезли за последние 50 тысяч лет</h1><p>Полоса — время существования вида, числа — тысячи лет назад. Шкала логарифмическая: чем ближе к нам, тем подробнее. Даты приблизительны, начало вида особенно условно.</p></div></section>
    <div class="wrap tl"><div class="tlbox"><div class="axis">${[1000, 200, 50, 12, 4, 1].map(t => `<span style="left:${X(t)}%">${t === 1000 ? '1 млн' : t}</span>`).join('')}</div>${[...SPECIES].sort((a, b) => b.to - a.to).map(s => `<a class="row" href="#${s.id}"><span>${s.name}</span><div class="bar" style="--c:${COL[s.group]}"><span style="left:${X(s.from)}%;right:${100 - X(s.to)}%"></span><b style="${X(s.to) > 82 ? `right:${100 - X(s.to)}%;color:#fff;padding-right:8px` : `left:${X(s.to)}%`}">${s.to ? String(s.to).replace('.', ',') : 'наши дни'}</b></div></a>`).join('')}
    <div style="position:absolute;inset:0 0 0 var(--lab)" class="evl">${ev.map(e => `<div class="ev" style="left:${X(e[0])}%"><span>${e[1]}</span></div>`).join('')}</div></div><div class="evs">${ev.map(e => `<div><b>${ka(e[0])} лет назад: ${e[1][0].toLowerCase() + e[1].slice(1)}</b><p>${e[2]}</p></div>`).join('')}<div><b>Климат или люди?</b><p>Скорее всего, и то и другое. Гиганты пережили десятки потеплений, но последнее совпало с расселением охотников. Крупные звери размножаются медленно, и даже редкая охота подрывала их численность.</p></div></div></div>`;
  $('.evl').style.setProperty('--lab', getComputedStyle($('.row')).gridTemplateColumns.split(' ')[0]);
}

/* ── карта: проекция Natural Earth I, та же, что в data/land.js ── */
const pj = ([lo, la]) => { const l = lo * Math.PI / 180, p = la * Math.PI / 180, a = p * p, b = a * a; return [560 + 200 * l * (.8707 - .131979 * a + b * (-.013791 + b * (.003971 * a - .001529 * b))), 290 - 200 * p * (1.007226 + a * (.015085 + b * (-.044475 + .028874 * a - .005916 * b)))]; };
function blob(P) { const Q = P.map(pj), n = Q.length, m = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2].map(v => v.toFixed(1)); return `M${m(Q[n - 1], Q[0])}` + Q.map((q, i) => `Q${q.map(v => v.toFixed(1))} ${m(q, Q[(i + 1) % n])}`).join('') + 'Z'; }
function map() {
  app.innerHTML = `<section class="band"><div class="wrap"><h1>Где они жили</h1><p>Приблизительный ареал в плейстоцене и известные места находок. Береговая линия современная: в ледниковье моря были ниже.</p></div></section><div class="wrap chips">${SPECIES.map(s => `<button data-id="${s.id}">${s.name}</button>`).join('')}</div><div class="mapbox"></div><div class="wrap under"></div>`;
  const draw = () => {
    const s = by[state.map]; $$('.chips button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === s.id));
    $('.mapbox').innerHTML = `<svg viewBox="0 8 1120 480" role="img" aria-label="Ареал: ${s.name}"><clipPath id="lc"><path d="${LAND}"/></clipPath><path class="land" d="${LAND}"/><g clip-path="url(#lc)">${s.range.map(r => `<path class="rng" d="${blob(r)}"/>`).join('')}</g>${s.sites.map(([n, la, lo], i) => { const [x, y] = pj([lo, la]), l = x > 900; return `<circle class="site" cx="${x}" cy="${y}" r="5"/><text x="${x + (l ? -9 : 9)}" y="${y + 4 + (i % 2 ? 9 : -5)}" text-anchor="${l ? 'end' : 'start'}">${n}</text>`; }).join('')}</svg>`;
    $('.under').innerHTML = `<h2><a href="#${s.id}">${s.name}</a></h2><p style="margin-top:12px">${s.life}</p><p>Находки: ${s.sites.map(x => x[0]).join('; ')}.</p>`;
  };
  $('.chips').onclick = e => { if (e.target.dataset.id) { state.map = e.target.dataset.id; draw(); } }; draw();
}

/* ── викторина ── */
const mixup = a => { a = [...a]; for (let i = a.length; i > 1;) { const j = Math.random() * i-- | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
function quiz() {
  const Q = mixup(SPECIES).slice(0, 8); let n = 0, ok = 0; app.innerHTML = '<section class="band"><div class="wrap"><h1>Узнайте зверя по силуэту</h1></div></section><div class="wrap quiz"></div>'; const el = $('.quiz');
  const next = () => {
    if (n === Q.length) { el.innerHTML = `<h2>${ok} из ${Q.length}</h2><p>${ok === Q.length ? 'Безупречно. Вы готовы работать в палеонтологическом музее.' : ok >= 5 ? 'Отличный глаз! Ошибки легко исправить на страницах видов.' : 'Начало положено. Загляните в каталог и попробуйте ещё раз.'}</p><button class="btn">Сыграть снова</button>`; $('.btn', el).onclick = quiz; return; }
    const s = Q[n], same = mixup(SPECIES.filter(x => x !== s)).sort((a, b) => (b.group === s.group) - (a.group === s.group)).slice(0, 3), O = mixup([s, ...same]);
    el.innerHTML = `<div class="pic"><img src="${side(s.id)}" alt="Силуэт животного"></div><h2>Кто это? ${n + 1} из ${Q.length}</h2><div class="opts">${O.map(o => `<button data-id="${o.id}">${o.name}</button>`).join('')}</div><div class="res" role="status"></div>`;
    $('.opts').onclick = e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const r = b.dataset.id === s.id; ok += r; n++; $$('.opts button').forEach(x => { x.disabled = true; if (x.dataset.id === s.id) x.className = 'ok'; }); if (!r) b.className = 'no'; $('.pic').classList.add('open'); $('.res').innerHTML = `<p>${r ? 'Верно!' : `Это ${s.name.toLowerCase()}.`} ${s.facts[0]}</p><button class="btn">${n < Q.length ? 'Дальше' : 'Результат'}</button>`; $('.res .btn').onclick = next; $('.res .btn').focus({ preventScroll: true }); };
  }; next();
}

const VIEWS = { catalog, size, time, map, quiz }, NAMES = { size: 'Размеры', time: 'Хронология', map: 'Карта', quiz: 'Викторина' };
let first = true;
function route() {
  const h = location.hash.slice(1) || 'catalog'; leave?.(); leave = null; const s = by[h], v = VIEWS[h] ? h : 'catalog';
  document.body.classList.toggle('over', !!s || v === 'catalog'); s ? species(s) : VIEWS[v](); bar(); $$('header nav a').forEach(a => a.getAttribute('href') === '#' + (s ? 'catalog' : v) ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const t = s?.name || NAMES[v]; document.title = t ? `${t} — Мегафауна плейстоцена` : 'Мегафауна плейстоцена'; scrollTo(0, 0); if (!first) app.focus({ preventScroll: true }); first = false;
}
const top_ = $('.top'), bar = () => top_.classList.toggle('solid', scrollY > 90); addEventListener('scroll', bar, { passive: true });
addEventListener('hashchange', route); route();
if (document.readyState !== 'loading') setTimeout(() => import('./viewer.js').catch(() => {}), 2000);          // заранее, чтобы модель открывалась быстрее
