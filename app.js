/* Colt iOS PWA — V1.1
   Upgrades: emoji categories, CSV import/export, rollover, light theme, haptics.
*/
const SCREENS = ["home","budget","tasks","stats","settings"];

// Routing
const tabbar = () => {
  const buttons = document.querySelectorAll('.tabbar button');
  buttons.forEach(btn => {
    btn.addEventListener('click', () => {
      vibe();
      const target = btn.dataset.screen;
      SCREENS.forEach(id => document.getElementById(id).classList.toggle('active', id === target));
      buttons.forEach(b => b.classList.toggle('active', b === btn));
      if (target === 'stats') drawChart();
      if (target === 'home') refreshHomeStats();
    });
  });
};

// Date Helpers
const todayISO = () => new Date().toISOString().slice(0,10);
const ymKey = (d) => { const dt = new Date(d); return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}`; };

// IndexedDB
const DB_NAME = 'colt-app';
const DB_VERSION = 2;
let idb;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('transactions')) {
        const tx = db.createObjectStore('transactions', { keyPath: 'id', autoIncrement: true });
        tx.createIndex('byDate', 'date');
      }
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => { idb = req.result; resolve(idb); };
    req.onerror = () => reject(req.error);
  });
}
function txStore(mode='readonly') { return idb.transaction(['transactions'], mode).objectStore('transactions'); }
function taskStore(mode='readonly') { return idb.transaction(['tasks'], mode).objectStore('tasks'); }
function metaStore(mode='readonly') { return idb.transaction(['meta'], mode).objectStore('meta'); }

// Meta helpers
async function setMeta(key, value) {
  return new Promise((resolve, reject) => {
    const store = metaStore('readwrite'); const req = store.put({ key, value });
    req.onsuccess = () => resolve(true); req.onerror = () => reject(req.error);
  });
}
async function getMeta(key) {
  return new Promise((resolve, reject) => {
    const store = metaStore('readonly'); const req = store.get(key);
    req.onsuccess = () => resolve(req.result?.value); req.onerror = () => reject(req.error);
  });
}

// Transactions API
async function addTransaction(obj) {
  return new Promise((resolve, reject) => {
    const store = txStore('readwrite'); const req = store.add(obj);
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
async function getAllTransactions() {
  return new Promise((resolve, reject) => {
    const store = txStore('readonly'); const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
  });
}
async function deleteTransaction(id) {
  return new Promise((resolve, reject) => {
    const store = txStore('readwrite'); const req = store.delete(id);
    req.onsuccess = () => resolve(true); req.onerror = () => reject(req.error);
  });
}

// Tasks API
async function addTask(text) {
  return new Promise((resolve, reject) => {
    const store = taskStore('readwrite'); const req = store.add({ text, done:false, createdAt: Date.now() });
    req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error);
  });
}
async function toggleTask(id) {
  return new Promise((resolve, reject) => {
    const tx = idb.transaction(['tasks'], 'readwrite'); const store = tx.objectStore('tasks');
    const getReq = store.get(id);
    getReq.onsuccess = () => { const it = getReq.result; if (!it) return resolve(false); it.done = !it.done; store.put(it).onsuccess = () => resolve(true); };
    getReq.onerror = () => reject(getReq.error);
  });
}
async function deleteTask(id) {
  return new Promise((resolve, reject) => {
    const store = taskStore('readwrite'); const req = store.delete(id);
    req.onsuccess = () => resolve(true); req.onerror = () => reject(req.error);
  });
}
async function getAllTasks() {
  return new Promise((resolve, reject) => {
    const store = taskStore('readonly'); const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
  });
}

// UI Helpers
const $ = (sel) => document.querySelector(sel);
const el = (tag, attrs={}, ...children) => {
  const n = document.createElement(tag);
  Object.entries(attrs).forEach(([k,v]) => {
    if (k === 'class') n.className = v; else if (k==='dataset') Object.assign(n.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined) n.setAttribute(k, v);
  });
  for (const c of children) n.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return n;
};
const fmt = (n) => `$${(Math.round(n*100)/100).toLocaleString(undefined,{minimumFractionDigits:2, maximumFractionDigits:2})}`;
const vibe = (ms=10) => { if (navigator.vibrate) navigator.vibrate(ms); };

// Render
async function renderTxList() {
  const list = $('#txList'); list.innerHTML = '';
  const all = (await getAllTransactions()).sort((a,b) => new Date(b.date) - new Date(a.date));
  for (const t of all) {
    const sign = t.type === 'income' ? 1 : -1;
    const li = el('li', {},
      el('div', {}, el('div', {class:'badge'}, t.category || t.type), el('div', {class:'muted'}, new Date(t.date).toLocaleDateString())),
      el('div', {}, el('strong', {class:`amount ${sign>0?'pos':'neg'}`}, `${sign>0?'+':'-'}${fmt(Math.abs(t.amount))}`)),
      el('button', {class:'ghost', onclick: async () => { vibe(); await deleteTransaction(t.id); renderTxList(); refreshHomeStats(); drawChart(); }}, '🗑️')
    );
    list.append(li);
  }
}
async function renderTasks() {
  const list = $('#taskList'); list.innerHTML = '';
  const all = (await getAllTasks()).sort((a,b) => a.done - b.done || a.createdAt - b.createdAt);
  for (const t of all) {
    const li = el('li', {},
      el('label', {}, 
        el('input', { type:'checkbox', checked: t.done ? '' : null, onchange: async () => { vibe(); await toggleTask(t.id); renderTasks(); }}),
        ' ',
        el('span', {class: t.done ? 'muted' : ''}, t.text)
      ),
      el('button', {class:'ghost', onclick: async () => { vibe(); await deleteTask(t.id); renderTasks(); }}, '🗑️')
    );
    list.append(li);
  }
}

// Home stats
async function refreshHomeStats() {
  const all = await getAllTransactions();
  const ym = ymKey(new Date());
  let inc = 0, exp = 0;
  for (const t of all) {
    if (ymKey(t.date) !== ym) continue;
    if (t.type === 'income') inc += Number(t.amount || 0);
    else exp += Number(t.amount || 0);
  }
  $('#homeIncome').textContent = fmt(inc);
  $('#homeExpenses').textContent = fmt(exp);
  $('#homeNet').textContent = fmt(inc - exp);
}

// Chart
function drawBars(ctx, labels, values, goal) {
  const W = ctx.canvas.width, H = ctx.canvas.height;
  ctx.clearRect(0,0,W,H);
  ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--card') || '#0a0a0a';
  ctx.fillRect(0,0,W,H);
  const pad = 24, axis = 20;
  const innerW = W - pad*2, innerH = H - pad*2 - axis;
  const maxVal = Math.max(...values, goal || 0, 10);
  const barW = innerW / values.length * 0.7;
  const step = innerW / values.length;
  // grid
  ctx.strokeStyle = '#1f1f1f'; if (document.documentElement.dataset.theme === 'light') ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 1;
  for (let i=0;i<=4;i++) { const y = pad + innerH - (innerH * i/4); ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W-pad, y); ctx.stroke(); }
  // goal line
  if (goal && goal>0) {
    const y = pad + innerH - (innerH * goal / maxVal);
    ctx.strokeStyle = '#ef4444'; ctx.setLineDash([6,6]); ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W-pad, y); ctx.stroke(); ctx.setLineDash([]);
  }
  // bars
  ctx.fillStyle = '#4ade80';
  values.forEach((v,i) => {
    const x = pad + i*step + (step - barW)/2;
    const h = innerH * (v / maxVal);
    ctx.fillRect(x, pad + innerH - h, barW, Math.max(2,h));
  });
  // x labels (sparse)
  ctx.fillStyle = '#9ca3af'; ctx.font = '10px -apple-system, Inter, sans-serif';
  labels.forEach((lb,i) => { if (i%Math.ceil(labels.length/8)!==0) return; ctx.fillText(lb, pad + i*step, H - 6); });
}

async function drawChart() {
  const canvas = document.getElementById('chart'); const ctx = canvas.getContext('2d');
  const all = await getAllTransactions();
  const now = new Date(); const ym = ymKey(now);
  const daysInMonth = new Date(now.getFullYear(), now.getMonth()+1, 0).getDate();
  const values = Array.from({length: daysInMonth}, () => 0);
  for (const t of all) {
    if (t.type !== 'expense') continue;
    if (ymKey(t.date) !== ym) continue;
    const d = new Date(t.date).getDate(); values[d-1] += Number(t.amount || 0);
  }
  const labels = values.map((_,i)=>String(i+1));
  const spent = values.reduce((a,b)=>a+b,0);
  const goal = Number(document.getElementById('budgetGoal').value || await getMeta('budgetGoal') || 0);
  const rollover = !!document.getElementById('rolloverToggle').checked || !!(await getMeta('rollover'));
  // compute last month carryover
  let carry = 0;
  if (rollover && goal>0) {
    const prev = new Date(now.getFullYear(), now.getMonth()-1, 1);
    const prevYM = ymKey(prev);
    let prevSpent = 0;
    for (const t of all) {
      if (t.type !== 'expense') continue;
      if (ymKey(t.date) !== prevYM) continue;
      prevSpent += Number(t.amount || 0);
    }
    carry = Math.max(0, goal - prevSpent);
  }
  const effective = goal + carry;
  drawBars(ctx, labels, values, effective || goal);
  // update summary
  document.getElementById('sumCarry').textContent = fmt(carry);
  document.getElementById('sumEffective').textContent = fmt(effective || 0);
  document.getElementById('sumSpent').textContent = fmt(spent);
  canvas.setAttribute('aria-label', `Spent ${fmt(spent)} this month ${effective?(' against effective budget '+fmt(effective)) : ''}`);
}

// JSON Export/Import
async function exportJSON() {
  const txs = await getAllTransactions(); const tasks = await getAllTasks(); const goal = await getMeta('budgetGoal');
  const settings = { theme: document.documentElement.dataset.theme || 'dark', rollover: !!(await getMeta('rollover')) };
  const data = { v:2, exportedAt: new Date().toISOString(), txs, tasks, goal, settings };
  const blob = new Blob([JSON.stringify(data,null,2)], {type:'application/json'});
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'colt-app-data.json';
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
async function importJSON(text) {
  const data = JSON.parse(text);
  await new Promise((resolve,reject)=>{ const req = indexedDB.deleteDatabase(DB_NAME); req.onsuccess = resolve; req.onerror = reject; });
  await openDB();
  if (Array.isArray(data.txs)) for (const t of data.txs) await addTransaction({type:t.type, amount:Number(t.amount), category:t.category, date:t.date, note:t.note});
  if (Array.isArray(data.tasks)) for (const t of data.tasks) await addTask(t.text);
  if (data.goal) await setMeta('budgetGoal', Number(data.goal));
  if (data.settings) {
    if (data.settings.theme) await setTheme(data.settings.theme);
    if ('rollover' in data.settings) await setMeta('rollover', !!data.settings.rollover);
  }
}

// CSV Export/Import
async function exportCSV() {
  const txs = await getAllTransactions();
  const rows = [['type','amount','category','date','note']].concat(
    txs.map(t => [t.type, t.amount, (t.category||'').replace(/,/g,';'), t.date, (t.note||'').replace(/,/g,';')])
  );
  const csv = rows.map(r => r.map(x => typeof x === 'string' && x.includes(',') ? `"${x}"` : x).join(',')).join('\n');
  const blob = new Blob([csv], {type:'text/csv'});
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = 'transactions.csv';
  document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
}
async function importCSV(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines.shift().split(',');
  const idx = { type: header.indexOf('type'), amount: header.indexOf('amount'), category: header.indexOf('category'), date: header.indexOf('date'), note: header.indexOf('note') };
  for (const ln of lines) {
    const cells = ln.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(c => c.replace(/^"|"$/g,'')); // handle quoted commas
    if (!cells[idx.type]) continue;
    await addTransaction({
      type: cells[idx.type],
      amount: Number(cells[idx.amount] || 0),
      category: cells[idx.category] || '',
      date: cells[idx.date] || todayISO(),
      note: cells[idx.note] || ''
    });
  }
}

// Hints + share
function setupHints() {
  const shareBtn = document.getElementById('shareBtn');
  shareBtn.addEventListener('click', async () => {
    vibe();
    try {
      if (navigator.share) await navigator.share({ title: document.title, url: location.href });
      else { await navigator.clipboard.writeText(location.href); alert('Link copied. Open in Safari → Add to Home Screen.'); }
    } catch (e) {}
  });
}

// Service worker
function setupSW() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js'); });
  }
}

// Theme
async function setTheme(mode) {
  document.documentElement.dataset.theme = mode === 'light' ? 'light' : 'dark';
  await setMeta('theme', document.documentElement.dataset.theme);
  const toggle = document.getElementById('themeToggle');
  if (toggle) toggle.checked = document.documentElement.dataset.theme === 'light';
}
async function initTheme() {
  const saved = await getMeta('theme');
  await setTheme(saved || 'dark');
}

// Forms
function setupForms() {
  const txForm = document.getElementById('txForm');
  txForm.date.value = todayISO();
  txForm.addEventListener('submit', async (e) => {
    e.preventDefault(); vibe();
    const fd = new FormData(txForm);
    const obj = { type: fd.get('type'), amount: Number(fd.get('amount')), category: fd.get('category'), date: fd.get('date'), note: fd.get('note') || '' };
    if (!obj.amount || obj.amount <= 0) return alert('Amount must be > 0');
    await addTransaction(obj);
    txForm.reset(); txForm.date.value = todayISO();
    renderTxList(); refreshHomeStats(); drawChart();
  });

  const quick = document.getElementById('quickExpenseForm');
  quick.addEventListener('submit', async (e) => {
    e.preventDefault(); vibe();
    const fd = new FormData(quick);
    const amount = Number(fd.get('amount')); const category = fd.get('category'); const note = fd.get('note') || '';
    if (!amount || amount <= 0) return alert('Amount must be > 0');
    await addTransaction({ type:'expense', amount, category, date: todayISO(), note });
    quick.reset(); renderTxList(); refreshHomeStats(); drawChart();
  });

  const taskForm = document.getElementById('taskForm');
  taskForm.addEventListener('submit', async (e) => {
    e.preventDefault(); vibe();
    const fd = new FormData(taskForm);
    await addTask(fd.get('text')); taskForm.reset(); renderTasks();
  });

  document.getElementById('exportBtn').addEventListener('click', exportJSON);
  document.getElementById('importBtn').addEventListener('click', async () => {
    const txt = document.getElementById('ioArea').value.trim();
    if (!txt) return alert('Paste JSON first'); await importJSON(txt);
    renderTxList(); refreshHomeStats(); renderTasks(); drawChart(); alert('Imported JSON');
  });
  document.getElementById('exportCsvBtn').addEventListener('click', exportCSV);
  document.getElementById('importCsvBtn').addEventListener('click', async () => {
    const txt = document.getElementById('ioArea').value.trim();
    if (!txt) return alert('Paste CSV first'); await importCSV(txt);
    renderTxList(); refreshHomeStats(); drawChart(); alert('Imported CSV');
  });
  document.getElementById('resetBtn').addEventListener('click', async () => {
    if (!confirm('Delete ALL local data?')) return; vibe();
    await new Promise((resolve,reject)=>{ const req = indexedDB.deleteDatabase(DB_NAME); req.onsuccess = resolve; req.onerror = reject; });
    await openDB(); await maybeSeed();
    renderTxList(); refreshHomeStats(); renderTasks(); drawChart(); alert('Reset done');
  });
  document.getElementById('budgetGoal').addEventListener('change', async (e) => { await setMeta('budgetGoal', Number(e.target.value || 0)); drawChart(); });
  document.getElementById('themeToggle').addEventListener('change', async (e) => { await setTheme(e.target.checked ? 'light' : 'dark'); drawChart(); });
  document.getElementById('rolloverToggle').addEventListener('change', async (e) => { await setMeta('rollover', e.target.checked); drawChart(); });
}

// Seed
async function maybeSeed() {
  return new Promise((resolve) => {
    const store = metaStore('readonly'); const req = store.get('seeded');
    req.onsuccess = async () => {
      if (!req.result) {
        const today = new Date(); const y = today.getFullYear(), m = today.getMonth();
        const sample = [
          {type:'income', amount: 2500, category:'Paycheck', date: new Date(y,m,1).toISOString().slice(0,10), note:'Monthly'},
          {type:'expense', amount: 35.40, category:'🍔 Food', date: new Date(y,m,2).toISOString().slice(0,10), note:'Lunch'},
          {type:'expense', amount: 62.10, category:'⛽ Gas', date: new Date(y,m,3).toISOString().slice(0,10), note:''},
          {type:'expense', amount: 120.00, category:'💡 Utilities', date: new Date(y,m,5).toISOString().slice(0,10), note:''}
        ];
        for (const t of sample) await addTransaction(t);
        await setMeta('seeded', true);
      }
      resolve();
    };
  });
}

// Boot
(async function boot() {
  try { await openDB(); } catch (e) { alert('IndexedDB failed. App will still run but without persistence.'); }
  await maybeSeed();
  tabbar(); setupForms(); setupHints(); setupSW();
  await initTheme();
  const storedGoal = await getMeta('budgetGoal'); if (storedGoal) document.getElementById('budgetGoal').value = storedGoal;
  const roll = await getMeta('rollover'); if (roll) document.getElementById('rolloverToggle').checked = true;
  renderTxList(); renderTasks(); refreshHomeStats(); drawChart();
})();