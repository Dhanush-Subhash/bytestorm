const API_URL = '/api/index';
const SESSION_KEY = 'bytestorm.session.v1';
const app = document.getElementById('app');
const toast = document.getElementById('toast');
let current = null;
let toastTimer;
async function api(action, data = {}, token = '') {
  const response = await fetch(API_URL, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify({ action, ...data })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
function reportError(error) { setError(error.message || 'Something went wrong. Please try again.'); }
function storeSession(result, remember = true) {
  current = { team: result.team, memberId: result.memberId, token: result.token };
  if (remember) localStorage.setItem(SESSION_KEY, JSON.stringify({ token: result.token, memberId: result.memberId }));
  else { localStorage.removeItem(SESSION_KEY); sessionStorage.setItem(SESSION_KEY, JSON.stringify({ token: result.token, memberId: result.memberId })); }
}
function notify(message) {
  toast.textContent = message;
  toast.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 2500);
}
function esc(value) { return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch])); }
function initials(name) { return String(name).trim().split(/\s+/).slice(0,2).map(part => part[0] || '').join('').toUpperCase(); }
function code() { const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; return Array.from({length:6},() => alphabet[Math.floor(Math.random()*alphabet.length)]).join(''); }
function routeIsAdmin() { const path = location.pathname.replace(/\/$/,''); return path === '/admin' || path.startsWith('/admin/') || new URLSearchParams(location.search).get('admin') === '1'; }
function loginView() {
  document.title = 'ByteStorm — Team Portal';
  app.innerHTML = `<section class="hero">
    <div class="hero-copy">
      <p class="kicker">2026 edition</p>
      <h1>Think<br>together.<br><mark>Build</mark> forward.</h1>
      <p class="lede">Your team’s home for the ByteStorm MATLAB &amp; Simulink AI Engineering Hackathon. Create a team, invite your teammates with a code, and keep your project moving.</p>
    </div>
    <figure class="plot"><canvas id="surface" aria-label="Rotating 3D surface plot"></canvas><figcaption>&gt;&gt; surf(peaks) <span>drag to spin</span></figcaption></figure>
    <section class="card auth-card"><h2>Get in here.</h2><p class="sub">Sign in with your team code, start a team, or join one.</p><div class="tab-row"><button class="tab active" data-tab="login">Team login</button><button class="tab" data-tab="create">Create team</button><button class="tab" data-tab="join">Join team</button></div><div id="formSlot"></div></section>
  </section><section class="event-timeline" id="eventTimeline"><header class="timeline-heading"><div><p class="kicker">ByteStorm 2026 · event map</p><h2>From kickoff<br>to <mark>finals.</mark></h2></div><p class="timeline-intro">Key dates and checkpoints for the hackathon. The organiser team keeps this timeline up to date.</p></header><div class="timeline-track" id="timelineTrack"><p class="timeline-loading">Loading the event timeline…</p></div></section>`;
  document.querySelectorAll('[data-tab]').forEach(tab => tab.addEventListener('click', () => showAuthForm(tab.dataset.tab)));
  showAuthForm('login');
  loadPublicTimeline();
  fx.view('login');
}
async function loadPublicTimeline() {
  const track = document.getElementById('timelineTrack');
  if (!track) return;
  try {
    const { events } = await api('timeline');
    if (!document.getElementById('timelineTrack')) return;
    track.innerHTML = events.length ? events.map((event, index) => `<article class="timeline-event"><span class="timeline-node" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span><div class="timeline-card"><p class="timeline-date">${esc(event.dateLabel)}</p><h3>${esc(event.title)}</h3><p>${esc(event.details)}</p></div></article>`).join('') : '<p class="timeline-loading">Event dates will be posted here soon.</p>';
  } catch { track.innerHTML = '<p class="timeline-loading">Event dates will be posted here soon.</p>'; }
}
function showAuthForm(mode) {
  document.querySelectorAll('[data-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === mode));
  const slot = document.getElementById('formSlot');
  if (mode === 'login') slot.innerHTML = `<form id="loginForm"><label class="field"><span>TEAM JOIN CODE</span><input name="code" placeholder="e.g. K7XQ4M" autocomplete="off" required maxlength="8"></label><label class="field"><span>YOUR EMAIL</span><input name="email" type="email" placeholder="you@college.edu" autocomplete="email" required></label><label class="remember-row"><input name="remember" type="checkbox" checked><span><strong>Remember this device</strong><small>Sign in automatically next time on this browser.</small></span></label><button class="button primary">Sign in to your team <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">Your team captain can share the join code with you.</p></form>`;
  if (mode === 'create') slot.innerHTML = `<form id="createForm"><div class="form-grid"><label class="field"><span>TEAM NAME</span><input name="team" placeholder="e.g. Green Horizon" required maxlength="32"></label><label class="field"><span>YOUR NAME</span><input name="name" placeholder="Full name" required maxlength="40"></label></div><label class="field"><span>CAPTAIN EMAIL</span><input name="email" type="email" placeholder="you@college.edu" required></label><button class="button primary">Create team &amp; get code <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">Your team code lets teammates join this workspace.</p></form>`;
  if (mode === 'join') slot.innerHTML = `<form id="joinForm"><label class="field"><span>TEAM JOIN CODE</span><input name="code" placeholder="Enter the code from your captain" autocomplete="off" required maxlength="8"></label><label class="field"><span>YOUR NAME</span><input name="name" placeholder="Full name" required maxlength="40"></label><label class="field"><span>YOUR EMAIL</span><input name="email" type="email" placeholder="you@college.edu" required></label><button class="button primary">Join team <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">Ask your team captain for the six-character join code.</p></form>`;
  slot.querySelector('#loginForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('teamLogin', { code: data.get('code'), email: data.get('email') }); storeSession(result, !!data.get('remember')); teamView(); } catch (error) { reportError(error); } });
  slot.querySelector('#createForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('createTeam', { team: data.get('team'), name: data.get('name'), email: data.get('email') }); storeSession(result); teamView(); notify(`Team created · join code ${result.team.code}`); } catch (error) { reportError(error); } });
  slot.querySelector('#joinForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('joinTeam', { code: data.get('code'), name: data.get('name'), email: data.get('email') }); storeSession(result); teamView(); notify(`You joined ${result.team.name}.`); } catch (error) { reportError(error); } });
}
function setError(message) { const target = document.getElementById('formError'); if (target) target.textContent = message; }
const tasks = ['Complete solution design','Build MATLAB / Simulink prototype','Prepare final submission'];
function getCurrent() { const member = current?.team.members.find(item => item.id === current.memberId); return member ? { team: current.team, member } : null; }
function teamView() {
  const found = getCurrent(); if (!found) return loginView();
  const {team, member} = found;
  document.title = `ByteStorm — ${team.name}`;
  const progress = team.tasks.filter(Boolean).length;
  const percent = Math.round(progress / tasks.length * 100);
  const open = 4 - team.members.length;
  app.innerHTML = `<section class="dashboard">
    <header class="page-head">
      <div><p class="kicker">Team workspace</p><h1>Hey, ${esc(member.name.split(' ')[0])}.</h1></div>
      <div class="actions"><button class="button" id="copyCode">Copy team code</button><button class="button hot" id="logout">Sign out</button></div>
    </header>
    <section class="ticket">
      <div class="ticket-main"><span class="label">Your team</span><h2>${esc(team.name)}</h2><p>${team.members.length} of 4 members · you are ${member.role === 'Leader' ? 'the captain' : 'a member'}</p></div>
      <button class="stub" id="copyCodeAlt"><span class="label">Join code</span><strong>${esc(team.code)}</strong><span class="label">Click to copy ↗</span></button>
    </section>
    <section class="card statement"><div class="meter-top"><h3>Probable problem statement</h3><span class="label tag">Set by organisers</span></div>${team.domain ? `<p class="label domain">${esc(team.domain)}</p>` : ''}<p class="statement-text">${team.problem ? esc(team.problem) : 'Not assigned yet. The organisers will add it here.'}</p></section>
    <section class="card meter"><div class="meter-top"><h3>Project progress</h3><strong>${percent}%</strong></div>
      <div class="meter-bar">${team.tasks.map(done => `<i class="${done ? 'on' : ''}"></i>`).join('')}</div>
      <p class="sub">${progress === tasks.length ? 'All three done. Ship it.' : `${progress} of ${tasks.length} done. Tap a card when you finish one.`}</p>
    </section>
    <div class="tasks">${tasks.map((task, i) => `<button class="task${team.tasks[i] ? ' done' : ''}" data-task="${i}" aria-pressed="${team.tasks[i]}"><span class="num">0${i + 1}</span><span class="task-name">${esc(task)}</span><span class="stamp">${team.tasks[i] ? 'Done ✓' : 'To do'}</span></button>`).join('')}</div>
    <section class="card"><div class="meter-top"><h3>The crew</h3><span class="label">${team.members.length} joined</span></div>
      <div class="crew">${team.members.map(person => `<div class="person"><span class="avatar">${esc(initials(person.name))}</span><div><strong>${esc(person.name)}${person.id === member.id ? ' (you)' : ''}</strong><small>${esc(person.email)}</small><span class="label">${roleName(person)}</span></div></div>`).join('')}${'<div class="person empty">Open spot</div>'.repeat(Math.max(0, open))}</div>
      <p class="sub">Progress is saved in this browser for this prototype.</p>
    </section>
  </section>`;
  document.getElementById('copyCode').addEventListener('click', copyTeamCode);
  document.getElementById('copyCodeAlt').addEventListener('click', copyTeamCode);
  document.getElementById('logout').addEventListener('click', () => { current = null; localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); loginView(); });
  document.querySelectorAll('[data-task]').forEach(button => button.addEventListener('click', async () => {
    const i = Number(button.dataset.task);
    const nextTasks = [...team.tasks];
    nextTasks[i] = !nextTasks[i];
    const box = button.getBoundingClientRect();
    try { await api('toggleTask', { tasks: nextTasks }, current.token); } catch (error) { notify(error.message); return; }
    current.team.tasks = nextTasks;
    teamView();
    const next = document.querySelector(`[data-task="${i}"]`);
    next.focus({preventScroll: true});
    if (nextTasks[i]) {
      next.classList.add('slam');
      const all = nextTasks.every(Boolean);
      fx.burst(box.left + box.width / 2, box.top + box.height / 2, all ? 160 : 36);
      if (all) notify('All systems go. Checklist complete.');
    }
  }));
  fx.view('team');
}
async function copyTeamCode(){const found=getCurrent();if(!found)return;try{await navigator.clipboard.writeText(found.team.code);notify('Team code copied to clipboard.');}catch{notify(`Team code: ${found.team.code}`);}}
function adminLoginView(){document.title='ByteStorm — Admin access';app.innerHTML=`<section class="hero admin-hero"><div class="hero-copy"><p class="kicker">ByteStorm 2026 · ORGANISER CONSOLE</p><h1>Keep every<br><mark>team</mark> in view.</h1><p class="lede">The organiser dashboard shows every team and its captain, and lets you set their problem statements.</p></div><figure class="plot"><canvas id="surface" aria-label="Rotating 3D surface plot"></canvas><figcaption>&gt;&gt; surf(peaks) <span>drag to spin</span></figcaption></figure><section class="card auth-card"><h2>Admin sign in</h2><p class="sub">Sign in to the ByteStorm organiser console.</p><form id="adminForm"><label class="field"><span>ADMIN USERNAME</span><input name="username" type="text" placeholder="Admin username" autocomplete="username" required></label><label class="field"><span>PASSWORD</span><input name="password" type="password" placeholder="Enter password" autocomplete="current-password" required></label><button class="button primary">Open organiser dashboard <span>→</span></button><p class="form-error" id="formError"></p></form><a class="back-link" href="/">← Back to team portal</a></section></section>`;document.getElementById('adminForm').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.currentTarget);try{const result=await api('adminLogin',{username:data.get('username'),password:data.get('password')});sessionStorage.setItem('matrix26.admin',result.token);await adminDashboard();}catch(error){reportError(error);}});fx.view('admin-login');}
async function adminDashboard() {
  document.title = 'ByteStorm — Organiser dashboard';
  let teams, events;
  try { const data = await api('adminData', {}, sessionStorage.getItem('matrix26.admin')); teams = data.teams; events = data.events || []; }
  catch (error) { sessionStorage.removeItem('matrix26.admin'); notify(error.message); adminLoginView(); return; }
  const totalMembers = teams.reduce((sum, team) => sum + team.members.length, 0);
  const done = teams.reduce((sum, team) => sum + team.tasks.filter(Boolean).length, 0);
  const avg = teams.length ? Math.round(done / (teams.length * tasks.length) * 100) : 0;
  const assigned = teams.filter(team => team.problem).length;
  app.innerHTML = `<section class="dashboard">
    <header class="page-head"><div><p class="kicker">ByteStorm 2026 · organiser console</p><h1>Mission control.</h1></div><div class="actions"><button class="button" id="adminRefresh">Refresh list</button><button class="button hot" id="adminLogout">Sign out</button></div></header>
    <section class="admin-kpis">${[['Registered teams', teams.length], ['Team members', totalMembers], ['Statements set', `${assigned}/${teams.length}`], ['Avg. progress', `${avg}%`]].map(([label, value]) => `<article class="admin-kpi"><span>${label}</span><strong>${value}</strong></article>`).join('')}</section>
    <section class="timeline-admin card"><div class="admin-toolbar"><div><p class="kicker">Public event timeline</p><h2>Timeline checkpoints</h2></div><button class="button" id="addTimelineEvent" type="button">+ Add event</button></div><p class="sub">Edit the event order, date, title, and details shown below the team login.</p><div class="timeline-editor" id="timelineEditor">${events.map(timelineEditorCard).join('')}</div><button class="button primary timeline-save" id="saveTimeline" type="button">Save event timeline</button></section>
    <div class="admin-toolbar"><h2>Registered teams</h2><input id="teamSearch" class="admin-search" type="search" placeholder="Search teams, members, statements…" aria-label="Search teams"></div>
    <div class="team-list">${teams.map(adminCard).join('')}</div>
    <p class="card empty-note" id="noTeams"${teams.length ? ' hidden' : ''}>No teams have registered in this browser yet.</p>
    <p class="admin-note"><strong>Shared team data:</strong> team registrations, progress, and organiser statements are stored in the ByteStorm database.</p>
  </section>`;
  document.getElementById('adminLogout').addEventListener('click', () => { sessionStorage.removeItem('matrix26.admin'); adminLoginView(); });
  document.getElementById('adminRefresh').addEventListener('click', adminDashboard);
  document.getElementById('addTimelineEvent').addEventListener('click', () => {
    const editor = document.getElementById('timelineEditor');
    editor.insertAdjacentHTML('beforeend', timelineEditorCard({ id: crypto.randomUUID(), title: '', dateLabel: '', details: '' }));
    editor.lastElementChild.querySelector('input').focus();
  });
  document.getElementById('timelineEditor').addEventListener('click', event => {
    const remove = event.target.closest('[data-remove-event]');
    if (remove) remove.closest('.timeline-edit-card').remove();
    const move = event.target.closest('[data-move-event]');
    if (move) {
      const row = move.closest('.timeline-edit-card');
      if (move.dataset.moveEvent === 'up' && row.previousElementSibling) row.parentNode.insertBefore(row, row.previousElementSibling);
      if (move.dataset.moveEvent === 'down' && row.nextElementSibling) row.parentNode.insertBefore(row.nextElementSibling, row);
    }
  });
  document.getElementById('saveTimeline').addEventListener('click', async event => {
    const button = event.currentTarget;
    const rows = [...document.querySelectorAll('.timeline-edit-card')];
    const nextEvents = rows.map((row, index) => ({ id: row.dataset.id || crypto.randomUUID(), title: row.querySelector('[name="title"]').value.trim(), dateLabel: row.querySelector('[name="dateLabel"]').value.trim(), details: row.querySelector('[name="details"]').value.trim(), sortOrder: index + 1 }));
    if (nextEvents.some(item => !item.title || !item.dateLabel || !item.details)) return notify('Fill in the date, title, and details for each event.');
    button.disabled = true;
    try {
      await api('saveTimeline', { events: nextEvents }, sessionStorage.getItem('matrix26.admin'));
      rows.forEach((row, index) => { row.dataset.id = nextEvents[index].id; });
      notify('Event timeline saved.');
    } catch (error) { notify(error.message); }
    finally { button.disabled = false; }
  });
  // hide cards instead of re-rendering, so unsaved edits survive a search
  document.getElementById('teamSearch').addEventListener('input', event => {
    const term = event.target.value.toLowerCase();
    let shown = 0;
    document.querySelectorAll('.team-card').forEach(card => { card.hidden = !card.dataset.search.includes(term); if (!card.hidden) shown++; });
    const empty = document.getElementById('noTeams');
    empty.hidden = shown > 0;
    empty.textContent = 'No matching teams found.';
  });
  document.querySelectorAll('.team-card form').forEach(form => {
    form.addEventListener('input', () => { form.querySelector('button').textContent = 'Save changes'; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const team = teams.find(item => item.id === form.dataset.team);
      if (!team) return notify('That team no longer exists. Refresh the list.');
      const domain = form.elements.domain.value;
      const problem = form.elements.problem.value.trim();
      try {
        await api('saveStatement', { teamId: team.id, domain, problem }, sessionStorage.getItem('matrix26.admin'));
        team.domain = domain; team.problem = problem;
        document.querySelectorAll('.admin-kpi strong')[2].textContent = `${teams.filter(item => item.problem).length}/${teams.length}`;
        form.closest('.team-card').dataset.search = searchText(team);
        form.querySelector('button').textContent = 'Saved ✓';
        notify(`Problem statement saved for ${team.name}.`);
      } catch (error) { notify(error.message); }
    });
  });
  document.querySelectorAll('[data-remove-team]').forEach(button => {
    button.addEventListener('click', async () => {
      const team = teams.find(item => item.id === button.dataset.removeTeam);
      if (!team || !confirm(`Remove “${team.name}” and all of its members? This cannot be undone.`)) return;
      button.disabled = true;
      try {
        await api('removeTeam', { teamId: team.id }, sessionStorage.getItem('matrix26.admin'));
        await adminDashboard();
        notify(`Team ${team.name} removed.`);
      } catch (error) { button.disabled = false; notify(error.message); }
    });
  });
  fx.view('admin');
}
function timelineEditorCard(event) {
  return `<article class="timeline-edit-card" data-id="${esc(event.id || '')}"><span class="timeline-edit-node">↕</span><div class="timeline-edit-fields"><label class="field"><span>DATE / TIME LABEL</span><input name="dateLabel" maxlength="80" placeholder="e.g. 10 Jan · 9:00 AM" value="${esc(event.dateLabel || '')}"></label><label class="field"><span>EVENT</span><input name="title" maxlength="120" placeholder="e.g. Opening ceremony" value="${esc(event.title || '')}"></label><label class="field"><span>DETAILS</span><textarea name="details" rows="3" maxlength="600" placeholder="What happens at this checkpoint?">${esc(event.details || '')}</textarea></label></div><div class="timeline-edit-actions"><button class="button" type="button" data-move-event="up" aria-label="Move event up">↑</button><button class="button" type="button" data-move-event="down" aria-label="Move event down">↓</button><button class="button hot timeline-remove" type="button" data-remove-event aria-label="Remove event">Remove</button></div></article>`;
}
function roleName(person) { return person.role === 'Leader' ? 'Captain' : 'Member'; }
function searchText(team) { return [team.name, team.code, team.domain, team.problem, ...team.members.flatMap(member => [member.name, member.email])].join(' ').toLowerCase(); }
function adminCard(team) {
  const progress = team.tasks.filter(Boolean).length;
  const captain = team.members.find(member => member.role === 'Leader');
  const logins = team.members.reduce((count, member) => count + (member.loginCount || 0), 0);
  const domains = ['', 'AI in Agriculture', 'AI in Disaster Management'];
  return `<article class="card team-card" data-search="${esc(searchText(team))}">
    <header class="team-head"><h3>${esc(team.name)}</h3><div class="team-admin-actions"><span class="label tag">${esc(team.code)}</span><button class="button hot team-remove-button" type="button" data-remove-team="${esc(team.id)}">Remove team</button></div></header>
    <p class="captain"><span class="label">Team captain</span><strong>★ ${esc(captain?.name || '—')}</strong></p>
    <span class="label">Members · ${team.members.length} of 4</span>
    <ul class="roster">${team.members.map(member => `<li><span class="avatar">${esc(initials(member.name))}</span><div><strong>${esc(member.name)}</strong><small>${esc(member.email)}</small></div><span class="label">${roleName(member)}</span></li>`).join('')}</ul>
    <form data-team="${esc(team.id)}">
      <label class="field"><span>DOMAIN</span><select name="domain">${domains.map(domain => `<option value="${domain}"${domain === (team.domain || '') ? ' selected' : ''}>${domain || 'Not set'}</option>`).join('')}</select></label>
      <label class="field"><span>PROBABLE PROBLEM STATEMENT</span><textarea name="problem" rows="4" maxlength="600" placeholder="Write the problem statement this team will see">${esc(team.problem || '')}</textarea></label>
      <button class="button primary">Save changes</button>
    </form>
    <p class="team-meta">Progress ${progress}/${tasks.length} · ${logins} logins · last ${lastLogin(team)}</p>
  </article>`;
}
function lastLogin(team){const latest=team.members.map(member=>member.lastLoginAt||member.joinedAt).filter(Boolean).sort((a,b)=>b-a)[0];return latest?new Date(latest).toLocaleString(): '—';}
async function init(){
  if(routeIsAdmin()){if(sessionStorage.getItem('matrix26.admin')) await adminDashboard(); else adminLoginView();return;}
  try {
    const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || sessionStorage.getItem(SESSION_KEY) || 'null');
    if (saved?.token) {
      const result = await api('team', {}, saved.token);
      current = { team: result.team, memberId: result.memberId, token: saved.token };
      teamView(); return;
    }
  } catch { localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); }
  loginView();
}
init();
