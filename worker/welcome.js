import {themePicker,themeScript} from './theme.js';

// A scalable landscape shared by the workspace preview and plan illustrations.
const palettes=[
 ['#151b48','#534aa6','#f097ac','#ffd6a0','#b269a5','#624695','#393678','#1b2151','#101633'],
 ['#145582','#5ea4cc','#a6e9dc','#fff4ce','#62afae','#358597','#236580','#194067','#112e4e'],
 ['#5e4986','#b56491','#ffad87','#ffebb3','#ec8d77','#bd6173','#843f67','#492e58','#251e42']
];
export function horizon(index,large=false){
 const colors=palettes[index%3], id='sky'+index;
 let seed=131+index;
 const rand=()=>((seed=seed*16807%2147483647)/2147483647);
 const height=large?760:258, base=large?478:160;
 const sun=[390,202,430][index%3];
 const ridges=Array.from({length:5},(_,i)=>{
   const pts=[];
   let noise=0;
   for(let x=0;x<=600;x+=4){
     noise=noise*.88+(rand()-.5)*10;
     const y=Math.round(base+18+i*(large?47:22)-Math.abs(x-sun)*(.22+i*.026)+
       Math.sin(x/59+i*3+index)*20+Math.sin(x/25+i+index)*8+noise);
     pts.push([x,y]);
   }
   const trees=i<3?'':pts.filter((_,k)=>k%2===0).map(([x,y])=>{
     const h=Math.round((i===4?52:22)*(.25+rand())*(large?1:.55));
     return 'M'+x+' '+(y+9)+'l-6 0 4 -'+Math.round(h*.5)+'h-2l4 -'+Math.round(h*.7)+' 4 '+Math.round(h*.7)+'h-2l4 '+Math.round(h*.5)+'Z';
   }).join('');
   return '<path fill="'+colors[i+4]+'" fill-rule="nonzero" d="M'+pts.join('L')+'V'+height+'H0Z"/><path fill="'+colors[i+4]+'" d="'+trees+'"/>';
 }).join('');
 const stars=Array.from({length:large?88:18},()=>'<circle cx="'+Math.floor(rand()*600)+'" cy="'+Math.floor(rand()*base*.86)+'" r="'+(.4+rand()).toFixed(1)+'" opacity="'+(.3+rand()*.6).toFixed(1)+'"/>').join('');
 return `<svg aria-hidden="true" class="horizon" viewBox="0 0 600 ${height}" preserveAspectRatio="xMidYMid slice" fill="white">
 <defs><linearGradient id="${id}" x2="0" y2="1">${[0,1,2,3].map((n)=>'<stop offset="'+[0,large ? .41 : .19,large ? .59 : .48,.72][n]+'" stop-color="'+colors[n]+'"/>').join('')}</linearGradient>
 <radialGradient id="${id}halo"><stop stop-color="#fff4b9"/><stop offset="1" stop-color="#ffdfa1" stop-opacity="0"/></radialGradient></defs>
 <rect width="600" height="${height}" fill="url(#${id})"/>${stars}
 <g transform="translate(${sun} ${base-25})"><circle r="152" fill="url(#${id}halo)"/><circle r="${large?60:43}" fill="#fff9da"/>
 <path fill="none" stroke="white" opacity=".28" d="M-260 -30Q-100 -260 198 0M-250 -10Q-100 -240 212 40"/>
 <circle cx="-160" cy="-110" r="4"/></g>${ridges}</svg>`;
}
const styles=`
*{box-sizing:border-box}
:root{--bg:#fff;--ink:#171832;--muted:#595e74;--line:#dadde9;--soft:#f5f5fc;--accent:#5241cf;color-scheme:light}
[data-theme=dark]{--bg:#101121;--ink:#f5f5ff;--muted:#b6bad0;--line:#383954;--soft:#1b1c34;--accent:#b7abff;color-scheme:dark}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,sans-serif}
[hidden]{display:none!important}
main{display:grid;grid-template-columns:minmax(0,1fr) minmax(470px,1.05fr);min-height:100dvh;padding:16px}
.scene{position:sticky;top:16px;height:calc(100dvh - 32px);min-height:570px;overflow:hidden;border-radius:24px;background:#141942;color:white;isolation:isolate}
.scene .horizon{position:absolute;inset:0;width:100%;height:100%;z-index:-1}
.scene h2{font-size:clamp(38px,min(4.7vw,7vh),84px);letter-spacing:-.062em;line-height:1.04;margin:0}
.scene h2 em{font-family:Georgia,serif;font-weight:400;color:#ffd7bd;letter-spacing:-.045em}
.scene header,.scene footer{position:absolute;inset:auto 8% 6%}
.scene header{top:14%;bottom:auto}
.scene footer{font-size:15px;max-width:380px;color:#efefff;text-shadow:0 1px 6px #10132a}
.scene footer strong{display:block;font-size:20px;margin-bottom:6px;letter-spacing:-.035em}
.pointer{position:absolute;left:20%;top:49%;display:flex;align-items:flex-start;transition:transform .35s ease-out}
.pointer+ .pointer{left:61%;top:66%;color:#231842}
.pointer span{background:#5441db;border:1px solid #ffffff88;border-radius:5px 16px 16px 16px;box-shadow:0 4px 16px #14143f33;font-size:14px;font-weight:600;margin-top:24px;padding:6px 15px;max-width:min(23vw,240px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pointer+.pointer span{background:#ffe6c9;max-width:13vw}
.pointer svg{filter:drop-shadow(0 3px 3px #0003)}
.brand{display:inline-flex;align-items:center;gap:10px;color:inherit;letter-spacing:-.055em;font-size:22px;font-weight:780}
.brand svg{width:36px;background:#5c49eb;border-radius:11px;padding:7px}
.entry{padding:14px 6%;display:flex;flex-direction:column;min-width:0}
.top,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.theme-picker,nav{font-size:13px;color:var(--muted)}
select{font:inherit;color:var(--ink);background:var(--soft);border-radius:9px;padding:8px;border:1px solid var(--line);margin-left:6px}
section{margin:auto;width:min(100%,425px);padding:42px 0;overflow-wrap:anywhere}
h1{font-size:clamp(31px,2.8vw,36px);letter-spacing:-.055em;line-height:1.1;margin:0 0 14px}
p,small{color:var(--muted);margin:0 0 24px;font-size:15px}
small{display:block;font-size:13px;margin:9px 0}
a{color:var(--accent);font-weight:630;text-decoration:none}
a:hover{text-decoration:underline}
label{display:block;margin:17px 0 0;font-size:14px;font-weight:600}
input,button{font:inherit;color:inherit}
input:not([type=checkbox],[type=radio]){display:block;margin:7px 0 0;width:100%;padding:13px 15px;border:1px solid var(--line);background:var(--bg);border-radius:11px;font-size:16px;font-weight:400;transition:border-color .2s,box-shadow .2s}
input::placeholder{color:var(--muted);opacity:.8}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
input:not([type=checkbox],[type=radio]):focus{outline:none;border-color:var(--accent);box-shadow:0 0 0 4px color-mix(in srgb,var(--accent) 14%,transparent)}
button,#checkout{display:block;width:100%;cursor:pointer;border:0;padding:15px;background:#5745dc;color:white;font-weight:650;font-size:15px;text-align:center;border-radius:11px;margin-top:23px;box-shadow:0 6px 16px #5148c225;transition:background .2s,transform .2s}
button:not(.secondary):after{content:'';display:inline-block;width:16px;height:14px;vertical-align:-2px;margin-left:14px;background:currentColor;clip-path:polygon(0 44%,80% 44%,48% 9%,57% 0,100% 50%,57% 100%,48% 91%,80% 56%,0 56%)}
button:hover,#checkout:hover{background:#4734c5;transform:translateY(-2px)}
button:disabled{opacity:.65;cursor:wait}
.secondary{background:var(--soft);color:var(--accent);margin-top:10px;box-shadow:none}
.secondary:hover{background:var(--soft)}
.subscription-offer,.plan,#terms,.private{display:block;padding:15px 17px;border:1px solid var(--line);background:var(--soft);border-radius:13px;font-size:14px;margin:18px 0}
.subscription-offer strong{color:var(--accent)}.subscription-offer small,.plan small{margin:5px 0 0}
.subscription-offer span{float:right;font-size:12px;line-height:22px}
.plan{cursor:pointer}.plan:has(:checked){border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}
input[type=radio],input[type=checkbox]{accent-color:var(--accent);width:18px;height:18px;vertical-align:middle;margin:0 8px 0 0}
#code{letter-spacing:.4em;font-size:24px}
#message:empty{display:none}#message{margin:15px 0;color:var(--ink);padding:12px;border-left:3px solid var(--accent);background:var(--soft)}
#step{font-size:12px;font-weight:750;color:var(--accent);letter-spacing:.09em;margin-bottom:18px}
#step:after{content:'';display:block;margin-top:10px;height:4px;background:linear-gradient(to right,var(--accent) var(--progress,33%),var(--line) 0);border-radius:4px}
nav{margin-top:24px}
@media(max-width:820px){
 main{display:flex;flex-direction:column;padding:0}
 .scene{position:relative;top:0;height:clamp(105px,20vh,188px);min-height:0;border-radius:0}
 .scene .horizon{object-fit:cover;height:180%;top:-56%}
 .pointer,.scene footer{display:none}
 .scene header{top:20%;left:6%;text-shadow:0 1px 14px #16143899}.scene h2{font-size:clamp(26px,6vw,40px)}
 .entry{padding:20px 6%}.brand{font-size:19px}.brand svg{width:31px}.theme-picker{margin:0;font-size:12px}section{padding:30px 0}
 .subscription-offer span{float:none;display:block}
}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
`;
function pointer(name,id,fill){
 return `<div class="pointer"><svg width="27" height="32" viewBox="0 0 27 32"><path d="M2 2L25 19L13 20L7 30Z" stroke="white" stroke-linejoin="round" stroke-width="2" fill="${fill}"/></svg><span id="${id}">${name}</span></div>`;
}
export function welcome(title,body,script){
 return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Nexas Remote</title><style>${styles}</style><script>${themeScript}</script></head>
 <body><main><div class="scene" aria-hidden="true">${horizon(0,true)}
 <header><h2>Remote support,<br><em>closer than ever.</em></h2></header>
 ${pointer('You','who','#5848df')}${pointer('Your team','team','#ffe6c9')}
 <footer><strong>One workspace for your devices</strong>See your Windows computers, invite technicians and start remote sessions from your browser.</footer></div>
 <div class="entry"><div class="top"><a class="brand" href="/"><svg viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="3"/><path d="M12 17v4M7 21h10"/></svg>Nexas Remote</a>${themePicker}</div>
 <section>${body}</section></div></main>
 <script>
 for(const [field,target] of [['name','who'],['person','who'],['company','team']]){
   const input=document.getElementById(field),label=document.getElementById(target);
   if(!input)continue;
   const fallback=label.textContent;
   input.addEventListener('input',()=>{label.textContent=input.value.trim()||fallback});
 }
 const scene=document.querySelector('.scene');
 if(matchMedia('(pointer:fine) and (prefers-reduced-motion:no-preference)').matches){
   const cursors=scene.querySelectorAll('.pointer');
   scene.onpointermove=e=>{const rect=scene.getBoundingClientRect();
     cursors.forEach((p,i)=>{const k=i ? -.05 : .09;p.style.transform='translate('+((e.clientX-rect.left-rect.width/2)*k)+'px,'+((e.clientY-rect.top-rect.height/2)*k)+'px)'})};
   scene.onpointerleave=()=>cursors.forEach(p=>p.style.transform='');
 }
 </script>${script}</body></html>`;
}
