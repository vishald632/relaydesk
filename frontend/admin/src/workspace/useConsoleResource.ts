import {useEffect,useState} from 'react';
import type {DashboardController} from '../types';
export function useConsoleResource<T>(controller:DashboardController|null,active:boolean,load:(controller:DashboardController,signal?:AbortSignal)=>Promise<T>){
 const [state,setState]=useState<{data:T|null;loading:boolean;error:string}>({data:null,loading:true,error:''});
 const [revision,setRevision]=useState(0);
 useEffect(()=>{
  if(!active||!controller)return;
  const abort=new AbortController();setState({data:null,loading:true,error:''});
  void load(controller,abort.signal).then(data=>{if(!abort.signal.aborted)setState({data,loading:false,error:''})}).catch(error=>{if(!abort.signal.aborted)setState({data:null,loading:false,error:error instanceof Error?error.message:'Platform status is unavailable.'})});
  return()=>abort.abort();
 },[controller,active,load,revision]);
 return {...state,refresh:()=>{setState({data:null,loading:true,error:''});setRevision(value=>value+1)}};
}
