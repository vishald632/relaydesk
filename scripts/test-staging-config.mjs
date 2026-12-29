import assert from 'node:assert/strict';
import {assertStagingConfig,stagingConfig} from './deploy-staging.mjs';
const valid=stagingConfig({name:'relaydesk-staging-2535-a1b2c3d4',databaseId:'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',url:'https://relaydesk-staging-2535-a1b2c3d4.example.workers.dev'});
for(const alter of [
 c=>c.name='relaydesk-production',
 c=>c.d1_databases[0].database_id='218502ec-d2cd-4fc5-90f0-1de61e8397bd',
 c=>c.d1_databases[0].database_name='relaydesk-production',
 c=>c.r2_buckets[0].bucket_name='relaydesk-production',
 c=>c.routes.push({pattern:'support.printnexas.com',custom_domain:true}),
 c=>c.vars.PUBLIC_APP_URL='https://support.printnexas.com',
 c=>c.vars.PUBLIC_SIGNUP_ENABLED='true',
 c=>c.vars.RESEND_API_KEY='unexpected-key',
 c=>c.account_id='unexpected-account',
 c=>c.assets.directory='dist/server',
 c=>c.env={production:{}}
]){const changed=structuredClone(valid);alter(changed);assert.throws(()=>assertStagingConfig(changed));}
assert.doesNotThrow(()=>assertStagingConfig(valid));
console.log('Staging isolation passed: production names/IDs/routes/origin, signup, credentials and config environments rejected.');
