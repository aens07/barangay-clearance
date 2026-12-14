/* app.js (browser): shared helpers and the applicant's application flow.
   All data now lives on the server, so every screen talks to it through api(). */
const DOCS = ["Government ID","Recent utility bill","Lease contract from landlord","Property title","Homeowners association / subdivision / condo certification"];
const PRIORITIES = ["Senior Citizen","PWD","Pregnant","None"];
const PUROKS = Array.from({length:9}, (_, i) => `Purok ${i+1}`);
const app = document.getElementById("app");
let user = null, staff = null, draft = {}, notice = "", loginNote = "";

const esc = s => String(s).replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const show = html => { app.innerHTML = html; const f = app.querySelector("input"); if(f) f.focus(); };
const val = id => document.getElementById(id).value;
const setErr = msg => { const e = document.getElementById("err"); if(e) e.textContent = msg; };
const onEnter = (id, fn) => { document.getElementById(id).onkeydown = e => { if(e.key === "Enter") fn(); }; };
const pwToggle = `<label class="check"><input type="checkbox" id="showpw"> Show password</label>`;
const pwInput = (id, label, auto) => `<label for="${id}">${label}</label><input type="password" data-pw id="${id}" autocomplete="${auto}">`;
function wirePw(){
  const c = document.getElementById("showpw");
  if(c) c.onchange = () => app.querySelectorAll("input[data-pw]").forEach(i => i.type = c.checked ? "text" : "password");
}

// Talks to the server. GET when there is no body, POST (JSON) when there is one.
const NOT_CONNECTED = "This page is not connected to the app server. In the VS Code terminal run: node server.js, then open http://localhost:3000 (not Live Server).";
async function api(path, body){
  const opts = body === undefined ? {} : {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body)};
  let r, data;
  try { r = await fetch("/api/" + path, opts); data = await r.json(); } catch { return {error:NOT_CONNECTED}; }
  if(r.status === 401){ user = staff = null; loginNote = "Please log in."; home(); return {error:"Please log in."}; }
  return r.ok ? data : {error: data.error || "Something went wrong."};
}

const fmtTime = m => { const h = Math.floor(m/60), mm = String(m%60).padStart(2,"0"); return `${(h+11)%12+1}:${mm} ${h<12?"AM":"PM"}`; };
const dateKey = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
function nextOpenDay(){ const d = new Date(); while(d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate()+1); return dateKey(d); }

/* ---- Application flow: proof of residency, photo, processing ---- */
function proofChoice(){
  show(`<button class="back" id="b">Back</button>
  <h1>Proof of residency</h1><p class="sub">Choose one document you can take a photo of.</p>
  ${DOCS.map((d,i) => `<button class="opt" data-i="${i}">${d}</button>`).join("")}`);
  document.getElementById("b").onclick = dashboard;
  app.querySelectorAll(".opt").forEach(b => b.onclick = () => upload(DOCS[b.dataset.i]));
}

// Shrinks the photo (max 1280 px, JPEG) so uploads stay small and fast.
function readPhoto(file){
  return new Promise((resolve, reject) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, 1280 / Math.max(img.width, img.height)), c = document.createElement("canvas");
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); resolve(c.toDataURL("image/jpeg", 0.8));
    };
    img.onerror = () => reject(new Error("not an image"));
    img.src = url;
  });
}

function upload(doc){
  let photo = null;
  show(`<button class="back" id="b">Back</button>
  <h1>${esc(doc)}</h1><p class="sub">Take or upload a clear photo. All four corners should be visible.</p>
  <label class="drop" id="drop" for="file"><span>Tap to take or choose a photo</span></label>
  <input type="file" id="file" accept="image/*" hidden>
  <div class="err" id="err" role="alert"></div>
  <button class="btn" id="submit">Submit application</button>`);
  document.getElementById("b").onclick = proofChoice;
  document.getElementById("file").onchange = async ev => {
    const f = ev.target.files[0]; if(!f) return;
    try { photo = await readPhoto(f); } catch { photo = null; return setErr("That file is not a usable image."); }
    document.getElementById("drop").innerHTML = `<img src="${photo}" alt="Preview of ${esc(doc)}">`; setErr("");
  };
  document.getElementById("submit").onclick = async () => {
    if(!photo) return setErr("Add a photo of your document first.");
    const btn = document.getElementById("submit"); btn.disabled = true;
    const r = await api("application", {doc, photo});
    btn.disabled = false;
    if(r.error) return setErr(r.error);
    processing(r.ref);
  };
}

function processing(ref){
  show(`<div class="status" id="st"><div class="spinner" aria-label="Processing"></div>
  <p><b>Please wait for your documents to be processed.</b></p>
  <p>You will be emailed once it's been verified.</p>
  <p class="sub">Reference number: <b>${ref}</b></p></div>`);
  setTimeout(() => {
    const st = document.getElementById("st"); if(!st) return;   // the person already left this page
    st.innerHTML = `<div class="done" role="img" aria-label="Done">&#10003;</div>
    <p><b>Please wait for your documents to be processed.</b></p>
    <p>You will be emailed once it's been verified.</p>
    <p class="sub">Reference number: <b>${ref}</b></p>
    <button class="btn alt" id="acct">Back to my account</button>`;
    document.getElementById("acct").onclick = dashboard;
  }, 3000);
}

/* ---- Approved: claim details and visit booking (what the applicant sees) ---- */
const visitHtml = b => `<div class="rec"><b>Visit booked</b><br>${esc(b.date)} at ${fmtTime(b.start)}<br>
  Shortest route: ${b.route.path.map(esc).join(" &gt; ")} (${b.route.distance} m)</div>`;

async function claimPage(){
  const r = await api("application");
  if(r.error) return;
  const a = r.application;
  if(!a || a.status !== "approved") return dashboard();
  show(`<div class="status"><div class="done">&#10003;</div><h1>Approved</h1>
  <p>You can now claim your barangay clearance at your barangay hall.</p>
  <p class="sub">Reference number: <b>${a.ref}</b></p></div>
  <div id="visit">${a.booking ? visitHtml(a.booking) : `
    <label for="day">Pick a day to claim it</label><input type="date" id="day" min="${dateKey(new Date())}" value="${nextOpenDay()}">
    <label for="slot">Time</label><select id="slot"></select>
    <label for="from">Where are you coming from?</label>
    <select id="from">${PUROKS.map(p => `<option>${p}</option>`).join("")}</select>
    <div class="err" id="err" role="alert"></div>
    <button class="btn" id="book">Book my visit</button>`}</div>
  <button class="btn alt" id="n">Back to my account</button>`);
  document.getElementById("n").onclick = dashboard;
  if(a.booking) return;
  const slotSel = document.getElementById("slot"), day = document.getElementById("day");
  const fill = async () => {
    const s = await api("slots?date=" + encodeURIComponent(day.value));
    slotSel.innerHTML = s.error ? `<option disabled>Pick a valid date</option>`
      : s.closed ? `<option disabled>Unavailable on weekends</option>`
      : s.slots.map(x => `<option value="${x.start}" ${x.taken ? "disabled" : ""}>${fmtTime(x.start)}${x.taken ? " (taken)" : ""}</option>`).join("");
  };
  day.onchange = fill; fill();
  document.getElementById("book").onclick = async () => {
    const b = await api("book", {date:day.value, start:Number(slotSel.value), from:val("from")});
    if(b.error){ setErr(b.error); fill(); return; }
    document.getElementById("visit").innerHTML = visitHtml(b);
  };
}