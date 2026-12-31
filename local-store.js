import db from './db.js';

// Local development only. Supabase implements the same operations in supabase.sql.
export default function local(op, p = {}) {
  const {user, device, ip, id} = p;
  switch (op) {
    case 'login':
      db.run('INSERT INTO users(provider,provider_id,email,name) VALUES(?,?,?,?) ON CONFLICT(provider,provider_id) DO UPDATE SET email=excluded.email,name=excluded.name',
        [p.provider,p.providerId,p.email,p.name]);
      return db.get('SELECT * FROM users WHERE provider=? AND provider_id=?',[p.provider,p.providerId]);
    case 'rewards':
    case 'fortunes':
      return db.all('SELECT * FROM ' + op + (p.all ? '' : ' WHERE active=1') + ' ORDER BY id');
    case 'preview': return db.get('SELECT * FROM rewards WHERE id=? AND active=1',[id]);
    case 'history': return db.all(`SELECT d.type,d.item_title,d.item_value,d.created_at,r.message reward_message,
      u.name user_name,u.provider user_provider FROM draws d LEFT JOIN users u ON u.id=d.user_id
      LEFT JOIN rewards r ON d.type='lixi' AND r.id=d.item_id ORDER BY d.id DESC LIMIT 10`);
    case 'reward': {
      if (db.get("SELECT 1 FROM draws WHERE type='lixi' AND unlocked=0 AND (user_id=? OR device_id=?)",[user,device])) return {error:'duplicate'};
      const gift = db.get('SELECT * FROM rewards WHERE active=1 AND stock>0 ORDER BY random() LIMIT 1');
      if (!gift) return {error:'empty'};
      db.transaction(() => {
        db.run('UPDATE rewards SET stock=stock-1 WHERE id=?',[gift.id]);
        db.run('INSERT INTO draws(type,item_id,item_title,item_value,user_id,ip_address,device_id,blessing,envelope_tag) VALUES(?,?,?,?,?,?,?,?,?)',
          ['lixi',gift.id,gift.title,String(gift.amount),user,ip,device,p.blessing,p.tag]);
      });
      return gift;
    }
    case 'fortune': {
      if (db.get("SELECT COUNT(*) n FROM draws WHERE type='fortune' AND ip_address=? AND datetime(created_at)>=datetime('now','-1 hour')",[ip]).n >= 15) return {error:'limit'};
      const item = db.get('SELECT * FROM fortunes WHERE active=1 AND id=?',[id]);
      if (!item) return {error:'missing'};
      db.run('INSERT INTO draws(type,item_id,item_title,item_value,user_id,ip_address,device_id) VALUES(?,?,?,?,?,?,?)',
        ['fortune',id,item.title,item.category,user,ip,device]);
      return item;
    }
    case 'stats': return db.get('SELECT (SELECT count(*) FROM rewards) rewards,(SELECT count(*) FROM fortunes) fortunes,(SELECT count(*) FROM draws) draws,(SELECT coalesce(sum(stock),0) FROM rewards) remaining');
    case 'draws': return db.all('SELECT d.*,u.provider,u.email,u.name FROM draws d LEFT JOIN users u ON u.id=d.user_id ORDER BY d.id DESC');
    case 'clear': {
      const current = db.get('SELECT COUNT(*) count,MAX(id) latestId FROM draws');
      if (current.count !== p.count || current.latestId !== p.latestId) return false;
      db.run("UPDATE draws SET unlocked=1 WHERE type='lixi' AND unlocked=0");
      return true;
    }
    case 'delete':
      if (!db.get('SELECT id FROM draws WHERE id=?',[id])) return false;
      db.run('DELETE FROM draws WHERE id=?',[id]);
      return true;
    case 'unlock': {
      const row = db.get("SELECT id FROM draws WHERE id=? AND type='lixi'",[id]);
      if (!row) return false;
      db.run('UPDATE draws SET unlocked=1 WHERE id=?',[id]);
      return true;
    }
    case 'saveReward':
    case 'saveFortune': {
      const table = op === 'saveReward' ? 'rewards' : 'fortunes';
      const fields = table === 'rewards' ? ['amount','title','message','stock','active'] : ['category','icon','title','text','active'];
      const values = fields.map(k => p[k]);
      if (!id) db.run('INSERT INTO ' + table + ' (' + fields.join(',') + ') VALUES (?,?,?,?,?)',values);
      else {
        if (!db.get('SELECT id FROM ' + table + ' WHERE id=?',[id])) return false;
        db.run('UPDATE ' + table + ' SET ' + fields.map(k=>k+'=?').join(',') + ' WHERE id=?',[...values,id]);
      }
      return true;
    }
    default: throw Error('Unknown storage operation');
  }
}
