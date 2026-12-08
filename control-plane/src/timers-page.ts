// Live video timers (/admin/usage/timers, the usage dashboard's password): every video, who made it, when it started,
// when it finished and how long it took. Polls /admin/usage/timers.json every 30 s; running clocks tick each second.
export function timersPage(days: number): string {
	return `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
<title>Video timers · Video Factory</title>
<style>
:root{--bg:#f4f5f7;--card:#fff;--ink:#16191d;--sub:#5f6873;--line:#e1e4e8;--run:#1f7a55;--stall:#b4541a;--done:#16191d}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;font-variant-numeric:tabular-nums}
.wrap{max-width:1080px;margin:0 auto;padding:28px clamp(16px,4vw,40px) 60px}
header{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:center;justify-content:space-between}
h1{font-size:20px;margin:0;letter-spacing:-.01em}
.live{color:var(--sub);font-size:13px;display:flex;align-items:center;gap:8px}
.dot{width:8px;height:8px;border-radius:50%;background:var(--run);animation:p 2s infinite}.dot.off{background:var(--stall);animation:none}
@keyframes p{50%{opacity:.35}}
.seg{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:8px;padding:3px}
.seg a{padding:5px 12px;border-radius:6px;color:var(--sub);text-decoration:none;font-size:14px}.seg a[aria-current]{background:var(--ink);color:#fff}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;margin:24px 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:16px 18px}
.stat b{display:block;font-size:30px;line-height:1.1;letter-spacing:-.02em}.stat span{color:var(--sub);font-size:13px}
h2{font-size:15px;margin:28px 0 10px;display:flex;justify-content:space-between;align-items:center;gap:12px}
.tools{display:flex;gap:12px;align-items:center;font-weight:400;font-size:14px;color:var(--sub)}
input[type=search]{font:inherit;border:1px solid var(--line);border-radius:8px;padding:6px 10px;width:220px;background:var(--card)}
.list{background:var(--card);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.row{display:grid;grid-template-columns:minmax(0,1fr) 150px 120px;gap:16px;align-items:center;padding:12px 18px;border-top:1px solid var(--line)}
.row:first-child{border-top:0}
.t{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.t a{color:inherit}
.m{color:var(--sub);font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.when{color:var(--sub);font-size:13px;text-align:right}
.dur{text-align:right;font-weight:600;font-size:17px}
.dur.in_progress{color:var(--run)}.dur.stalled{color:var(--stall);font-size:13px;font-weight:500}
.empty{padding:28px;text-align:center;color:var(--sub)}
.err{color:var(--stall)}
@media(max-width:700px){.stats{grid-template-columns:repeat(2,1fr)}.row{grid-template-columns:1fr auto}.when{display:none}input[type=search]{width:140px}}
</style>
<div class=wrap>
<header><h1>Video timers</h1>
<div style="display:flex;gap:16px;align-items:center"><span class=live><i class=dot id=dot></i><span id=upd>Loading…</span></span>
<nav class=seg>${[7, 30, 90].map((d) => `<a href="?days=${d}"${d === days ? " aria-current=page" : ""}>${d} days</a>`).join("")}</nav>
<a href="/admin/usage" style="color:var(--sub);font-size:14px">Spending</a></div></header>
<div class=stats>
<div class=stat><b id=s-run>–</b><span>Running now</span></div>
<div class=stat><b id=s-done>–</b><span>Finished</span></div>
<div class=stat><b id=s-avg>–</b><span id=s-avgn>Average time per video</span></div>
<div class=stat><b id=s-stall>–</b><span>Stalled (no activity 24 h)</span></div>
</div>
<h2>Running now</h2><div class=list id=running></div>
<h2><span>All videos</span><span class=tools><input type=search id=q placeholder="Search title, person, style" aria-label="Search videos">
<label><input type=checkbox id=tests> Samples and tests</label></span></h2>
<div class=list id=all></div>
</div>
<script>
const DAYS=${days};let D=null,last=0;
const $=(t,a,...k)=>{const e=document.createElement(t);for(const[n,v]of Object.entries(a||{}))e.setAttribute(n,v);e.append(...k.filter(x=>x!=null));return e};
const dur=ms=>{const s=Math.max(0,Math.floor(ms/1e3)),d=Math.floor(s/86400),h=Math.floor(s%86400/3600),m=Math.floor(s%3600/60);return d?d+"d "+h+"h":h?h+"h "+String(m).padStart(2,"0")+"m":m+"m "+String(s%60).padStart(2,"0")+"s"};
const when=ms=>new Date(ms).toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"});
const meta=v=>[v.by,v.skill,v.start_src==="asked"?"asked "+when(v.started):v.start_src==="activity"?"first work "+when(v.started)+" (asked earlier, not recorded)":"start not recorded"].filter(Boolean).join(" · ");
const ge=v=>v.start_src==="activity"?"≥ ":"";
function row(v){
  const t=v.link?$("a",{href:v.link,target:"_blank",rel:"noopener"},v.title):v.title;
  const right=v.status==="stalled"?$("div",{class:"dur stalled"},"stalled since "+when(v.last)):v.started==null?$("div",{class:"dur stalled"},v.status==="finished"?"duration unknown":"running"):v.status==="finished"?$("div",{class:"dur"},ge(v)+dur(v.took_ms)):$("div",{class:"dur in_progress","data-from":v.started,"data-ge":ge(v)},ge(v)+dur(Date.now()-v.started));
  return $("div",{class:"row"},$("div",{},$("div",{class:"t"},t),$("div",{class:"m"},meta(v))),$("div",{class:"when"},v.finished?"finished "+when(v.finished):""),right)}
function render(){
  if(!D)return;
  const showT=document.getElementById("tests").checked,q=document.getElementById("q").value.trim().toLowerCase();
  const real=D.videos.filter(v=>!v.test),done=real.filter(v=>v.status==="finished"),timed=done.filter(v=>v.start_src==="asked");
  const running=D.videos.filter(v=>v.status==="in_progress"&&(showT||!v.test));
  document.getElementById("s-run").textContent=running.length;
  document.getElementById("s-done").textContent=done.length;
  document.getElementById("s-avg").textContent=timed.length?dur(timed.reduce((a,v)=>a+v.took_ms,0)/timed.length).replace(/ \\d+s$/,""):"–";
  document.getElementById("s-avgn").textContent=timed.length?"Average, request to final render ("+timed.length+" timed)":"Average: none timed from the request yet";
  document.getElementById("s-stall").textContent=real.filter(v=>v.status==="stalled").length;
  const r=document.getElementById("running");
  r.replaceChildren(...(running.length?running.map(row):[$("div",{class:"empty"},"Nothing is being made right now.")]));
  const list=D.videos.filter(v=>(showT||!v.test)&&(!q||(v.title+" "+v.by+" "+(v.skill||"")).toLowerCase().includes(q))).sort((a,b)=>b.started-a.started);
  document.getElementById("all").replaceChildren(...(list.length?list.map(row):[$("div",{class:"empty"},q?"No video matches.":"No videos in the last "+DAYS+" days.")]));
}
async function load(){
  try{const r=await fetch("/admin/usage/timers.json?days="+DAYS,{cache:"no-store"});
    if(r.status===401)return location.reload();
    if(!r.ok)throw new Error(r.status);
    D=await r.json();last=Date.now();document.getElementById("dot").className="dot";render()}
  catch(e){document.getElementById("dot").className="dot off";document.getElementById("upd").textContent="Can't reach the factory, retrying…"}}
setInterval(()=>{for(const e of document.querySelectorAll("[data-from]"))e.textContent=e.dataset.ge+dur(Date.now()-Number(e.dataset.from));
  if(last)document.getElementById("upd").textContent="Live · updated "+Math.round((Date.now()-last)/1e3)+" s ago"},1000);
setInterval(load,30000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)load()});
document.getElementById("q").oninput=render;document.getElementById("tests").onchange=render;
load();
</script>`;
}
