import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {getTableConfig} from 'drizzle-orm/sqlite-core';
import * as schema from '../db/schema.ts';

const directory = new URL('../drizzle/', import.meta.url);
const database = new DatabaseSync(':memory:');
for (const name of readdirSync(directory).filter(name => name.endsWith('.sql')).sort()) {
  database.exec(readFileSync(new URL(name, directory), 'utf8'));
}
const tables = new Map(Object.values(schema).map(table => {
  const config = getTableConfig(table);
  return [config.name, config.columns.map(column => column.name).sort()];
}));
const deployed = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
assert.deepEqual([...tables.keys()].sort(), deployed.map(row => row.name), 'Schema declarations differ from migrated SQL tables');
for (const {name} of deployed) {
  const columns = database.prepare('SELECT name FROM pragma_table_info(?)').all(name).map(row => row.name).sort();
  assert.deepEqual(tables.get(name), columns, 'Schema declarations differ for ' + name);
}
assert.equal(database.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
assert.deepEqual(database.prepare('PRAGMA foreign_key_check').all(), []);
database.close();
console.log('Schema table and column parity verified for ' + deployed.length + ' tables.');
