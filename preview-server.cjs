const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = __dirname;
const dataDir = path.join(root, 'runtime-data');
const recordsFile = path.join(dataDir, 'registrations.json');
const adminFile = path.join(dataDir, 'admin.json');
const announcementFile = path.join(dataDir, 'announcement.json');
const contactFile = path.join(dataDir, 'contact-details.json');
const port = Number(process.env.PORT || 8766);
const host = process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
const sessions = new Map();
const attempts = new Map();
fs.mkdirSync(dataDir, { recursive: true });
if (!fs.existsSync(recordsFile)) fs.writeFileSync(recordsFile, '[]', { mode: 0o600 });
if (!fs.existsSync(announcementFile)) fs.writeFileSync(announcementFile, JSON.stringify({ enabled: true, title: 'Class & Course Updates', message: 'We’ll share class schedules, new lessons, and important announcements here.', updatedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
if (!fs.existsSync(contactFile)) fs.writeFileSync(contactFile, JSON.stringify({ phone: '+91 99471 89040', whatsapp: '+91 63811 61525', email: 'info@dollarport.com', address: 'Palazhi, Calicut, Kerala 670316', updatedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });

function send(res, status, value, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(value));
}
function readRecords() {
  try { const value = JSON.parse(fs.readFileSync(recordsFile, 'utf8')); return Array.isArray(value) ? value : []; }
  catch { return []; }
}
function saveRecords(records) {
  const temporary = recordsFile + '.' + crypto.randomBytes(5).toString('hex') + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(records, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, recordsFile);
}
function readAnnouncement() {
  try { const value = JSON.parse(fs.readFileSync(announcementFile, 'utf8')); return { enabled: Boolean(value.enabled), title: limitedText(value.title, 100), message: limitedText(value.message, 1200), updatedAt: limitedText(value.updatedAt, 40) }; }
  catch { return { enabled: false, title: '', message: '', updatedAt: '' }; }
}
function saveAnnouncement(announcement) {
  const temporary = announcementFile + '.' + crypto.randomBytes(5).toString('hex') + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(announcement, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, announcementFile);
}
function readContactDetails() {
  try { const value = JSON.parse(fs.readFileSync(contactFile, 'utf8')); return { phone: limitedText(value.phone, 40), whatsapp: limitedText(value.whatsapp, 40), email: limitedText(value.email, 180), address: limitedText(value.address, 220), updatedAt: limitedText(value.updatedAt, 40) }; }
  catch { return { phone: '', whatsapp: '', email: '', address: '', updatedAt: '' }; }
}
function saveContactDetails(details) {
  const temporary = contactFile + '.' + crypto.randomBytes(5).toString('hex') + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(details, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, contactFile);
}
function readBody(req, limit = 32 * 1024) {
  return new Promise((resolve, reject) => {
    let raw = '', size = 0;
    req.on('data', chunk => { size += chunk.length; if (size > limit) { reject(Object.assign(new Error('Request is too large.'), { status: 413 })); req.destroy(); } else raw += chunk; });
    req.on('end', () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(Object.assign(new Error('Invalid request.'), { status: 400 })); } });
    req.on('error', reject);
  });
}
function cookie(req, name) {
  const pair = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : '';
}
function adminSession(req) {
  const token = cookie(req, 'dp_admin');
  const expiry = sessions.get(token);
  if (!token || !expiry || expiry < Date.now()) { sessions.delete(token); return false; }
  sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
  return true;
}
function passwordRecord(password, salt = crypto.randomBytes(16).toString('hex')) {
  return { salt, hash: crypto.scryptSync(password, salt, 64).toString('hex') };
}
function passwordMatches(password, stored) {
  try { const candidate = crypto.scryptSync(password, stored.salt, 64); const expected = Buffer.from(stored.hash, 'hex'); return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected); }
  catch { return false; }
}
function normalize(value) { return String(value || '').trim(); }
function newId() { return 'DP-' + new Date().toISOString().slice(0, 10).replaceAll('-', '') + '-' + crypto.randomBytes(3).toString('hex').toUpperCase(); }
function limitedText(value, max = 160) { return normalize(value).slice(0, max); }
function cleanContact(value) { return normalize(value).toLowerCase(); }
function phoneDigits(value) { return normalize(value).replace(/\D/g, ''); }
function allowedStatic(file) {
  const ext = path.extname(file).toLowerCase();
  return new Set(['.html', '.css', '.js', '.png', '.jpg', '.jpeg', '.svg', '.webp', '.ico', '.woff', '.woff2']).has(ext);
}

const server = http.createServer(async (req, res) => {
  let url;
  try { url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`); }
  catch { res.writeHead(400).end('Bad request'); return; }
  const pathname = decodeURIComponent(url.pathname);
  if (pathname.startsWith('/api/')) {
    if (pathname === '/api/announcement' && req.method === 'GET') return send(res, 200, readAnnouncement());
    if (pathname === '/api/contact-details' && req.method === 'GET') return send(res, 200, readContactDetails());
    if (req.method === 'POST' && pathname === '/api/registrations') {
      try {
        const body = await readBody(req);
        const name = limitedText(body.name, 120);
        const whatsapp = limitedText(body.whatsapp, 40);
        const email = limitedText(body.email, 180);
        const type = body.type === 'Paid Admission' ? 'paid' : body.type === 'Free Admission' ? 'free' : '';
        if (!name || !whatsapp || !email || !type || !/^\S+@\S+\.\S+$/.test(email) || phoneDigits(whatsapp).length < 7) return send(res, 400, { error: 'Enter your name, valid email, WhatsApp number with country code, and admission type.' });
        const now = new Date().toISOString();
        const row = {
          id: newId(), type, name, whatsapp, phone: limitedText(body.phone, 40), email,
          course: limitedText(body.course, 100), format: limitedText(body.format, 100),
          source: type === 'free' ? 'free-class-form' : 'paid-admission-form',
          submittedAt: now, updatedAt: now, status: 'new',
          paymentStatus: type === 'paid' ? 'awaiting' : 'not-required',
          notes: [], events: [{ at: now, action: 'submitted', detail: type === 'free' ? 'Free class registration received.' : 'Paid admission request received.' }]
        };
        const rows = readRecords(); rows.push(row); saveRecords(rows);
        return send(res, 201, { ok: true, reference: row.id, type: row.type });
      } catch (error) { return send(res, error.status || 500, { error: error.message || 'Unable to save this request.' }); }
    }
    if (pathname === '/api/admin/state' && req.method === 'GET') return send(res, 200, { setupRequired: !fs.existsSync(adminFile), authenticated: adminSession(req) });
    if (pathname === '/api/admin/setup' && req.method === 'POST') {
      if (fs.existsSync(adminFile)) return send(res, 409, { error: 'Admin access has already been set up. Please sign in.' });
      try {
        const body = await readBody(req); const password = String(body.password || '');
        if (password.length < 12) return send(res, 400, { error: 'Choose an admin password with at least 12 characters.' });
        fs.writeFileSync(adminFile, JSON.stringify({ ...passwordRecord(password), createdAt: new Date().toISOString() }), { mode: 0o600 });
        const token = crypto.randomBytes(32).toString('hex'); sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
        return send(res, 200, { ok: true }, { 'Set-Cookie': `dp_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800` });
      } catch (error) { return send(res, 500, { error: error.message || 'Unable to set up admin access.' }); }
    }
    if (pathname === '/api/admin/login' && req.method === 'POST') {
      const ip = req.socket.remoteAddress || 'local'; const state = attempts.get(ip) || { count: 0, until: 0 };
      if (state.until > Date.now()) return send(res, 429, { error: 'Too many attempts. Wait 10 minutes and try again.' });
      try {
        const body = await readBody(req); const stored = JSON.parse(fs.readFileSync(adminFile, 'utf8'));
        if (!passwordMatches(String(body.password || ''), stored)) {
          state.count += 1; if (state.count >= 8) { state.count = 0; state.until = Date.now() + 10 * 60 * 1000; } attempts.set(ip, state);
          return send(res, 401, { error: 'That admin password did not match.' });
        }
        attempts.delete(ip); const token = crypto.randomBytes(32).toString('hex'); sessions.set(token, Date.now() + 8 * 60 * 60 * 1000);
        return send(res, 200, { ok: true }, { 'Set-Cookie': `dp_admin=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800` });
      } catch (error) { return send(res, fs.existsSync(adminFile) ? 500 : 409, { error: fs.existsSync(adminFile) ? 'Unable to sign in.' : 'Set up admin access first.' }); }
    }
    if (pathname === '/api/admin/logout' && req.method === 'POST') { sessions.delete(cookie(req, 'dp_admin')); return send(res, 200, { ok: true }, { 'Set-Cookie': 'dp_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }); }
    if (pathname.startsWith('/api/admin/') && !adminSession(req)) return send(res, 401, { error: 'Admin sign-in required.' });
    if (pathname === '/api/admin/announcement' && req.method === 'GET') return send(res, 200, readAnnouncement());
    if (pathname === '/api/admin/announcement' && req.method === 'PUT') {
      try {
        const body = await readBody(req);
        const title = limitedText(body.title, 100);
        const message = limitedText(body.message, 1200);
        const enabled = Boolean(body.enabled);
        if (enabled && (!title || !message)) return send(res, 400, { error: 'Add a title and update message before publishing.' });
        const announcement = { enabled, title, message, updatedAt: new Date().toISOString() };
        saveAnnouncement(announcement);
        return send(res, 200, { ok: true, announcement });
      } catch (error) { return send(res, error.status || 500, { error: error.message || 'Unable to publish the announcement.' }); }
    }
    if (pathname === '/api/admin/contact-details' && req.method === 'GET') return send(res, 200, readContactDetails());
    if (pathname === '/api/admin/contact-details' && req.method === 'PUT') {
      try {
        const body = await readBody(req);
        const details = {
          phone: limitedText(body.phone, 40), whatsapp: limitedText(body.whatsapp, 40),
          email: limitedText(body.email, 180), address: limitedText(body.address, 220),
          updatedAt: new Date().toISOString()
        };
        if (!details.phone || !details.whatsapp || !/^\S+@\S+\.\S+$/.test(details.email) || !details.address) return send(res, 400, { error: 'Enter a phone number, WhatsApp number, valid email, and address.' });
        if (phoneDigits(details.phone).length < 7 || phoneDigits(details.whatsapp).length < 7) return send(res, 400, { error: 'Enter valid phone and WhatsApp numbers with country codes.' });
        saveContactDetails(details);
        return send(res, 200, { ok: true, details });
      } catch (error) { return send(res, error.status || 500, { error: error.message || 'Unable to save contact details.' }); }
    }
    if (pathname === '/api/admin/registrations' && req.method === 'GET') {
      const type = url.searchParams.get('type') || 'all'; const q = cleanContact(url.searchParams.get('q')); const digits = phoneDigits(q);
      let rows = readRecords().filter(row => type === 'all' || row.type === type);
      if (q) rows = rows.filter(row => [row.name, row.email, row.whatsapp, row.phone, row.id].some(value => cleanContact(value).includes(q)) || (digits.length > 2 && [row.whatsapp, row.phone].some(value => phoneDigits(value).includes(digits))));
      rows.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));
      return send(res, 200, { rows, counts: { all: readRecords().length, free: readRecords().filter(row => row.type === 'free').length, paid: readRecords().filter(row => row.type === 'paid').length } });
    }
    const recordMatch = pathname.match(/^\/api\/admin\/registrations\/([A-Z0-9-]+)$/);
    if (recordMatch && req.method === 'PATCH') {
      try {
        const body = await readBody(req); const rows = readRecords(); const row = rows.find(item => item.id === recordMatch[1]);
        if (!row) return send(res, 404, { error: 'Registration not found.' });
        const statusOptions = new Set(['new', 'contacted', 'confirmed', 'rejected', 'completed']);
        const paymentOptions = new Set(['awaiting', 'verified', 'rejected', 'not-required']);
        const now = new Date().toISOString(); const changes = [];
        if (body.status && statusOptions.has(body.status) && body.status !== row.status) { changes.push(`Status: ${row.status} → ${body.status}`); row.status = body.status; }
        if (body.paymentStatus && paymentOptions.has(body.paymentStatus) && body.paymentStatus !== row.paymentStatus) { changes.push(`Payment: ${row.paymentStatus} → ${body.paymentStatus}`); row.paymentStatus = body.paymentStatus; }
        const note = limitedText(body.note, 2000);
        if (note) { row.notes.push({ at: now, text: note }); changes.push('Admin note added.'); }
        if (!changes.length) return send(res, 400, { error: 'Choose a status change or enter a note.' });
        row.updatedAt = now; row.events.push({ at: now, action: 'admin-update', detail: changes.join(' ') }); saveRecords(rows);
        return send(res, 200, { ok: true, row });
      } catch (error) { return send(res, error.status || 500, { error: error.message || 'Unable to update registration.' }); }
    }
    return send(res, 404, { error: 'Not found.' });
  }

  const requested = pathname === '/' ? 'index.html' : pathname === '/admin' || pathname === '/admin/' ? 'admin.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(root, requested);
  if (!file.startsWith(root + path.sep) || requested.startsWith('runtime-data/') || !allowedStatic(file)) { res.writeHead(403).end('Forbidden'); return; }
  fs.readFile(file, (error, data) => {
    if (error) { res.writeHead(404).end('Not found'); return; }
    const ext = path.extname(file).toLowerCase();
    const type = ext === '.html' ? 'text/html; charset=utf-8' : ext === '.css' ? 'text/css; charset=utf-8' : ext === '.js' ? 'text/javascript; charset=utf-8' : ext === '.svg' ? 'image/svg+xml' : ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin' }).end(data);
  });
});

server.listen(port, host, () => console.log(`DollarPort ready at http://${host}:${port}/ (admin: /admin)`));
