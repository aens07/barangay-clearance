/* db.js: SQLite storage, business rules, and the data structures built from the database.
   Passwords are hashed with scrypt. Sessions are random tokens stored (hashed) in the database. */
const fs = require("fs"), path = require("path"), crypto = require("crypto");
let DatabaseSync;
try { ({ DatabaseSync } = require("node:sqlite")); }
catch { console.error("This project needs Node.js 22.13 or newer (it uses the built-in SQLite). Install the LTS version from nodejs.org."); process.exit(1); }
const { PriorityQueue, Trie, Queue, Stack, Graph, SortedIntervals } = require("./structures");

// ===== Staff access code: only people who know it can apply as staff. CHANGE IT. =====
const STAFF_CODE = process.env.STAFF_CODE || "BRGY2026";
if (!process.env.STAFF_CODE && process.env.PORT) console.warn("WARNING: set the STAFF_CODE environment variable. The default code is public in the source files.");
// DATA_DIR: where barangay.db and uploads/ are stored. Point it at a persistent disk if your host has one.
const DATA = process.env.DATA_DIR || __dirname;
fs.mkdirSync(DATA, { recursive:true });
const UPLOADS = path.join(DATA, "uploads");
const DOCS = ["Government ID","Recent utility bill","Lease contract from landlord","Property title","Homeowners association / subdivision / condo certification"];
const PRIORITY = { "Senior Citizen":0, "PWD":0, "Pregnant":0, "None":1 };   // lower number is served first

const db = new DatabaseSync(path.join(DATA, "barangay.db"));
db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));
const tx = fn => { db.exec("BEGIN"); try { const r = fn(); db.exec("COMMIT"); return r; } catch (e) { db.exec("ROLLBACK"); throw e; } };
db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(Date.now());

/* ---------- mock residents (5,000 rows, seeded once) ---------- */
function makeResidents(n){
  const first = ["Juan","Maria","Jose","Ana","Pedro","Luz","Ramon","Rosa","Carlo","Liza","Mark","Grace","Noel","Joy","Elena","Rico","Tessa","Ben","Cora","Dante"];
  const last = ["Dela Cruz","Dela Cuesta","Dela Rosa","Santos","Reyes","Garcia","Bautista","Ramos","Mendoza","Aquino","Castillo","Flores","Villanueva","Torres","Navarro","Salazar","De Leon","San Jose"];
  let seed = 42; const rnd = m => (seed = (seed*1664525 + 1013904223) % 4294967296) % m;
  return Array.from({length:n}, (_, i) => ({ id: "R" + String(i+1).padStart(5,"0"), first: first[rnd(first.length)], last: last[rnd(last.length)], age: 1 + rnd(90), street: `Purok ${1+rnd(9)}, Street ${1+rnd(30)}` }));
}
if (db.prepare("SELECT COUNT(*) AS c FROM residents").get().c === 0) tx(() => {
  const ins = db.prepare("INSERT INTO residents (id,first,last,age,street) VALUES (?,?,?,?,?)");
  for (const r of makeResidents(5000)) ins.run(r.id, r.first, r.last, r.age, r.street);
});

/* ---------- data structures, rebuilt from the database at startup ---------- */
const residents = db.prepare("SELECT * FROM residents ORDER BY id").all();
const residentById = new Map(), residentByName = new Map(), nameTrie = new Trie();   // Map = O(1) lookups, Trie = autocomplete
for (const r of residents){
  residentById.set(r.id, r);
  residentByName.set((r.first + " " + r.last).toLowerCase(), r);
  nameTrie.insert(r.last + ", " + r.first, r.id);
}

const verifyQueue = new PriorityQueue();   // pending applications; priority lanes first, then arrival order
for (const r of db.prepare("SELECT a.ref, u.prio FROM applications a JOIN users u ON u.id = a.user_id WHERE a.status='pending' ORDER BY a.created_at, a.rowid").all())
  verifyQueue.push(r.ref, PRIORITY[r.prio]);
const claimed = new Map();   // staff id -> application ref that staff member is reviewing

const HALL = "Barangay Hall";   // barangay map as a Graph (mock distances in meters)
const hallMap = new Graph();
[[HALL,"Purok 1",300],[HALL,"Purok 2",450],["Purok 1","Purok 3",200],["Purok 2","Purok 4",250],["Purok 3","Purok 4",150],
 ["Purok 3","Purok 5",350],["Purok 4","Purok 6",300],["Purok 5","Purok 7",200],["Purok 6","Purok 8",400],
 ["Purok 7","Purok 8",250],["Purok 8","Purok 9",150],["Purok 2","Purok 6",600]].forEach(([a, b, w]) => hallMap.addEdge(a, b, w));

const SLOT_MIN = 15, claimSlots = [];   // claim appointments: 15-minute slots, Mon-Fri 8-12 and 1-5
for (const [from, to] of [[480,720],[780,1020]]) for (let m = from; m < to; m += SLOT_MIN) claimSlots.push(m);
const bookingsByDate = new Map();       // date -> SortedIntervals (binary search overlap check)
const intervals = date => { if (!bookingsByDate.has(date)) bookingsByDate.set(date, new SortedIntervals()); return bookingsByDate.get(date); };
for (const b of db.prepare("SELECT * FROM bookings").all()) intervals(b.date).add(b.start_min, b.end_min, b.ref);

/* ---------- small helpers ---------- */
const T = (s, n = 100) => typeof s === "string" ? s.trim().slice(0, n) : "";
const hex = n => crypto.randomBytes(n).toString("hex");
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const hashPw = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString("hex");
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const normPhone = p => { p = p.replace(/[\s-]/g, ""); return p.startsWith("+63") ? "0" + p.slice(3) : p; };
const pwProblem = p => typeof p !== "string" || p.length < 8 ? "Password must be at least 8 characters."
  : p.length > 200 ? "Password is too long."
  : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? "Password needs at least one letter and one number." : "";
function makePassword(len = 12){
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";   // no look-alike characters
  return Array.from(crypto.randomBytes(len), b => chars[b % chars.length]).join("");
}

const attempts = new Map();   // login throttle: 5 wrong tries lock that login for 30 seconds
const lockedFor = key => { const a = attempts.get(key); return a && a.until > Date.now() ? Math.ceil((a.until - Date.now()) / 1000) : 0; };
const failed = key => { const a = attempts.get(key) || { fails:0, until:0 }; if (++a.fails >= 5){ a.until = Date.now() + 30000; a.fails = 0; } attempts.set(key, a); };

// Optional: create one staff account at startup (useful on free hosts that wipe the database when they restart)
if (process.env.DEMO_STAFF_USER && process.env.DEMO_STAFF_PASSWORD && !db.prepare("SELECT 1 FROM staff WHERE username = ?").get(process.env.DEMO_STAFF_USER)){
  const salt = hex(8);
  db.prepare("INSERT INTO staff (name,username,salt,hash,autogenerated) VALUES (?,?,?,?,0)").run("Demo Staff", process.env.DEMO_STAFF_USER, salt, hashPw(process.env.DEMO_STAFF_PASSWORD, salt));
}

/* ---------- residents: register and log in ---------- */
function registerUser(b){
  const d = { name:T(b.name), address:T(b.address, 200), contact:normPhone(T(b.contact, 20)), email:T(b.email, 120).toLowerCase(), prio:b.prio };
  const e = !d.name ? "Enter your full name." : !d.address ? "Enter your address."
    : !/^09\d{9}$/.test(d.contact) ? "Enter a valid mobile number, like 09171234567."
    : !/^\S+@\S+\.\S+$/.test(d.email) ? "Enter a valid email address."
    : !Object.hasOwn(PRIORITY, d.prio) ? "Choose a priority lane." : pwProblem(b.password);
  if (e) return { error:e };
  const salt = hex(8);
  try { db.prepare("INSERT INTO users (name,address,contact,email,prio,salt,hash) VALUES (?,?,?,?,?,?,?)").run(d.name, d.address, d.contact, d.email, d.prio, salt, hashPw(b.password, salt)); }
  catch (err) { if (/UNIQUE/.test(err.message)) return { error:"That number or email is already registered. Try logging in." }; throw err; }
  return { ok:true };
}
function loginUser(id, pw){
  id = T(id, 120); pw = typeof pw === "string" ? pw : "";
  const key = id.includes("@") ? id.toLowerCase() : normPhone(id), wait = lockedFor(key);
  if (wait) return { error:`Too many tries. Wait ${wait} seconds.` };
  const u = db.prepare(`SELECT * FROM users WHERE ${id.includes("@") ? "email" : "contact"} = ?`).get(key);
  const ok = u ? same(hashPw(pw, u.salt), u.hash) : (hashPw(pw, "0000"), false);   // dummy hash keeps timing similar
  if (!ok){ failed(key); return { error:"Incorrect number/email or password." }; }
  attempts.delete(key);
  return { user:{ id:u.id, name:u.name, address:u.address, contact:u.contact, email:u.email, prio:u.prio } };
}

/* ---------- staff: username + autogenerated password the staff member can change ---------- */
const publicStaff = s => ({ id:s.id, name:s.name, username:s.username, autogenerated:s.autogenerated });
function applyStaff(b){
  const wait = lockedFor("staffcode"); if (wait) return { error:`Too many tries. Wait ${wait} seconds.` };
  if (!same(sha(String(b.code || "")), sha(STAFF_CODE))){ failed("staffcode"); return { error:"Wrong staff access code." }; }
  const name = T(b.name), username = T(b.username, 30);
  if (!name) return { error:"Enter your full name." };
  if (!/^[A-Za-z][A-Za-z0-9_]{3,19}$/.test(username)) return { error:"Username: 4 to 20 letters, numbers or underscores, starting with a letter." };
  const password = makePassword(), salt = hex(8);
  try { db.prepare("INSERT INTO staff (name,username,salt,hash) VALUES (?,?,?,?)").run(name, username, salt, hashPw(password, salt)); }
  catch (err) { if (/UNIQUE/.test(err.message)) return { error:"That username is taken." }; throw err; }
  return { password };
}
function loginStaff(username, pw){
  username = T(username, 30); pw = typeof pw === "string" ? pw : "";
  const key = "staff:" + username.toLowerCase(), wait = lockedFor(key);
  if (wait) return { error:`Too many tries. Wait ${wait} seconds.` };
  const s = db.prepare("SELECT * FROM staff WHERE username = ?").get(username);
  const ok = s ? same(hashPw(pw, s.salt), s.hash) : (hashPw(pw, "0000"), false);
  if (!ok){ failed(key); return { error:"Incorrect username or password." }; }
  attempts.delete(key);
  return { staff:publicStaff(s) };
}
function changeStaffPassword(staff, b, token){
  const s = db.prepare("SELECT * FROM staff WHERE id = ?").get(staff.id), cur = String(b.current || ""), next = b.next;
  if (!same(hashPw(cur, s.salt), s.hash)) return { error:"Your current password is wrong." };
  const p = pwProblem(next); if (p) return { error:p };
  if (next === cur) return { error:"Choose a password different from the current one." };
  const salt = hex(8);
  db.prepare("UPDATE staff SET salt=?, hash=?, autogenerated=0 WHERE id=?").run(salt, hashPw(next, salt), s.id);
  db.prepare("DELETE FROM sessions WHERE role='staff' AND subject_id=? AND token<>?").run(s.id, sha(token));   // log out other devices
  return { ok:true };
}

/* ---------- sessions ---------- */
function createSession(role, subjectId){
  const token = hex(24);
  db.prepare("INSERT INTO sessions (token,role,subject_id,expires_at) VALUES (?,?,?,?)").run(sha(token), role, subjectId, Date.now() + 2*3600*1000);
  return token;
}
function getSession(token){
  if (!token) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE token = ?").get(sha(token));
  if (!s || s.expires_at < Date.now()) return null;
  if (s.role === "user"){ const u = db.prepare("SELECT id,name,address,contact,email,prio FROM users WHERE id=?").get(s.subject_id); return u && { role:"user", user:u }; }
  const st = db.prepare("SELECT * FROM staff WHERE id=?").get(s.subject_id); return st && { role:"staff", staff:publicStaff(st) };
}
const endSession = token => { if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(sha(token)); };

/* ---------- applications ---------- */
const latest = userId => db.prepare("SELECT * FROM applications WHERE user_id=? ORDER BY created_at DESC, rowid DESC LIMIT 1").get(userId);
function submitApplication(user, b){
  if (!DOCS.includes(b.doc)) return { error:"Choose a document type." };
  const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(typeof b.photo === "string" ? b.photo : "");
  if (!m) return { error:"Upload a photo of your document." };
  const buf = Buffer.from(m[2], "base64");
  if (buf.length > 4_000_000) return { error:"The photo is too large." };
  const last = latest(user.id);
  if (last && last.status !== "rejected") return { error:"You already have an application." };
  const ref = "BRGY-" + Date.now().toString(36).toUpperCase() + hex(2).toUpperCase(), file = ref + "." + (m[1] === "jpeg" ? "jpg" : m[1]);
  fs.mkdirSync(UPLOADS, { recursive:true });
  fs.writeFileSync(path.join(UPLOADS, file), buf);
  db.prepare("INSERT INTO applications (ref,user_id,doc,photo) VALUES (?,?,?,?)").run(ref, user.id, b.doc, file);
  verifyQueue.push(ref, PRIORITY[user.prio]);
  return { ref };
}
function applicationView(userId){
  const a = latest(userId); if (!a) return null;
  const b = db.prepare("SELECT date,start_min,from_purok FROM bookings WHERE ref=?").get(a.ref);
  return { ref:a.ref, status:a.status, doc:a.doc, booking: b ? { date:b.date, start:b.start_min, from:b.from_purok, route:hallMap.shortestPath(b.from_purok, HALL) } : null };
}
function photoFile(session, ref){
  const a = db.prepare("SELECT photo, user_id FROM applications WHERE ref=?").get(String(ref));
  if (!a || (session.role === "user" && a.user_id !== session.user.id)) return null;
  return path.join(UPLOADS, a.photo);
}

/* ---------- staff review ---------- */
function recentDecisions(){   // Stack: newest decision on top
  const st = new Stack();
  for (const r of db.prepare("SELECT u.name, a.status FROM applications a JOIN users u ON u.id=a.user_id WHERE a.decided_at IS NOT NULL ORDER BY a.decided_at DESC LIMIT 20").all().reverse()) st.push({ name:r.name, status:r.status });
  return st.topFirst(3);
}
function review(staff){
  let ref = claimed.get(staff.id);
  if (!ref){ ref = verifyQueue.pop(); if (ref) claimed.set(staff.id, ref); }
  const extras = { staff, waiting:verifyQueue.size, outbox:db.prepare("SELECT COUNT(*) AS c FROM outbox WHERE sent=0").get().c, recent:recentDecisions() };
  if (!ref) return { application:null, ...extras };
  const a = db.prepare("SELECT a.ref, a.doc, u.name, u.address, u.contact, u.email, u.prio FROM applications a JOIN users u ON u.id=a.user_id WHERE a.ref=?").get(ref);
  const m = residentByName.get(a.name.toLowerCase());
  return { application:{ ...a }, match:m ? { ...m } : null, ...extras };
}
function decide(staff, b){
  if (claimed.get(staff.id) !== b.ref || !["approved","rejected"].includes(b.decision)) return { error:"That application is not assigned to you." };
  const info = tx(() => {
    db.prepare("UPDATE applications SET status=?, decided_at=?, decided_by=? WHERE ref=?").run(b.decision, new Date().toISOString(), staff.id, b.ref);
    const u = db.prepare("SELECT u.name, u.email FROM users u JOIN applications a ON a.user_id=u.id WHERE a.ref=?").get(b.ref);
    db.prepare("INSERT INTO outbox (to_email,subject) VALUES (?,?)").run(u.email, `Your barangay clearance was ${b.decision}`);
    return u;
  });
  claimed.delete(staff.id);
  return { name:info.name, decision:b.decision };
}
function sendEmails(){   // Queue: first email in is the first one out (sending is simulated)
  const q = new Queue(), mark = db.prepare("UPDATE outbox SET sent=1 WHERE id=?");
  for (const r of db.prepare("SELECT id FROM outbox WHERE sent=0 ORDER BY id").all()) q.enqueue(r.id);
  let sent = 0; while (q.size){ mark.run(q.dequeue()); sent++; }
  return { sent };
}

/* ---------- schedule, slots, booking ---------- */
const pad = n => String(n).padStart(2, "0");
const dateKey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const isWeekend = d => d.getDay() === 0 || d.getDay() === 6;
function parseDate(s){ const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(typeof s === "string" ? s : ""); if (!m) return null; const d = new Date(+m[1], +m[2]-1, +m[3]); return dateKey(d) === s ? d : null; }
function schedule(){
  const days = [], d = new Date();
  for (let i = 0; i < 14; i++){
    const k = dateKey(d), weekend = isWeekend(d);
    days.push({ date:k, weekend, free: weekend ? 0 : claimSlots.length - (bookingsByDate.get(k)?.items.length || 0) });
    d.setDate(d.getDate() + 1);
  }
  return { days };
}
function slots(date){
  const d = parseDate(date); if (!d) return { error:"Pick a valid date." };
  if (isWeekend(d)) return { closed:true };
  const iv = intervals(date);
  return { slots: claimSlots.map(m => ({ start:m, taken:iv.overlaps(m, m + SLOT_MIN) })) };
}
function book(user, b){
  const a = latest(user.id);
  if (!a || a.status !== "approved") return { error:"Your application has not been approved yet." };
  if (db.prepare("SELECT 1 FROM bookings WHERE ref=?").get(a.ref)) return { error:"You already booked a visit." };
  const d = parseDate(b.date); if (!d) return { error:"Pick a valid date." };
  const today = new Date(); today.setHours(0,0,0,0);
  if (d < today) return { error:"Pick today or a later day." };
  if (isWeekend(d)) return { error:"The barangay hall is closed on weekends. Pick a weekday." };
  const start = Number(b.start); if (!claimSlots.includes(start)) return { error:"Pick a time slot." };
  if (b.from === HALL || !hallMap.adj.has(b.from)) return { error:"Choose where you are coming from." };
  const iv = intervals(b.date);
  if (!iv.add(start, start + SLOT_MIN, a.ref)) return { error:"That time was just taken. Choose another." };
  try { db.prepare("INSERT INTO bookings (ref,date,start_min,end_min,from_purok) VALUES (?,?,?,?,?)").run(a.ref, b.date, start, start + SLOT_MIN, b.from); }
  catch (e) { iv.items = iv.items.filter(x => x.data !== a.ref); throw e; }   // keep memory and database in step
  return applicationView(user.id).booking;
}

/* ---------- resident directory (Trie and Map) ---------- */
const ms = t0 => Number(process.hrtime.bigint() - t0) / 1e6;
function searchResidents(q){
  const t0 = process.hrtime.bigint(), ids = q ? nameTrie.startsWith(String(q).trim(), 8) : [];
  return { results:ids.map(id => ({ ...residentById.get(id) })), ms:ms(t0) };
}
function lookupResident(id){
  id = String(id || "").trim().toUpperCase(); let r, t0 = process.hrtime.bigint();
  for (let i = 0; i < 1000; i++) r = residentById.get(id);
  const mapMs = ms(t0); t0 = process.hrtime.bigint();
  for (let i = 0; i < 1000; i++) residents.find(x => x.id === id);
  return { resident: r ? { ...r } : null, mapMs, scanMs:ms(t0) };
}

module.exports = { PRIORITY, registerUser, loginUser, applyStaff, loginStaff, changeStaffPassword, createSession, getSession, endSession,
  submitApplication, applicationView, photoFile, review, decide, sendEmails, schedule, slots, book, searchResidents, lookupResident };