// This test covers the boundary between a historical dashboard review and new source.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {checkReviewSource,deployReview,normalizedHash} from './dashboard-review.mjs';

const root=resolve(import.meta.dirname,'..');
// These are the unchanged review inputs from the verified pre-2.6.26 main commit.
const pins={
 'docs/releases/dashboard-review-pricing-assets-candidate.json':'087577d4c8dae5262c54a0cf2ca922fe7d87528bf9261dcd347398402af3930b',
 'scripts/dashboard-review.mjs':'ebca504c7a639f57fa6ec1a99cc3d8f2f21e63d4a80e3f1912b04603e1fb23de',
 'scripts/test-dashboard-review.mjs':'d7cebe857229101eab35237a2b10c4ea0734400767c26115b860451c51fb04e7'
};
for(const [path,expected] of Object.entries(pins)){
 assert.equal(normalizedHash(await readFile(resolve(root,path),'utf8')),expected,'Historical review input changed: '+path);
}
const historicalDrift=error=>error?.code==='ERR_ASSERTION'&&/^Review source differs: /.test(error.message);
await assert.rejects(checkReviewSource(root),historicalDrift);
let remoteCalls=0;
const neverRemote=async()=>{remoteCalls++;throw Error('Unexpected remote call');};
await assert.rejects(deployReview({root,run:neverRemote,fetcher:neverRemote}),historicalDrift);
assert.equal(remoteCalls,0,'Historical review source drift must stop before cloud calls');
console.log('Historical dashboard review remains immutable and rejects newer source before cloud access. Full historical fixture runs against its exact commit in CI.');
