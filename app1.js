const areaInput = document.getElementById('areaInput');
const loadBtn = document.getElementById('loadBtn');
const icsBtn = document.getElementById('icsBtn');
const areaInfo = document.getElementById('areaInfo');
const rulesBox = document.getElementById('rules');
const nextBurnable = document.getElementById('nextBurnable');
const nextRecycle = document.getElementById('nextRecycle');

let AREAS = {};

fetch('./data/areas.json').then(r=>r.json()).then(json=>{ AREAS = json; });

loadBtn.addEventListener('click', loadArea);
icsBtn.addEventListener('click', exportICS);
areaInput.addEventListener('keydown', e=>{ if(e.key==='Enter'){ loadArea(); }});

function loadArea(){
  const id = (areaInput.value||'').trim();
  const area = AREAS[id];
  if(!area){
    areaInfo.innerHTML = `<span class="muted">「${id}」は未登録です。番号を確認してください。</span>`;
    rulesBox.innerHTML=''; nextBurnable.innerHTML=''; nextRecycle.innerHTML=''; return;
  }
  areaInfo.innerHTML = `<div class="strong">${id}｜${area.name||''}</div>`;
  renderRules(area.rules, area.notes);
  renderNextDates(area.rules);
}

function renderRules(rules, notes){
  const burn = rules?.burnable;
  const rec = rules?.recycle;
  const recNote = rules?.recycle_place_note;

  const list = [];
  list.push(`<div class="rule"><span class="strong">燃えるごみ：</span>${humanRule(burn)}</div>`);
  list.push(`<div class="rule"><span class="strong">資源ごみ：</span>${humanRule(rec)}` + (recNote?`（場所メモ：${recNote}）`:'') + `</div>`);
  if(rec?.advance_one_week_in_months?.length){
    list.push(`<div class="chips"><span class="chip">繰上げ対象月：${rec.advance_one_week_in_months.join('・')}月</span></div>`);
  }
  if(notes){ list.push(`<div class="chips"><span class="chip">${notes}</span></div>`); }
  rulesBox.innerHTML = list.join('');
}

function humanRule(rule){
  if(!rule) return '—';
  if(rule.byweekday) return `${rule.byweekday.join('・')}曜 毎週`;
  if(rule.weekday && rule.weeks) return `毎月 第${rule.weeks.join('・')} ${rule.weekday}曜`;
  return '—';
}

function renderNextDates(rules){
  const today = new Date();
  const until = addMonths(today, 6);
  const burnDates = enumerateDates(rules?.burnable, today, until).slice(0, 10);
  const recDates  = enumerateDates(rules?.recycle, today, until).slice(0, 10);
  nextBurnable.innerHTML = burnDates.map(d=>`<li>${fmt(d)}（${'日月火水木金土'[d.getDay()]}）</li>`).join('');
  nextRecycle.innerHTML  = recDates.map(d=>`<li>${fmt(d)}（${'日月火水木金土'[d.getDay()]}）</li>`).join('');
}

function exportICS(){
  const id = (areaInput.value||'').trim();
  const area = AREAS[id];
  if(!area){ alert('番号を入力して表示してください'); return; }
  const today = new Date();
  const until = addMonths(today, 6);
  const burn = enumerateDates(area.rules?.burnable, today, until);
  const rec  = enumerateDates(area.rules?.recycle,  today, until);
  const events = [
    ...burn.map(d => makeVEvent(d, `燃えるごみ（${id}）`)),
    ...rec.map(d  => makeVEvent(d, `資源ごみ（${id}）`)),
  ];
  const ics = ['BEGIN:VCALENDAR','VERSION:2.0', ...events, 'END:VCALENDAR'].join('\n');
  const blob = new Blob([ics], {type:'text/calendar'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = `yatsushiro_${id}.ics`; a.click();
  URL.revokeObjectURL(url);
}

// ---------- Schedule engine ----------
function enumerateDates(rule, start, end){
  if(!rule) return [];
  const out = [];
  if(rule.byweekday){
    const wset = new Set(rule.byweekday.map(w=>wdIdx(w)));
    let d = floorToDay(new Date(start));
    while(d <= end){
      if(wset.has(d.getDay())) out.push(new Date(d));
      d.setDate(d.getDate()+1);
    }
  } else if(rule.weekday && rule.weeks){
    // monthly nth weekday, with "advance_one_week_in_months" adjustment
    let cursor = new Date(start.getFullYear(), start.getMonth(), 1, 7,0,0);
    while(cursor <= end){
      const y = cursor.getFullYear(), m = cursor.getMonth()+1; // 1-12
      for(const nth of rule.weeks){
        let base = nthWeekday(y, m, wdIdx(rule.weekday), nth);
        if(!base){ // if nth doesn't exist (e.g., 5th weekday not in month), fallback to 4th
          if(nth === 5){
            base = nthWeekday(y, m, wdIdx(rule.weekday), 4);
          }
        }
        if(!base) continue;
        // 繰上げ月: 指定月なら1週間前倒し
        if(Array.isArray(rule.advance_one_week_in_months) && rule.advance_one_week_in_months.includes(m)){
          base = addDays(base, -7);
        }
        if(base >= start && base <= end){
          out.push(base);
        }
      }
      cursor.setMonth(cursor.getMonth()+1);
    }
  }
  // 追加の振替日（任意）
  if(Array.isArray(rule.substitute_dates)){
    for(const s of rule.substitute_dates){
      const dt = parseISODate(s);
      if(dt && dt >= start && dt <= end) out.push(dt);
    }
  }
  out.sort((a,b)=>a-b);
  return out;
}

function nthWeekday(year, month1, weekday, nth){
  // month1: 1-12, weekday: 0=Sun..6=Sat
  const first = new Date(year, month1-1, 1, 7,0,0);
  const firstIdx = first.getDay();
  const day = 1 + ((7 + weekday - firstIdx) % 7) + (nth-1)*7;
  const d = new Date(year, month1-1, day, 7,0,0);
  if(d.getMonth() !== month1-1) return null; // overflow
  return d;
}

function addMonths(d, n){ const r = new Date(d); r.setMonth(r.getMonth()+n); return r; }
function addDays(d, n){ const r = new Date(d); r.setDate(r.getDate()+n); return r; }
function floorToDay(d){ const r = new Date(d); r.setHours(7,0,0,0); return r; }
function wdIdx(w){
  const map = { 'Sun':0,'Mon':1,'Tue':2,'Wed':3,'Thu':4,'Fri':5,'Sat':6,'日':0,'月':1,'火':2,'水':3,'木':4,'金':5,'土':6 };
  return map[w] ?? 0;
}
function fmt(d){
  const y=d.getFullYear(), m=('0'+(d.getMonth()+1)).slice(-2), day=('0'+d.getDate()).slice(-2);
  return `${y}/${m}/${day}`;
}
function toICSDate(d){
  const y=d.getFullYear(), m=('0'+(d.getMonth()+1)).slice(-2), day=('0'+d.getDate()).slice(-2);
  const hh=('0'+d.getHours()).slice(-2), mm=('0'+d.getMinutes()).slice(-2), ss=('0'+d.getSeconds()).slice(-2);
  return `${y}${m}${day}T${hh}${mm}${ss}`;
}
function makeVEvent(d, summary){
  const start = toICSDate(d);
  const end   = toICSDate(addHours(d, 1));
  return ['BEGIN:VEVENT',`DTSTART:${start}`,`DTEND:${end}`,`SUMMARY:${summary}`,'END:VEVENT'].join('\n');
}
function addHours(d, h){ const r = new Date(d); r.setHours(r.getHours()+h); return r; }
function parseISODate(s){
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if(!m) return null;
  return new Date(Number(m[1]), Number(m[2])-1, Number(m[3]), 7,0,0);
}