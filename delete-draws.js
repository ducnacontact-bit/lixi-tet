import {enabled,rpc} from './supabase.js';

export default async function deleteDraws(p) {
  if (enabled) return rpc('delete',p,'lixi_admin_delete_api');
  const db = (await import('./db.js')).default;
  let deleted = 0;
  db.transaction(() => {
    if (p.all) {
      const snapshot = db.get('SELECT count(*) count, max(id) latest FROM draws');
      if (snapshot.count !== p.count || snapshot.latest !== p.latestId) return;
    }
    const rows = p.all ? db.all('SELECT id FROM draws') : db.all('SELECT id FROM draws WHERE id=?',[p.id]);
    const hasPayouts = db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='payouts'");
    for (const row of rows) {
      if (hasPayouts) db.run('DELETE FROM payouts WHERE draw_id=?',[row.id]);
      db.run('DELETE FROM draws WHERE id=?',[row.id]);
      deleted++;
    }
  });
  return {deleted};
}
