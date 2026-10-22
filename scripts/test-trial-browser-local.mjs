import {spawn} from 'node:child_process';
import {setTimeout} from 'node:timers/promises';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {checkTrialOnboarding} from './trial-onboarding-browser-check.mjs';
await mkdir('test-results',{recursive:true});
const server=spawn(process.execPath,['scripts/saas-browser-server.mjs'],{stdio:'ignore'});
let ready=false;for(let i=0;i<80;i++){try{ready=(await fetch('http://127.0.0.1:4178/')).ok;if(ready)break}catch{}await setTimeout(250)}
if(!ready){server.kill();throw Error('Local fixture did not start')}
const browser=await chromium.launch({headless:true,executablePath:process.env.RELAYDESK_BROWSER_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage','--no-zygote','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
try{await checkTrialOnboarding(browser,'chromium')}finally{await browser.close();server.kill()}
