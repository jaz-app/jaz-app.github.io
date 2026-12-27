'use strict';
{
const VER=25; // gleich wie in sw.js
const $=id=>document.getElementById(id);
const DEF=[{h:'5:30',p:15},{h:'7:00',p:30},{h:'9:00',p:60}];
const clone=o=>JSON.parse(JSON.stringify(o));
const p2=n=>String(n).padStart(2,'0');
const iso=d=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
const dt=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c)};
const shift=(s,n)=>{const d=dt(s);d.setDate(d.getDate()+n);return iso(d)};
const today=()=>iso(new Date());
const tm=s=>{const m=/^\s*(\d{1,2})[:.](\d{2})/.exec(s||'');return m?(+m[1])*60+(+m[2]):null};
// 8:30 und 8.30 sind Stunden und Minuten, eine einzelne Ziffer nach Punkt oder Komma ist dezimal: 8.4 = 8:24
const dur=s=>{
  const m=/^\s*([+\-−–]?)\s*(\d{1,4})(?:([:.,])(\d{1,2}))?\s*$/.exec(s||'');if(!m)return null;
  const n=+(m[4]||0),min=m[3]&&m[3]!==':'&&m[4].length===1?n*6:n;if(min>59)return null;
  const v=(+m[2])*60+min;return m[1]&&m[1]!=='+'?-v:v;
};
// Dauer pro Tag: 800 oder 0800 gilt wie bei den Zeiten als 8:00, höchstens 24 h
const dayDur=s=>{const m=/^\s*(\d{1,2})(\d{2})\s*$/.exec(s||''),v=dur(m?m[1]+':'+m[2]:s);return v==null||v<0||v>1440?null:v};
const nowM=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
// Minuten seit Mitternacht des Tages k, auch wenn dieser vorbei ist
const nowRel=k=>Math.round((dt(today())-dt(k))/864e5)*1440+nowM();
const hm=m=>{m=Math.round(m);const s=m<0?'−':'';m=Math.abs(m);return s+Math.floor(m/60)+':'+p2(m%60)};
const sg=m=>(m>0?'+':'')+hm(m);
const clk=m=>{m=((Math.round(m)%1440)+1440)%1440;return p2(Math.floor(m/60))+':'+p2(m%60)};
const cls=m=>m>0?'pos':m<0?'neg':'';
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=(k,o)=>dt(k).toLocaleDateString('de-CH',o);

/* ---------- Speicher: nur auf diesem Gerät ---------- */
const KEY='jaz-v1';
const S0=()=>({light:false,mode:'tag',soll:'8:00',saldo:'',saldoDate:'',basis:'net',rules:clone(DEF)});
let ready=false,broken=false,DB={std8:true,blk:true,cfg:null,days:{}};
let cur=null,ro=false; // offene Seite: null = Hauptseite, 'day' = Tag aus der Monatsübersicht, sonst eine aus PAGES
let S=S0(),V=today(),M=V.slice(0,7),D=null,seen='';
// Tagarbeit: Sa/So sind gesperrt, bis der Einsatz für diesen Tag aktiviert ist oder schon Zeiten erfasst sind
const hasTimes=d=>!!(d&&(d.start||d.end||(d.pauses||[]).some(p=>p.s||p.e)));
// "Keine Pause gestempelt": erfasste Pausen ruhen, abgezogen wird nur die Pflichtpause
const pausesOf=d=>d.noPause?[]:d.pauses||[];
const isWE=k=>[0,6].includes(dt(k).getDay());
const locked=(k,d)=>S.mode==='tag'&&isWE(k)&&!(d&&(d.extra||hasTimes(d)));
const isDay=k=>/^\d{4}-\d\d-\d\d$/.test(k)&&iso(dt(k))===k;
const stored=k=>Object.hasOwn(DB.days,k)?DB.days[k]:null;
const allKeys=()=>Object.keys(DB.days).sort();
const note=(s,btn)=>{$('net').hidden=!s;$('netTxt').textContent=s||'';$('netBtn').hidden=!btn};

// Prüft fremde Daten (Sicherung, alter Speicher) und lässt nur Brauchbares durch
const okT=s=>typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s)?s:'';
const okRules=r=>Array.isArray(r)?r.slice(0,20).map(x=>({h:String(x&&x.h||'').slice(0,6),p:Math.max(0,Math.min(600,+(x&&x.p)||0))})):clone(DEF);
const okDur=(s,d)=>typeof s==='string'&&dur(s)!=null?s.trim():d;
const okBasis=b=>b==='gross'?'gross':'net';
// Bis Version 7 war 8:24 voreingestellt. Daten ohne das Zeichen std8 stammen von dort: 8:24 wird einmalig zu 8:00.
// Danach steht std8 dabei, ein bewusst eingestelltes 8:24 bleibt also stehen
// Seit Version 13 sind Pausen die Lücken zwischen Start-Ende-Blöcken und müssen darum der Reihe nach stehen.
// Ältere Daten (ohne das Zeichen blk) werden einmalig sortiert, spätere nicht, sonst würde ein Tippfehler still umgedeutet
const inOrder=x=>{const a=tm(x.start),w=p=>(tm(p.s??'')-a+1440)%1440;if(a!=null&&x.pauses.every(p=>p.s))x.pauses.sort((p,q)=>w(p)-w(q))};
function clean(o){
  const r={std8:true,blk:true,cfg:null,days:{}};if(!o||typeof o!=='object')return r;
  const okSoll=s=>{const v=okDur(s,'8:00');return o.std8!==true&&dur(v)===504?'8:00':v};
  const c=o.cfg;if(c&&typeof c==='object')r.cfg={light:c.light===true,mode:c.mode==='schicht'?'schicht':'tag',soll:okSoll(c.soll),saldo:okDur(c.saldo,''),saldoDate:isDay(String(c.saldoDate))?c.saldoDate:'',basis:okBasis(c.basis),rules:okRules(c.rules)};
  for(const[k,d]of Object.entries(o.days&&typeof o.days==='object'?o.days:{})){
    if(!isDay(k)||!d||typeof d!=='object')continue;
    const x={start:okT(d.start),end:okT(d.end),pauses:(Array.isArray(d.pauses)?d.pauses:[]).slice(0,30).map(p=>({s:okT(p&&p.s),e:okT(p&&p.e)})),soll:okSoll(d.soll),basis:okBasis(d.basis),rules:okRules(d.rules)};
    x.pauses=x.pauses.filter(p=>p.s||p.e);if(o.blk!==true)inOrder(x);
    if(d.extra===true)x.extra=true;
    if(d.noPause===true)x.noPause=true;
    if(x.extra||x.noPause||hasTimes(x))r.days[k]=x;
  }
  return r;
}
function read(){
  let raw=null;
  try{raw=localStorage.getItem(KEY);DB=raw?clean(JSON.parse(raw)):clean(null)}
  catch(e){DB=clean(null);if(raw)try{localStorage.setItem(KEY+'-defekt',raw)}catch(_){}}
}
function write(){
  try{localStorage.setItem(KEY,JSON.stringify(DB));broken=false}catch(e){broken=true}
  $('sync').textContent=broken?'Nicht gespeichert':'Gespeichert';
  if(broken)note('Dein Browser lässt das Speichern nicht zu. Öffne die App nicht im privaten Modus und prüfe den freien Speicherplatz.');else if($('netBtn').hidden)note('');
}
function put(path,v){
  if(!broken)read(); // ein zweites Fenster kann inzwischen gespeichert haben
  if(path==='config/settings')DB.cfg=clone(v);
  else{const k=path.slice(5);if(v)DB.days[k]=clone(v);else delete DB.days[k]}
  write();
}
function readCfg(){S={...S0(),...(DB.cfg?clone(DB.cfg):{})}}
// Schicht über Mitternacht: gestern offen und jünger als 16 h -> dort weiterfahren
function workDay(){
  const y=shift(today(),-1),yd=stored(y),ys=yd&&tm(yd.start);
  return ys!=null&&!yd.end&&!stored(today())&&nowRel(y)-ys<960?y:today();
}
function boot(){
  read();readCfg();ready=true;
  V=workDay();M=V.slice(0,7);
  readTimer();readHist();$('sync').textContent='';load();backupInfo();
  try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist().catch(()=>{})}catch(e){}
}
// Änderungen aus einem zweiten Fenster übernehmen, aber nie ein Feld umbauen, in dem gerade getippt wird
const typing=()=>{const a=document.activeElement;return a&&/INPUT|SELECT/.test(a.tagName)&&!!a.closest('main')};
function sync(){if(typing()){compute();return}const s=JSON.stringify(stored(V));readCfg();if(s!==seen)load();else{fillCfg();compute()}}
document.addEventListener('focusout',()=>setTimeout(()=>{if(ready&&!typing())sync()},0));
addEventListener('storage',e=>{if(ready&&(e.key===KEY||e.key===null)){read();sync()}});
// Rückkehr zur App: Stand neu lesen (im Hintergrund kommen Änderungen anderer Fenster nicht an).
// War sie über eine Stunde weg, zeigt die Hauptseite wieder den laufenden Arbeitstag
let away=0;
document.addEventListener('visibilitychange',()=>{
  if(!ready)return;if(document.hidden){away=Date.now();return}
  const long=away&&Date.now()-away>36e5;away=0;
  if(long&&cur==null&&typing())document.activeElement.blur();
  if(!broken)read();
  if(long&&cur==null&&V!==workDay()){readCfg();go(workDay())}else sync();
  tick();
});

/* ---------- Sicherung ---------- */
let incoming=null;
const nDays=n=>n===1?'1 Tag':n+' Tage';
function backupInfo(){
  let t='';try{t=localStorage.getItem('jaz-backup')||''}catch(e){}
  $('bkInfo').textContent=isDay(t)?'Letzte Sicherung: '+fmt(t,{day:'numeric',month:'long',year:'numeric'}):'Noch nie gesichert.';
}
async function backup(){
  const txt=JSON.stringify({app:'jaz',v:1,std8:true,blk:true,cfg:DB.cfg||S,days:DB.days},null,1),name='JAZ-Sicherung-'+today()+'.json',msg=$('bkMsg');
  const done=()=>{try{localStorage.setItem('jaz-backup',today())}catch(e){}backupInfo()};
  msg.hidden=true;
  try{ // Handy: Teilen-Menü, damit die Datei an einen sicheren Ort kommt
    const f=new File([txt],name,{type:'application/json'});
    if(matchMedia('(pointer:coarse)').matches&&navigator.canShare&&navigator.canShare({files:[f]})){await navigator.share({files:[f]});done();return}
  }catch(e){if(e&&e.name==='AbortError')return}
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'application/json'}));a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
  done();msg.hidden=false;msg.textContent='Die Datei '+name+' liegt bei deinen Downloads.';
}
async function pick(file){
  const msg=$('bkMsg');incoming=null;$('bkAsk').hidden=true;msg.hidden=false;
  let o=null;try{if(file.size<2e7)o=JSON.parse(await file.text())}catch(e){}
  if(!o||o.app!=='jaz'){msg.textContent='Das ist keine Sicherung dieser App. Wähle eine Datei namens „JAZ-Sicherung-…json“.';return}
  incoming=clean(o);const ks=Object.keys(incoming.days),over=ks.filter(k=>stored(k)&&JSON.stringify(clean({std8:true,blk:true,days:{[k]:stored(k)}}).days[k])!==JSON.stringify(incoming.days[k])).length;
  msg.textContent=`Die Sicherung enthält ${nDays(ks.length)}. `+(over?`${nDays(over)} auf diesem Gerät ${over===1?'wird':'werden'} dabei überschrieben. `:'')+'JAZ-Stand und Einstellungen werden ersetzt.';
  $('bkAsk').hidden=false;
}
function restore(){
  if(!incoming)return;Object.assign(DB.days,incoming.days);if(incoming.cfg)DB.cfg=incoming.cfg;
  const n=Object.keys(incoming.days).length;incoming=null;$('bkAsk').hidden=true;write();readCfg();load();
  $('bkMsg').textContent=broken?'Das Einlesen konnte nicht gespeichert werden.':`Eingelesen: ${nDays(n)}.`;
}

/* ---------- Rechnen ---------- */
const rulesOf=d=>(d.rules||[]).map(r=>({h:dur(r.h),p:+r.p||0})).filter(r=>r.h!=null&&r.p>0).sort((a,b)=>a.h-b.h);
function calc(st,end,P,R,basis){
  const g=end-st;let pz=0;
  for(const p of P)pz+=Math.max(0,Math.min(p.e,end)-Math.max(p.s,st));
  const raw=g-pz;let ded=0;
  // Stufe um Stufe: Die nächste Schwelle zählt erst, wenn nach dem bisherigen Abzug noch mehr Arbeit übrig ist.
  // 9:10 anwesend ohne Pause: 30 min weg, bleiben 8:40, also nicht über 9 h
  for(const r of [...R].sort((a,b)=>a.h-b.h))if((basis==='gross'?g:raw-ded)>r.h)ded=Math.max(ded,r.p-pz);
  return{g,pz,raw,ded,net:raw-ded};
}
// Überlappende Pausen zusammenlegen, damit keine Minute doppelt zählt
const merge=P=>{const o=[];for(const p of [...P].sort((a,b)=>a.s-b.s)){const l=o[o.length-1];if(l&&p.s<=l.e)l.e=Math.max(l.e,p.e);else o.push({...p})}return o};
// Pause i liegt zwischen dem Ende von Block i und dem nächsten Start. Unplausible Zeiten: je Pause eine Fehlermeldung oder ''
function pauseErrs(k,d){
  const st=tm(d.start),en=tm(d.end),L=pausesOf(d);if(st==null)return L.map(()=>'');
  const adj=m=>m==null?null:m<st?m+1440:m,end=adj(en),Q=L.map(p=>({s:adj(tm(p.s)),e:adj(tm(p.e))}));
  return Q.map((p,i)=>{
    if(p.s==null)return p.e==null?'':'Das Ende davor fehlt.';
    if(end!=null?p.s>end:p.s-st>960&&!(k===today()&&p.s<=nowRel(k)))return p.s>=1440&&st<p.s-1440+720?`Dieses Ende liegt vor deinem Start um ${clk(st)}.`:end!=null?`Dieses Ende liegt nach deinem letzten Ende um ${clk(end)}.`:'Dieses Ende liegt mehr als 16 Stunden nach deinem Start.';
    if(p.e==null){
      if(Q.some((q,j)=>j!==i&&q.s!=null&&q.s>p.s))return'Der nächste Start fehlt, danach sind schon weitere Zeiten erfasst.';
      return end!=null&&end<=nowRel(k)?'Der nächste Start fehlt, das letzte Ende ist aber schon vorbei.':'';
    }
    if(p.e<p.s)return'Der nächste Start liegt vor diesem Ende.';
    if(end!=null&&p.e>end)return`Der nächste Start liegt nach deinem letzten Ende um ${clk(end)}.`;
    return Q.some((q,j)=>j<i&&q.e!=null&&q.e>p.s)?'Dieses Ende liegt vor dem Start davor.':'';
  });
}
function markPauses(E){
  E.forEach((m,i)=>{const p=$('pe'+i);if(!p)return;
    if(p.textContent!==m)p.textContent=m;p.hidden=!m;
    const a=tm(D.pauses[i].s),z=tm(D.pauses[i].e);$('pl'+i).textContent=m||a==null||z==null?'Pause':'Pause '+hm((z-a+1440)%1440);
    for(const x of ['s','e']){const f=$('p'+i+x);f.classList.toggle('bad',!!m);if(m)f.setAttribute('aria-invalid','true');else f.removeAttribute('aria-invalid');f.setAttribute('aria-describedby','pe'+i)}
  });
}
// Ergebnis eines gespeicherten Tages. done = abgeschlossen und zählt zum JAZ
function result(k,d){
  const st=tm(d.start),en=tm(d.end),soll=dur(d.soll)??0;
  if(st==null)return{done:false,why:'Start fehlt'};
  if(en==null)return{done:false,why:k===today()?'läuft':'Ende fehlt'};
  if(pauseErrs(k,d).some(Boolean))return{done:false,why:'Pause prüfen'};
  const adj=m=>m<st?m+1440:m,end=adj(en),P=[];
  for(const p of pausesOf(d)){const s=tm(p.s),e=tm(p.e);if(s==null&&e==null)continue;if(s==null||e==null)return{done:false,why:'Pause unvollständig'};if(adj(e)>adj(s))P.push({s:adj(s),e:adj(e)})}
  const c=calc(st,end,merge(P),rulesOf(d),d.basis);
  return{...c,done:end<=nowRel(k),why:'geplant',soll,diff:c.net-soll};
}
const base=()=>dur(S.saldo)??0;
function balance(until){ // Stand nach allen abgeschlossenen Tagen vor "until"
  let b=base();for(const k of allKeys()){if(k>=until)break;if(S.saldoDate&&k<S.saldoDate)continue;const r=result(k,stored(k));if(r.done)b+=r.diff}
  return b;
}
const counts=k=>!S.saldoDate||k>=S.saldoDate;

/* ---------- Tag ---------- */
const blank=()=>({start:'',pauses:[],end:'',soll:S.soll,basis:S.basis,rules:clone(S.rules)});
function load(){
  const d=stored(V);seen=JSON.stringify(d);
  D=d?{...blank(),...clone(d)}:blank();delete D.t;
  D.pauses=D.noPause?[]:(D.pauses||[]).filter(p=>p.s||p.e); // früher "Keine Pause gestempelt" = heute ein einziger Block
  armed=false;$('delDay').textContent='Tag löschen';
  drawBlocks();fillCfg();compute();
}
function touch(cfg){ // cfg = nur Soll oder Regeln geändert, kein eigener Schritt
  $('addMsg').hidden=true;
  const was=stored(V),empty=!D.extra&&!D.noPause&&!hasTimes(D);
  if(!empty)put('days/'+V,D);else if(was)put('days/'+V,null);
  if(!cfg)record(was);
  seen=JSON.stringify(stored(V));compute();
}

/* ---------- Rückgängig und Wiederherstellen ---------- */
// Jede Änderung am Tag ist ein Schritt, in beide Richtungen. Bleibt auch nach einem Neustart erhalten.
// hist = {k: Tag, u: Schritte zurück, r: Schritte vor, s: Zeiten nach dem letzten Schritt}; ein Schritt ist {d: Tag oder null, t: Timer lief}
let hist=null,uText='';
const sig=d=>d?JSON.stringify([d.start,d.end,d.pauses,!!d.extra,!!d.noPause]):'';
const myHist=()=>hist&&hist.k===V&&hist.s===sig(stored(V))?hist:null; // von anderswo geändert (Sicherung, zweites Fenster): ungültig
const saveHist=()=>{try{localStorage.setItem('jaz-undo',JSON.stringify(hist))}catch(e){}};
const step=d=>({d:d?clone(d):null,t:!!timer&&timer.k===V});
function record(was){
  const now=sig(stored(V));if(sig(was)===now)return;
  if(!hist||hist.k!==V||hist.s!==sig(was))hist={k:V,u:[],r:[],s:''};
  hist.u.push(step(was));if(hist.u.length>50)hist.u.shift();
  hist.r=[];hist.s=now;uText='';saveHist();
}
function moveHist(from,to,text){
  const h=myHist();if(!h||!h[from].length)return;
  const x=h[from].pop(),cur=stored(V);h[to].push(step(cur));
  // Nur die Zeiten zurückholen, Soll und Regeln bleiben wie jetzt eingestellt
  let d=x.d&&clean({std8:true,blk:true,days:{[V]:x.d}}).days[V]||null;
  if(d&&cur&&!!d.extra===!!cur.extra)d={...d,soll:cur.soll,basis:cur.basis,rules:cur.rules};
  put('days/'+V,d);h.s=sig(stored(V));uText=text;noAsk='';saveHist();load();
  if(x.t)startTimer();
}
function drawHist(){
  const h=myHist(),b=!!(h&&h.u.length),f=!!(h&&h.r.length),lock=locked(V,D);
  // Im reinen Lesen nur anbieten, wenn der Tag gerade gelöscht wurde
  $(ro||lock?'uElse':'uHere').append($('uRow'));$('uRow').hidden=!(b||f)||ro&&!!stored(V);
  $('uBack').disabled=!b;$('uFwd').disabled=!f;
  const m=h?uText:'';$('uMsg').hidden=!m;if($('uMsg').textContent!==m)$('uMsg').textContent=m;
}
function readHist(){try{const h=JSON.parse(localStorage.getItem('jaz-undo'));if(h&&isDay(String(h.k))&&Array.isArray(h.u)&&Array.isArray(h.r)&&typeof h.s==='string'&&[...h.u,...h.r].every(x=>x&&typeof x==='object'))hist=h}catch(e){}}
$('uBack').addEventListener('click',()=>moveHist('u','r','Letzte Änderung zurückgenommen. „Wiederherstellen“ holt sie zurück.'));
$('uFwd').addEventListener('click',()=>moveHist('r','u','Änderung wiederhergestellt.'));
function go(k){
  if(!ready||!isDay(k))return;
  V=k;M=k.slice(0,7);ro=cur==='day';if(ro)history.replaceState({p:'day',k},'');
  load();
}
// Tage aus der Monatsübersicht erscheinen als reiner Text, erst "Bearbeiten" zeigt die Eingabefelder
function drawRo(){
  const day=cur==='day';
  $('ro').hidden=!ro;$('edit').hidden=ro;$('edDone').hidden=!day;$('back1').hidden=!day;$('back2').hidden=!day||ro;
  if(!ro)return;
  const row=(n,v,sub,bad)=>`<div${bad?' class="neg"':''}><dt>${n}</dt><dd>${esc(v)}${sub?`<small>${esc(sub)}</small>`:''}</dd></div>`,E=pauseErrs(V,D);
  const t=v=>v||'?',B=D.pauses.map((p,i)=>row('Arbeit',t(i?D.pauses[i-1].e:D.start)+' – '+t(p.s))+row('Pause',p.s&&p.e&&!E[i]?hm((tm(p.e)-tm(p.s)+1440)%1440):'?',E[i],!!E[i])).join(''),l=D.pauses.length;
  $('roList').innerHTML=(D.extra?row('Einsatz','Aussergewöhnlich'):'')+(hasTimes(D)||D.noPause?B+row('Arbeit',t(l?D.pauses[l-1].e:D.start)+' – '+t(D.end)):D.extra?'':'<p class="empty">Nichts erfasst.</p>');
}
// Blöcke Start – Ende. Gespeichert wird wie immer: start, end und dazwischen die Pausen (s = Ende davor, e = nächster Start)
// Jede Zeile: Beschriftung, Knopf für die aktuelle Zeit, Uhrzeit zum Tippen. Üblich ist Start, Pause, Start, Feierabend
let drawing=false; // beim Neuaufbau verschwindet das aktive Feld, das ist keine Eingabe
function drawBlocks(){
  const n=D.pauses.length,
    f=(id,lbl,v,at,btn,txt)=>`<div class="row"><label for="${id}">${lbl}</label><button class="big" ${btn} hidden>${txt}<small>aktuelle Zeit</small></button><input class="time" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="hh:mm" id="${id}" ${at} value="${esc(v)}"></div>`;
  let h=f('start','Start',D.start,'','data-now="start"','Arbeit beginnt');
  D.pauses.forEach((p,i)=>{
    const last=i===n-1;
    h+=f(`p${i}s`,'Ende / Pause',p.s,`data-p="${i}" data-k="s"`,`data-pn="${i}" data-k="s"`,'Pause beginnt')
      +(last?`<div id="tAsk" hidden><strong>${PAUSE}-Minuten-Timer starten?</strong><div class="btns"><button id="tStart">Ja, starten</button><button id="tNo">Nein</button></div></div>`:'')
      +`<div class="gap"><span id="pl${i}" class="num">Pause</span>${last?'<div id="tBox" hidden><div><span id="tLeft" class="num"></span><strong id="tTxt" role="status"></strong></div><button id="tStop">Timer aus</button></div>':''}<button class="x" data-del="${i}" aria-label="Start – Ende ${i+2} entfernen">✕</button></div><p class="perr" id="pe${i}" role="alert" hidden></p>`
      +f(`p${i}e`,'Start',p.e,`data-p="${i}" data-k="e"`,last?'id="pEnd"':`data-pn="${i}" data-k="e"`,'Pause beendet');
  });
  drawing=true;
  $('blocks').innerHTML=h+(n?f('end','Ende',D.end,'','id="fBtn"','Feierabend'):f('end','Ende / Pause',D.end,'','id="pBtn"','Pause beginnt'));
  $('below').innerHTML=n?'<button id="pBtn" hidden>Weitere Pause beginnt</button>':'<button id="fBtn" hidden>Feierabend jetzt</button>';
  drawing=false;
}
function addBlock(){
  if(!D.start||!D.end){$('addMsg').textContent=`Trag zuerst ${D.start?'das Ende':'den Start'} ein, dann geht es mit dem nächsten Start weiter.`;$('addMsg').hidden=false;$(D.start?'end':'start').focus();return}
  delete D.noPause;D.pauses.push({s:D.end,e:''});D.end='';drawBlocks();touch();
}
// Block nach Pause i entfernen: Das Ende davor bleibt stehen
function delBlock(i){
  const p=D.pauses[i],n=D.pauses[i+1];
  if(n){p.e=n.e;D.pauses.splice(i+1,1)}else{D.end=p.s;D.pauses.pop()}
  drawBlocks();touch();
}
function drawRules(){
  $('rules').innerHTML=S.rules.map((r,i)=>`<div class="rr"><span>über</span><input id="r${i}h" aria-label="Schwelle Regel ${i+1}" data-r="${i}" data-k="h" value="${esc(r.h)}"><span>h →</span><input id="r${i}p" aria-label="Pause Regel ${i+1} in Minuten" type="number" inputmode="numeric" data-r="${i}" data-k="p" value="${esc(r.p)}"><span>min</span><button class="x" data-rdel="${i}" aria-label="Regel ${i+1} löschen">✕</button></div>`).join('');
}
function fillCfg(){$('view').value=S.light?'light':'full';$('mode').value=S.mode;$('soll').value=S.soll;$('basis').value=S.basis;drawRules();drawDef()}
// Default = Soll 8:00, Pausenregeln und Schwelle nach Arbeitsgesetz; der Knopf erscheint nur, wenn etwas davon abweicht
function drawDef(){
  const n=r=>JSON.stringify(rulesOf({rules:r})),ok=S.basis==='net'&&dur(S.soll)===480&&S.rules.length===DEF.length&&n(S.rules)===n(DEF);
  $('resetR').hidden=ok;$('defInfo').className=ok?'sub':'sub neg';
  $('defInfo').textContent=ok?'Default aktiv: Soll 8:00, Pause über 5½ h 15 min, über 7 h 30 min, über 9 h 60 min.':'Geändert, weicht vom Default ab.';
}
// Gilt für heute und neue Tage, ein aussergewöhnlicher Einsatz behält 0:00
function setSoll(v){
  S.soll=$('soll').value=v;
  if(V===today()){if(!D.extra)D.soll=v}else{const d=stored(today());if(d&&!d.extra)put('days/'+today(),{...d,soll:v})}
}
function saveCfg(){
  put('config/settings',S);
  if(V===today()){D.basis=S.basis;D.rules=clone(S.rules);if(stored(V))touch(true)}
  else{const d=stored(today());if(d)put('days/'+today(),{...d,basis:S.basis,rules:S.rules})}
  drawDef();
  compute();
}

function compute(){
  const T=today(),isT=V===T;
  $('dateLbl').textContent=fmt(V,{weekday:'short',day:'numeric',month:'long',year:V.slice(0,4)===T.slice(0,4)?undefined:'numeric'});
  $('today').hidden=isT;
  const L=S.light;for(const i of ['jazBtn','jazCell'])$(i).hidden=L;
  for(const i of ['dPrev','dNext'])$(i).hidden=L&&cur!=='day';
  $('monBtn').hidden=L&&!allKeys().length;
  $('endHelp').textContent=L?'Der Start genügt. Das Ende brauchst du nur bei einem Unterbruch oder wenn du fertig bist.':'Das letzte Ende geht auch im Voraus als Plan. Der Tag zählt zum JAZ, sobald diese Zeit vorbei ist.';
  if(!ready||!D)return;
  $('delDay').hidden=!stored(V);
  drawTimer();drawRo();drawHist();drawDay(isT);drawMonth();drawSaldo();
  const b=balance(shift(T,1)),el=$('jazNow');
  el.textContent=sg(b);el.className='num '+cls(b);
  const td=stored(T),r=td&&result(T,td);
  $('jazSub').textContent=S.saldo===''?'Trag deinen aktuellen Stand ein, ab dann rechnet die App.':r&&r.done&&counts(T)?'Stand jetzt, heute eingerechnet':'Stand jetzt, ohne den heutigen Tag';
}
function drawDay(isT){
  const st=tm(D.start),soll=dur(D.soll)??0,R=rulesOf(D),hint=$('hint'),before=balance(V),cnt=counts(V);
  const res=result(V,D),fin=res.done;hint.className='';
  $('bigLbl').textContent=fin?'Feierabend':'Arbeitsende bei Sollzeit';
  $('lNet').textContent='Effektiv';
  $('lJaz').textContent=isT?'JAZ heute':'JAZ dieser Tag';
  const stat=(n,p,j)=>{$('sNet').textContent=n;$('sPause').textContent=p;$('sJaz').textContent=j==null?'–':sg(j);$('sJaz').className='num '+(j==null?'':cls(j))};
  const E=pauseErrs(V,D),bad=E.some(Boolean);markPauses(E);
  $('candSec').hidden=fin||bad||st==null;
  const lock=locked(V,D),we=S.mode==='tag'&&isWE(V),x=$('extra');
  $('weBox').hidden=!we;$('formBody').hidden=lock;x.checked=!lock;x.disabled=hasTimes(D);
  $('weLbl').textContent='Aussergewöhnlicher Einsatz am '+fmt(V,{weekday:'long'});
  $('weSub').textContent=lock?'Bei Tagarbeit ist das Wochenende frei. Aktiviere das nur, wenn du an diesem Tag gearbeitet hast.':hasTimes(D)?'Zum Ausschalten zuerst den Tag löschen.':'Aktiviert. Das Soll ist 0:00, die ganze Zeit zählt als Plus.';
  if(st==null){$('bigEnd').textContent='–:–';stat('–','–',null);hint.textContent=lock?'Wochenende, kein Arbeitstag.':isT?'Trag deine Startzeit ein.':'Für diesen Tag ist nichts erfasst.';return}
  if(bad){$('bigEnd').textContent='–:–';stat('–','–',null);hint.className='neg';hint.textContent='Korrigiere die rot markierten Zeiten. Vorher lässt sich nichts berechnen'+(S.light?'.':', und der Tag zählt nicht zum JAZ.');return}
  if(fin){
    $('bigEnd').textContent=clk(tm(D.end));stat(hm(res.net),hm(res.pz+res.ded),res.diff);
    hint.textContent=(res.ded?`Davon ${res.ded} min automatischer Pausenabzug. `:'')+(S.light?'':cnt?`JAZ nach diesem Tag: ${sg(before+res.diff)}.`:'Liegt vor deinem zuletzt eingetragenen JAZ-Stand und zählt nicht dazu.');return;
  }
  const adj=m=>m==null?null:(m<st?m+1440:m);
  const now=nowRel(V),live=now>=st&&(now-st<=960||isT);
  let running=false;let P=[];
  for(const p of pausesOf(D)){const s=adj(tm(p.s));if(s==null)continue;let e=adj(tm(p.e));if(e==null){if(!live||now<=s)continue;e=now;running=true}if(e>s)P.push({s,e})}
  P=merge(P);
  const K=(a,b)=>calc(a,b,P,R,D.basis);
  const lo=Math.max(st+1,...P.map(p=>p.e)),hi=st+16*60,C={};
  for(let m=lo-1;m<=hi;m++)C[m]=K(st,m);
  const cand=[];
  const first=(t,from)=>{for(let m=from;m<=hi;m++)if(C[m].net>=t)return m;return null};
  const add=(t,label,kind,lim)=>{if(t!=null)cand.push({t,label,kind,lim})};
  add(first(soll,lo),'Soll erreicht','main');
  for(let m=lo;m<=hi;m++){
    if(C[m].ded>C[m-1].ded){
      const bs=C[m-1].net;
      const g=m-1; // Vorschlag mit 5 min Reserve vor der festen Grenze
      add(Math.max(lo,g-5),'','',g);
      let k=null;for(let j=m+1;j<=hi;j++)if(C[j].net>=bs){k=j;break}
      // Wieder sinnvoll, sobald mindestens die Hälfte der zusätzlichen Anwesenheit gutgeschrieben wird
      let ok=null;for(let j=m;j<=hi;j++)if(C[j].net>bs&&(C[j].net-bs)*2>=j-g){ok=j;break}
      if(k!=null)cand.push({t:m,to:k,ok,kind:'bad'})
    }
  }
  cand.sort((a,b)=>a.t-b.t);
  const merged=[];for(const c of cand){const l=merged[merged.length-1];if(l&&l.t===c.t&&!l.to&&!c.to){l.label=[l.label,c.label].filter(Boolean).join(' · ');l.kind=l.kind||c.kind;l.lim=l.lim??c.lim}else merged.push({...c})}
  const row=(t,label,kind,lim)=>{const c=C[t]||K(st,t),dj=c.net-soll;
    const hrs=m=>m%30?hm(m)+' h':Math.floor(m/60)+(m%60?'½':'')+' h';
    const title=[label,lim==null?'':'Grenze '+hrs(D.basis==='gross'?C[lim].g:C[lim].net)].filter(Boolean).join(' · ');
    const head=`<h3 class="ti">${esc(title)}</h3>`+(lim==null?`<div class="tt num">${clk(t)}</div><div class="d"></div>`
      :`<div class="tt num neg">${clk(lim)}<small>ohne Puffer</small></div><div class="tt num">${clk(t)}<small>${lim-t} min Puffer</small></div>`);
    return `<div class="c ${kind}">${head}<div class="j num">${lim!=null?`<span class="neg">${sg(C[lim].net-soll)}</span>`:''}<span>${sg(dj)}</span></div>
    <div class="m num">${lim!=null?`Um ${clk(t)}: `:''}Anwesend ${hm(c.g)} − Pause ${hm(c.pz+c.ded)} = Arbeit ${hm(c.net)}</div></div>`};
  $('diffInfo').textContent=`Plus oder Minus gegenüber deinem Soll von ${hm(soll)} h. Rot ist die feste Grenze ohne Puffer, schwarz deine Zeit mit 5 min Puffer.`;
  const badRow=c=>`<div class="c bad"><div class="tt num">${clk(c.t)}<br>– ${clk(c.to)}</div><div class="d">Sinnlos: Du verlierst Zeit für nichts!</div>
    <div class="m num">Ab ${clk(c.t)} werden ${C[c.t].pz+C[c.t].ded} statt ${C[c.t-1].pz+C[c.t-1].ded} min Pause abgezogen. Bis ${clk(c.to)} bekommst du nicht mehr als um ${clk(c.t-1)} (Arbeit ${hm(C[c.t-1].net)}).</div>${c.ok==null?'':`<div class="m num ok">Wieder sinnvoll ab ${clk(c.ok)}: ${c.ok-c.t+1} min länger da, ${C[c.ok].net-C[c.t-1].net} min gutgeschrieben.</div>`}</div>`;
  $('cands').innerHTML=merged.map(c=>c.to?badRow(c):row(c.t,c.label,c.kind,c.lim)).join('');
  const pe=adj(tm(D.end));
  const se=merged.find(c=>c.kind==='main');
  // Die Werte darunter gehören immer zur grossen Zeit: geplantes Ende, sonst Ende bei Sollzeit. Nur während der Arbeit zeigen sie den Stand bis jetzt
  const plan=pe!=null&&pe>st&&(live||now<st),big=plan?pe:se?se.t:null,at=!plan&&live?now:live||now<st?big:null;
  $('bigEnd').textContent=big==null?'–:–':clk(big);
  if(plan)$('bigLbl').textContent='Geplantes Ende';
  if(!plan&&live){$('lNet').textContent='Effektiv bisher';$('lJaz').textContent='JAZ bis jetzt'}
  const c=at==null?null:K(st,at);
  if(c)stat(hm(c.net),hm(c.pz+c.ded),c.net-soll);else stat('–','–',null);
  hint.textContent=plan&&!running?(c.ded?`Davon ${c.ded} min automatischer Pausenabzug. `:'')+(S.light?'':'Zählt zum JAZ, sobald das Ende vorbei ist.'):now>=st&&!live?`${res.why}: Trag es nach${S.light?'':', damit der Tag zum JAZ zählt'}.`:running?'Pause läuft: Endzeiten gelten, wenn du jetzt zurückkommst.':D.noPause||D.pauses.some(p=>p.s)?'':'Noch keine Pause erfasst: Endzeiten rechnen mit automatischem Abzug.';
}

/* ---------- Monat und Verlauf ---------- */
function drawMonth(){
  const f=M+'-01',T=today(),n=new Date(+M.slice(0,4),+M.slice(5),0).getDate(),lead=(dt(f).getDay()+6)%7;
  $('mLbl').textContent=fmt(f,{month:'long',year:'numeric'});
  let net=0,soll=0,cells='';const rows=[];
  let bal=balance(f);
  for(let i=1;i<=n;i++){
    const k=M+'-'+p2(i),d=stored(k),r=d&&result(k,d);let txt='',c='';
    if(r&&r.done){net+=r.net;soll+=r.soll;if(counts(k))bal+=r.diff;txt=sg(r.diff);c=cls(r.diff)}else if(r){const f=r.why==='Pause prüfen';txt=f?'prüfen':'offen';c=f?'neg':''}
    cells+=`<button data-day="${k}" class="${k===V?'sel':''} ${k===T?'now':''} ${locked(k,d)?'off':''}" aria-label="${esc(fmt(k,{day:'numeric',month:'long'}))}${txt?', '+txt:''}">${i}<b class="${c}">${txt||'&nbsp;'}</b></button>`;
    if(d)rows.push(`<button class="h" data-day="${k}"><span>${esc(fmt(k,{weekday:'short',day:'numeric'}))}</span><span>${esc(d.start||'?')} – ${esc(d.end||'?')}</span><span class="j ${c}">${r.done?sg(r.diff):esc(r.why)}</span>${r.done?`<small>Effektiv ${hm(r.net)} · ${d.noPause?`Keine Pause gestempelt, ${r.ded} min Pflichtabzug`:`Pause ${hm(r.pz)}${r.ded?` + ${r.ded} min Abzug`:''}`}${S.light?'':counts(k)?` · JAZ ${sg(bal)}`:' · vor JAZ-Stand'}</small>`:''}</button>`);
  }
  $('cal').innerHTML=['Mo','Di','Mi','Do','Fr','Sa','So'].map((w,i)=>`<span${i===0&&lead?'':''}>${w}</span>`).join('')+'<i></i>'.repeat(lead)+cells;
  $('mNet').textContent=hm(net);$('mSoll').textContent=hm(soll);$('mDiff').textContent=sg(net-soll);$('mDiff').className='num '+cls(net-soll);
  $('hist').innerHTML=(rows.length?'<div class="colh"><span>Tag</span><span>JAZ + / −</span></div>':'')+rows.reverse().join('')||'<p class="empty">In diesem Monat ist noch nichts erfasst. Tippe im Kalender auf einen Tag und dann auf „Bearbeiten“, um ihn nachzutragen.</p>';
}
const month=n=>{const d=dt(M+'-01');d.setMonth(d.getMonth()+n);M=iso(d).slice(0,7);if(ready)drawMonth()};

/* ---------- JAZ-Stand setzen ---------- */
let fixing=false,undo=null;
function drawSaldo(){const first=S.saldo==='';$('saldoBox').hidden=!first&&!fixing;$('saldoFix').hidden=first||fixing;$('saldoNo').hidden=first;$('saldoDone').hidden=!undo}
function setSaldo(){
  const v=dur($('saldo').value);$('saldoErr').hidden=v!=null;
  if(v==null){$('saldoErr').textContent='Schreib den Stand als Stunden:Minuten, z. B. 12:30 oder -3:15.';$('saldo').focus();return}
  // Eingetragen wird der Stand von jetzt. Läuft noch die Schicht von gestern, zählt sie nachher dazu
  const T=today(),y=shift(T,-1),yd=stored(y),ys=yd&&tm(yd.start),from=ys!=null&&!result(y,yd).done&&nowRel(y)-ys<960?y:T;
  let b=v;for(const k of allKeys())if(k>=from){const r=result(k,stored(k));if(r.done)b-=r.diff} // Rest vor "from", damit spätere Korrekturen von heute mitzählen
  undo={saldo:S.saldo,saldoDate:S.saldoDate};S.saldo=sg(b).replace('−','-');S.saldoDate=from;
  fixing=false;$('saldo').value='';$('saldoMsg').textContent='Neuer Stand: '+sg(v);saveCfg();
}
$('saldoFix').addEventListener('click',()=>{fixing=true;undo=null;$('saldo').value='';drawSaldo();$('saldo').focus()});
$('saldoNo').addEventListener('click',()=>{fixing=false;$('saldoErr').hidden=true;drawSaldo()});
$('saldoOk').addEventListener('click',setSaldo);
$('saldo').addEventListener('keydown',e=>{if(e.key==='Enter')setSaldo()});
$('saldoUndo').addEventListener('click',()=>{if(!undo)return;Object.assign(S,undo);undo=null;saveCfg()});

/* ---------- Seiten: Monat, JAZ-Konto, Einstellungen, Tag aus dem Monat ---------- */
// Jeder Schritt steht im Browserverlauf, damit auch die Zurück-Taste des Handys stimmt.
// y = Rollhöhe beim Verlassen, home = Tag der Hauptseite (leer = heute), k = angeklickter Tag
const PAGES={vMon:'monBtn',vSet:'setBtn',vJaz:'jazBtn'};
try{history.scrollRestoration='manual'}catch(e){}
function showPage(){
  $('vMain').hidden=cur!=null&&cur!=='day';
  for(const v in PAGES){$(v).hidden=v!==cur;$(PAGES[v]).setAttribute('aria-expanded',v===cur)}
  $('monBtn').classList.toggle('on',cur==='day');
}
const leave=()=>history.replaceState({...history.state,y:scrollY,...(cur==null?{home:V===today()?'':V}:{})},'');
function openDay(k){leave();history.pushState({p:'day',k},'');cur='day';showPage();go(k);scrollTo(0,0)}
for(const v in PAGES)$(PAGES[v]).addEventListener('click',()=>{
  if(cur===v||(v==='vMon'&&cur==='day')){history.back();return}
  if(cur==null||cur==='day'){leave();history.pushState({p:v},'')}
  else history.replaceState({p:v},''); // von Seite zu Seite: ein Zurück genügt trotzdem
  cur=v;if(v==='vMon'){M=V.slice(0,7);drawMonth()}
  showPage();scrollTo(0,0);
});
for(const b of ['monBack','jazBack','setBack'])$(b).addEventListener('click',()=>history.back());
addEventListener('popstate',e=>{
  const s=e.state||{};cur=s.p==='day'||Object.hasOwn(PAGES,s.p||'')?s.p:null;
  if(S.light&&cur==='vJaz'){cur=null;history.replaceState(null,'')} // Light hat kein JAZ-Konto
  showPage();
  if(cur==='day')go(s.k);
  else if(cur==null){const h=S.light?workDay():s.home||today();if(V!==h||ro)go(h);else compute()}
  scrollTo(0,s.y||0);
});
if(history.state)history.replaceState(null,''); // nach Neuladen startet die Hauptseite

/* ---------- Pausentimer ---------- */
// Webseiten dürfen bei gesperrtem Bildschirm nicht selbst wecken, laufender Ton geht aber weiter.
// Darum spielt eine Tonspur: still bis zur 28. Minute, dann der Wecker
const PAUSE=30,PMIN=28,RING=30,RATE=8000;
let timer=null,snd=null,sndUrl='',sndOff=true; // timer = {k: Tag, from: Pausenbeginn hh:mm, at: Weckzeit in ms}
function track(sec){
  const n=Math.round((sec+RING)*RATE),b=new Uint8Array(44+n).fill(128),v=new DataView(b.buffer),w=(o,s)=>{for(let i=0;i<s.length;i++)b[o+i]=s.charCodeAt(i)};
  w(0,'RIFF');v.setUint32(4,36+n,true);w(8,'WAVEfmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,RATE,true);v.setUint32(28,RATE,true);v.setUint16(32,1,true);v.setUint16(34,8,true);w(36,'data');v.setUint32(40,n,true);
  const a=44+Math.round(sec*RATE);
  for(let i=0;i<RING*RATE;i++){const t=i/RATE%1.2,j=Math.floor(t/.2),x=t%.2;if(j<4&&x<.14)b[a+i]=128+Math.round(110*Math.min(1,x/.008,(.14-x)/.008)*Math.sin(2*Math.PI*(j%2?1175:880)*x))}
  return new Blob([b],{type:'audio/wav'});
}
// Ton starten, nur direkt nach einem Fingertipp erlaubt
function play(){
  if(!timer)return;const left=Math.max(0,(timer.at-Date.now())/1000);
  if(!snd){snd=new Audio();snd.addEventListener('playing',()=>{sndOff=false;drawTimer()});snd.addEventListener('ended',()=>drawTimer())}
  if(sndUrl)URL.revokeObjectURL(sndUrl);
  snd.src=sndUrl=URL.createObjectURL(track(left));
  const p=snd.play();if(p)p.catch(()=>{sndOff=true;drawTimer()});
  try{
    navigator.mediaSession.metadata=new MediaMetadata({title:'Pausentimer: Erinnerung um '+clk(tm(timer.from)+PMIN),artist:'JAZ App',artwork:[{src:'icon-192.png',sizes:'192x192',type:'image/png'}]});
    for(const a of ['pause','stop'])navigator.mediaSession.setActionHandler(a,()=>{if(timer&&Date.now()>=timer.at)stopTimer()});
  }catch(e){}
}
function saveTimer(){try{if(timer)localStorage.setItem('jaz-timer',JSON.stringify(timer));else localStorage.removeItem('jaz-timer')}catch(e){}}
function stopTimer(){timer=null;sndOff=true;saveTimer();if(snd){snd.pause();snd.removeAttribute('src')}if(sndUrl)URL.revokeObjectURL(sndUrl);sndUrl='';try{navigator.mediaSession.metadata=null}catch(e){}drawTimer()}
// Offene Pause: letztes Ende, nach dem noch kein neuer Start steht. Gibt deren Beginn zurück
const openPause=d=>{const p=d&&d.start?pausesOf(d).at(-1):null;return p&&p.s&&!p.e?p.s:''};
// Minuten seit der Uhrzeit t am Arbeitstag k (nach Mitternacht zählt weiter)
function since(k,d,t){const f=tm(t),st=tm(d&&d.start);return f==null||st==null?null:nowRel(k)-(f<st?f+1440:f)}
function setTimer(from,age){
  const at=new Date();at.setSeconds(0,0);timer={k:V,from,at:at.getTime()+(PMIN-age)*6e4};
  saveTimer();play();
}
function startTimer(){const from=openPause(D),age=from?since(V,D,from):null;if(age!=null&&age>=0&&age<PMIN)setTimer(from,age);drawTimer()}
const running=()=>{const a=D?since(V,D,D.start):null;return a!=null&&a>=0&&(a<960||V===today())}; // läuft der angezeigte Arbeitstag gerade?
let noAsk=''; // Pause, für die der Timer abgelehnt oder ausgeschaltet wurde
function pauseBtn(){
  if(!running())return;
  if(openPause(D)){D.pauses.at(-1).e=clk(nowM());}
  else{
    // Ein eben eingetragenes Ende ist der Pausenbeginn. Ein geplantes Feierabend-Ende bleibt stehen, ausser es läge mitten in der Pause
    const a=since(V,D,D.end),done=a!=null&&a>=0;if(done&&a>=PMIN)return;
    delete D.noPause;D.pauses.push({s:done?D.end:clk(nowM()),e:''});if(done||a>-60)D.end='';
    noAsk='';
  }
  drawBlocks();touch();
}
function drawTimer(){
  if(timer){
    const d=stored(timer.k),f=openPause(d);
    if(f!==timer.from){ // neuer Start: Pause vorbei. Nur der Beginn geändert: Timer mitnehmen
      const a=f?since(timer.k,d,f):null;
      if(a==null||a<0||a>=PMIN||timer.k!==V){stopTimer();return}
      setTimer(f,a);
    }
  }
  if(D){
    const on=running(),f=openPause(D),a=since(V,D,f||D.end),fresh=a!=null&&a>=0&&a<PMIN;
    // Heute steht der Knopf immer da; geht er gerade nicht, steht darunter warum
    const why=!D.start?'Trag zuerst oben den Start ein, dann kannst du die Pause mit einem Druck starten.':!on?`Der Start ${D.start} passt nicht zur aktuellen Zeit, darum geht der Pausenknopf nicht.`
      :a!=null&&a>=PMIN?`Das Ende ${D.end} ist eingetragen. Für eine weitere Pause tippe auf „+ Weiterer Start – Ende“ und trag den neuen Start ein.`:'';
    const day=on||V===today(),row=!!D.pauses.length,key=V+f,ask=on&&!!f&&!timer&&fresh;
    for(const b of $('blocks').querySelectorAll('.big')){ // nur am laufenden Tag, an anderen Tagen gibt es keine "aktuelle Zeit"
      b.hidden=!day;b.parentNode.classList.toggle('act',day);const full=!!okT(b.parentNode.querySelector('input').value);
      b.classList.toggle('set',full);b.disabled=full||!on&&b.dataset.now!=='start';b.querySelector('small').textContent=full?'eingetragen ✓':'aktuelle Zeit';
    }
    const pb=$('pBtn'),fb=$('fBtn');
    pb.disabled=!!why;if(row){pb.hidden=!day||!!f||a!=null&&a>=PMIN;pb.textContent='Weitere Pause beginnt'+(fresh&&!f?' (ab '+D.end+')':'')}else pb.querySelector('small').textContent=fresh?'ab '+D.end:'aktuelle Zeit';
    if(row){
      // Geplantes Ende in der Zukunft: Feierabend darf es mit der aktuellen Zeit ersetzen
      if(!f&&on&&a!=null&&a<0){fb.disabled=false;fb.querySelector('small').textContent='aktuelle Zeit'}
      if(f)fb.disabled=true;$('tAsk').hidden=!ask||noAsk===key}
    else{fb.hidden=!day||!!D.end&&!(on&&a!=null&&a<0);fb.disabled=!on}
    $('tLate').hidden=!ask||noAsk!==key;$('eDel').hidden=!D.end;
    $('tHelp').hidden=day&&!!f;
    $('tHelp').textContent=!day?'Die Pausenknöpfe erscheinen am Tag selbst.':why||(row?'Die Knöpfe tragen die aktuelle Zeit ein. Oder tippe die Uhrzeit rechts ein.':`„Pause beginnt“ trägt ${fresh?D.end:'die aktuelle Zeit'} ein und fragt dich, ob du den ${PAUSE}-Minuten-Timer willst. Oder tippe die Uhrzeit rechts ein.`);
    $('pCtl').hidden=!on||!row;
  }
  const tb=$('tBox');if(!tb)return; // steht in der Zeile der letzten Pause
  const show=!!timer&&timer.k===V;tb.hidden=!show;tb.parentNode.classList.toggle('run',show);tb.nextElementSibling.hidden=show;if(!show){tb.parentNode.classList.remove('ring');return}
  const now=Date.now(),ring=now>=timer.at,left=Math.ceil((timer.at-now)/1000)+(PAUSE-PMIN)*60;
  tb.parentNode.classList.toggle('ring',ring);
  const s=left<=0?`${PAUSE} Minuten sind um. Stempeln!`:ring?`${PMIN} Minuten sind um. Denk ans Stempeln!`:sndOff?'Tippe einmal, dann ist der Ton wieder aktiv.':`Ton um ${clk(tm(timer.from)+PMIN)}`;
  if($('tTxt').textContent!==s)$('tTxt').textContent=s;
  $('tLeft').textContent=left<=0?'':Math.floor(left/60)+':'+p2(left%60);
}
function runTimer(){
  if(!timer)return;const now=Date.now();
  if(now-timer.at>36e5){stopTimer();return} // längst vorbei
  if(snd&&snd.src&&!sndOff&&!snd.ended&&isFinite(snd.duration)){ // Tonspur und Uhr zusammenhalten, falls das Handy sie angehalten hat
    const r=snd.duration-RING,soll=r-(timer.at-now)/1000;
    if(soll>=0&&now>=timer.at){if(snd.currentTime<r-.5)snd.currentTime=r}else if(Math.abs(snd.currentTime-soll)>2)snd.currentTime=Math.max(0,soll);
    if(snd.paused)snd.play().catch(()=>{sndOff=true});
  }
  if(now>=timer.at&&!timer.rang){timer.rang=true;saveTimer();try{navigator.vibrate&&navigator.vibrate([400,200,400,200,800])}catch(e){}}
  drawTimer();
}
setInterval(runTimer,1000);
function endBtn(){if(!running())return;D.end=clk(nowM());drawBlocks();touch()}
function endPause(){if(openPause(D))pauseBtn();else{D.pauses.at(-1).e=clk(nowM());drawBlocks();touch()}}
$('pEdit').addEventListener('click',()=>{const f=$('p'+(D.pauses.length-1)+(openPause(D)?'s':'e'));if(f)f.focus()});
document.addEventListener('click',e=>{if(timer&&sndOff&&!e.target.closest('#tStart,#tLate,#tStop,#pBtn,#pEnd,#uBack,#uFwd')&&Date.now()<timer.at+RING*1000)play()});
function readTimer(){try{const t=JSON.parse(localStorage.getItem('jaz-timer'));if(t&&isDay(String(t.k))&&okT(t.from)&&Number.isFinite(t.at)&&Date.now()-t.at<36e5)timer={k:t.k,from:t.from,at:t.at,rang:!!t.rang}}catch(e){}}

/* ---------- Eingaben ---------- */
let armed=false;
// Zeiten werden getippt: 630 oder 0630 ergibt 06:30, der Doppelpunkt kommt von selbst
const getTime=t=>t.id==='start'?D.start:t.id==='end'?D.end:D.pauses[+t.dataset.p][t.dataset.k];
function setTime(t,v){if(getTime(t)===v)return;if(t.id==='start')D.start=v;else if(t.id==='end')D.end=v;else D.pauses[+t.dataset.p][t.dataset.k]=v;touch()}
function typeTime(t,del){ // fertige Zeit, '' für leer, null solange etwas fehlt
  if(!del){
    const m=/^\s*(\d{1,2})\s*[:.,h]\s*(\d{0,2})/.exec(t.value);let h,n;
    if(m){h=m[1].padStart(2,'0');n=m[2]}
    else{let d=t.value.replace(/\D/g,'');if(d&&(d[0]>'2'||+d.slice(0,2)>23))d='0'+d;h=d.slice(0,2);n=d.slice(2,4)}
    const v=h.length<2?h:h+':'+n;if(t.value!==v)t.value=v;
  }
  return t.value===''?'':okT(t.value)||null;
}
function endTime(t){ // beim Verlassen: 6 wird 06:00, Unmögliches wird zurückgenommen
  if(!D||drawing||!t.isConnected||t.value===getTime(t))return;
  let v=typeTime(t,false);
  if(v==null){const[h,n='']=t.value.split(':');v=okT(h.padStart(2,'0')+':'+n.padEnd(2,'0'))}
  if(v||t.value===''){t.value=v;setTime(t,v);return}
  t.value=getTime(t);$('addMsg').textContent='Diese Zeit gibt es nicht. Tippe vier Ziffern, zum Beispiel 0630 für 06:30.';$('addMsg').hidden=false;
}
document.addEventListener('focusin',e=>{const t=e.target;if(t.classList.contains('time'))setTimeout(()=>{if(document.activeElement===t)t.select()},0)});
document.addEventListener('focusout',e=>{if(e.target.classList.contains('time'))endTime(e.target)});
// Auf dem Handy behält das Zeitfeld den Cursor, wenn man einen Knopf antippt: zuerst abschliessen, dann wirkt der Knopf
document.addEventListener('click',e=>{const a=document.activeElement;if(a&&a.classList.contains('time')&&e.target.closest('button'))a.blur()},true);
document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.classList.contains('time'))e.target.blur()});
document.addEventListener('input',e=>{
  if(!ready)return;const t=e.target,ds=t.dataset;
  if(!t.classList.contains('time'))return;
  const v=typeTime(t,/^delete/.test(e.inputType||''));if(v!=null)setTime(t,v);
});
document.addEventListener('change',e=>{
  if(!ready)return;const t=e.target,ds=t.dataset;
  if(t.classList.contains('time'))endTime(t);
  else if(t.id==='soll'){const v=dayDur(t.value);if(v==null){t.value=S.soll;return}setSoll(hm(v));saveCfg()}
  else if(t.id==='view'){S.light=t.value==='light';saveCfg()}
  else if(t.id==='mode'){S.mode=t.value==='schicht'?'schicht':'tag';saveCfg()}
  else if(t.id==='extra'){D.extra=t.checked;if(!D.extra)delete D.extra;D.soll=D.extra?'0:00':S.soll;touch()}
  else if(t.id==='basis'){S.basis=t.value;saveCfg()}
  else if(ds.r!=null){ // Unbrauchbares zurücknehmen, sonst wäre die Regel still unwirksam
    const r=S.rules[+ds.r],v=ds.k==='h'?dayDur(t.value):t.value===''?null:Math.round(+t.value);
    if(v!=null&&v>=0&&(ds.k==='h'||v<=600))r[ds.k]=ds.k==='h'?hm(v):v;
    t.value=r[ds.k];saveCfg();
  }
});
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||!ready)return;const ds=b.dataset,n=clk(nowM());
  if(b.id!=='delDay'&&armed){armed=false;$('delDay').textContent='Tag löschen'}
  if(ds.day)openDay(ds.day)
  else if(b.classList.contains('toMonth'))history.back();
  else if(b.id==='dPrev')go(shift(V,-1));
  else if(b.id==='dNext')go(shift(V,1));
  else if(b.id==='today'){cur=null;history.replaceState(null,'');showPage();go(today())}
  else if(b.id==='edBtn'){ro=false;compute()}
  else if(b.id==='edDone'){ro=true;load()}
  else if(b.id==='mPrev')month(-1);
  else if(b.id==='mNext')month(1);
  else if(ds.now){D[ds.now]=n;$(ds.now).value=n;touch()}
  else if(ds.pn!=null){D.pauses[+ds.pn][ds.k]=n;drawBlocks();touch()}
  else if(ds.del!=null)delBlock(+ds.del)
  else if(b.id==='addP')addBlock()
  else if(b.id==='pBtn')pauseBtn();
  else if(b.id==='pEnd')endPause();
  else if(b.id==='tStop'){if(timer)noAsk=timer.k+timer.from;stopTimer()}
  else if(b.id==='tNo'){noAsk=V+openPause(D);drawTimer()}
  else if(b.id==='tStart'||b.id==='tLate')startTimer();
  else if(b.id==='fBtn')endBtn();
  else if(b.id==='eDel'){D.end='';$('end').value='';touch()}
  else if(b.id==='delDay'){if(!armed){armed=true;b.textContent='Wirklich löschen?'}else{const was=stored(V);put('days/'+V,null);record(was);uText='Tag gelöscht. „Rückgängig“ holt ihn zurück.';ro=cur==='day';load()}}
  else if(ds.rdel!=null){S.rules.splice(+ds.rdel,1);drawRules();saveCfg()}
  else if(b.id==='addR'){S.rules.push({h:'',p:''});drawRules();drawDef()}
  else if(b.id==='resetR'){S.rules=clone(DEF);S.basis='net';$('basis').value='net';setSoll('8:00');drawRules();saveCfg()}
});
let lastT=today();
function tick(){
  const T=today();
  if(T!==lastT){ // neuer Tag: nur weiterblättern, wenn die Schicht nicht noch läuft
    const was=lastT;lastT=T;const st=D&&tm(D.start);
    if(V===was&&cur!=='day'&&cur!=='vMon'&&!typing()&&!(st!=null&&!D.end&&nowRel(V)-st<960)){go(T);return}
  }
  if(ready&&!typing())compute();
}
setInterval(tick,30000);

/* ---------- Sicherung und Installation: Knöpfe ---------- */
$('bkSave').addEventListener('click',backup);
$('bkLoad').addEventListener('click',()=>$('bkFile').click());
$('bkFile').addEventListener('change',e=>{const f=e.target.files[0];e.target.value='';if(f)pick(f)});
$('bkYes').addEventListener('click',restore);
$('bkNo').addEventListener('click',()=>{incoming=null;$('bkAsk').hidden=true;$('bkMsg').hidden=true});
$('netBtn').addEventListener('click',()=>reload());

const installed=matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const ios=/iPhone|iPad|iPod/.test(navigator.userAgent)||(/Mac/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
let ask=null;
const manual=ios
    ?'Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Mach das, bevor du Zeiten einträgst: Die App auf dem Home-Bildschirm hat ihren eigenen Speicher. Ohne Installation kann Safari Einträge löschen, wenn du die Seite länger nicht öffnest.'
    :'Öffne das Browser-Menü und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“. Danach läuft sie ohne Browserleiste und ohne Internet.';
if(!installed){
  $('inst').hidden=false;
  $('instTxt').textContent=manual;
}
addEventListener('beforeinstallprompt',e=>{e.preventDefault();ask=e;$('instBtn').hidden=false;$('instTxt').textContent='Danach öffnet sie sich mit eigenem Symbol, ohne Browserleiste und auch ohne Internet.'});
// In den Einstellungen steht der Knopf immer: Kann der Browser nicht selbst installieren, zeigt er die Anleitung
const isInst=()=>{$('inst').hidden=true;$('instSet').hidden=true;$('instSetTxt').hidden=false;$('instSetTxt').textContent='Die App ist auf diesem Gerät installiert.'};
async function install(){
  const a=ask;if(!a){$('instSetTxt').textContent=$('instTxt').textContent;$('instSetTxt').hidden=false;return}
  ask=null;$('instBtn').hidden=true;$('instTxt').textContent=manual;a.prompt();await a.userChoice;
}
$('instBtn').addEventListener('click',install);$('instSet').addEventListener('click',install);
addEventListener('appinstalled',isInst);if(installed)isInst();

/* ---------- Startseite im Browser: nur installieren ---------- */
// Die Erfassung läuft in der installierten App. Der Ausweg "Im Browser öffnen" bleibt für Geräte, die nicht installieren können.
// Auf dem Testserver öffnet sich direkt die App, mit ?land die Startseite
const local=/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
let inBrowser=false;try{inBrowser=localStorage.getItem('jaz-browser')==='1'}catch(e){}
const landing=local?/[?&]land\b/.test(location.search):!installed&&!inBrowser&&matchMedia('(display-mode: browser)').matches;
function land(){
  document.body.classList.add('land');$('land').hidden=false;read();
  const n=Object.keys(DB.days).length,say=s=>{$('lTxt').textContent=s;$('lTxt').hidden=!s};
  const how=ios?'Tippe in Safari auf Teilen und dann auf „Zum Home-Bildschirm“. Öffne danach JAZ auf deinem Home-Bildschirm.'
    :'Öffne das Menü deines Browsers und wähle „App installieren“ oder „Zum Startbildschirm hinzufügen“. Hast du den Link in einem Chat geöffnet, öffne ihn zuerst in Chrome.';
  $('lOld').hidden=!n;
  $('lOldTxt').textContent=`In diesem Browser ${n===1?'ist':'sind'} schon ${nDays(n)} erfasst. `+(ios?'Das iPhone übernimmt sie nicht von selbst: Erstelle zuerst eine Sicherung und lies sie nachher in der App unter Einstellungen ein.':'Installierst du mit diesem Browser, sind sie in der App auch da. Erstelle zur Sicherheit trotzdem eine Sicherung.');
  $('lBtn').addEventListener('click',async()=>{const a=ask;if(!a){say(how);return}ask=null;a.prompt();const c=await a.userChoice;if(c&&c.outcome!=='accepted')say(how)});
  $('lSave').addEventListener('click',async()=>{await backup();if(!$('bkMsg').hidden)say($('bkMsg').textContent)});
  $('lOpen').addEventListener('click',()=>{try{localStorage.setItem('jaz-browser','1')}catch(e){}document.body.classList.remove('land');$('land').remove();boot()});
  addEventListener('appinstalled',()=>{say('Installiert. Öffne jetzt JAZ auf deinem Startbildschirm, diese Seite kannst du schliessen.');$('lBtn').hidden=true;$('lOpen').hidden=true});
}

if('serviceWorker'in navigator&&/^https?:$/.test(location.protocol)){
  let reg=null;
  const had=!!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js',{updateViaCache:'none'}).then(r=>{reg=r}).catch(()=>{});
  // Installierte Apps bleiben oft tagelang offen: bei jeder Rückkehr nach einer neuen Version schauen
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&reg)reg.update().catch(()=>{})});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(!had||broken)return;
    // Direkt nach dem Öffnen von selbst neu laden, sonst nur fragen, damit niemand beim Tippen unterbrochen wird
    if(performance.now()<15000&&!typing()&&cur==null&&!timer&&$('saldo').value==='')reload();else note('Eine neue Version ist da.',true);
  });
}
/* ---------- Startbild ---------- */
// Kurz beim Öffnen, Antippen überspringt es. Lädt sich die App für eine neue Version selbst neu, kommt es nicht nochmals
{
  const s=$('splash'),weg=()=>{s.classList.add('out');setTimeout(()=>s.remove(),400)};
  let again=false;try{again=!!sessionStorage.getItem('jaz-neu');sessionStorage.removeItem('jaz-neu')}catch(e){}
  if(again||landing)s.remove();else{s.addEventListener('click',weg);setTimeout(weg,1400)}
}
function reload(){try{sessionStorage.setItem('jaz-neu','1')}catch(e){}location.reload()}
$('verTop').textContent=$('ver').textContent='Version '+VER;
if(landing)land();else boot();
}
