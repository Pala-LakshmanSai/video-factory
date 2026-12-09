// The owner's spending dashboard (/admin/usage), rendered in the browser from the report() JSON embedded in the page.
// Layout: the total with its split and the bills it is checked against | when the money went (a lane per person, a
// bar per day split by kind, like an editor's audio levels) | people (click to filter) | the project ledger (search, sort, open a row for every render, prep
// step on RunPod and AI item) | how each number is measured.
import type { report } from "./usage";

type Report = Awaited<ReturnType<typeof report>>;

export function usagePage(data: Report, days: number): string {
	const payload = JSON.stringify({ ...data, days }).replace(/</g, "\\u003c");
	return `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><meta http-equiv=refresh content=300>
<title>Spending · Video Factory</title>
<link rel=preconnect href="https://fonts.googleapis.com"><link rel=preconnect href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=Instrument+Sans:wght@400;500;600&display=swap" rel=stylesheet>
<style>
:root{--ground:#eceef1;--panel:#fff;--ink:#15191e;--sub:#59626c;--line:#d6dae0;--soft:#f5f6f8;
--render:#4a5bd4;--steps:#2b8f6e;--ai:#c98418;--flag:#c2394b;--focus:#1f6feb;--display:"Bricolage Grotesque",system-ui,sans-serif}
*{box-sizing:border-box}html{background:var(--ground)}
body{margin:0;font:15px/1.5 "Instrument Sans",system-ui,sans-serif;color:var(--ink);font-variant-numeric:tabular-nums}
a{color:var(--render)}button,input{font:inherit;color:inherit}:focus-visible{outline:2px solid var(--focus);outline-offset:2px}
.wrap{max-width:1240px;margin:0 auto;padding:0 clamp(16px,3.5vw,40px)}
header{display:flex;flex-wrap:wrap;gap:12px 24px;align-items:center;justify-content:space-between;padding:20px 0 8px}
.brand{font:700 17px/1 var(--display);letter-spacing:-.01em}.brand span{font:400 14px/1 "Instrument Sans",sans-serif;color:var(--sub);margin-left:10px}
.hright{display:flex;gap:16px;align-items:center}
.seg{display:inline-flex;background:var(--panel);border:1px solid var(--line);border-radius:9px;padding:3px}
.seg a,.seg button{border:0;background:none;padding:6px 12px;border-radius:6px;text-decoration:none;color:var(--sub);font-weight:500;cursor:pointer}
.seg [aria-current],.seg [aria-pressed=true]{background:var(--ink);color:#fff}
.seg a,.seg button{white-space:nowrap}
.out{color:var(--sub);font-size:14px}

.hero{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:28px 48px;align-items:end;padding:30px 0 34px}
.total{font:800 clamp(56px,9vw,112px)/.9 var(--display);letter-spacing:-.045em;margin:0}
.total small{font-size:.45em;letter-spacing:-.02em;margin-left:.04em;color:var(--sub)}
.lede{margin:14px 0 0;font-size:18px;color:var(--sub);max-width:46ch}.range{display:inline-block;margin-top:6px;font-size:14px}.lede b{color:var(--ink);font-weight:600}
.split .bar{display:flex;height:16px;border-radius:4px;overflow:hidden;background:var(--line)}
.split .bar i{display:block;min-width:3px}
.legend{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-top:12px}
.legend div{border-left:3px solid;padding-left:10px}.legend b{display:block;font:700 22px/1.2 var(--display)}.legend span{font-size:13.5px;color:var(--sub)}
.bills{margin-top:16px;font-size:14px;color:var(--sub);background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:10px 14px}
.bills b{color:var(--ink)}.bills .ok{color:var(--steps);font-weight:600}.bills .off{color:var(--flag);font-weight:600}

h2{font:700 22px/1.2 var(--display);letter-spacing:-.015em;margin:0}
.shead{display:flex;flex-wrap:wrap;gap:10px 20px;align-items:baseline;justify-content:space-between;margin:40px 0 12px}
.shead p{margin:0;color:var(--sub);font-size:14px;max-width:70ch}

.tl{background:#1d2228;border-radius:12px;padding:14px 0 10px;color:#dfe5ec;overflow-x:auto}
.tl-in{min-width:760px;padding:0 16px}
.ruler{position:relative;height:22px;margin-left:150px;font-size:12px;color:#8c98a5;border-bottom:1px solid #343b44}
.ruler span{position:absolute;transform:translateX(-50%);white-space:nowrap}
.lname small{font-variant-numeric:tabular-nums}
.lane{display:grid;grid-template-columns:150px 1fr;border-bottom:1px solid #2a3038}
.lane:last-child{border-bottom:0}
.lname{padding:10px 12px 10px 0;font-weight:600;font-size:14px;line-height:1.3}.lname small{display:block;color:#8c98a5;font-weight:400}
.wave{display:grid;align-items:end;gap:2px;height:84px;padding:8px 0 6px}
.wave>*{height:100%;display:flex;align-items:flex-end;min-width:0}
.col{border:0;background:none;padding:0;cursor:pointer;border-radius:3px}.col:hover{background:#2a3038}.col[aria-pressed=true]{background:#3a424c}
.stack{display:flex;flex-direction:column;width:100%;border-radius:2px;overflow:hidden}.stack i{display:block;min-height:1px}

.people{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px}
.who{display:block;width:100%;text-align:left;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 16px;cursor:pointer}
.who:hover{border-color:#aab3bd}.who[aria-pressed=true]{border-color:var(--ink);box-shadow:inset 0 0 0 1px var(--ink)}
.who .n{display:flex;justify-content:space-between;gap:8px;align-items:center;font-weight:600}
.who .usd{font:700 20px/1.2 var(--display);margin-top:6px}.who .m{font-size:13px;color:var(--sub)}
.role{font-size:12px;font-weight:600;padding:1px 8px;border-radius:999px;background:var(--soft);border:1px solid var(--line);color:var(--sub)}
.role.va{background:#efe9fb;border-color:#d8cdf2;color:#5b3fa8}.role.owner{background:var(--ink);border-color:var(--ink);color:#fff}.role.team{background:#e6f3ee;border-color:#c4e2d6;color:#1f6b52}
.role.removed{text-decoration:line-through}

.tools{display:flex;flex-wrap:wrap;gap:10px;align-items:center}
.search{border:1px solid var(--line);border-radius:9px;padding:7px 12px;background:var(--panel);min-width:260px}
.filter{display:inline-flex;gap:6px;align-items:center;background:var(--ink);color:#fff;border:0;border-radius:999px;padding:5px 12px;font-size:13.5px;cursor:pointer}
.ledger{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.prow{border-top:1px solid var(--line)}.prow:first-child{border-top:0}
.prow>button{display:grid;grid-template-columns:minmax(0,1fr) 200px 86px;gap:20px;align-items:center;width:100%;text-align:left;background:none;border:0;padding:14px 18px;cursor:pointer}
.prow>button:hover{background:var(--soft)}
.pn{font-weight:600;font-size:15.5px;overflow-wrap:anywhere}
.pm{display:flex;flex-wrap:wrap;gap:2px 14px;font-size:13px;color:var(--sub);margin-top:3px}
.chip{font-size:12px;padding:0 7px;border-radius:5px;background:var(--soft);border:1px solid var(--line);color:var(--sub)}
.strip{display:flex;height:8px;border-radius:2px;overflow:hidden;background:var(--soft)}.strip i{display:block;min-width:2px}
.amt{text-align:right;font:700 17px/1.2 var(--display)}
.detail{display:none;padding:4px 18px 18px;background:var(--soft);border-top:1px solid var(--line)}
.prow.open .detail{display:block}
.cols{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:12px}
.box{background:var(--panel);border:1px solid var(--line);border-top:3px solid;border-radius:8px;padding:12px 14px;min-width:0}
.box h3{margin:0 0 8px;font-size:14px;display:flex;justify-content:space-between;gap:8px}
.box ul{list-style:none;margin:0;padding:0;font-size:13.5px;max-height:340px;overflow:auto}
.box li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:4px 12px;padding:6px 0;border-top:1px solid var(--soft)}.box li:first-child{border-top:0}
.box li>span:first-child{overflow-wrap:anywhere}
.box li .d{grid-column:1/-1;color:var(--sub);font-size:12.5px;margin-top:-4px}
.box .none{color:var(--sub);font-size:13.5px}
.st{font-weight:600}.st.failed,.st.cancelled{color:var(--flag)}
.note{font-size:12.5px;color:var(--sub)}
.brief{margin:10px 0 0;color:var(--sub);max-width:80ch}
.showmore{display:block;width:100%;padding:12px;border:0;border-top:1px solid var(--line);background:var(--soft);cursor:pointer;font-weight:600;color:var(--render)}
.empty{padding:24px 18px;color:var(--sub)}
details.how{margin:40px 0 60px;background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:14px 18px}
details.how summary{cursor:pointer;font:700 17px/1.3 var(--display)}
details.how dl{display:grid;grid-template-columns:220px 1fr;gap:12px 20px;margin:14px 0 0;font-size:14px;max-width:920px}
details.how dt{font-weight:600}details.how dd{margin:0;color:var(--sub)}
@media (max-width:860px){.hero{grid-template-columns:1fr}.seg a,.seg button{padding:6px 9px}.hright{width:100%;justify-content:space-between}.prow>button{grid-template-columns:minmax(0,1fr) 76px}.prow .strip{grid-column:1/-1;grid-row:2}
.cols{grid-template-columns:1fr}details.how dl{grid-template-columns:1fr}.legend b{font-size:18px}.search{min-width:0;flex:1}}
@media (prefers-reduced-motion:no-preference){.prow.open .detail{animation:open .16s ease-out}@keyframes open{from{opacity:0;transform:translateY(-3px)}}}
</style>
<div class=wrap>
<header><div class=brand>Video Factory<span>Spending</span></div>
<div class=hright><nav class=seg aria-label="Time period" id=periods></nav><a class=out href="/admin/usage/timers">Video timers</a><a class=out href="/admin/usage/logout">Sign out</a></div></header>
<section class=hero aria-label=Total>
<div><p class=total id=total></p><p class=lede id=lede></p></div>
<div class=split><div class=bar id=bar role=img></div><div class=legend id=legend></div><div class=bills id=bills></div></div>
</section>
<div class=shead><h2>When the money went</h2><p>A bar for each day someone spent, as tall as what it cost and split the same way. Click a bar to list that day's projects.</p></div>
<div class=tl><div class=tl-in id=timeline></div></div>
<div class=shead><h2>People</h2><p>Click someone to see only their projects.</p></div>
<div class=people id=people></div>
<div class=shead><h2 id=ph>Projects</h2><div class=tools><span id=fchip></span><input class=search id=q type=search placeholder="Search title, folder, style, brief" aria-label="Search projects"><div class=seg role=group aria-label="Sort projects" id=sort></div></div></div>
<div class=ledger id=ledger></div>
<details class=how><summary>How these numbers are measured</summary><dl>
<dt>Final renders and prep work</dt><dd>Each RunPod machine's hourly price times the time it ran, from start to deletion, added up for every machine a job used. Prep work is the skill steps run on RunPod before the final render (voice, sound, footage checks, cleaning a talking-head take). RunPod's disk storage (a few cents a day) is not included.</dd>
<dt>AI images and music</dt><dd>Every Kie.ai call goes through the factory and is logged with who made it and in which job folder, from machines and from RunPod steps alike. Kie reports the credits for images and clips. It does not price music, so a song gets its share of what the Kie balance dropped in the 5 minutes it was made. One credit is $0.005, Kie's price.</dd>
<dt>Checked against the bills</dt><dd>The factory reads the real RunPod and Kie balances every 5 minutes. What they charged is the sum of the drops (a rise is a top-up), shown next to what the factory counted for the same span. Kie calls made before 5 December 2026 went straight to Kie and were not logged, so AI costs show from then on.</dd>
<dt>Which project a render belongs to</dt><dd>Renders record their job folder. Older renders are matched by their title (the folder name "sampoong" in "The Sampoong Store Collapse"), or by time when only one project of that style was being worked on in the 48 hours before. A render that matches nothing stays as its own project.</dd>
</dl></details>
</div>
<script type=application/json id=data>${payload}</script>
<script>
const D=JSON.parse(document.getElementById("data").textContent);
const $=(t,a={},...k)=>{const e=document.createElement(t);for(const[n,v]of Object.entries(a))n==="class"?e.className=v:n==="style"?e.style.cssText=v:n.startsWith("on")?e.addEventListener(n.slice(2),v):e.setAttribute(n,v);for(const c of k.flat())if(c!=null&&c!==false&&c!=="")e.append(c.nodeType?c:String(c));return e};
const usd=n=>!n?"$0.00":n<0.005?"under $0.01":"$"+n.toFixed(2);
const when=ms=>new Date(ms).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const day=ms=>new Date(ms).toLocaleDateString([],{month:"short",day:"numeric"});
const plural=(n,w,ws)=>n+" "+(n===1?w:ws||w+"s");
const ROLE={owner:"Owner",team:"Team",va:"VA",removed:"Removed",github:"GitHub",unknown:"Not recorded"};
const C={render:"var(--render)",steps:"var(--steps)",ai:"var(--ai)"};
const person=id=>D.people.find(p=>p.id===id)||{name:id.replace(/^key:/,""),role:"unknown"};
const span=D.days===1?"the last day":"the last "+D.days+" days";
const first=Math.min(...D.projects.map(p=>p.first),D.now);
const range=day(D.since)+" to "+day(D.now)+(D.days>1&&first-D.since>864e5?". Nothing was made before "+day(first)+", so a longer period shows the same":"");
const P=D.projects.map(p=>({...p,hay:[p.name,p.folder,p.skill,...p.renders.map(r=>r.title+" "+(r.brief||"")+" "+r.style)].join(" ").toLowerCase()}));
let who=new URLSearchParams(location.hash.slice(1)).get("who")||"",slot=null,q="",sort="latest",shown=40,openKey=null;
const parts=(r,s,a)=>[["Final renders",r,"render"],["Prep work on RunPod",s,"steps"],["AI images and music",a,"ai"]];
const strip=(ps,max)=>$("div",{class:"strip",role:"img","aria-label":ps.map(([l,v])=>l+" "+usd(v)).join(", ")},...ps.filter(([,v])=>v>0).map(([l,v,c])=>$("i",{style:"width:"+100*v/max+"%;background:"+C[c],title:l+" "+usd(v)})));
const inSlot=p=>!slot||(p.by===slot[2]&&[...p.renders,...p.steps].some(x=>x.at>=slot[0]&&x.at<slot[1])||p.by===slot[2]&&p.ai.usd&&p.last>=slot[0]&&p.last<slot[1]);
const visible=()=>P.filter(p=>(!who||p.by===who)&&inSlot(p)).sort(sort==="cost"?(a,b)=>b.total_usd-a.total_usd:(a,b)=>b.last-a.last);

function hero(){
  const list=P.filter(p=>!who||p.by===who);
  const r=list.reduce((a,p)=>a+p.render_usd,0),s=list.reduce((a,p)=>a+p.steps_usd,0),ai=list.reduce((a,p)=>a+p.ai.usd,0),tot=r+s+ai;
  const [d,c]=tot.toFixed(2).split(".");
  document.getElementById("total").replaceChildren("$"+Number(d).toLocaleString(),$("small",{},"."+c));
  const n=new Set(list.map(p=>p.by)).size;
  document.getElementById("lede").replaceChildren(who?$("b",{},person(who).name):"Everyone"," spent this in "+span+" on ",$("b",{},plural(list.length,"project")),", with ",$("b",{},plural(list.reduce((a,p)=>a+p.renders.length,0),"final render")),who?"":", made by "+plural(n,"person","people"),".",$("br"),$("span",{class:"range"},range+"."));
  const bar=document.getElementById("bar"),ps=parts(r,s,ai);
  bar.replaceChildren(...ps.filter(([,v])=>v>0).map(([l,v,k])=>$("i",{style:"width:"+100*v/(tot||1)+"%;background:"+C[k],title:l+" "+usd(v)})));
  bar.setAttribute("aria-label",ps.map(([l,v])=>l+" "+usd(v)).join(", "));
  document.getElementById("legend").replaceChildren(...ps.map(([l,v,k])=>$("div",{style:"border-color:"+C[k]},$("b",{},usd(v)),$("span",{},l))));
  const b=document.getElementById("bills"),ch=D.charged;
  if(!ch.runpod.since&&!ch.kie.since)b.replaceChildren("Checking against the real RunPod and Kie bills starts with the next 5-minute reading; the comparison shows here after that.");
  else{const cmp=(name,c)=>!c.since?[name+": no reading yet"]:[name+" charged ",$("b",{},usd(c.usd)),", the factory counted ",$("b",{},usd(c.calc))," ",c.until-c.since<6*3600e3?$("span",{},"(RunPod and Kie update their balances with a delay: the comparison is judged after 6 hours of readings)"):Math.abs(c.usd-c.calc)<=Math.max(0.25,c.usd*0.1)?$("span",{class:"ok"},"(matches)"):$("span",{class:"off"},"(differs by "+usd(Math.abs(c.usd-c.calc))+")")];
    const t=Math.min(...[ch.runpod.since,ch.kie.since].filter(Boolean));
    b.replaceChildren("Checked against the bills since "+when(t)+(who?", for everyone":"")+": ",...cmp("RunPod",ch.runpod),". ",...cmp("Kie",ch.kie),".");}
}

function timeline(){
  // one lane per person; one bar per day (per hour for "Day"), its height the money spent then, split by kind
  const t0=D.since,t1=D.now,B=D.days<=1?3600e3:D.days<=7?6*3600e3:864e5,n=Math.ceil((t1-t0)/B);
  const lanes=D.people.filter(p=>p.total_usd>0&&(!who||p.id===who));
  const cell=(by,i)=>{const a=t0+i*B,b=a+B,v={render:0,steps:0,ai:0,projects:new Set()};
    for(const p of P){if(p.by!==by)continue;
      for(const x of p.renders)if(x.at>=a&&x.at<b)v.render+=x.usd,v.projects.add(p.key);
      for(const x of p.steps)if(x.at>=a&&x.at<b)v.steps+=x.usd,v.projects.add(p.key);
      if(p.ai.usd&&p.last>=a&&p.last<b)v.ai+=p.ai.usd,v.projects.add(p.key)}
    return v};
  const grid=lanes.map(l=>Array.from({length:n},(_,i)=>cell(l.id,i)));
  const max=Math.max(0.01,...grid.flat().map(v=>v.render+v.steps+v.ai));
  const label=i=>{const a=t0+i*B;return D.days<=1?new Date(a).toLocaleTimeString([],{hour:"numeric"}):D.days<=7?day(a)+" "+new Date(a).toLocaleTimeString([],{hour:"numeric"}):day(a)};
  const every=Math.max(1,Math.ceil(n/12));
  const ruler=$("div",{class:"ruler"},...Array.from({length:n},(_,i)=>i).filter(i=>i%every===0).map(i=>$("span",{style:"left:"+100*(i+.5)/n+"%"},D.days<=1?new Date(t0+i*B).toLocaleTimeString([],{hour:"numeric"}):day(t0+i*B))));
  const rows=lanes.map((l,li)=>$("div",{class:"lane"},$("div",{class:"lname"},l.name,$("small",{},usd(l.total_usd))),
    $("div",{class:"wave",style:"grid-template-columns:repeat("+n+",1fr)"},...grid[li].map((v,i)=>{const tot=v.render+v.steps+v.ai,h=tot?Math.max(4,Math.sqrt(tot/max)*100):0;const on=slot&&slot[0]===t0+i*B&&slot[2]===l.id;
      return tot?$("button",{class:"col","aria-pressed":String(!!on),"aria-label":l.name+", "+label(i)+": "+usd(tot)+" on "+plural(v.projects.size,"project"),title:label(i)+": "+usd(tot)+", "+plural(v.projects.size,"project"),onclick:()=>{slot=on?null:[t0+i*B,t0+(i+1)*B,l.id,label(i)];shown=40;render()}},
        $("span",{class:"stack",style:"height:"+h+"%"},...[["ai",v.ai],["steps",v.steps],["render",v.render]].filter(([,x])=>x>0).map(([k,x])=>$("i",{style:"flex:"+x+";background:"+C[k]})))):$("span")}))));
  document.getElementById("timeline").replaceChildren(ruler,...(rows.length?rows:[$("div",{class:"empty",style:"color:#8c98a5"},"Nothing was spent in "+span+".")]));
}

function people(){
  const all=$("button",{class:"who","aria-pressed":String(!who),onclick:()=>pick("")},$("div",{class:"n"},"Everyone"),$("div",{class:"usd"},usd(D.people.reduce((a,p)=>a+p.total_usd,0))),$("div",{class:"m"},plural(P.length,"project")+" in "+span));
  document.getElementById("people").replaceChildren(all,...D.people.map(p=>$("button",{class:"who","aria-pressed":String(who===p.id),onclick:()=>pick(p.id)},
    $("div",{class:"n"},p.name,$("span",{class:"role "+p.role},ROLE[p.role]||p.role)),
    $("div",{class:"usd"},usd(p.total_usd)),
    $("div",{class:"m"},plural(p.projects,"project")+", "+plural(p.renders,"final render")+", "+plural(p.gens,"AI item")),
    $("div",{class:"m"},p.machines.length?"On "+p.machines.slice(0,2).join(", ")+(p.machines.length>2?" and "+(p.machines.length-2)+" more":""):p.created_at?"Key made "+day(p.created_at):""),
    $("div",{class:"m"},p.last?"Last active "+when(p.last):"Not used yet"))));
}

function ledger(){
  const list=visible().filter(p=>!q||p.hay.includes(q));
  const max=Math.max(0.01,...list.map(p=>p.total_usd));
  document.getElementById("ph").textContent="Projects ("+list.length+")";
  document.getElementById("fchip").replaceChildren(slot?$("button",{class:"filter",onclick:()=>{slot=null;render()}},person(slot[2]).name+", "+slot[3]+" only. Show all"):who?$("button",{class:"filter",onclick:()=>pick("")},person(who).name+" only. Show everyone"):"");
  const el=document.getElementById("ledger");
  if(!list.length)return el.replaceChildren($("div",{class:"empty"},q?"No project matches \\u201c"+q+"\\u201d.":"No projects in "+span+"."));
  el.replaceChildren(...list.slice(0,shown).map(p=>row(p,max)),list.length>shown?$("button",{class:"showmore",onclick:()=>{shown+=40;ledger()}},"Show "+Math.min(40,list.length-shown)+" more ("+(list.length-shown)+" left)"):null);
}

const dur=ms=>{const m=Math.round(ms/6e4),d=Math.floor(m/1440),h=Math.floor(m%1440/60);return d?d+"d "+h+"h":h?h+"h "+m%60+"m":m+"m"};
const MATCH={title:"matched to this project by its title",time:"matched by time: the only project of this style in progress"};
function row(p,max){
  const open=openKey===p.key,r=$("div",{class:"prow"+(open?" open":""),id:"p-"+encodeURIComponent(p.key)});
  const top=p.renders[0];
  const head=$("button",{"aria-expanded":String(open),onclick:()=>{openKey=openKey===p.key?null:p.key;ledger()}},
    $("div",{},$("div",{class:"pn"},top&&p.folder?top.title:p.name),
      $("div",{class:"pm"},$("span",{},person(p.by).name),p.skill?$("span",{class:"chip"},p.skill):null,
        $("span",{},"started "+when(p.started)+(p.finished?", finished "+when(p.finished)+", took "+dur(p.took_ms):p.status==="stopped"?", stopped, last work "+when(p.last):", in progress for "+dur(D.now-p.started))),
        p.folder&&top?$("span",{},"folder "+p.folder):null,
        $("span",{},[p.renders.length&&plural(p.renders.length,"render"),p.steps.length&&plural(p.steps.length,"prep step"),p.ai.count&&plural(p.ai.count,"AI item")].filter(Boolean).join(", ")))),
    strip(parts(p.render_usd,p.steps_usd,p.ai.usd),max),$("div",{class:"amt"},usd(p.total_usd)));
  r.append(head);
  if(open){
    const brief=(p.renders.find(x=>x.brief)||{}).brief,models=Object.entries(p.ai.models).sort((a,b)=>b[1].usd-a[1].usd);
    r.append($("div",{class:"detail"},brief?$("p",{class:"brief"},brief):null,
      p.hosts.length?$("div",{class:"note",style:"margin-top:8px"},"Made on "+p.hosts.join(", ")):null,
      $("div",{class:"cols"},
        box("Final renders",p.render_usd,"render",p.renders.map(x=>[x.title,usd(x.usd),[when(x.at),x.style,$("span",{class:"st "+x.state},x.state),x.link?$("a",{href:x.link,target:"_blank",rel:"noopener"},"open video"):null,MATCH[x.matched]?$("span",{class:"note"},MATCH[x.matched]):null]])),
        box("Prep work on RunPod",p.steps_usd,"steps",p.steps.map(x=>[x.title,usd(x.usd),[when(x.at),$("span",{class:"st "+x.state},x.state)]])),
        box("AI images and music",p.ai.usd,"ai",[...models.map(([m,v])=>[m,usd(v.usd),[plural(v.n,"item")]]),...(p.ai.unpriced?[["Waiting for a price",String(p.ai.unpriced),["priced from the Kie balance within 30 minutes"]]]:[])]))))}
  return r}

function box(title,total,k,items){
  return $("div",{class:"box",style:"border-top-color:"+C[k]},$("h3",{},title,$("span",{},usd(total))),
    items.length?$("ul",{},...items.map(([a,b,d])=>{const dd=(d||[]).filter(Boolean);return $("li",{},$("span",{},a),$("span",{},b),dd.length?$("span",{class:"d"},...dd.flatMap((x,i)=>i?[", ",x]:[x])):null)})):$("div",{class:"none"},"None"))}

function pick(id){who=id;slot=null;shown=40;history.replaceState(null,"",id?"#who="+encodeURIComponent(id):location.pathname+location.search);render()}
function render(){hero();timeline();people();ledger()}
document.getElementById("periods").append(...[[1,"Day"],[7,"7 days"],[30,"30 days"],[90,"90 days"]].map(([d,t])=>$("a",d===D.days?{href:"?days="+d+location.hash,"aria-current":"page"}:{href:"?days="+d+location.hash},t)));
document.getElementById("sort").append(...[["latest","Latest"],["cost","Most expensive"]].map(([k,t])=>$("button",{"aria-pressed":String(sort===k),onclick:e=>{sort=k;shown=40;for(const b of e.currentTarget.parentNode.children)b.setAttribute("aria-pressed",String(b===e.currentTarget));ledger()}},t)));
document.getElementById("q").addEventListener("input",e=>{q=e.target.value.trim().toLowerCase();shown=40;ledger()});
render();
</script></html>`;
}
