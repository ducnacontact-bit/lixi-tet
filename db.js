import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbPath = path.join(__dirname, 'lixi-tet.sqlite');
const SQL = await initSqlJs({ locateFile: file => path.join(__dirname, 'node_modules', 'sql.js', 'dist', file) });
const database = fs.existsSync(dbPath) ? new SQL.Database(fs.readFileSync(dbPath)) : new SQL.Database();

function save() { fs.writeFileSync(dbPath, Buffer.from(database.export())); }
function all(sql, params = []) { const statement = database.prepare(sql); statement.bind(params); const rows = []; while (statement.step()) rows.push(statement.getAsObject()); statement.free(); return rows; }
function get(sql, params = []) { return all(sql, params)[0]; }
let inTransaction = false;
function run(sql, params = []) { database.run(sql, params); if (!inTransaction) save(); }
function exec(sql) { database.run(sql); save(); }
function transaction(callback) { database.exec('BEGIN'); inTransaction = true; try { callback(); database.exec('COMMIT'); inTransaction = false; save(); } catch (error) { database.exec('ROLLBACK'); inTransaction = false; throw error; } }
function prepare(sql) { return { all: (...params) => all(sql, params), get: (...params) => get(sql, params), run: (...params) => run(sql, params) }; }

exec(`CREATE TABLE IF NOT EXISTS rewards (id INTEGER PRIMARY KEY AUTOINCREMENT, amount INTEGER NOT NULL, title TEXT NOT NULL, message TEXT NOT NULL, stock INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS fortunes (id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, icon TEXT NOT NULL, title TEXT NOT NULL, text TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP); CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL, provider_id TEXT NOT NULL, email TEXT, name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE(provider, provider_id)); CREATE TABLE IF NOT EXISTS draws (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, item_id INTEGER NOT NULL, item_title TEXT NOT NULL, item_value TEXT NOT NULL, user_id INTEGER, ip_address TEXT, device_id TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);`);
try { exec('ALTER TABLE draws ADD COLUMN user_id INTEGER'); } catch {}
try { exec('ALTER TABLE draws ADD COLUMN ip_address TEXT'); } catch {}
try { exec('ALTER TABLE draws ADD COLUMN device_id TEXT'); } catch {}
try { exec('ALTER TABLE draws ADD COLUMN blessing TEXT'); } catch {}
try { exec('ALTER TABLE draws ADD COLUMN envelope_tag TEXT'); } catch {}
try { exec('ALTER TABLE draws ADD COLUMN unlocked INTEGER NOT NULL DEFAULT 0'); } catch {}
try { exec('ALTER TABLE users ADD COLUMN email TEXT'); } catch {}
if (!get('SELECT COUNT(*) AS count FROM rewards').count) transaction(() => { [[6868000,'Đại cát đại lợi','Lộc xuân gõ cửa, mọi dự định đều có người đồng hành.',20],[2026000,'Vạn sự như ý','Một năm mới nhẹ nhàng mà rực rỡ đang chờ bạn.',50],[888000,'Phát tài phát lộc','Cơ hội mới đang mở ra. Hãy mạnh dạn bước tới.',80],[686000,'Lộc lá đầy nhà','Gia đình ấm áp, công việc hanh thông, niềm vui mỗi ngày.',100],[168000,'Nhất lộ phát','Khởi đầu thuận lợi, một lựa chọn dũng cảm tạo đà cả năm.',150]].forEach(row => database.run('INSERT INTO rewards (amount,title,message,stock) VALUES (?,?,?,?)', row)); });
if (!get('SELECT COUNT(*) AS count FROM fortunes').count) transaction(() => { [['Công danh','☀','Quẻ Khai Môn','Cánh cửa mới đang mở. Chủ động nhận việc khó và tiếng nói của bạn sẽ được lắng nghe.'],['Tình duyên','♥','Quẻ Hồng Hỷ','Sự chân thành kéo mọi người lại gần nhau. Một cuộc gặp tình cờ có thể thành kỷ niệm đẹp.'],['Tài lộc','◈','Quẻ Kim Ngọc','Tài lộc đến từ sự bền bỉ. Giữ vững kế hoạch và đừng bỏ qua những khoản nhỏ.'],['Sức khỏe','☘','Quẻ Trường An','Cơ thể cần được lắng nghe. Ngủ đủ, đi bộ nhiều hơn và dành thời gian cho điều khiến bạn vui.'],['Gia đạo','✦','Quẻ Đoàn Viên','Bình an nằm ở những bữa cơm chung. Hãy là người bắt đầu một cuộc trò chuyện ấm áp.'],['Xuất hành','✈','Quẻ Thiên Lý','Một hành trình mới đem đến góc nhìn mới. Đi xa để trở về với nhiều cảm hứng hơn.']].forEach(row => database.run('INSERT INTO fortunes (category,icon,title,text) VALUES (?,?,?,?)', row)); });

export default { all, get, run, exec, transaction, prepare };
