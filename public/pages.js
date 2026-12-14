/* pages.js (browser): login, registration, dashboard, law page, staff pages and the verifier. */

/* ---- Home = login ---- */
function home(){
  const n = loginNote; loginNote = "";
  show(`<h1>Barangay Clearance</h1>
  <p class="sub">Log in to apply for your clearance.</p>
  ${n ? `<div class="rec" role="status">${esc(n)}</div>` : ""}
  <label for="id">Mobile number or email</label><input type="text" id="id" autocomplete="username">
  ${pwInput("pw","Password","current-password")}${pwToggle}
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="go">Log in</button>
  <button class="btn alt" id="reg">Create an account</button>
  <div class="row"><button class="btn alt" id="sa">Apply as staff</button><button class="btn alt" id="sl">Staff login</button></div>`);
  wirePw();
  const go = async () => {
    const r = await api("login", {id:val("id"), password:val("pw")});
    if(r.error) return setErr(r.error);
    user = r.user; dashboard();
  };
  document.getElementById("go").onclick = go; onEnter("pw", go);
  document.getElementById("reg").onclick = register;
  document.getElementById("sa").onclick = staffApply;
  document.getElementById("sl").onclick = staffLogin;
}

async function logout(){ await api("logout", {}); user = staff = null; home(); }

/* ---- Registration ---- */
function register(){
  const d = draft;
  const f = (id, label, type, extra = "") => `<label for="${id}">${label}</label><input type="${type}" id="${id}" value="${esc(d[id] || "")}" ${extra}>`;
  show(`<button class="back" id="b">Back to log in</button>
  <h1>Create an account</h1><p class="sub">Fill in your details. They will be used for your clearance.</p>
  ${f("name","Full name","text",'autocomplete="name"')}
  ${f("address","Address","text",'autocomplete="street-address"')}
  ${f("contact","Contact number","tel",'placeholder="09XXXXXXXXX"')}
  ${f("email","Email","email",'autocomplete="email"')}
  <label for="prio">Priority lane (if any)</label>
  <select id="prio">${PRIORITIES.map(k => `<option ${d.prio === k ? "selected" : ""}>${k}</option>`).join("")}</select>
  ${pwInput("pw","Password (8+ characters, letters and numbers)","new-password")}
  ${pwInput("pw2","Confirm password","new-password")}${pwToggle}
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="go">Register</button>`);
  wirePw();
  document.getElementById("b").onclick = () => { draft = {}; home(); };
  const go = async () => {
    const x = {name:val("name"), address:val("address"), contact:val("contact"), email:val("email"), prio:val("prio")};
    draft = x;
    if(val("pw") !== val("pw2")) return setErr("The two passwords do not match.");
    const r = await api("register", {...x, password:val("pw")});
    if(r.error) return setErr(r.error);
    draft = {}; loginNote = "Account created. You can log in now."; home();
  };
  document.getElementById("go").onclick = go; onEnter("pw2", go);
}

/* ---- Dashboard (after login) ---- */
function scheduleHtml(days){
  return `<ul class="sched">${days.map(d => {
    const [y, m, dd] = d.date.split("-").map(Number);
    const label = new Date(y, m-1, dd).toLocaleDateString("en-PH", {weekday:"short", month:"short", day:"numeric"});
    return `<li class="${d.weekend ? "off" : ""}"><span>${label}</span><b>${d.weekend ? "Unavailable" : `Available, ${d.free} slots`}</b></li>`;
  }).join("")}</ul>`;
}

async function dashboard(){
  if(!user) return home();
  const [ap, sc] = await Promise.all([api("application"), api("schedule")]);
  if(ap.error || sc.error) return;
  const a = ap.application;
  const box = !a ? `<p>You have not applied yet.</p><button class="btn" id="apply">Apply for barangay clearance</button>`
    : a.status === "pending" ? `<p>Your application <b>${a.ref}</b> is waiting to be checked. You will be emailed once it's been verified.</p>`
    : a.status === "approved" ? `<p>Your application <b>${a.ref}</b> was approved. You can now claim your barangay clearance at your barangay hall.</p>
      <button class="btn" id="claim">${a.booking ? "View my visit" : "Pick your claim schedule"}</button>`
    : `<p>Your application <b>${a.ref}</b> was not approved. Please send a clearer photo or a different document.</p><button class="btn" id="apply">Apply again</button>`;
  show(`<h1>Hello, ${esc(user.name.split(" ")[0])}</h1><p class="sub">Your barangay clearance account.</p>
  <h2>My application</h2><div class="rec">${box}</div>
  <h2>Claim schedule</h2>
  <p class="sub">The barangay hall is open Monday to Friday, 8:00 AM to 12:00 PM and 1:00 PM to 5:00 PM. Weekends are unavailable.</p>
  ${scheduleHtml(sc.days)}
  <h2>Know the law</h2>
  <button class="opt" id="law"><b>Law on barangay clearance</b><br><span class="sub">Tap to read what the law says.</span></button>
  <button class="btn alt" id="lo">Log out</button>`);
  const apply = document.getElementById("apply"), claim = document.getElementById("claim");
  if(apply) apply.onclick = proofChoice;
  if(claim) claim.onclick = claimPage;
  document.getElementById("law").onclick = lawPage;
  document.getElementById("lo").onclick = logout;
}

/* ---- Law page (summary in plain words; official texts linked) ---- */
const LAW_PDF = "";   // optional: put an official PDF in the public folder and set its file name (example: "RA7160.pdf")
function lawPage(){
  show(`<button class="back" id="b">Back to my account</button>
  <h1>Barangay clearance and the law</h1>
  <p class="sub">A plain-language summary. It is not legal advice.</p>
  <h2>Local Government Code of 1991 (RA 7160), Section 152(c)</h2>
  <div class="rec">A city or municipality cannot issue a license or permit for a business or activity unless the barangay where it takes place has first given a clearance.
  The barangay council may charge a reasonable fee for it. The barangay must act on the application within seven working days.
  If it does not, the city or municipality may issue the permit anyway.</div>
  <h2>First Time Jobseekers Assistance Act (RA 11261)</h2>
  <div class="rec">First-time jobseekers do not pay fees for a barangay clearance when they use it to apply for work.
  They must present a barangay certification that they are first-time jobseekers, and the benefit can be used once.</div>
  <h2>Good to know</h2>
  <div class="rec">Section 152(c) spells out clearances for businesses and activities. Clearances for personal use, such as for employment,
  follow your barangay's own ordinance and posted fee schedule. If you are charged a fee, you can ask which ordinance allows it and ask for an official receipt.</div>
  ${LAW_PDF ? `<iframe src="${esc(LAW_PDF)}" title="Law document" style="width:100%;height:420px;border:1px solid var(--line);margin-top:12px"></iframe>` : ""}
  <a class="btn" href="https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html" target="_blank" rel="noopener">Read RA 7160 (official text)</a>
  <a class="btn alt" href="https://lawphil.net/statutes/repacts/ra2019/ra_11261_2019.html" target="_blank" rel="noopener">Read RA 11261 (official text)</a>`);
  document.getElementById("b").onclick = dashboard;
}

/* ---- Staff: apply, login, change password ---- */
function staffApply(){
  show(`<button class="back" id="b">Back to log in</button>
  <h1>Apply as staff</h1><p class="sub">Choose a username. A password will be generated for you.</p>
  <label for="sn">Full name</label><input type="text" id="sn" autocomplete="name">
  <label for="un">Username</label><input type="text" id="un" autocomplete="off" placeholder="example: juan_staff">
  ${pwInput("code","Staff access code","off")}${pwToggle}
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="go">Apply</button>`);
  wirePw();
  document.getElementById("b").onclick = home;
  const go = async () => {
    const un = val("un").trim();
    const r = await api("staff/apply", {name:val("sn"), username:un, code:val("code")});
    if(r.error) return setErr(r.error);
    show(`<div class="status"><div class="done">&#10003;</div><h1>Staff account created</h1></div>
      <p>Username: <b>${esc(un)}</b></p><p>Your password (shown only once, write it down):</p>
      <div class="pwbox">${esc(r.password)}</div><p class="sub">You can change it after you log in.</p>
      <button class="btn" id="n">Go to staff login</button>`);
    document.getElementById("n").onclick = staffLogin;
  };
  document.getElementById("go").onclick = go; onEnter("code", go);
}

function staffLogin(){
  show(`<button class="back" id="b">Back to log in</button>
  <h1>Staff login</h1><p class="sub">Enter your username, then your password.</p>
  <label for="un">Username</label><input type="text" id="un" autocomplete="username">
  ${pwInput("pw","Password","current-password")}${pwToggle}
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="go">Log in</button>`);
  wirePw();
  document.getElementById("b").onclick = home;
  const go = async () => {
    const r = await api("staff/login", {username:val("un").trim(), password:val("pw")});
    if(r.error) return setErr(r.error);
    staff = r.staff; verifier();
  };
  document.getElementById("go").onclick = go; onEnter("pw", go);
}

function staffPassword(){
  if(!staff) return staffLogin();
  show(`<button class="back" id="b">Back to verifier</button><h1>Change password</h1>
  ${pwInput("cur","Current password","current-password")}
  ${pwInput("n1","New password (8+ characters, letters and numbers)","new-password")}
  ${pwInput("n2","Confirm new password","new-password")}${pwToggle}
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="go">Change password</button>`);
  wirePw();
  document.getElementById("b").onclick = verifier;
  const go = async () => {
    if(val("n1") !== val("n2")) return setErr("The two new passwords do not match.");
    const r = await api("staff/password", {current:val("cur"), next:val("n1")});
    if(r.error) return setErr(r.error);
    notice = "Password changed."; verifier();
  };
  document.getElementById("go").onclick = go; onEnter("n2", go);
}

/* ---- Verifier panel (staff) ---- */
function panelExtras(r){
  const n = notice; notice = "";
  const recent = r.recent.map(d => `<li>${esc(d.name)}: ${d.status}</li>`).join("");
  return `<div class="rec">Signed in as <b>${esc(r.staff.username)}</b>${r.staff.autogenerated ? ". Your password was autogenerated, so please change it." : "."}
    <button class="hit" id="cpw">Change password</button></div>
  <div class="rec">Emails waiting to send: <b>${r.outbox}</b>
    ${r.outbox ? `<button class="hit" id="send">Send emails now</button>` : ""}
    ${n ? `<br>${esc(n)}` : ""}
    ${recent ? `<br>Recent decisions:<ul style="margin:4px 0 0;padding-left:18px">${recent}</ul>` : ""}</div>
  <button class="btn alt" id="d">Resident directory</button>
  <button class="btn alt" id="lo">Log out</button>`;
}
function wirePanel(){
  document.getElementById("cpw").onclick = staffPassword;
  document.getElementById("d").onclick = directory;
  document.getElementById("lo").onclick = logout;
  const s = document.getElementById("send");
  if(s) s.onclick = async () => { const r = await api("staff/send-emails", {}); if(r.error) return; notice = `${r.sent} email(s) sent (simulated).`; verifier(); };
}

async function verifier(){
  if(!staff) return staffLogin();
  const r = await api("staff/review");
  if(r.error) return;
  staff = r.staff;
  const a = r.application, m = r.match;
  show(`<h1>Verifier panel</h1>` + (!a ? `<p class="sub">No applications are waiting.</p>` : `
  <p class="sub">Next in line (priority lanes go first). Waiting after this one: ${r.waiting}</p>
  <dl><dt>Reference</dt><dd>${a.ref}</dd><dt>Name</dt><dd>${esc(a.name)}</dd>
  <dt>Address</dt><dd>${esc(a.address)}</dd><dt>Contact</dt><dd>${esc(a.contact)}</dd>
  <dt>Email</dt><dd>${esc(a.email)}</dd><dt>Lane</dt><dd>${a.prio === "None" ? "Regular" : `<span class="tag">${esc(a.prio)}</span>`}</dd>
  <dt>Document</dt><dd>${esc(a.doc)}</dd></dl>
  <div class="rec">${m ? `Existing resident record found: <b>${m.id}</b>, age ${m.age}, ${esc(m.street)}.` : "No existing resident record with this name. Check the document carefully."}</div>
  <img src="/api/photo?ref=${encodeURIComponent(a.ref)}" alt="Submitted document" style="width:100%;max-height:240px;object-fit:contain;border:1px solid var(--line);border-radius:4px;margin-top:10px">
  <div class="err" id="err" role="alert"></div>
  <div class="row"><button class="btn approve" id="ok">Approve</button><button class="btn reject" id="no">Reject</button></div>`) + panelExtras(r));
  wirePanel();
  if(a){
    const decide = async decision => { const d = await api("staff/decide", {ref:a.ref, decision}); if(d.error) return setErr(d.error); decided(d); };
    document.getElementById("ok").onclick = () => decide("approved");
    document.getElementById("no").onclick = () => decide("rejected");
  }
}

function decided(d){
  const yes = d.decision === "approved";
  show(`<div class="status"><div class="done ${yes ? "" : "bad"}">${yes ? "&#10003;" : "&#10007;"}</div>
  <h1>${yes ? "Approved" : "Not approved"}</h1>
  <p>${esc(d.name)} ${yes ? "will see: <i>You can now claim your barangay clearance at your barangay hall.</i>" : "will see that the document could not be verified."}</p>
  <p class="sub">An email to the applicant has been queued.</p>
  <button class="btn" id="nx">Next application</button></div>`);
  document.getElementById("nx").onclick = verifier;
}

/* ---- Resident directory (Trie search and Map lookup, done on the server) ---- */
function directory(){
  if(!staff) return staffLogin();
  show(`<button class="back" id="b">Back to verifier</button>
  <h1>Resident directory</h1>
  <p class="sub">5,000 mock residents. Try typing "Dela C".</p>
  <label for="q">Search by surname</label><input type="text" id="q" autocomplete="off">
  <div id="hits"></div>
  <label for="rid">Look up by resident ID</label><input type="text" id="rid" placeholder="R00123" autocomplete="off">
  <div id="out"></div>`);
  document.getElementById("b").onclick = verifier;
  const out = document.getElementById("out");
  const card = r => `<div class="rec"><b>${esc(r.first)} ${esc(r.last)}</b><br>ID ${r.id}, age ${r.age}<br>${esc(r.street)}</div>`;
  document.getElementById("q").oninput = async e => {
    const q = e.target.value.trim(), hits = document.getElementById("hits");
    if(!q){ hits.innerHTML = ""; return; }
    const r = await api("staff/residents?q=" + encodeURIComponent(q));
    if(r.error) return;
    hits.innerHTML = r.results.map(x => `<button class="hit" data-id="${x.id}">${esc(x.last)}, ${esc(x.first)} (${x.id})</button>`).join("")
      + (r.results.length ? `<p class="sub">Trie search took ${r.ms.toFixed(3)} ms.</p>` : "");
    const byId = new Map(r.results.map(x => [x.id, x]));
    hits.querySelectorAll(".hit").forEach(b => b.onclick = () => out.innerHTML = card(byId.get(b.dataset.id)));
  };
  document.getElementById("rid").oninput = async e => {
    const id = e.target.value.trim();
    if(!id){ out.innerHTML = ""; return; }
    const r = await api("staff/resident?id=" + encodeURIComponent(id));
    if(r.error) return;
    out.innerHTML = (r.resident ? card(r.resident) : `<div class="rec">No resident with ID ${esc(id)}.</div>`)
      + `<p class="sub">1,000 lookups: Map ${r.mapMs.toFixed(2)} ms vs scanning the array ${r.scanMs.toFixed(2)} ms.</p>`;
  };
}

/* ---- Start: restore the session if the person is already logged in ---- */
(async () => {
  const r = await api("me");
  if(r.error){ loginNote = r.error; home(); }
  else if(r.role === "user"){ user = r.user; dashboard(); }
  else if(r.role === "staff"){ staff = r.staff; verifier(); }
  else home();
})();