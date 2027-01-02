// Checks the Revision Hub 5-a-day rule. Run: node scripts/test-revision-cap.mjs index.html
import fs from 'fs';
const src=fs.readFileSync(process.argv[2],'utf8').split('\n');
const find=re=>src.findIndex(l=>re.test(l));
const a=find(/^function dateStamp/), b=find(/^const isStamp=/), c=find(/^const REV_STEPS/), d=find(/^function revCatchUpNow/);
const code=[src[a],src.slice(b,b+3).join('\n'),src.slice(c,d).join('\n')].join('\n');
let toasts=[];
const ctx=`let data=[];const KEY='k';const localStorage={setItem(){}};function renderAll(){}function gameLog(){}function gameSave(){}function playSound(){}function toast(m){toasts.push(m)}
${code}
return {set:v=>{data=v},get data(){return data},reviseAnswer,revStartIfSaved,revMove,revLoadFrom,dAdd,dateStamp,REV_CAP};`;
const R=new Function('toasts',ctx)(toasts);
const today=R.dateStamp(new Date()), D=n=>R.dAdd(today,n);
let fails=0;const ok=(c,m)=>{console.log((c?'PASS ':'FAIL ')+m);if(!c)fails++;};
const counts=()=>{const m={};R.data.forEach(q=>{if(q.save==='Yes'&&Number.isInteger(q.revStage)&&q.revStage<4&&q.revisionDue){const k=q.revisionDue.slice(0,10);m[k]=(m[k]||0)+1;}});return m;};
let id=1;const mk=(due,stage=0)=>({id:id++,save:'Yes',revStage:stage,revisionDue:due,question:'Q'});
// Setup: tomorrow full (5), day+3 full, day+4 has 4, today has 3 due.
const full=n=>Array.from({length:5},()=>mk(D(n),1));
const todayQs=[mk(today,0),mk(today,0),mk(today,1),mk(today,2),mk(today,3)];
R.set([...full(1),...full(3),mk(D(4)),mk(D(4)),mk(D(4)),mk(D(4)),...todayQs]);
const before=counts();
// Again on a full tomorrow -> day+2, step 0
R.reviseAnswer(todayQs[0].id,'again');ok(todayQs[0].revisionDue===D(2)&&todayQs[0].revStage===0,'Again with full tomorrow lands on day+2 at step 1');
// Good from step 0 -> gap 3 days (full) -> day+4 (has 4), step 1
R.reviseAnswer(todayQs[1].id,'good');ok(todayQs[1].revisionDue===D(4)&&todayQs[1].revStage===1,'Good aiming at a full day+3 lands on day+4');
// Good from step 1 -> gap 7 -> day+7 (empty)
R.reviseAnswer(todayQs[2].id,'good');ok(todayQs[2].revisionDue===D(7)&&todayQs[2].revStage===2,'Good aiming at an empty day keeps its normal date');
// Easy from step 2 -> step 4 = mastered
R.reviseAnswer(todayQs[3].id,'easy');ok(todayQs[3].revisionDue===''&&todayQs[3].revStage===4,'Easy past the last step marks it mastered');
// Another on day+4: now 5 -> Easy from step 0 aims day+7 (has 1)... use Good from step 0 aiming day+3 (full) -> day+4 full -> day+5
const extra=mk(today,0);R.data.push(extra);R.reviseAnswer(extra.id,'good');ok(extra.revisionDue===D(5),'When day+3 and day+4 are full, it goes on to day+5');
// New save with full tomorrow
const ns={id:id++,save:'Yes',question:'N'};R.data.push(ns);R.revStartIfSaved(ns);ok(ns.revisionDue===D(2)&&ns.revStage===0,'New save with full tomorrow lands on day+2');
// Already-full days never grew
const after=counts();ok(after[D(1)]===5&&after[D(3)]===5,'Tomorrow and day+3 still hold exactly 5');
ok(Object.entries(after).filter(([k])=>k>today).every(([,v])=>v<=5),'No day after today holds more than 5');
// Question does not block its own day: a question due on day+4 being re-placed there counts itself once
const self=mk(D(9));R.data.push(self);for(let i=0;i<4;i++)R.data.push(mk(D(9)));
const k=R.dAdd(today,9);ok(counts()[k]===5,'Setup day+9 at 5 including itself');
// Move still works and keeps step
const mv=todayQs[4];R.revMove(mv.id);ok(mv.revStage===3&&mv.revisionDue===D(2),'Move still goes to the first day with room and keeps its step');
console.log(toasts.join('\n'));
process.exit(fails?1:0);
