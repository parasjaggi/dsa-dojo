/* Weak-spot drill: remembers the questions you miss in every track's levels, reads your DSA "Again" marks, Arena quiz answers,
   low-star levels and low-scoring design problems, and builds a daily ~20-minute set from them. Loaded after the main script.
   Stored in game.weak (so Backup and Sync carry it): q[key] = {tk, lid, t, miss, streak, last}, days[date] = {n, right, fixed}. */
const WK_DRILL_QS=12,WK_FIX_STREAK=2,WK_HALF_LIFE=14;
TRACKS.wk={name:'Weak-spot drill',short:'Drill',lessons:[],worlds:['Today'],box:'wkNoBox',view:'weak',dash:false};
const WK_TRACK_NAME={sd:'System Design',dp:'Patterns & LLD',jv:'Java',rs:'Resume',us:'USACO'};
function wkState(){if(!game.weak||typeof game.weak!=='object')game.weak={};const w=game.weak;if(!w.q||typeof w.q!=='object')w.q={};if(!w.days||typeof w.days!=='object')w.days={};return w;}
function wkHash(s){let h=0;for(const ch of String(s))h=(h*31+ch.charCodeAt(0))|0;return(h>>>0).toString(36);}
const wkText=raw=>raw[0]==='>'||raw[0]==='!'||raw[0]==='#'?raw[1]:raw[0]==='{}'?raw[2]:raw[0];
const wkLesson=(tk,lid)=>TRACKS[tk]&&TRACKS[tk].lessons.find(l=>l.id===lid);
function wkRaw(tk,lid,text){const l=wkLesson(tk,lid);return l&&l.q.find(r=>wkText(r)===text)||null;}
const wkToday=()=>dateStamp(new Date());
const wkAge=d=>isStamp(d)?Math.max(0,(Date.parse(wkToday())-Date.parse(d.slice(0,10)))/864e5):999;
function wkRecord(tk,lid,text,ok){
 if(!tk||tk==='wk'||!lid||!text||!wkLesson(tk,lid))return;
 const w=wkState(),k=tk+'|'+lid+'|'+wkHash(text);let r=w.q[k];
 if(!ok){r=r||{tk,lid,t:text,miss:0,streak:0};r.miss=(r.miss||0)+1;r.streak=0;r.last=wkToday();w.q[k]=r;}
 else if(r){r.streak=(r.streak||0)+1;r.ok=wkToday();}
}
const wkQScore=r=>(r.miss||1)*Math.pow(0.5,wkAge(r.last)/WK_HALF_LIFE)*Math.max(0.2,1-(r.streak||0)*0.45);
function wkOpenQs(){return Object.entries(wkState().q).filter(([,r])=>(r.streak||0)<WK_FIX_STREAK&&wkRaw(r.tk,r.lid,r.t)).map(([k,r])=>Object.assign({k},r,{score:wkQScore(r)})).sort((a,b)=>b.score-a.score);}

// Every weak topic, from every signal, with a score and a way to practise it.
function wkTopics(){
 const T={},add=(key,o,s)=>{const t=T[key]||(T[key]=Object.assign({key,score:0,why:[]},o));t.score+=s.v;if(s.why&&!t.why.includes(s.why))t.why.push(s.why);};
 wkOpenQs().forEach(r=>{const l=wkLesson(r.tk,r.lid);add('l:'+r.tk+':'+r.lid,{kind:'level',tk:r.tk,id:r.lid,t:l.t,i:l.i},{v:r.score,why:'missed questions'});});
 Object.keys(TRACKS).filter(tk=>tk!=='wk'&&tk!=='us').forEach(tk=>{const rec=learnRec(tk);TRACKS[tk].lessons.forEach(l=>{const r=rec[l.id];if(r&&r.first&&Number(r.stars)<3)add('l:'+tk+':'+l.id,{kind:'level',tk,id:l.id,t:l.t,i:l.i},{v:(3-Number(r.stars))*0.6*Math.pow(0.5,wkAge(r.last)/(WK_HALF_LIFE*2)),why:`cleared with ${r.stars} star${r.stars==1?'':'s'}`});});});
 const bank=typeof data!=='undefined'&&Array.isArray(data)?data:[];
 (game.log||[]).filter(e=>e.t==='rev'&&e.r==='again').forEach(e=>{const q=bank.find(x=>String(x.id)===String(e.id));if(q)add('p:'+q.module+'|'+q.pattern,{kind:'dsa',mod:q.module,pat:q.pattern,t:q.pattern,i:'⚔'},{v:Math.pow(0.5,wkAge(e.d)/WK_HALF_LIFE),why:'marked Again in Revision'});});
 Object.entries((game.quiz&&game.quiz.byPattern)||{}).forEach(([pat,v])=>{const [c,a]=Array.isArray(v)?v:[0,0];if(a>=3&&c/a<0.7){const q=bank.find(x=>x.pattern===pat);add('p:'+(q?q.module:'')+'|'+pat,{kind:'dsa',mod:q?q.module:'',pat,t:pat,i:'⚔'},{v:(0.7-c/a)*4*Math.min(1,a/10),why:`${Math.round(c/a*100)}% right in the Arena quiz`});}});
 if(typeof PROB==='object'&&typeof probGet==='function')['sd','dp'].forEach(tk=>PROB[tk].forEach(P=>{const S=probGet(P.id);if(S.best>0&&S.best<70)add('x:'+tk+':'+P.id,{kind:'prob',tk,id:P.id,t:P.t,i:tk==='sd'?'🏗':'🧩'},{v:(70-S.best)/25,why:`scored ${S.best}% on key points`});}));
 return Object.values(T).filter(t=>t.score>0.05).sort((a,b)=>b.score-a.score);
}
const wkTag=t=>t.kind==='level'?(WK_TRACK_NAME[t.tk]||t.tk):t.kind==='dsa'?'DSA pattern':t.tk==='sd'?'Design problem':'LLD problem';

// A coding problem from the weakest DSA pattern: something marked Again first, then something not solved yet.
function wkCodingPick(topics){
 const bank=typeof data!=='undefined'&&Array.isArray(data)?data:[],last=new Set([173,174].map(String));
 const okQ=q=>q&&!last.has(String(q.id));
 for(const t of topics.filter(x=>x.kind==='dsa')){
  const inPat=bank.filter(q=>q.pattern===t.pat&&okQ(q));
  const again=(game.log||[]).filter(e=>e.t==='rev'&&e.r==='again').map(e=>inPat.find(q=>String(q.id)===String(e.id))).filter(Boolean).reverse();
  const pick=again[0]||inPat.find(q=>q.status!=='Done')||inPat[0];if(pick)return{q:pick,why:t.t};
 }
 const due=bank.filter(q=>okQ(q)&&q.save==='Yes'&&isStamp(q.revisionDue)&&q.revisionDue.slice(0,10)<=wkToday());
 return due.length?{q:due[0],why:'due in Revision'}:null;
}
function wkBuildQueue(){
 const out=[],seen=new Set(),push=(tk,lid,raw)=>{if(!raw)return;const key=tk+'|'+lid+'|'+wkText(raw);if(seen.has(key)||out.length>=WK_DRILL_QS)return;seen.add(key);const q=learnQ(raw),l=wkLesson(tk,lid);q.wk={tk,lid};q.why=(q.why||'')+` (From ${WK_TRACK_NAME[tk]||tk} · ${l.t})`;out.push(q);};
 wkOpenQs().forEach(r=>push(r.tk,r.lid,wkRaw(r.tk,r.lid,r.t)));
 const lv=wkTopics().filter(t=>t.kind==='level');
 for(let round=0;out.length<WK_DRILL_QS&&round<3;round++)lv.forEach(t=>{const l=wkLesson(t.tk,t.id);if(l)push(t.tk,t.id,shuffle(l.q.slice())[0]);});
 if(out.length<WK_DRILL_QS){const pool=[];Object.keys(TRACKS).filter(tk=>tk!=='wk'&&tk!=='us').forEach(tk=>{const due=learnDue(tk);(due.length?due:TRACKS[tk].lessons.filter(l=>learnDone(tk,l.id))).forEach(l=>pool.push([tk,l]));});shuffle(pool).forEach(([tk,l])=>push(tk,l.id,shuffle(l.q.slice())[0]));}
 if(out.length<WK_DRILL_QS&&TRACKS.jv)shuffle(TRACKS.jv.lessons.filter(l=>l.w===0||l.w===1)).forEach(l=>push('jv',l.id,shuffle(l.q.slice())[0]));
 return shuffle(out);
}
function wkStart(){
 const queue=wkBuildQueue();if(!queue.length){toast('Nothing to drill yet');return;}
 const w=wkState(),before=new Set(wkOpenQs().map(r=>r.k));
 lp={tk:'wk',lesson:{id:'drill',t:'Weak-spot drill',i:'🎯',w:0,c:[],q:[]},mode:'drill',phase:'q',ci:0,queue,qi:0,hearts:LEARN_HEARTS,mistakes:0,correct:0,combo:0,best:0,answered:false,pick:null,order:[],retried:new Set(),wkBefore:before,wkCoding:wkCodingPick(wkTopics())};
 document.getElementById('learnPlay').classList.add('show');document.body.classList.add('learn-open');renderLearn();
}
function wkStreak(){const d=wkState().days;let n=0,k=wkToday();if(!d[k])k=dAdd(k,-1);while(d[k]){n++;k=dAdd(k,-1);}return n;}
function wkFinish(){
 const w=wkState(),today=wkToday(),now=new Set(wkOpenQs().map(r=>r.k)),fixed=[...lp.wkBefore].filter(k=>!now.has(k)).length;
 const day=w.days[today]||{n:0,right:0,fixed:0};day.n+=lp.correct+lp.mistakes;day.right+=lp.correct;day.fixed+=fixed;w.days[today]=day;
 const xp=3*lp.correct+15+5*fixed;gameLog({t:'drill',xp,right:lp.correct,fixed});gameSave();
 lp.phase='wkdone';lp.wkResult={xp,fixed,streak:wkStreak()};renderLearn();
 celebrate({xp,title:fixed?`${fixed} weak spot${fixed===1?'':'s'} fixed!`:'Drill done!',sub:`${lp.correct} right first try · ${wkStreak()} day streak`,sound:'quest'});
}
function wkCodingDone(){const c=lp&&lp.wkCoding;if(c){gameLog({t:'drill-code',xp:10,id:c.q.id});gameSave();}learnClose();nav('weak');}
(function(){
 const _judge=learnJudge;
 learnJudge=function(ok,pick){
  const q=lp&&lp.queue[lp.qi];
  if(lp&&lp.mode==='drill'){const h=lp.hearts;_judge(ok,pick);lp.hearts=h;if(q&&q.wk&&!q.retry)wkRecord(q.wk.tk,q.wk.lid,q.q,ok);gameSave();renderLearn();return;}
  _judge(ok,pick);
  if(lp&&q&&!q.retry&&lp.mode!=='challenge'){let lid=lp.lesson&&lp.lesson.id;if(lp.mode==='rush'&&q.src){const l=TRACKS[lp.tk].lessons.find(x=>x.t===q.src);lid=l&&l.id;}wkRecord(lp.tk,lid,q.q,ok);gameSave();}
 };
 const _finish=learnFinish;learnFinish=function(){if(lp&&lp.mode==='drill'){wkFinish();return;}_finish();};
 const _cont=learnContinue;learnContinue=function(){if(lp&&lp.phase==='wkdone')return;_cont();};
 const _render=renderLearn;
 renderLearn=function(){
  if(!lp||lp.phase!=='wkdone'){_render();return;}
  const r=lp.wkResult,c=lp.wkCoding,box=document.getElementById('learnPlayBox');
  const code=c?`<div class="card wk-next"><div class="sub">PART 2 · ABOUT 12 MINUTES</div><h4>Solve: ${esc(c.q.question)}</h4><p class="mini">${esc(c.q.module)} · ${esc(c.q.pattern)} · picked because of ${esc(c.why)}</p><div class="lp-foot">${c.q.url?`<a class="btn primary" href="${esc(String(c.q.url).split('?')[0])}" target="_blank" rel="noopener">Open the problem ↗</a>`:''}<button class="btn ghost" type="button" onclick="wkCodingDone()">I solved it</button></div></div>`:'';
  box.innerHTML=`<div class="lp-top"><button class="btn ghost" type="button" onclick="learnClose();nav('weak')" aria-label="Close">✕</button></div><div class="lp-end"><div class="lp-stars">🎯</div><h3>Quick part done</h3><p><b>+${r.xp} XP</b> · ${lp.correct} right first try · ${lp.mistakes} missed${r.fixed?` · <b>${r.fixed} fixed</b>`:''} · 🔥 ${r.streak} day streak</p><p class="mini">A missed question leaves your weak list after you get it right ${WK_FIX_STREAK} times in a row.</p>${code}<div class="lp-foot"><button class="btn ghost" type="button" onclick="learnClose();nav('weak')">See weak spots</button><button class="btn primary" type="button" onclick="wkStart()">Another round</button></div></div>`;
 };
})();
function wkGo(key){
 const t=wkTopics().find(x=>x.key===key)||null;if(!t)return;
 if(t.kind==='level'){if(['sd','dp','jv'].includes(t.tk))jvSee(t.tk,t.id);else rvPlay(t.tk,t.id);}
 else if(t.kind==='prob'){nav(t.tk==='dp'?'dpprob':'sdprob');probOpen(t.tk,t.id);}
 else{nav('bank');const s=document.getElementById('bankSearch');if(s){s.value=t.pat;renderBank();}}
}
function renderWeak(){
 const box=document.getElementById('wkBody');if(!box)return;
 const topics=wkTopics();
 const qs=wkOpenQs(),w=wkState(),today=w.days[wkToday()],streak=wkStreak(),coding=wkCodingPick(topics),max=topics.length?topics[0].score:1;
 let html=`<div class="card wk-hero"><div><div class="eyebrow">TODAY'S DRILL · ABOUT 20 MINUTES</div><h3>${today?`Done today: ${today.right} of ${today.n} right${today.fixed?`, ${today.fixed} fixed`:''}`:'Your weak spots, one short session a day'}</h3><p>${WK_DRILL_QS} quick questions from what you missed and your weakest levels (about 8 minutes), then one coding problem from your weakest DSA pattern${coding?`: <b>${esc(coding.q.question)}</b>`:''}.</p></div><div class="wk-side"><div class="wk-streak">🔥 ${streak}<small>day streak</small></div><button class="btn primary" type="button" onclick="wkStart()">${today?'▶ Another round':'▶ Start the drill'}</button></div></div>`;
 html+=`<div class="card"><div class="card-head"><div><h3>Weakest topics</h3><div class="sub">ACROSS DSA, SYSTEM DESIGN, PATTERNS, JAVA AND YOUR RESUME</div></div></div>${topics.length?topics.slice(0,10).map(t=>`<div class="wk-row"><span class="wk-i">${t.i||'•'}</span><div class="wk-main"><div class="wk-t"><b>${esc(t.t)}</b> <span class="pill todo">${esc(wkTag(t))}</span></div><div class="bar wk-bar"><span style="width:${Math.max(6,Math.round(t.score/max*100))}%"></span></div><div class="mini">${esc(t.why.join(' · '))}</div></div><button class="btn ghost" type="button" onclick="wkGo('${esc(t.key)}')">Practise</button></div>`).join(''):'<p class="mini">Nothing weak yet. As you play levels, mark DSA revisions and take Arena quizzes, the topics you slip on show up here.</p>'}</div>`;
 if(qs.length)html+=`<details class="card wk-qs"><summary><h3>Questions you keep missing</h3><span class="mini">${qs.length}</span></summary>${qs.slice(0,20).map(r=>{const l=wkLesson(r.tk,r.lid);return `<div class="wk-q"><div>${mdLite(r.t)}</div><div class="mini">${esc(WK_TRACK_NAME[r.tk]||r.tk)} · ${esc(l.t)} · missed ${r.miss}× · right in a row ${r.streak||0}/${WK_FIX_STREAK}</div></div>`;}).join('')}</details>`;
 html+=`<p class="mini">Misses are recorded from this version on. Stars on levels you already cleared, Again marks in Revision, Arena quiz answers and design problem scores count from the start. Progress is kept with the rest of your game data, so Backup and Sync include it.</p>`;
 box.innerHTML=html;
}
(function(){
 const css=document.createElement('style');
 css.textContent=`.wk-hero{display:flex;justify-content:space-between;gap:20px;align-items:center;flex-wrap:wrap}.wk-hero h3{margin:6px 0}.wk-hero p{margin:0;color:var(--muted);line-height:1.55;max-width:680px}
.wk-side{display:flex;align-items:center;gap:16px}.wk-streak{font-size:26px;font-weight:800;display:flex;flex-direction:column;align-items:center;line-height:1}.wk-streak small{font-size:11px;color:var(--muted);font-weight:600;margin-top:4px}
.wk-row{display:flex;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--line)}.wk-row:first-of-type{border-top:0}.wk-i{font-size:20px;width:28px;text-align:center}.wk-main{flex:1;min-width:0}.wk-bar{margin:6px 0 4px;height:6px}
.wk-qs summary{display:flex;justify-content:space-between;align-items:center;cursor:pointer;list-style:none}.wk-qs summary::-webkit-details-marker{display:none}.wk-qs summary h3{margin:0}.wk-q{padding:10px 0;border-top:1px solid var(--line);line-height:1.5}
.wk-next{margin:16px 0;text-align:left}.wk-next a.btn,.pk-acts a.btn{text-decoration:none}.wk-next h4{margin:6px 0}`;
 document.head.appendChild(css);
 const _navWk=nav;nav=function(v){_navWk(v);if(v==='weak')renderWeak();};
})();
