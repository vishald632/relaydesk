// Policy validation is kept independent of authentication and persistence.
function ipv4(value){return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)&&value.split('.').every(part=>Number(part)<=255&&!/^0\d/.test(part));}
function ipv6(value){if(!value.includes(':')||!/^[0-9a-f:.]+$/i.test(value))return false;try{return Boolean(new URL('http://['+value+']/').hostname)}catch{return false}}
export function validateSecurityPolicy(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Enter a valid security policy.');
 const timeout=typeof value.sessionTimeoutMinutes==='string'&&/^\d+$/.test(value.sessionTimeoutMinutes)?Number(value.sessionTimeoutMinutes):value.sessionTimeoutMinutes;
 if(!Number.isInteger(timeout)||timeout<5||timeout>720)throw Error('Session timeout must be a whole number from 5 to 720 minutes.');
 if(typeof value.ipAllowlist!=='string'||value.ipAllowlist.length>4096)throw Error('Enter at most 50 IP addresses or IPv4 networks.');
 const entries=value.ipAllowlist.split(/[\s,]+/).filter(Boolean);
 if(entries.length>50)throw Error('Enter at most 50 IP addresses or IPv4 networks.');
 for(const entry of entries){
  const parts=entry.split('/');
  const valid=parts.length===1?(ipv4(entry)||ipv6(entry)):parts.length===2&&ipv4(parts[0])&&/^(?:[0-9]|[12][0-9]|3[0-2])$/.test(parts[1]);
  if(!valid)throw Error('Invalid IP entry: '+entry.slice(0,100)+'. Use an exact IPv4/IPv6 address or an IPv4 CIDR network.');
 }
 return {sessionTimeoutMinutes:timeout,ipAllowlist:[...new Set(entries)].join(',')};
}
