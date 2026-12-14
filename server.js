/* server.js: web server and JSON API. Start it with:  node server.js   then open http://localhost:3000 */
const http = require("http"), fs = require("fs"), path = require("path"), os = require("os");
const svc = require("./db");
// "node server.js --lan" lets phones on the same Wi-Fi reach the app. Without it, only this computer can.
const LAN = process.argv.includes("--lan");
const PORT = process.env.PORT || 3000, HOST = process.env.HOST || (LAN || process.env.PORT ? "0.0.0.0" : "127.0.0.1");   // hosting platforms set PORT
const PUBLIC = path.join(__dirname, "public");
const MIME = { ".html":"text/html; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".css":"text/css; charset=utf-8",
  ".jpg":"image/jpeg", ".jpeg":"image/jpeg", ".png":"image/png", ".webp":"image/webp", ".pdf":"application/pdf", ".svg":"image/svg+xml" };
const SECURITY = { "X-Content-Type-Options":"nosniff", "X-Frame-Options":"SAMEORIGIN", "Referrer-Policy":"no-referrer",
  "Content-Security-Policy":"default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; frame-src 'self'; base-uri 'none'; form-action 'self'" };

function json(res, status, data, extra = {}){
  res.writeHead(status, { ...SECURITY, ...extra, "Content-Type":"application/json; charset=utf-8", "Cache-Control":"no-store" });
  res.end(JSON.stringify(data));
}
function readBody(req){
  const MAX = 6_000_000;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on("data", c => { size += c.length; if (size <= MAX) chunks.push(c); });
    req.on("end", () => {
      if (size > MAX) return reject({ status:413, error:"That upload is too large." });
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject({ status:400, error:"Bad request." }); }
    });
    req.on("error", reject);
  });
}
function serveStatic(p, res){
  let f;
  try { f = path.normalize(path.join(PUBLIC, decodeURIComponent(p === "/" ? "/index.html" : p))); } catch { return json(res, 400, { error:"Bad request." }); }
  if (!f.startsWith(PUBLIC + path.sep)) return json(res, 403, { error:"Forbidden." });
  fs.readFile(f, (err, data) => {
    if (err) return json(res, 404, { error:"Not found." });
    res.writeHead(200, { ...SECURITY, "Cache-Control":"no-cache", "Content-Type": MIME[path.extname(f).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
}

/* ---- routes: role is null (anyone), "user", "staff" or "any" (any logged-in person) ---- */
const route = {};
const def = (method, p, role, fn) => { route[method + " " + p] = { role, fn }; };
const cookie = token => ({ cookie: token ? `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=7200` : "sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0" });

def("GET",  "/api/me", null, c => !c.session ? { role:null } : c.session.role === "user" ? { role:"user", user:c.session.user } : { role:"staff", staff:c.session.staff });
def("POST", "/api/register", null, c => svc.registerUser(c.body));
def("POST", "/api/login", null, c => { const r = svc.loginUser(c.body.id, c.body.password); if (r.error) return r; Object.assign(c.out, cookie(svc.createSession("user", r.user.id))); return { user:r.user }; });
def("POST", "/api/logout", null, c => { svc.endSession(c.token); Object.assign(c.out, cookie(null)); return { ok:true }; });
def("POST", "/api/staff/apply", null, c => svc.applyStaff(c.body));
def("POST", "/api/staff/login", null, c => { const r = svc.loginStaff(c.body.username, c.body.password); if (r.error) return r; Object.assign(c.out, cookie(svc.createSession("staff", r.staff.id))); return { staff:r.staff }; });

def("GET",  "/api/schedule", "user", () => svc.schedule());
def("GET",  "/api/application", "user", c => ({ application:svc.applicationView(c.session.user.id) }));
def("POST", "/api/application", "user", c => svc.submitApplication(c.session.user, c.body));
def("GET",  "/api/slots", "user", c => svc.slots(c.query.get("date")));
def("POST", "/api/book", "user", c => svc.book(c.session.user, c.body));
def("GET",  "/api/photo", "any", c => { const f = svc.photoFile(c.session, c.query.get("ref")); if (!f) throw { status:404, error:"Not found." }; return { file:f }; });

def("GET",  "/api/staff/review", "staff", c => svc.review(c.session.staff));
def("POST", "/api/staff/decide", "staff", c => svc.decide(c.session.staff, c.body));
def("POST", "/api/staff/send-emails", "staff", () => svc.sendEmails());
def("POST", "/api/staff/password", "staff", c => svc.changeStaffPassword(c.session.staff, c.body, c.token));
def("GET",  "/api/staff/residents", "staff", c => svc.searchResidents(c.query.get("q")));
def("GET",  "/api/staff/resident", "staff", c => svc.lookupResident(c.query.get("id")));

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/")) return serveStatic(url.pathname, res);
    const r = route[req.method + " " + url.pathname];
    if (!r) return json(res, 404, { error:"Not found." });
    const cookies = Object.fromEntries((req.headers.cookie || "").split(/;\s*/).filter(Boolean).map(c => { const i = c.indexOf("="); return [c.slice(0, i), c.slice(i + 1)]; }));
    const token = cookies.sid, session = svc.getSession(token);
    if (r.role && (!session || (r.role !== "any" && session.role !== r.role))) return json(res, 401, { error:"Please log in." });
    let body = {};
    if (req.method === "POST"){
      if (!/^application\/json/.test(req.headers["content-type"] || "")) return json(res, 415, { error:"Send JSON." });
      body = await readBody(req);
    }
    const out = {}, result = r.fn({ body, query:url.searchParams, session, token, out });
    if (result.file){
      return fs.readFile(result.file, (err, data) => {
        if (err) return json(res, 404, { error:"Not found." });
        res.writeHead(200, { ...SECURITY, "Cache-Control":"private, no-store", "Content-Type": MIME[path.extname(result.file).toLowerCase()] || "application/octet-stream" });
        res.end(data);
      });
    }
    json(res, result.error ? 400 : 200, result, out.cookie ? { "Set-Cookie": req.headers["x-forwarded-proto"] === "https" ? out.cookie + "; Secure" : out.cookie } : {});
  } catch (e) {
    if (e && e.status) return json(res, e.status, { error:e.error });
    console.error(e); json(res, 500, { error:"Server error." });
  }
}).listen(PORT, HOST, () => {
  console.log(`Barangay clearance app running at http://localhost:${PORT}  (stop with Ctrl+C)`);
  if (LAN){
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === "IPv4" && !i.internal).map(i => i.address);
    console.log(ips.length ? "On your phone (same Wi-Fi), open:\n" + ips.map(ip => `  http://${ip}:${PORT}`).join("\n") : "No network found. Connect to Wi-Fi first.");
    console.log("Anyone on this network can reach the app while it runs this way.");
  }
});