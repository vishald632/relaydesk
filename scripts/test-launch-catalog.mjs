import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {resolve} from 'node:path';
const root=resolve(import.meta.dirname,'..'),db=new DatabaseSync(':memory:');
try{
 const files=(await readdir(resolve(root,'drizzle'))).filter(n=>n.endsWith('.sql')).sort();
 for(const file of files.filter(n=>n<'0035_'))db.exec(await readFile(resolve(root,'drizzle',file),'utf8'));
 const before=db.prepare('SELECT * FROM subscription_plans ORDER BY id').all();
 db.exec(await readFile(resolve(root,'drizzle/0035_launch_catalog_candidate.sql'),'utf8'));
 const expected={
  "starter_regular_month_v2": [
    49900,
    "month",
    10,
    1,
    12
  ],
  "starter_regular_year_v2": [
    499000,
    "year",
    10,
    1,
    3
  ],
  "starter_launch_month_v2": [
    29900,
    "month",
    10,
    1,
    3
  ],
  "starter_launch_year_v2": [
    299000,
    "year",
    10,
    1,
    1
  ],
  "team_regular_month_v2": [
    99900,
    "month",
    25,
    3,
    12
  ],
  "team_regular_year_v2": [
    999000,
    "year",
    25,
    3,
    3
  ],
  "team_launch_month_v2": [
    49900,
    "month",
    25,
    3,
    3
  ],
  "team_launch_year_v2": [
    499000,
    "year",
    25,
    3,
    1
  ],
  "business_regular_month_v2": [
    249900,
    "month",
    75,
    10,
    12
  ],
  "business_regular_year_v2": [
    2499000,
    "year",
    75,
    10,
    3
  ],
  "business_launch_month_v2": [
    149900,
    "month",
    75,
    10,
    3
  ],
  "business_launch_year_v2": [
    1499000,
    "year",
    75,
    10,
    1
  ]
};
 for(const [id,[price,interval,devices,tech]] of Object.entries(expected)){
  const p=db.prepare('SELECT * FROM subscription_plans WHERE id=?').get(id);
  assert.ok(p);assert.equal(p.public,0);assert.equal(p.price_minor,price);assert.equal(p.billing_interval,interval);
  assert.equal(p.device_limit,devices);assert.equal(p.technician_limit,tech);assert.equal(p.trial_days,7);
 }
 const trial=db.prepare("SELECT * FROM subscription_plans WHERE id='trial_7d_v2'").get();
 assert.equal(trial.public,0);assert.equal(trial.device_limit,5);assert.equal(trial.technician_limit,1);assert.equal(trial.trial_days,7);assert.equal(trial.price_minor,0);
 for(const p of before)assert.deepEqual(db.prepare('SELECT * FROM subscription_plans WHERE id=?').get(p.id),p);
 console.log('Unpublished launch catalog: all 12 prices, free trial capacity and unchanged legacy plans verified.');
}finally{db.close()}
