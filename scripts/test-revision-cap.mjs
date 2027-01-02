// Checks the Revision Hub day plan: up to 5 main revisions a day that answers never move, plus up to 3 extras on top.
// Run: node scripts/test-revision-cap.mjs index.html
import fs from 'fs';
const src=fs.readFileSync(process.argv[2]||'index.html','utf8').split('\n');
const find=re=>src.findIndex(l=>re.test(l));
const a=find(/^function dateStamp/), b=find(/^const isStamp=/), c=find(/^const REV_STEPS/), d=find(/^function revStepLabel/);
const code=[src[a],src.slice(b,b+3).join('\n'),src.slice(c,d).join('\n')].join('\n');
const toasts=[];
const R=new Function('toasts',`let data=[];const KEY='k';const localStorage={setItem(){}};function renderAll(){}function gameLog(){}function gameSave(){}function playSound(){}function toast(m){toasts.push(m)}
${code}
return {set:v=>{data=v},setExtra:f=>{revExtraItems=f},get data(){return data},reviseAnswer,revStartIfSaved,revMove,revCatchUpNow,revAll,dAdd,dateStamp};`)(toasts);
const today=R.dateStamp(new Date()), D=n=>R.dAdd(today,n);
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++;};
const day=k=>{const on=R.data.filter(q=>q.save==='Yes'&&q.revStage<4&&q.revisionDue&&q.revisionDue.slice(0,10)===k);return{main:on.filter(q=>!q.revExtra),extra:on.filter(q=>q.revExtra)};};
let id=1;const mk=(due,stage=1,extra)=>({id:id++,save:'Yes',revStage:stage,revisionDue:due,question:'Q'+id,...(extra?{revExtra:true}:{})});
const five=n=>Array.from({length:5},()=>mk(D(n)));
const mainTomorrow=five(1),mainD3=five(3);
const t=[0,0,1,2,0,0,0,0,0,0,3].map(s=>mk(today,s));
R.set([...mainTomorrow,...mainD3,mk(D(7)),...t]);
const ids=x=>x.map(q=>q.id).sort().join();
const m1=ids(mainTomorrow),m3=ids(mainD3);
// Good from step 1 aims at day+3, which has 5 main: it goes on top as an extra, keeping its step.
R.reviseAnswer(t[0].id,'good');ok(t[0].revisionDue===D(3)&&t[0].revExtra&&t[0].revStage===1,'Good on a day with 5 main goes on top as an extra');
R.reviseAnswer(t[1].id,'good');R.reviseAnswer(t[4].id,'good');
ok(day(D(3)).extra.length===3,'Day+3 now has 3 extras');
R.reviseAnswer(t[5].id,'good');ok(t[5].revisionDue===D(4)&&!t[5].revExtra&&t[5].revStage===1,'With 3 extras there, the next one goes to day+4 as a main one');
ok(ids(day(D(3)).main)===m3,'Day+3 still has the same 5 main questions');
// Good from step 2 aims at day+7 (1 main): joins as main
R.reviseAnswer(t[2].id,'good');ok(t[2].revisionDue===D(7)&&!t[2].revExtra,'Good on a day with room joins its main list');
// Again: tomorrow has 5 main -> extra, past the extra limit too
for(const i of [6,7,8,9])R.reviseAnswer(t[i].id,'again');
ok(t.slice(6,10).every(q=>q.revisionDue===D(1)&&q.revExtra&&q.revStage===0),'Again always comes back tomorrow as an extra, even past 3');
ok(ids(day(D(1)).main)===m1,'Tomorrow still has the same 5 main questions');
// New save: tomorrow has 4 extras (>=3) -> day+2 main
const ns={id:id++,save:'Yes',question:'N'};R.data.push(ns);R.revStartIfSaved(ns);ok(ns.revisionDue===D(2)&&!ns.revExtra&&ns.revStage===0,'A new save skips a tomorrow with full extras and goes to day+2');
// Easy past last step -> mastered
R.reviseAnswer(t[3].id,'easy');ok(t[3].revisionDue===''&&t[3].revStage===4,'Easy past the last step marks it mastered');
// Push to tomorrow keeps step; main-only cap
const p1=mk(today,2),p2=mk(D(-2),1);R.data.push(p1,p2);R.revCatchUpNow();
ok(p1.revStage===2&&p2.revStage===1,'Push to tomorrow keeps each question\'s step');
ok(day(D(1)).main.length===5&&day(D(2)).main.length<=5&&[p1,p2,t[10]].every(q=>q.revisionDue>=D(2)&&!q.revExtra),'Push skips tomorrow (5 main) and places them as main ones');
ok(t[10].revStage===3,'A pushed step-4 question stays on step 4');
// Move unchanged
const mv=mk(today,2);R.data.push(mv);R.revMove(mv.id);ok(mv.revStage===2&&mv.revisionDue>D(1)&&!mv.revExtra,'Move still goes to the first day with room and keeps its step');
// No day has more than 5 main
const all={};R.data.forEach(q=>{if(q.revStage<4&&q.revisionDue&&!q.revExtra){all[q.revisionDue]=(all[q.revisionDue]||0)+1}});
ok(Object.values(all).every(v=>v<=5),'No day has more than 5 main questions');
// USACO problems saved from their notes share the plan: they count toward a day's 5 and answer the same way.
R.set(five(1).slice(0,3));const us=[];R.setExtra(()=>us);let saves=0;
const u1={id:'us100',us:1,save:'Yes',question:'U1'},u2={id:'us101',us:1,save:'Yes',question:'U2'},u3={id:'us102',us:1,save:'Yes',question:'U3'};
for(const u of [u1,u2,u3]){us.push(u);R.revStartIfSaved(u);}
ok(u1.revisionDue===D(1)&&u2.revisionDue===D(1)&&!u1.revExtra&&!u2.revExtra,'Saved USACO problems fill tomorrow up to 5 with the saved questions');
ok(u3.revisionDue===D(1)&&u3.revExtra,'The next USACO save goes on top of the full day as an extra');
R.reviseAnswer('us100','good');ok(u1.revStage===1&&u1.revisionDue===D(3)&&u1.revCount===1,'Good on a USACO problem moves it to its next step');
ok(R.revAll().length===6,'The plan lists questions and USACO problems together');
console.log(toasts.join('\n'));
process.exit(fails?1:0);
