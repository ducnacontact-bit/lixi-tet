import fs from 'node:fs';
import initSqlJs from 'sql.js';
import { rpc } from './supabase.js';

const SQL = await initSqlJs();
const source = new SQL.Database(fs.readFileSync(new URL('./lixi-tet.sqlite', import.meta.url)));
const snapshot = {};
for (const table of ['users','rewards','fortunes','draws']) {
  const rows = source.prepare('SELECT * FROM ' + table + ' ORDER BY id');
  snapshot[table] = [];
  while (rows.step()) snapshot[table].push(rows.getAsObject());
  rows.free();
}
source.close();
for (const field of ['user_id','device_id']) {
  const keys = snapshot.draws.filter(d => d.type === 'lixi' && d[field] != null).map(d => d[field]);
  if (keys.length !== new Set(keys).size) throw Error('Trùng lượt nhận theo ' + field);
}
const counts = Object.fromEntries(Object.entries(snapshot).map(([name,rows]) => [name,rows.length]));
console.log('SQLite:', counts);
if (process.argv.includes('--apply')) {
  const result = await rpc('import', snapshot);
  for (const key of Object.keys(counts)) {
    if (result[key] !== counts[key]) throw Error('Kiểm tra lại bảng ' + key);
  }
  console.log('Supabase:', result);
} else console.log('Kiểm tra xong. Chưa gửi dữ liệu.');
