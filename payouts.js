import {enabled, rpc} from './supabase.js';

let database;
export default async function payouts(op, p = {}) {
  if (enabled) return rpc(op, p, ['list','archive'].includes(op) ? 'lixi_payout_admin_api' : ['submitQr','getQr'].includes(op) ? 'lixi_payout_qr_api' : 'lixi_payout_api');
  if (!database) {
    database = (await import('./db.js')).default;
    database.exec(`CREATE TABLE IF NOT EXISTS payouts (
      draw_id INTEGER PRIMARY KEY REFERENCES draws(id), bank TEXT NOT NULL,
      account TEXT NOT NULL, holder TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
      reference TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, paid_at TEXT)`);
    if (!database.all('PRAGMA table_info(payouts)').some(row => row.name === 'qr_image')) database.exec('ALTER TABLE payouts ADD COLUMN qr_image TEXT');
    if (!database.all('PRAGMA table_info(payouts)').some(row => row.name === 'archived')) database.exec('ALTER TABLE payouts ADD COLUMN archived INTEGER NOT NULL DEFAULT 0');
  }
  if (op === 'mine' || op === 'list') return database.all(`SELECT d.id, d.item_title, d.item_value,
    u.name, u.email, p.bank, p.account, p.holder, p.status, p.reference, p.paid_at
    FROM draws d LEFT JOIN payouts p ON p.draw_id=d.id LEFT JOIN users u ON u.id=d.user_id
    WHERE d.type='lixi' ${op === 'mine' ? 'AND d.user_id=?' : 'AND p.draw_id IS NOT NULL AND p.archived=0'} ORDER BY d.id DESC`, op === 'mine' ? [p.user] : []);
  if (op === 'archive') {
    if (!database.get('SELECT draw_id FROM payouts WHERE draw_id=? AND archived=0',[p.id])) return false;
    database.run('UPDATE payouts SET archived=1 WHERE draw_id=?',[p.id]);
    return true;
  }
  if (op === 'submit') {
    if (!database.get("SELECT id FROM draws WHERE id=? AND user_id=? AND type='lixi'", [p.id,p.user])) return false;
    database.run('INSERT OR IGNORE INTO payouts(draw_id,bank,account,holder) VALUES(?,?,?,?)', [p.id,p.bank,p.account,p.holder]);
    return true;
  }
  if (op === 'submitQr') {
    if (!database.get("SELECT id FROM draws WHERE id=? AND user_id=? AND type='lixi'",[p.id,p.user])) return false;
    database.run("INSERT OR IGNORE INTO payouts(draw_id,bank,account,holder,qr_image) VALUES(?,'QR_UPLOAD','',?,?)",[p.id,p.holder,p.image]);
    return true;
  }
  if (op === 'getQr') return database.get('SELECT qr_image FROM payouts WHERE draw_id=?',[p.id]) || null;
  if (op === 'paid') {
    if (!database.get("SELECT draw_id FROM payouts WHERE draw_id=? AND status='pending'", [p.id])) return false;
    database.run("UPDATE payouts SET status='paid',reference=?,paid_at=CURRENT_TIMESTAMP WHERE draw_id=? AND status='pending'", [p.reference,p.id]);
    return true;
  }
  throw Error('Unknown payout operation');
}
