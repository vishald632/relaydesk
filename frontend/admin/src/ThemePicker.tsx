import {useEffect, useState} from 'react';
export function ThemePicker() {
  const [choice,setChoice]=useState(()=>typeof document==='undefined'?'system':document.documentElement.dataset.themeChoice || 'system');
  useEffect(()=>{const sync=()=>setChoice(document.documentElement.dataset.themeChoice || 'system');window.addEventListener('storage',sync);window.addEventListener('relaydesk:theme',sync);return()=>{window.removeEventListener('storage',sync);window.removeEventListener('relaydesk:theme',sync)}},[]);
  return <label className="theme-picker">Theme<select aria-label="Theme" data-theme-picker value={choice} onChange={event=>{setChoice(event.target.value);window.dispatchEvent(new CustomEvent('relaydesk:theme',{detail:event.target.value}))}}><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label>;
}
