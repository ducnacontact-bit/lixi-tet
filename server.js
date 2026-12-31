import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import dns from 'dns';
import path from 'path';
import { readFile } from 'fs/promises';
import { fileURLToPath } from 'url';
import { randomUUID } from 'crypto';
import {enabled, rpc, checkConfig, SupabaseStore} from './supabase.js';
import payouts from './payouts.js';
import deleteDraws from './delete-draws.js';
import {validQrImage} from './qr-upload.js';
import {readBankQr} from './bank-qr.js';

if (process.env.VERCEL && !enabled) throw Error('Set DB_DRIVER=supabase on Vercel');
if (enabled) {
  checkConfig();
  if (!process.env.SESSION_SECRET || !process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD === 'tet2026')
    throw Error('Set SESSION_SECRET and a private ADMIN_PASSWORD before switching to Supabase');
}
const store = enabled ? rpc : (await import('./local-store.js')).default;
const route = handler => (req,res,next) => Promise.resolve(handler(req,res)).catch(next);

// Prefer IPv4 on local Windows/WARP setups where IPv6 can make fetch fail.
dns.setDefaultResultOrder('ipv4first');

// Vercel bundles project files under the function working directory. Using
// process.cwd() also keeps the same paths when the app runs locally.
const assetRoot = process.cwd();

const app = express();
const port = process.env.PORT || 5500;
const normalizePrefix = value => {
  const prefix = String(value || '').trim();
  if (!prefix || prefix === '/') return '';
  const path = '/' + prefix.replace(/^\/+|\/+$/g, '');
  return /^(?:\/[a-zA-Z0-9_-]+)+$/.test(path) ? path : '';
};
const configuredPrefix = normalizePrefix(process.env.APP_BASE_PATH);
const adminUser = process.env.ADMIN_USER || 'admin';
const adminPassword = process.env.ADMIN_PASSWORD || 'tet2026';
const callbackUrls = {
  google: process.env.GOOGLE_CALLBACK_URL || `http://localhost:${port}${configuredPrefix}/auth/callback/google`,
  facebook: process.env.FACEBOOK_CALLBACK_URL || `http://localhost:${port}${configuredPrefix}/auth/callback/facebook`
};

app.use(express.json({limit:'2mb'}));
app.use(express.urlencoded({ extended: false }));
if (process.env.VERCEL) app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use((req,res,next) => { res.setHeader('X-Content-Type-Options','nosniff'); next(); });
app.use((req, res, next) => {
  const forwarded = normalizePrefix(req.headers['x-forwarded-prefix']);
  const allowed = [configuredPrefix, '/lixi-tet'].filter(Boolean);
  const match = allowed.find(prefix => req.path === prefix || req.path.startsWith(prefix + '/'));
  req.basePath = match || (allowed.includes(forwarded) ? forwarded : '');
  if (!match) return next();
  if (req.url === match && req.method === 'GET') return res.redirect(308, match + '/');
  req.url = req.url.slice(match.length) || '/';
  next();
});
// Never serve database files, server sources or local profiles.
for (const file of ['index.html','app.js','styles.css','ui-refresh.css','admin.html','admin.js','admin.css']) {
  app.get(file === 'index.html' ? ['/', '/index.html'] : '/' + file, (req,res) => {
    res.setHeader('Cache-Control', file.endsWith('.html') ? 'no-store' : 'public, max-age=3600, must-revalidate');
    if (file.endsWith('.html')) {
      return readFile(path.join(assetRoot,file), 'utf8').then(html => {
        const basePath = req.basePath || configuredPrefix || '';
        res.type('html').send(html.replace('<base href="./" />', `<base href="${basePath}/" />`));
      }).catch(error => res.status(500).send(error.message));
    }
    res.sendFile(path.join(assetRoot,file));
  });
}
app.use('/public', express.static(path.join(assetRoot,'public'), {maxAge:'1d'}));
app.use('/video', express.static(path.join(assetRoot,'public','video'), {maxAge:'1d'}));
app.use('/audio', express.static(path.join(assetRoot, 'public', 'audio'), {maxAge:'1d'}));
app.use('/images', express.static(path.join(assetRoot, 'public', 'images'), {maxAge:'1d'}));

app.use(session({ store: enabled ? new SupabaseStore() : undefined, secret: process.env.SESSION_SECRET || 'lixi-tet-local-secret', resave: false, saveUninitialized: false, cookie: { maxAge: 86400000, httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' } }));

const getIp = (req) => (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim().replace('::ffff:', '');
const getCookie = (req, name) => (req.headers.cookie || '').split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))?.slice(name.length + 1);
const getDeviceId = (req, res) => { let deviceId = getCookie(req, 'lixi_device_id'); if (!deviceId || !/^[0-9a-f-]{36}$/i.test(deviceId)) { deviceId = randomUUID(); res.cookieValue = deviceId; res.setHeader('Set-Cookie', `lixi_device_id=${deviceId}; Max-Age=31536000; Path=/; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`); } return deviceId; };
const requireUser = (req, res, next) => req.session.user ? next() : res.status(401).json({ message: 'Vui lÄ‚Â²ng Ă„â€˜Ă„Æ’ng nhĂ¡ÂºÂ­p bĂ¡ÂºÂ±ng Google hoĂ¡ÂºÂ·c Facebook trĂ†Â°Ă¡Â»â€ºc.' });
const oauthConfig = {
  google: { client: process.env.GOOGLE_CLIENT_ID, secret: process.env.GOOGLE_CLIENT_SECRET, authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid email profile' },
  // `email` is currently rejected by this Facebook app. Request the basic
  // profile so OAuth can complete; email remains optional in the local user.
  facebook: { client: process.env.FACEBOOK_APP_ID, secret: process.env.FACEBOOK_APP_SECRET, authorize: 'https://www.facebook.com/v19.0/dialog/oauth', token: 'https://graph.facebook.com/v19.0/oauth/access_token', scope: 'public_profile' }
};

const requireAdmin = (req, res, next) => req.session.admin ? next() : res.status(401).json({ message: 'BĂ¡ÂºÂ¡n chĂ†Â°a Ă„â€˜Ă„Æ’ng nhĂ¡ÂºÂ­p admin.' });

for (const op of ['rewards','fortunes']) {
  app.get('/api/' + op, route(async (req,res) => res.json(await store(op))));
}
app.get('/api/history', route(async (req,res) => {
  const rows = await store('history');
  // Older Supabase RPCs return the sender's blessing and no reward ID.
  const needsLookup = rows.some(row => row.type === 'lixi' && !Object.hasOwn(row, 'reward_message'));
  const gifts = needsLookup ? await store('rewards', {all:true}) : [];
  res.json(rows.map(({blessing, ...row}) => {
    if (row.type === 'lixi' && !Object.hasOwn(row, 'reward_message')) {
      const matches = gifts.filter(gift => gift.title === row.item_title &&
        Number(gift.amount) === Number(row.item_value));
      row.reward_message = matches.length === 1 ? matches[0].message : null;
    }
    return row;
  }));
}));
// Only public reward details belong in a Facebook preview.
const shareOriginUrl = process.env.SHARE_ORIGIN ? new URL(process.env.SHARE_ORIGIN) : null;
const shareOrigin = shareOriginUrl ? shareOriginUrl.origin : '';
const sharePrefix = shareOriginUrl ? normalizePrefix(shareOriginUrl.pathname) : '';
app.get('/share/reward/:id', route(async (req, res) => {
  if (!/^(sample|[0-9]{1,9})$/.test(req.params.id)) return res.redirect(req.basePath || configuredPrefix || '/');
  const item = req.params.id === 'sample'
    ? { title: 'Lộc đầu xuân · Bản thử', amount: 50000, message: 'Chúc bạn năm mới bình an, vạn sự như ý!' }
    : await store('preview',{id:Number(req.params.id)});
  if (!item) return res.redirect(req.basePath || configuredPrefix || '/');
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const title = escape(item.title + ' · ' + item.amount.toLocaleString('vi-VN') + 'đ');
  const message = escape(item.message);
  const origin = escape(shareOrigin || req.protocol + '://' + req.get('host'));
  const basePath = req.basePath || configuredPrefix || sharePrefix || '';
  res.type('html').send(`<!doctype html><html lang="vi"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${title} · Lộc Đầu Xuân</title>
    <link rel="icon" type="image/svg+xml" sizes="any" href="${basePath}/images/dinh-mui-2027.svg">
    <link rel="apple-touch-icon" type="image/png" sizes="180x180" href="${basePath}/images/lixi-180.png" />
    <link rel="icon" type="image/png" sizes="192x192" href="${basePath}/images/lixi-192.png" />
    <link rel="icon" type="image/png" sizes="512x512" href="${basePath}/images/lixi-512.png" />
    <meta property="og:type" content="website">
    <meta property="og:url" content="${origin}${basePath}${escape(req.path)}">
    <meta property="og:image" content="${origin}${basePath}/images/bo-background-li-xi-tet/02-envelope-background.png">
    <meta property="og:title" content="${title} · Lộc Đầu Xuân">
    <meta property="og:description" content="${message}">
    <link rel="stylesheet" href="${basePath}/ui-refresh.css?v=2027-32"></head>
    <body class="shared-gift"><main><p>ĐINH MÙI 2027</p><h1>${title}</h1>
    <p>${message}</p><a href="${basePath || '/'}">Hái lộc đầu xuân →</a></main></body></html>`);
}));
app.get('/api/auth/me', (req, res) => {
  if (req.session.user) getDeviceId(req, res);
  res.json({ authenticated: Boolean(req.session.user), user: req.session.user || null, shareOrigin });
});
app.post('/api/auth/logout', (req, res) => { req.session.destroy(error => { if (error) return res.status(500).json({ message: 'KhÄ‚Â´ng thĂ¡Â»Æ’ Ă„â€˜Ă„Æ’ng xuĂ¡ÂºÂ¥t lÄ‚Âºc nÄ‚Â y.' }); res.clearCookie('connect.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' }); res.json({ ok: true }); }); });

async function saveOAuthUser(provider, profile, req, res) {
  const user = await store('login', {provider,providerId:String(profile.id),email:profile.email || null,name:profile.name || null});
  req.session.user = { id: user.id, provider, providerId: profile.id, email: profile.email, name: profile.name };
  const callbackPath = new URL(callbackUrls[provider]).pathname;
  const routeSuffix = '/auth/callback/' + provider;
  const callbackPrefix = callbackPath.endsWith(routeSuffix)
    ? normalizePrefix(callbackPath.slice(0, -routeSuffix.length))
    : '';
  res.redirect((req.basePath || callbackPrefix || configuredPrefix) + '/');
}
app.get('/auth/:provider', route(async (req, res) => {
  const provider = req.params.provider; const config = oauthConfig[provider];
  if (!config) return res.status(404).send('OAuth provider khÄ‚Â´ng hĂ¡Â»Â£p lĂ¡Â»â€¡.');
  if (!process.env.VERCEL && process.env.DEV_MOCK_OAUTH === 'true' && callbackUrls[provider].includes('localhost')) return saveOAuthUser(provider, { id: `mock-${provider}-1`, email: `demo@${provider}.local`, name: `Demo ${provider}` }, req, res);
  if (!config.client || !config.secret) return res.status(503).send('ChĂ†Â°a cĂ¡ÂºÂ¥u hÄ‚Â¬nh OAuth provider.');
  const state = randomUUID();
  req.session.oauthState = state;
  const callback = callbackUrls[provider];
  const params = new URLSearchParams({ client_id: config.client, redirect_uri: callback, response_type: 'code', scope: config.scope, state });
  await new Promise((resolve, reject) => req.session.save(error => error ? reject(error) : resolve()));
  res.setHeader('Set-Cookie', `oauth_state=${state}; Max-Age=600; Path=/; HttpOnly; SameSite=Lax${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  res.redirect(`${config.authorize}?${params}`);
}));
app.get('/auth/callback/:provider', async (req, res) => {
  try { const provider = req.params.provider; const config = oauthConfig[provider]; const expectedState = req.session.oauthState || getCookie(req, 'oauth_state'); if (!config || !req.query.code || !req.query.state || req.query.state !== expectedState) return res.status(400).send('OAuth state/code khÄ‚Â´ng hĂ¡Â»Â£p lĂ¡Â»â€¡.');
    const callback = callbackUrls[provider]; const tokenParams = new URLSearchParams({ client_id:config.client, client_secret:config.secret, code:req.query.code, redirect_uri:callback, grant_type:'authorization_code' }); const tokenResponse = provider === 'facebook' ? await fetch(`${config.token}?${tokenParams}`) : await fetch(config.token, { method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'}, body:tokenParams }); const token = await tokenResponse.json(); if (!token.access_token) { const detail = token.error?.message || token.error_description || 'Facebook khĂ´ng tráº£ vá» access token.'; return res.status(401).send(`OAuth Facebook lá»—i: ${detail}`); }
    req.session.oauthState = null; const profileUrl = provider === 'google' ? `https://www.googleapis.com/oauth2/v3/userinfo?access_token=${token.access_token}` : `https://graph.facebook.com/me?fields=id,name,email&access_token=${token.access_token}`; const profileResponse = await fetch(profileUrl); const profile = await profileResponse.json(); if (!profileResponse.ok || !(profile.sub || profile.id)) return res.status(401).send('KhÄ‚Â´ng lĂ¡ÂºÂ¥y Ă„â€˜Ă†Â°Ă¡Â»Â£c thÄ‚Â´ng tin tÄ‚Â i khoĂ¡ÂºÂ£n OAuth.'); await new Promise((resolve, reject) => req.session.regenerate(error => error ? reject(error) : resolve())); await saveOAuthUser(provider, { id: profile.sub || profile.id, email: profile.email, name: profile.name }, req, res);
  } catch (error) { res.status(500).send(`OAuth lĂ¡Â»â€”i: ${error.message}`); }
});

app.get('/api/draw/reward/current', requireUser, route(async (req,res) => {
  const draws = await store('draws',{all:true});
  const draw = draws.find(row => row.type === 'lixi' && Number(row.user_id) === Number(req.session.user.id) && !row.unlocked);
  if (!draw) return res.json(null);
  const rewards = await store('rewards',{all:true});
  const gift = rewards.find(row => Number(row.id) === Number(draw.item_id));
  res.setHeader('Cache-Control','no-store');
  res.json({id:draw.item_id,draw_id:draw.id,title:draw.item_title,amount:Number(draw.item_value),message:gift?.message || 'Chúc bạn năm mới bình an, vạn sự như ý!',code:'LOC' + draw.id,envelope_index:/^INDEX_[0-5]$/.test(draw.envelope_tag) ? Number(draw.envelope_tag.slice(-1)) : 0});
}));
app.post('/api/draw/reward', requireUser, route(async (req, res) => {
  const blessing = String(req.body.blessing || '').replace(/[<>]/g, '').trim().slice(0, 180); const envelopeTag = ['LOC','AN','PHUC','DUC'].includes(String(req.body.envelope_tag || '').toUpperCase()) ? String(req.body.envelope_tag).toUpperCase() : null; if (blessing.length < 4) return res.status(400).json({ message: 'Vui lÄ‚Â²ng chĂ¡Â»Ân hoĂ¡ÂºÂ·c viĂ¡ÂºÂ¿t lĂ¡Â»Âi chÄ‚Âºc cho chĂ¡Â»Â§ nhÄ‚Â  trĂ†Â°Ă¡Â»â€ºc khi nhĂ¡ÂºÂ­n lÄ‚Â¬ xÄ‚Â¬.' });
  // Shared networks are common. IP is recorded for the admin log only.
  const ip = getIp(req);
  const deviceId = getDeviceId(req, res);
  if (getCookie(req, 'lixi_device_id') !== deviceId) {
    return res.status(400).json({ message: 'Vui lòng bật cookie và tải lại trang trước khi nhận lì xì.' });
  }
  const index = req.body.envelope_index;
  const reward = await store('reward',{user:req.session.user.id,ip,device:deviceId,blessing,tag:Number.isInteger(index) && index >= 0 && index < 6 ? 'INDEX_' + index : envelopeTag});
  if (reward.error === 'duplicate') return res.status(409).json({message:'Bạn đã nhận lì xì rồi. Đức hẹn bạn năm sau nhé! Chúc bạn năm mới vui vẻ.'});
  if (reward.error === 'empty') return res.status(409).json({message:'Kho lì xì đã hết.'});
  res.json({...reward,code:randomUUID().slice(0,6).toUpperCase()});
}));
app.post('/api/draw/fortune', requireUser, route(async (req,res) => {
  const id = Number(req.body.id);
  if (!Number.isSafeInteger(id)) return res.status(400).json({message:'Mã quẻ không hợp lệ.'});
  const fortune = await store('fortune',{user:req.session.user.id,device:getDeviceId(req,res),ip:getIp(req),id});
  if (fortune.error === 'limit') return res.status(429).json({message:'Đã đạt 15 lượt gieo quẻ trong một giờ.'});
  if (fortune.error === 'missing') return res.status(404).json({message:'Không tìm thấy quẻ.'});
  res.json(fortune);
}));

app.get('/api/payouts', requireUser, route(async (req,res) => res.json(await payouts('mine',{user:req.session.user.id}))));
app.post('/api/payouts/:id/qr', requireUser, route(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || !validQrImage(req.body.image)) return res.status(400).json({message:'Ảnh QR không hợp lệ hoặc chưa được tối ưu. Hãy chọn lại ảnh PNG, JPG hoặc WebP tối đa 5 MB để web xử lý trước khi gửi.'});
  const owned = (await payouts('mine',{user:req.session.user.id})).find(row => Number(row.id) === id);
  if (!owned) return res.status(404).json({message:'Không tìm thấy lì xì của bạn.'});
  if (owned.status) return res.status(409).json({message:'Bạn đã gửi thông tin nhận tiền cho lượt này rồi.'});
  const decoded = await readBankQr(req.body.image);
  const banks = await loadBankCatalog();
  if (!banks.some(bank => String(bank.bin)===decoded.bin)) return res.status(422).json({message:'Ngân hàng trong QR chưa được hỗ trợ. Vui lòng nhập STK.'});
  if (decoded.amount !== null && decoded.amount !== Number(owned.item_value)) return res.status(422).json({message:'QR có số tiền khác lì xì đã nhận. Hãy dùng QR nhận tiền không đặt sẵn số tiền hoặc nhập STK.'});
  const holder = String(req.session.user.name || 'Người nhận').slice(0,100);
  if (!await payouts('submitQr',{id,user:req.session.user.id,holder,image:req.body.image})) return res.status(404).json({message:'Không tìm thấy lì xì của bạn.'});
  res.json({ok:true});
}));
app.get('/api/admin/payouts/:id/uploaded-qr', requireAdmin, route(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  const item = await payouts('getQr',{id:Number(req.params.id)});
  if (!item?.qr_image || !validQrImage(item.qr_image)) return res.status(404).json({message:'Không tìm thấy ảnh QR nhận tiền.'});
  let verification;
  try { verification = {verified:true,...await readBankQr(item.qr_image)}; }
  catch (error) { verification = {verified:false,warning:error.message}; }
  res.json({image:item.qr_image,...verification});
}));
app.get('/api/admin/payouts/:id/uploaded-qr-image', requireAdmin, route(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  const item = await payouts('getQr',{id:Number(req.params.id)});
  if (!item?.qr_image || !validQrImage(item.qr_image)) return res.status(404).send('Không tìm thấy ảnh QR.');
  const comma=item.qr_image.indexOf(',');
  res.type(item.qr_image.slice(5,item.qr_image.indexOf(';'))).send(Buffer.from(item.qr_image.slice(comma+1),'base64'));
}));
app.get('/api/admin/payouts/:id/qr-verification', requireAdmin, route(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  const item = await payouts('getQr',{id:Number(req.params.id)});
  if (!item?.qr_image || !validQrImage(item.qr_image)) return res.status(404).json({message:'Không tìm thấy ảnh QR.'});
  try { res.json({verified:true,...await readBankQr(item.qr_image)}); }
  catch (error) { res.json({verified:false,warning:error.message}); }
}));
app.post('/api/payouts/:id', requireUser, route(async (req,res) => {
  const id = Number(req.params.id);
  const bank = String(req.body.bank || '').trim();
  const account = String(req.body.account || '').trim();
  const holder = String(req.body.holder || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'D').toUpperCase().trim();
  if (!Number.isSafeInteger(id) || id < 1 || bank === 'QR_UPLOAD' || bank.length < 2 || bank.length > 100 || !/^[0-9]{5,30}$/.test(account) || holder.length < 2 || holder.length > 100)
    return res.status(400).json({message:'Nhập tên ngân hàng, số tài khoản (5–30 chữ số) và tên chủ tài khoản hợp lệ.'});
  if (!await payouts('submit',{id,user:req.session.user.id,bank,account,holder})) return res.status(404).json({message:'Không tìm thấy lì xì của bạn.'});
  res.json({ok:true});
}));
app.get('/api/admin/payouts', requireAdmin, route(async (req,res) => res.json(await payouts('list'))));
app.delete('/api/admin/payouts/:id', requireAdmin, route(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({message:'Mã yêu cầu không hợp lệ.'});
  if (!await payouts('archive',{id})) return res.status(404).json({message:'Yêu cầu đã được xóa khỏi danh sách.'});
  res.json({ok:true});
}));
let bankCatalogCache;
let bankCatalogExpires = 0;
let bankCatalogRequest;
async function loadBankCatalog() {
  if (bankCatalogCache && Date.now() < bankCatalogExpires) return bankCatalogCache;
  if (bankCatalogRequest) return bankCatalogRequest;
  bankCatalogRequest = (async () => {
  const response = await fetch('https://api.vietqr.io/v2/banks', {signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error('Không tải được danh sách ngân hàng. Vui lòng thử lại.');
  const result = await response.json();
  if (!Array.isArray(result.data)) throw Error('Danh sách ngân hàng không hợp lệ.');
    bankCatalogCache = result.data.map(({bin,code,shortName,name}) => ({bin,code,shortName,name}));
    bankCatalogExpires = Date.now() + 3600000;
    return bankCatalogCache;
  })().finally(() => { bankCatalogRequest = null; });
  return bankCatalogRequest;
}
app.get('/api/banks', route(async (req,res) => res.json(await loadBankCatalog())));
app.get('/api/admin/payout-banks', requireAdmin, route(async (req,res) => res.json(await loadBankCatalog())));
app.get('/api/admin/payouts/:id/qr', requireAdmin, route(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  const id = Number(req.params.id);
  const rows = await payouts('list');
  const row = rows.find(item => Number(item.id) === id && item.status === 'pending');
  if (!row) return res.status(404).json({message:'Yêu cầu không còn chờ chuyển khoản. Hãy tải lại danh sách.'});
  const amount = Number(row.item_value);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 9999999999999 || (row.bank !== 'QR_UPLOAD' && !/^[0-9]{5,19}$/.test(row.account)))
    return res.status(400).json({message:'Số tiền hoặc số tài khoản không hỗ trợ tạo VietQR. Hãy kiểm tra thông tin nhận tiền.'});
  const draws = await store('draws',{all:true});
  const draw = draws.find(item => Number(item.id) === id);
  const rewards = await store('rewards',{all:true});
  const reward = rewards.find(item => Number(item.id) === Number(draw?.item_id));
  const wish = String(reward?.message || 'Chuc ban nam moi binh an van su nhu y').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').replace(/[^a-zA-Z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
  // Bank transfer QR payloads are kept ASCII for reliable NAPAS/banking app support.
  // The payout id is already tracked in admin; don't prepend the visible "LOC77" memo.
  const description = wish.slice(0,50).trim();
  const item = {id,bank:row.bank,account:row.account,holder:row.holder,amount,description,uploaded:row.bank === 'QR_UPLOAD'};
  if (item.uploaded) {
    try {
      const original = await payouts('getQr',{id});
      if (!original?.qr_image || !validQrImage(original.qr_image)) throw Error('Không tìm thấy ảnh QR hợp lệ.');
      const decoded = await readBankQr(original.qr_image);
      item.bank = item.bankBin = decoded.bin;
      item.account = decoded.account;
    } catch (error) { item.qrError = error.message; }
  }
  res.json(item);
}));
app.get('/api/admin/payouts/:id/qr-image', requireAdmin, route(async (req,res) => {
  res.setHeader('Cache-Control','no-store');
  const bank = String(req.query.bank || '');
  if (!/^\d{6}$/.test(bank)) return res.status(400).json({message:'Chọn ngân hàng nhận hợp lệ.'});
  const row = (await payouts('list')).find(item => Number(item.id) === Number(req.params.id) && item.status === 'pending');
  if (!row) return res.status(404).json({message:'Không còn yêu cầu chờ chuyển khoản.'});
  let account = row.account;
  if (row.bank === 'QR_UPLOAD') {
    const original = await payouts('getQr',{id:Number(req.params.id)});
    if (!original?.qr_image || !validQrImage(original.qr_image)) return res.status(422).json({message:'Không đọc được ảnh QR nhận tiền.'});
    const decoded = await readBankQr(original.qr_image);
    if (bank !== decoded.bin) return res.status(400).json({message:'Ngân hàng phải khớp với QR người nhận đã gửi.'});
    account = decoded.account;
  }
  const amount = Number(row.item_value);
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 9999999999999 || !/^[a-zA-Z0-9]{1,19}$/.test(account)) return res.status(400).json({message:'Thông tin chuyển khoản không hợp lệ.'});
  const description = String(req.query.description || '').normalize('NFD').replace(/\p{M}/gu,'').replace(/[đĐ]/g,'d').replace(/[^a-zA-Z0-9 ]/g,' ').slice(0,50).trim();
  const query = new URLSearchParams({amount:String(amount),addInfo:description,accountName:row.holder});
  const response = await fetch(`https://img.vietqr.io/image/${bank}-${encodeURIComponent(account)}-qr_only.svg?${query}`, {signal:AbortSignal.timeout(15000),redirect:'error'});
  if (!response.ok || !response.headers.get('content-type')?.includes('image/svg+xml')) return res.status(502).json({message:'Chưa tạo được QR. Vui lòng thử lại.'});
  res.type('image/svg+xml').send(Buffer.from(await response.arrayBuffer()));
}));
app.post('/api/admin/payouts/:id/paid', requireAdmin, route(async (req,res) => {
  const id = Number(req.params.id);
  const reference = String(req.body.reference || '').trim();
  if (!Number.isSafeInteger(id) || id < 1 || reference.length < 3 || reference.length > 120) return res.status(400).json({message:'Nhập mã giao dịch chuyển khoản (3–120 ký tự).'});
  if (!await payouts('paid',{id,reference})) return res.status(409).json({message:'Yêu cầu không còn chờ thanh toán. Hãy tải lại danh sách.'});
  res.json({ok:true});
}));

app.post('/api/admin/login', (req, res) => {
  if (req.body.username === adminUser && req.body.password === adminPassword) { req.session.admin = true; return res.json({ ok: true }); }
  res.status(401).json({ message: 'Sai tÄ‚Â i khoĂ¡ÂºÂ£n hoĂ¡ÂºÂ·c mĂ¡ÂºÂ­t khĂ¡ÂºÂ©u.' });
});
app.post('/api/admin/logout', (req, res) => req.session.destroy(() => res.json({ ok: true })));
app.get('/api/admin/me', (req, res) => res.json({ adminApiVersion: 3, authenticated: Boolean(req.session.admin), username: req.session.admin ? adminUser : null }));
for (const op of ['stats','draws','rewards','fortunes']) {
  app.get('/api/admin/' + op, requireAdmin, route(async (req,res) => res.json(await store(op,{all:true}))));
}
app.delete('/api/admin/draws', requireAdmin, route(async (req, res) => {
  const { count, latestId, confirmation } = req.body || {};
  if (confirmation !== 'XÓA TẤT CẢ' || !Number.isSafeInteger(count) || count < 1 || !Number.isSafeInteger(latestId)) {
    return res.status(400).json({ message: 'Xác nhận xóa tất cả không hợp lệ.' });
  }
  const result = await deleteDraws({all:true,count,latestId});
  if (result.deleted !== count) {
    return res.status(409).json({message:'Nhật ký đã thay đổi. Hãy tải lại trang.'});
  }
  res.json({deleted:count});
}));

app.delete('/api/admin/draws/:id', requireAdmin, route(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id < 1 || !(await deleteDraws({id})).deleted)
    return res.status(404).json({message:'Lượt này không còn trong nhật ký.'});
  res.json({ok:true});
}));
app.post('/api/admin/draws/:id/unlock', requireAdmin, route(async (req,res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || !await store('unlock',{id})) return res.status(404).json({message:'Không tìm thấy lượt lì xì cần mở khóa.'});
  res.json({ok:true});
}));

function saveItem(table, fields) {
  return route(async (req,res) => {
    const data = req.body || {};
    const values = fields.map(field => {
      const value = data[field];
      if (field === 'active') return typeof value === 'boolean' ? Number(value) : null;
      if (field === 'amount' || field === 'stock') {
        return Number.isSafeInteger(value) && value >= 0 ? value : null;
      }
      return typeof value === 'string' && value.trim() ? value.trim() : null;
    });
    if (values.includes(null)) return res.status(400).json({ message: 'Điền đủ thông tin và nhập số nguyên không âm.' });
    const item = Object.fromEntries(fields.map((field,i)=>[field,values[i]]));
    if (req.method === 'PATCH') {
      item.id = Number(req.params.id);
      if (!Number.isSafeInteger(item.id) || item.id < 1) return res.status(400).json({message:'Mã không hợp lệ.'});
    }
    const saved = await store(table === 'rewards' ? 'saveReward' : 'saveFortune',item);
    if (!saved) return res.status(404).json({message:'Không tìm thấy mục cần sửa.'});
    res.status(item.id ? 200 : 201).json({ok:true});
  });
}

for (const [table, fields] of [
  ['rewards', ['amount', 'title', 'message', 'stock', 'active']],
  ['fortunes', ['category', 'icon', 'title', 'text', 'active']]
]) {
  const save = saveItem(table, fields);
  app.post('/api/admin/' + table, requireAdmin, save);
  app.patch('/api/admin/' + table + '/:id', requireAdmin, save);
}
app.get('/api/admin/export.csv', requireAdmin, route(async (req,res) => { const rows = await store('draws'); const csv = ['id,type,item_title,item_value,provider,email,name,ip_address,created_at', ...rows.map(row => [row.id,row.type,row.item_title,row.item_value,row.provider,row.email,row.name,row.ip_address,row.created_at].map(value => `"${String(value ?? '').replaceAll('"','""')}"`).join(','))].join('\n'); res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="lixi-draws.csv"'); res.send('\ufeff' + csv); }));

app.get('/admin', (req, res) => readFile(path.join(assetRoot, 'admin.html'), 'utf8')
  .then(html => res.type('html').send(html.replace('<base href="./" />', `<base href="${req.basePath || configuredPrefix || ''}/" />`)))
  .catch(error => res.status(500).send(error.message)));
app.use((error,req,res,next) => {
  if (res.headersSent) return next(error);
  if ([422,503].includes(error.status)) return res.status(error.status).json({message:error.message});
  if (error.type === 'entity.too.large' || error.status === 413) {
    return res.status(413).json({
      message:'Ảnh QR gửi lên chưa được tối ưu. Hãy chọn lại ảnh gốc tối đa 5 MB hoặc dùng Nhập STK.',
      code:'QR_UPLOAD_TOO_LARGE'
    });
  }
  console.error('Request failed', JSON.stringify({
    message: error.message,
    details: error.details,
    hint: error.hint,
    code: error.code,
    name: error.name,
    path: req.path,
    method: req.method
  }));
  res.status(500).json({
    message: error.message || 'Không thể xử lý yêu cầu.',
    details: error.details || null,
    hint: error.hint || null,
    code: error.code || null
  });
});
export default app;
if (!process.env.VERCEL && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  app.listen(port, () => console.log('Lộc Đầu Xuân · http://localhost:' + port));
}
