import type {ReactNode} from 'react';
export function MetricCard({label,value,detail,tone='neutral'}:{label:string;value:number|string;detail:string;tone?:string}){
 return <section className={`card workspace-metric tone-${tone}`}><span className="metric-label">{label}</span><strong>{value}</strong><span className="metric-detail">{detail}</span></section>;
}
export function SectionHeading({eyebrow,title,description,action}:{eyebrow?:string;title:string;description?:string;action?:ReactNode}){
 return <div className="workspace-section-heading"><div>{eyebrow&&<span className="eyebrow">{eyebrow}</span>}<h2>{title}</h2>{description&&<p className="muted">{description}</p>}</div>{action}</div>;
}
export function WorkspaceTabs({label,items,current,onSelect}:{label:string;items:Array<{id:string;label:string}>;current:string;onSelect:(id:string)=>void}){
 return <nav className="workspace-tabs" aria-label={label}>{items.map(item=><button type="button" key={item.id} aria-current={item.id===current?'page':undefined} onClick={()=>onSelect(item.id)}>{item.label}</button>)}</nav>;
}
