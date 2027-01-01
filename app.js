const SESSION_KEY = 'bytestorm.session.v1';
const API_URL = '/api/index';
const app = document.getElementById('app');
const toast = document.getElementById('toast');
let current = null;
let toastTimer;
let adminLiveInterval;
let teamTimerInterval;
let teamSyncInterval;
let homeLiveInterval;
let arenaLiveInterval;
const passNoticeShown = new Set();
async function api(action, data = {}, token = '') {
  const response = await fetch(API_URL, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action, ...data }) });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'The request failed.');
  return result;
}
// only touch the DOM when content changed, so polling keeps scroll position and does not flicker
function setHTML(el, html) { if (el._html !== html) { el._html = html; el.innerHTML = html; } }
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
      <p class="kicker">2027 edition</p>
      <h1>Think<br>together.<br><mark>Build</mark> forward.</h1>
    </div>
    <figure class="plot"><canvas id="surface" role="button" tabindex="0" aria-label="Open live event team view. Drag to rotate the surface."></canvas><figcaption>&gt;&gt; event.live <span>click for teams · drag to spin</span></figcaption></figure>
    <section class="card auth-card"><h2>Get in here.</h2><p class="sub">Sign in with your team code, start a team, or join one.</p><div class="tab-row"><button class="tab active" data-tab="login">Team login</button><button class="tab" data-tab="create">Create team</button><button class="tab" data-tab="join">Join team</button></div><div id="formSlot"></div></section>
  </section>
  <section class="prize-section" aria-labelledby="prizeTitle">
    <header class="prize-heading"><div><p class="kicker">ByteStorm 2027 awards</p><h2 id="prizeTitle">₹12,000 prize pool</h2></div><p class="sub">Rewards across Hardware, Software, and the best concept.</p></header>
    <div class="prize-grid">
      <article class="prize-card prize-winner"><span class="prize-label">Hardware winner</span><strong>₹4,000</strong><span class="prize-domain">Hardware</span></article>
      <article class="prize-card prize-winner"><span class="prize-label">Software winner</span><strong>₹3,000</strong><span class="prize-domain">Software</span></article>
      <article class="prize-card"><span class="prize-label">Hardware runner-up</span><strong>₹2,000</strong><span class="prize-domain">Hardware</span></article>
      <article class="prize-card"><span class="prize-label">Software runner-up</span><strong>₹1,500</strong><span class="prize-domain">Software</span></article>
      <article class="prize-card prize-concept"><span class="prize-label">Best concept · Hardware</span><strong>₹1,000</strong><span class="prize-domain">Special award</span></article>
      <article class="prize-card prize-concept"><span class="prize-label">Best concept · Software</span><strong>₹500</strong><span class="prize-domain">Special award</span></article>
    </div>
  </section>
  <section class="event-timeline-section" aria-labelledby="eventTimelineTitle">
    <header class="event-section-head"><div><p class="kicker">The day, in motion</p><h2 id="eventTimelineTitle">Event timeline</h2></div><p class="sub">A quick map of what the teams will move through.</p></header>
    <div class="event-flow" id="eventTimeline" role="region" aria-label="Scrollable event timeline" tabindex="0" aria-live="polite"><p class="event-loading">Loading the event flow…</p></div>
  </section>`;
  app.insertAdjacentHTML('beforeend', `<section class="winner-show" id="winnerShow" hidden><canvas id="winnerFireworks" aria-hidden="true"></canvas><div class="winner-show-copy"><p class="kicker">ByteStorm 2027 · final results</p><h2>And the winners are…</h2><div id="winnerShowNames"></div></div></section><section class="hall-of-fame-section" aria-labelledby="hallTitle"><header class="event-section-head"><div><p class="kicker">ByteStorm 2027</p><h2 id="hallTitle">Hall of Fame</h2></div><p class="sub">Hardware and Software champions, plus their runners-up.</p></header><div class="hall-of-fame-grid" id="hallOfFame"><p class="event-loading">Results will appear here when published.</p></div></section>`);
  document.querySelectorAll('[data-tab]').forEach(tab => tab.addEventListener('click', () => showAuthForm(tab.dataset.tab)));
  showAuthForm('login');
  const surface = document.getElementById('surface');
  surface?.addEventListener('surfaceactivate', openArena);
  surface?.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openArena(); } });
  app.insertAdjacentHTML('beforeend', `<section class="coordinator-section" aria-labelledby="coordinatorTitle"><div class="coordinator-tree"><h2 class="coordinator-tree-root" id="coordinatorTitle">Coordinators</h2><div class="coordinator-domain-grid">${['Software','Hardware'].map(domain => `<article class="coordinator-domain"><h3 class="coordinator-node">${domain}</h3><div class="coordinator-role-grid">${coordinatorKinds.map(([kind,title]) => `<section class="coordinator-role"><h4 class="coordinator-node">${kind === 'faculty' ? 'Faculty' : 'Students'}</h4><ul class="coordinator-list" id="${domain.toLowerCase()}-${kind}List"><li class="event-loading">Loading names…</li></ul></section>`).join('')}</div></article>`).join('')}</div></div></section>`);
  refreshEventTimeline();
  clearInterval(homeLiveInterval);
  homeLiveInterval=setInterval(refreshEventTimeline,15000);
  fx.view('login');
}
function renderTimeline(items) {
  const target = document.getElementById('eventTimeline');
  if (!target) return;
  if (!items?.length) { target.innerHTML = '<p class="event-loading">The event flow is being prepared.</p>'; return; }
  setHTML(target, items.map((item, index) => `<article class="flow-step"><span class="flow-index">${String(index + 1).padStart(2, '0')}</span><div class="flow-card"><span class="flow-time">${esc(item.time || 'Time TBA')}</span><h3>${esc(item.title)}</h3><p>${esc(item.detail || '')}</p></div></article>`).join(''));
}
async function refreshEventTimeline() {
  try { const data = await api('eventSnapshot'); renderTimeline(data.timeline); renderHallOfFame(data); renderCoordinators(data.coordinators); if(data.finished) showWinnerFireworks(data.winners); }
  catch { renderTimeline([]); renderHallOfFame(null, true); renderCoordinators(); }
}
const coordinatorKinds = [['faculty', 'Faculty coordinators'], ['student', 'Student coordinators']];
const GOD_NAME = 'sharan sayi kiran';
let godMode = false;
let coordinatorPeople = [];
const isSharan = name => String(name).trim().replace(/\s+/g, ' ').toLowerCase() === GOD_NAME;
const coordinatorLabel = person => godMode && isSharan(person.name) ? 'God Sharan' : person.name;
function showCoordinator(person) {
  document.getElementById('coordinatorCard')?.remove();
  const rows = [['About', esc(person.details || '')],
    ['Phone', person.phone ? `<a href="tel:${esc(person.phone.replace(/[^+\d]/g, ''))}">${esc(person.phone)}</a>` : ''],
    ['Email', person.email ? `<a href="mailto:${esc(person.email)}">${esc(person.email)}</a>` : '']].filter(row => row[1]);
  document.body.insertAdjacentHTML('beforeend', `<dialog class="coordinator-card" id="coordinatorCard" aria-labelledby="coordinatorCardName"><h3 id="coordinatorCardName">${esc(coordinatorLabel(person))}</h3><p class="sub">${esc(person.domain)} · ${person.kind === 'faculty' ? 'Faculty' : 'Student'} coordinator</p>${rows.length ? `<dl>${rows.map(([label, value]) => `<dt>${label}</dt><dd>${value}</dd>`).join('')}</dl>` : '<p>Details will be added soon.</p>'}<form method="dialog"><button class="button">Close</button></form></dialog>`);
  document.getElementById('coordinatorCard').showModal();
}
document.addEventListener('click', event => {
  const button = event.target.closest('[data-coordinator]');
  if (!button) return;
  const person = coordinatorPeople.find(item => String(item.id) === button.dataset.coordinator);
  if (!person) return;
  if (isSharan(person.name)) { godMode = true; button.textContent = 'God Sharan'; }
  showCoordinator(person);
});
function renderCoordinators(people) {
  coordinatorPeople = people || [];
  ['Hardware','Software'].forEach(domain => coordinatorKinds.forEach(([kind]) => {
    const target = document.getElementById(`${domain.toLowerCase()}-${kind}List`);
    if (!target) return;
    const names = (people || []).filter(person => person.kind === kind && person.domain === domain);
    setHTML(target, names.length ? names.map(person => `<li><button type="button" data-coordinator="${esc(person.id)}">${esc(coordinatorLabel(person))}</button></li>`).join('') : '<li class="event-loading">Names will be announced soon.</li>');
  }));
}
function coordinatorDetailInputs(person = {}) {
  return `<input class="admin-search" name="details" maxlength="200" placeholder="About: role, department, class" aria-label="About" value="${esc(person.details || '')}"><input class="admin-search" name="phone" type="tel" maxlength="20" placeholder="Phone (shown publicly)" aria-label="Phone" value="${esc(person.phone || '')}"><input class="admin-search" name="email" type="email" maxlength="100" placeholder="Email (shown publicly)" aria-label="Email" value="${esc(person.email || '')}">`;
}
const coordinatorDetails = form => ({ details: form.elements.details.value, phone: form.elements.phone.value, email: form.elements.email.value });
function adminCoordinatorRow(person) {
  return `<li data-id="${esc(person.id)}" data-domain="${esc(person.domain)}" data-kind="${esc(person.kind)}" data-person="${esc(JSON.stringify(person))}"><span class="coordinator-name">${esc(person.name)}</span><div class="coordinator-row-actions"><button class="button" type="button" data-edit-coordinator>Edit</button><button class="button hot team-delete-button" type="button" data-delete-coordinator>Delete</button></div></li>`;
}
function adminCoordinatorEditor(people) {
  if (!people) return '<p class="admin-note">Coordinator storage is not ready. For a new setup, run <code>supabase/coordinators.sql</code>. If the table already exists, run <code>supabase/coordinator_domains_2027.sql</code> to enable the Hardware and Software lists, then refresh this page.</p>';
  return `<section class="card"><h2>Coordinators by domain</h2><div class="admin-coordinator-grid">${['Hardware','Software'].map(domain => `<section class="coordinator-admin-domain"><h3>${domain}</h3>${coordinatorKinds.map(([kind, title]) => `<h4>${title}</h4><ul class="coordinator-admin" id="coordinator-${domain.toLowerCase()}-${kind}">${people.filter(person => person.kind === kind && person.domain === domain).map(adminCoordinatorRow).join('')}</ul><form class="coordinator-form" data-domain="${domain}" data-kind="${kind}" data-list="coordinator-${domain.toLowerCase()}-${kind}"><label class="coordinator-add-label">Add a ${kind} coordinator<input class="admin-search" name="person" maxlength="60" required placeholder="${kind === 'faculty' ? 'Faculty' : 'Student'} coordinator name" aria-label="${domain} ${title}: new name"></label>${coordinatorDetailInputs()}<button class="button" type="submit">Add ${kind}</button></form>`).join('')}</section>`).join('')}</div></section>`;
}
function bindCoordinatorEditor() {
  const token = () => sessionStorage.getItem('matrix27.admin');
  document.querySelectorAll('.coordinator-form').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await api('addCoordinator', { kind: form.dataset.kind, domain: form.dataset.domain, name: form.elements.person.value, ...coordinatorDetails(form) }, token());
      if (!result.coordinator?.id) throw new Error('The server did not confirm the coordinator was saved. Refresh the list and check before trying again.');
      const list = document.getElementById(form.dataset.list);
      if (!list) throw new Error('The coordinator list changed. Refresh the admin page and try again.');
      list.insertAdjacentHTML('beforeend', adminCoordinatorRow(result.coordinator));
      form.reset();
      notify('Coordinator added.');
    } catch (error) { notify(error.message); }
    finally { button.disabled = false; }
  }));
  document.querySelectorAll('.coordinator-admin').forEach(list => list.addEventListener('click', async event => {
    const edit = event.target.closest('[data-edit-coordinator]');
    if (edit) {
      const row = edit.closest('li');
      const name = row.querySelector('.coordinator-name').textContent;
      row.innerHTML = `<form class="coordinator-edit-form" data-original="${esc(name)}"><input class="admin-search" name="person" maxlength="60" required aria-label="Edit coordinator name" value="${esc(name)}">${coordinatorDetailInputs(JSON.parse(row.dataset.person))}<select class="admin-search" name="kind" aria-label="Coordinator type"><option value="faculty" ${row.dataset.kind==='faculty'?'selected':''}>Faculty</option><option value="student" ${row.dataset.kind==='student'?'selected':''}>Student</option></select><select class="admin-search" name="domain" aria-label="Coordinator domain"><option ${row.dataset.domain==='Hardware'?'selected':''}>Hardware</option><option ${row.dataset.domain==='Software'?'selected':''}>Software</option></select><button class="button" type="submit">Save</button><button class="button" type="button" data-cancel-edit>Cancel</button></form>`;
      row.querySelector('input').focus();
      return;
    }
    const cancel = event.target.closest('[data-cancel-edit]');
    if (cancel) {
      const row = cancel.closest('li');
      const person = JSON.parse(row.dataset.person);
      row.outerHTML = adminCoordinatorRow(person);
      return;
    }
    const button = event.target.closest('[data-delete-coordinator]');
    if (!button) return;
    const row = button.closest('li');
    if (!confirm(`Delete ${row.querySelector('span').textContent}?`)) return;
    button.disabled = true;
    try { await api('deleteCoordinator', { id: row.dataset.id }, token()); row.remove(); notify('Coordinator deleted.'); }
    catch (error) { notify(error.message); button.disabled = false; }
  }));
  document.querySelectorAll('.coordinator-admin').forEach(list => list.addEventListener('submit', async event => {
    const form = event.target.closest('.coordinator-edit-form');
    if (!form) return;
    event.preventDefault();
    const row = form.closest('li'), button = form.querySelector('[type=submit]');
    button.disabled = true;
    try {
      await api('updateCoordinator', { id: row.dataset.id, name: form.elements.person.value, domain: form.elements.domain.value, kind: form.elements.kind.value, ...coordinatorDetails(form) }, token());
      notify('Coordinator updated.');
      await adminDashboard();
    } catch (error) { notify(error.message); button.disabled = false; }
  }));
}
function renderHallOfFame(data, failed = false) {
  const target=document.getElementById('hallOfFame');if(!target)return;
  if(failed){target.innerHTML='<p class="event-loading hall-status">Could not load the results right now. They will retry automatically.</p>';return;}
  const ranks=[['winner','Winner'],['runner_up','Runner-up']];
  target.innerHTML=['Hardware','Software'].map(domain=>`<article class="hall-domain"><header><span class="label">Domain</span><h3>${domain}</h3></header>${ranks.map(([rank,label])=>{const team=data.winners?.find(item=>item.domain===domain&&item.awardRank===rank);return `<div class="hall-award ${rank}"><span>${label}</span><strong>${team?esc(team.name):'To be announced'}</strong></div>`;}).join('')}</article>`).join('');
}
function showWinnerFireworks(winners=[]) {
  const section=document.getElementById('winnerShow');if(!section||section.dataset.shown)return;section.dataset.shown='true';section.hidden=false;
  const names=['Hardware','Software'].map(domain=>{const team=winners.find(item=>item.domain===domain&&item.awardRank==='winner');return team?`<strong>${esc(team.name)}<span>${domain} winner</span></strong>`:'';}).filter(Boolean);
  document.getElementById('winnerShowNames').innerHTML=names.join('');
  const canvas=document.getElementById('winnerFireworks'),ctx=canvas.getContext('2d');if(!ctx)return;
  const dpr=Math.min(window.devicePixelRatio||1,2),width=section.clientWidth,height=section.getBoundingClientRect().height||300;canvas.width=width*dpr;canvas.height=height*dpr;ctx.scale(dpr,dpr);
  const colors=['#ff541f','#244cff','#c6f432','#ff9ecf','#ffd13c','#ffffff'],sparks=[];let frames=0;
  const burst=()=>{const cx=Math.random()*width,cy=25+Math.random()*height*.66,color=colors[Math.floor(Math.random()*colors.length)];for(let i=0;i<32;i++){const angle=Math.random()*Math.PI*2,speed=1+Math.random()*4;sparks.push({x:cx,y:cy,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:45+Math.random()*20,color});}};
  const animate=()=>{ctx.clearRect(0,0,width,height);if(frames%20===0)burst();for(let i=sparks.length-1;i>=0;i--){const p=sparks[i];p.x+=p.vx;p.y+=p.vy;p.vy+=.035;p.life--;ctx.globalAlpha=Math.max(0,p.life/65);ctx.fillStyle=p.color;ctx.fillRect(p.x,p.y,3,3);if(p.life<=0)sparks.splice(i,1);}ctx.globalAlpha=1;frames++;if(frames<420)requestAnimationFrame(animate);};animate();
}
function closeArena() {
  clearInterval(arenaLiveInterval);
  document.getElementById('arenaBackdrop')?.remove();
  document.removeEventListener('keydown', arenaKeyHandler);
}
function arenaKeyHandler(event) { if (event.key === 'Escape') closeArena(); }
async function openArena() {
  if (document.getElementById('arenaBackdrop')) return;
  document.body.insertAdjacentHTML('beforeend', `<div class="arena-backdrop" id="arenaBackdrop"><section class="arena-panel" role="dialog" aria-modal="true" aria-labelledby="arenaTitle"><header class="arena-head"><div><p class="kicker">ByteStorm · live floor</p><h2 id="arenaTitle">The Colosseum</h2></div><button class="button arena-close" type="button" aria-label="Close event view">×</button></header><div class="arena-summary" id="arenaSummary"><p>Loading the teams…</p></div><div class="arena-rosters" id="arenaRosters"></div><footer class="arena-foot"><span>Loading team progress…</span><button class="button" id="arenaRefresh" type="button">Refresh</button></footer></section></div>`);
  document.getElementById('arenaBackdrop').addEventListener('click', event => { if (event.target.id === 'arenaBackdrop') closeArena(); });
  document.querySelector('.arena-close').addEventListener('click', closeArena);
  document.getElementById('arenaRefresh').addEventListener('click', loadArena);
  document.addEventListener('keydown', arenaKeyHandler);
  await loadArena();
  clearInterval(arenaLiveInterval);arenaLiveInterval=setInterval(loadArena,7000);
}
async function loadArena() {
  const summary = document.getElementById('arenaSummary'), rosters = document.getElementById('arenaRosters');
  if (!summary || !rosters) return;
  if (!summary.childElementCount) summary.innerHTML = '<p>Loading the event floor…</p>';
  try {
    const data = await api('eventSnapshot');
    summary.innerHTML = `<strong>${data.teams.length}</strong><span>teams</span><b>·</b><strong>${data.memberCount}</strong><span>students checked in</span>`;
    const rosterHTML = data.teams.length ? data.teams.map((team, index) => `<article class="arena-team"><span class="arena-team-number">${String(index + 1).padStart(2, '0')}</span><div class="arena-team-content"><h3>${esc(team.name)}</h3><div class="arena-progress-head"><span>${esc(team.domain||'Domain not set')}</span><strong>${team.progress}%</strong></div><div class="arena-progress-track"><i style="width:${team.progress}%"></i></div><p class="arena-stage">${esc(raceStages[raceStageIndex(team)])}</p><ul>${team.members.map(name => `<li>${esc(name)}</li>`).join('') || '<li>Waiting for teammates</li>'}</ul></div></article>`).join('') : '<p class="event-loading">No teams have registered yet.</p>';
    setHTML(rosters, rosterHTML);
    const foot=document.querySelector('.arena-foot span');if(foot)foot.textContent=data.finished?'Final results published · fireworks are live':'Team progress updates live · timer follows organiser stopwatch';
  } catch { summary.innerHTML = '<p>Could not load the live team list. Try refresh.</p>'; rosters.innerHTML = ''; rosters._html = ''; }
}
function showAuthForm(mode) {
  document.querySelectorAll('[data-tab]').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === mode));
  const slot = document.getElementById('formSlot');
  if (mode === 'login') slot.innerHTML = `<form id="loginForm"><label class="field"><span>TEAM JOIN CODE</span><input name="code" placeholder="e.g. K7XQ4M" autocomplete="off" required maxlength="8"></label><label class="field"><span>YOUR EMAIL</span><input name="email" type="email" placeholder="you@college.edu" autocomplete="email" required></label><label class="remember-row"><input name="remember" type="checkbox" checked><span><strong>Remember this device</strong><small>Sign in automatically next time on this browser.</small></span></label><button class="button primary">Sign in to your team <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">Your team captain can share the join code with you.</p></form>`;
  if (mode === 'create') slot.innerHTML = `<form id="createForm"><div class="form-grid"><label class="field"><span>TEAM NAME</span><input name="team" placeholder="e.g. Green Horizon" required maxlength="32"></label><label class="field"><span>YOUR NAME</span><input name="name" placeholder="Full name" required maxlength="40"></label></div><fieldset class="track"><legend>Are you going for the software or hardware hackathon?</legend><div class="track-options"><label><input type="radio" name="domain" value="Software" required><span>Software</span></label><label><input type="radio" name="domain" value="Hardware" required><span>Hardware</span></label></div></fieldset><label class="field"><span>CAPTAIN EMAIL</span><input name="email" type="email" placeholder="you@college.edu" required></label><button class="button primary">Create team &amp; get code <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">You can change this later from your team page. Your team code lets teammates join this workspace.</p></form>`;
  if (mode === 'join') slot.innerHTML = `<form id="joinForm"><label class="field"><span>TEAM JOIN CODE</span><input name="code" placeholder="Enter the code from your captain" autocomplete="off" required maxlength="8"></label><label class="field"><span>YOUR NAME</span><input name="name" placeholder="Full name" required maxlength="40"></label><label class="field"><span>YOUR EMAIL</span><input name="email" type="email" placeholder="you@college.edu" required></label><button class="button primary">Join team <span>→</span></button><p class="form-error" id="formError"></p><p class="form-note">Ask your team captain for the six-character join code.</p></form>`;
  slot.querySelector('#loginForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('teamLogin', { code: data.get('code'), email: data.get('email') }); storeSession(result, !!data.get('remember')); teamView(); } catch (error) { reportError(error); } });
  slot.querySelector('#createForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('createTeam', { team: data.get('team'), name: data.get('name'), email: data.get('email'), domain: data.get('domain') }); storeSession(result); teamView(); notify(`Team created · join code ${result.team.code}`); } catch (error) { reportError(error); } });
  slot.querySelector('#joinForm')?.addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.currentTarget); try { const result = await api('joinTeam', { code: data.get('code'), name: data.get('name'), email: data.get('email') }); storeSession(result); teamView(); notify(`You joined ${result.team.name}.`); } catch (error) { reportError(error); } });
}
function setError(message) { const target = document.getElementById('formError'); if (target) target.textContent = message; }
const tasks = ['Complete solution design','Build MATLAB / Simulink prototype','Prepare final submission'];
function getCurrent() { const member = current?.team.members.find(item => item.id === current.memberId); return member ? { team: current.team, member } : null; }
function participationLabel(status) {
  return status === 'passed' ? 'Selected for the next round' : status === 'rejected' ? 'Not selected after the zonal round' : 'Awaiting zonal-round decision';
}
function passedAnnouncement(team) {
  if (team.participationStatus !== 'passed' || !team.statusUpdatedAt) return '';
  const key = `bytestorm.passed.${team.id}.${team.statusUpdatedAt}`;
  if (passNoticeShown.has(key)) return '';
  let openedAt = 0;
  try {
    openedAt = Number(localStorage.getItem(key) || 0);
    if (!openedAt) { openedAt = Date.now(); localStorage.setItem(key, String(openedAt)); }
  } catch { openedAt ||= Date.now(); }
  if (Date.now() - openedAt >= 24 * 60 * 60 * 1000) return '';
  passNoticeShown.add(key);
  return `<div class="passed-backdrop" id="passedNotice"><section class="passed-panel" role="dialog" aria-modal="true" aria-labelledby="passedTitle"><span class="passed-stamp">PASSED</span><p class="kicker">Zonal round result</p><h2 id="passedTitle">You’re through.</h2><p>${esc(team.name)} has been selected to continue to the next round.</p><button class="button primary" id="dismissPassed" type="button">Let’s go</button></section></div>`;
}
function teamView() {
  clearInterval(homeLiveInterval);
  clearInterval(teamTimerInterval);
  clearInterval(teamSyncInterval);
  const found = getCurrent(); if (!found) return loginView();
  const {team, member} = found;
  const passAnnouncement = passedAnnouncement(team);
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
      <div class="ticket-main"><span class="label">Your team</span><div class="team-title-row"><h2>${esc(team.name)}</h2>${team.participationStatus === 'rejected' ? '<span class="team-outcome rejected">Better luck next time</span>' : team.participationStatus === 'passed' ? '<span class="team-outcome passed">Passed</span>' : ''}</div><p>${team.members.length} of 4 members · you are ${member.role === 'Leader' ? 'the captain' : 'a member'}</p></div>
      <button class="stub" id="copyCodeAlt"><span class="label">Join code</span><strong>${esc(team.code)}</strong><span class="label">Click to copy ↗</span></button>
    </section>
    <section class="participation-status ${esc(team.participationStatus || 'pending')}"><span class="label">Zonal round</span><strong>${esc(participationLabel(team.participationStatus))}</strong></section>
    <section class="card domain-card"><div><p class="label">Team domain</p><h3>${esc(team.domain || 'Not selected')}</h3></div>${member.role === 'Leader' ? `<form id="domainForm"><label class="field"><span>CHANGE DOMAIN</span><select name="domain" required><option value="Hardware"${team.domain === 'Hardware' ? ' selected' : ''}>Hardware</option><option value="Software"${team.domain === 'Software' ? ' selected' : ''}>Software</option></select></label><button class="button" type="submit">Save domain</button><p class="form-error" id="domainError"></p></form>` : `<p class="sub">Only the team captain can change this domain.</p>`}</section>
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
    <section class="card team-stopwatch"><div><p class="label">Team stopwatch</p><h3 id="teamClock">${formatRaceTime(team.teamTimerMs || 0)}</h3><p class="sub" id="teamClockState">${team.tasks.every(Boolean) ? 'Paused · all checkpoints complete' : team.teamTimerRunning ? 'Synced to the organiser timer' : 'Waiting for organiser timer'}</p></div><span class="stopwatch-icon" aria-hidden="true">◷</span></section>
  </section>${passAnnouncement}`;
  document.getElementById('dismissPassed')?.addEventListener('click', () => document.getElementById('passedNotice')?.remove());
  document.getElementById('copyCode').addEventListener('click', copyTeamCode);
  document.getElementById('copyCodeAlt').addEventListener('click', copyTeamCode);
  document.getElementById('domainForm')?.addEventListener('submit', async event => {
    event.preventDefault();
    const domain = event.currentTarget.elements.domain.value;
    try { await api('saveDomain', { domain }, current.token); current.team.domain = domain; teamView(); notify(`Team domain changed to ${domain}.`); }
    catch (error) { const target = document.getElementById('domainError'); if (target) target.textContent = error.message; }
  });
  document.getElementById('logout').addEventListener('click', () => { clearInterval(teamTimerInterval);clearInterval(teamSyncInterval); current = null; localStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(SESSION_KEY); loginView(); });
  let teamClockBase=Number(team.teamTimerMs||0),teamClockSyncedAt=Date.now(),teamClockRunning=!!team.teamTimerRunning;
  const tickTeamClock=()=>{const clock=document.getElementById('teamClock'),state=document.getElementById('teamClockState');if(!clock)return;clock.textContent=formatRaceTime(teamClockBase+(teamClockRunning?Date.now()-teamClockSyncedAt:0));state.textContent=current.team.tasks.every(Boolean)?'Paused · all checkpoints complete':teamClockRunning?'Synced to the organiser timer':'Waiting for organiser timer';};
  teamTimerInterval=setInterval(tickTeamClock,1000);
  const syncTeamClock=async()=>{try{const snapshot=await api('team',{},current.token);current.team=snapshot.team;teamClockBase=Number(snapshot.team.teamTimerMs||0);teamClockSyncedAt=Date.now();teamClockRunning=!!snapshot.team.teamTimerRunning;tickTeamClock();}catch(error){console.warn('Team stopwatch sync failed',error);}};
  teamSyncInterval=setInterval(()=>{if(!document.getElementById('teamClock'))return clearInterval(teamSyncInterval);syncTeamClock();},5000);
  document.querySelectorAll('[data-task]').forEach(button => button.addEventListener('click', async () => {
    const i = Number(button.dataset.task);
    const nextTasks = [...team.tasks];
    nextTasks[i] = !nextTasks[i];
    const box = button.getBoundingClientRect();
    let result;try { result=await api('toggleTask', { tasks: nextTasks }, current.token); } catch (error) { notify(error.message); return; }
    current.team.tasks = nextTasks;
    current.team.teamTimerMs=result.teamTimerMs;current.team.teamTimerRunning=result.teamTimerRunning;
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
const raceStages = ['Start', 'Complete solution design', 'Build MATLAB / Simulink prototype', 'Prepare to final submission'];
function formatRaceTime(ms = 0) { const seconds=Math.max(0,Math.floor(Number(ms)/1000)),hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),rest=seconds%60; return `${String(hours).padStart(2,'0')}:${String(minutes).padStart(2,'0')}:${String(rest).padStart(2,'0')}`; }
function raceStageIndex(team) { const values=team.tasks||[];let stage=0;while(stage<3&&values[stage])stage++;return stage; }
function updateAdminTeamProgress(teams){for(const team of teams){const card=document.querySelector(`[data-team-card="${CSS.escape(team.id)}"]`);if(!card)continue;const value=Math.round(team.tasks.filter(Boolean).length/tasks.length*100),bar=card.querySelector('[data-progress-bar]'),label=card.querySelector('[data-progress-label]');if(bar)bar.value=value;if(label)label.textContent=`${value}% · ${team.tasks.filter(Boolean).length}/${tasks.length}`;}}
function adminLoginView(){document.title='ByteStorm — Admin access';app.innerHTML=`<section class="hero admin-hero"><div class="hero-copy"><p class="kicker">ByteStorm 2027 · ORGANISER CONSOLE</p><h1>Keep every<br><mark>team</mark> in view.</h1><p class="lede">The organiser dashboard shows every team and its captain, and lets you set their problem statements.</p></div><figure class="plot"><canvas id="surface" aria-label="Rotating 3D surface plot"></canvas><figcaption>&gt;&gt; surf(peaks) <span>drag to spin</span></figcaption></figure><section class="card auth-card"><h2>Admin sign in</h2><p class="sub">Sign in to the ByteStorm organiser console.</p><form id="adminForm"><label class="field"><span>ADMIN USERNAME</span><input name="username" type="text" placeholder="Admin username" autocomplete="username" required></label><label class="field"><span>PASSWORD</span><input name="password" type="password" placeholder="Enter password" autocomplete="current-password" required></label><button class="button primary">Open organiser dashboard <span>→</span></button><p class="form-error" id="formError"></p></form><a class="back-link" href="/">← Back to team portal</a></section></section>`;document.getElementById('adminForm').addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.currentTarget);try{const result=await api('adminLogin',{username:data.get('username'),password:data.get('password')});sessionStorage.setItem('matrix27.admin',result.token);await adminDashboard();}catch(error){reportError(error);}});fx.view('admin-login');}
async function adminDashboard() {
  clearInterval(adminLiveInterval);
  document.title = 'ByteStorm — Organiser dashboard';
  let teams, timeline, timer, coordinators;
  try { const data = await api('adminData', {}, sessionStorage.getItem('matrix27.admin')); teams = data.teams; timeline = data.timeline; timer = data.timer; coordinators = data.coordinators; }
  catch (error) { sessionStorage.removeItem('matrix27.admin'); notify(error.message); adminLoginView(); return; }
  const totalMembers = teams.reduce((sum, team) => sum + team.members.length, 0);
  const done = teams.reduce((sum, team) => sum + team.tasks.filter(Boolean).length, 0);
  const avg = teams.length ? Math.round(done / (teams.length * tasks.length) * 100) : 0;
  const assigned = teams.filter(team => team.problem).length;
  app.innerHTML = `<section class="dashboard">
    <header class="page-head"><div><p class="kicker">ByteStorm 2027 · organiser console</p><h1>Mission control.</h1></div><div class="actions"><button class="button" id="adminRefresh">Refresh list</button><button class="button hot" id="adminLogout">Sign out</button></div></header>
    <section class="admin-kpis">${[['Registered teams', teams.length], ['Team members', totalMembers], ['Statements set', `${assigned}/${teams.length}`], ['Avg. progress', `${avg}%`]].map(([label, value]) => `<article class="admin-kpi"><span>${label}</span><strong>${value}</strong></article>`).join('')}</section>
    <details class="admin-panel" data-admin-panel="controls"><summary>Competition controls <small>Timer and final results</small></summary><div class="admin-panel-body">
      <section class="race-control card" aria-label="Competition run timer"><div class="race-clock-block"><span class="label">Competition run timer</span><strong id="raceClock">${formatRaceTime(timer?.elapsedMs)}</strong><span class="race-clock-state" id="raceClockState">${timer?.setupRequired ? 'RUN SQL SETUP TO ENABLE TIMER' : timer?.isFinished ? 'COMPETITION FINISHED' : timer?.isRunning ? 'RUNNING · live' : 'PAUSED'}</span></div><div class="race-clock-actions"><button class="button primary race-timer-button" type="button" data-timer-mode="play"${timer?.setupRequired||timer?.isFinished ? ' disabled' : ''}>Play</button><button class="button race-timer-button" type="button" data-timer-mode="pause"${timer?.setupRequired||timer?.isFinished ? ' disabled' : ''}>Pause</button><button class="button hot race-timer-button" type="button" data-timer-mode="restart"${timer?.setupRequired||timer?.isFinished ? ' disabled' : ''}>Restart</button></div></section>
      <section class="award-publish card"><div><p class="kicker">Final results</p><h2>${timer?.isFinished ? 'Winners are published' : 'Choose the winners'}</h2><p class="sub">Set one winner and one runner-up for each domain below, then publish the results to the login page.</p></div><button class="button hot" id="publishWinners" type="button"${timer?.isFinished ? ' disabled' : ''}>${timer?.isFinished ? 'Competition finished' : 'Publish winners & finish'}</button></section>
    </div></details>
    <details class="admin-panel" data-admin-panel="event"><summary>Event setup <small>Timeline and coordinators</small></summary><div class="admin-panel-body">${adminTimelineEditor(timeline)}${adminCoordinatorEditor(coordinators)}</div></details>
    <details class="admin-panel" data-admin-panel="teams"><summary>Registered teams <small>${teams.length} teams · search, results, statements</small></summary><div class="admin-panel-body">
      <div class="admin-toolbar"><h2>Find a team</h2><input id="teamSearch" class="admin-search" type="search" placeholder="Search teams, members, statements…" aria-label="Search teams"></div>
      <div class="team-list">${teams.map(adminCard).join('')}</div>
      <p class="card empty-note" id="noTeams"${teams.length ? ' hidden' : ''}>No teams have registered in this browser yet.</p>
    </div></details>
    <p class="admin-note"><strong>Shared event data:</strong> teams, progress, and timeline edits are stored in Supabase for the whole event.</p>
  </section>`;
  document.querySelectorAll('[data-admin-panel]').forEach(panel => {
    const key = `matrix27.admin.panel.${panel.dataset.adminPanel}`;
    panel.open = sessionStorage.getItem(key) === 'true';
    panel.addEventListener('toggle', () => sessionStorage.setItem(key, String(panel.open)));
  });
  document.getElementById('adminLogout').addEventListener('click', () => { sessionStorage.removeItem('matrix27.admin'); adminLoginView(); });
  document.getElementById('adminRefresh').addEventListener('click', adminDashboard);
  const updateTimerDisplay=value=>{const clock=document.getElementById('raceClock'),state=document.getElementById('raceClockState');if(clock)clock.textContent=formatRaceTime(value?.elapsedMs);if(state)state.textContent=value?.setupRequired?'RUN SQL SETUP TO ENABLE TIMER':value?.isFinished?'COMPETITION FINISHED':value?.isRunning?'RUNNING · live':'PAUSED';document.querySelectorAll('[data-timer-mode]').forEach(button=>button.disabled=!!value?.setupRequired||!!value?.isFinished);};
  let timerBase=Number(timer?.elapsedMs||0),timerSyncedAt=Date.now(),timerRunning=!!timer?.isRunning,timerNeedsSetup=!!timer?.setupRequired,timerFinished=!!timer?.isFinished;
  const tickTimer=()=>updateTimerDisplay({elapsedMs:timerBase+(timerRunning?Date.now()-timerSyncedAt:0),isRunning:timerRunning,setupRequired:timerNeedsSetup,isFinished:timerFinished});
  const localTimerInterval=setInterval(()=>{if(!document.getElementById('raceClock'))return clearInterval(localTimerInterval);tickTimer();},1000);
  updateAdminTeamProgress(teams);
  bindCoordinatorEditor();
  document.getElementById('publishWinners').addEventListener('click',async event=>{const button=event.currentTarget;button.disabled=true;try{await api('finishCompetition',{},sessionStorage.getItem('matrix27.admin'));notify('Final results published. The fireworks will appear on the login page.');await adminDashboard();}catch(error){notify(error.message);button.disabled=false;}});
  document.querySelectorAll('[data-timer-mode]').forEach(button=>button.addEventListener('click',async()=>{const mode=button.dataset.timerMode;document.querySelectorAll('[data-timer-mode]').forEach(item=>item.disabled=true);try{const result=await api('timerControl',{mode},sessionStorage.getItem('matrix27.admin'));timer=result.timer;timerNeedsSetup=!!timer.setupRequired;timerFinished=!!timer.isFinished;timerBase=Number(timer.elapsedMs||0);timerSyncedAt=Date.now();timerRunning=!!timer.isRunning;tickTimer();if(mode==='restart')notify('Competition timer restarted.');}catch(error){notify(error.message);}finally{if(!timerNeedsSetup&&!timerFinished)document.querySelectorAll('[data-timer-mode]').forEach(item=>item.disabled=false);}}));
  adminLiveInterval=setInterval(async()=>{if(!document.getElementById('raceClock'))return clearInterval(adminLiveInterval);try{const snapshot=await api('adminData',{},sessionStorage.getItem('matrix27.admin'));teams=snapshot.teams;timer=snapshot.timer;timerNeedsSetup=!!timer.setupRequired;timerFinished=!!timer.isFinished;timerBase=Number(timer.elapsedMs||0);timerSyncedAt=Date.now();timerRunning=!!timer.isRunning;updateAdminTeamProgress(teams);tickTimer();}catch(error){console.warn('Live admin refresh failed',error);}},5000);
  const timelineRows = document.getElementById('timelineRows');
  document.getElementById('addTimelineStep').addEventListener('click', () => {
    const row = document.createElement('article'); row.className = 'timeline-edit-row'; row.dataset.id = crypto.randomUUID();
    row.innerHTML = `<div class="timeline-edit-fields"><label class="field"><span>TIME / PHASE</span><input name="time" maxlength="40" placeholder="e.g. 10:30 AM"></label><label class="field"><span>STEP TITLE</span><input name="title" maxlength="80" placeholder="Event step" required></label><label class="field"><span>WHAT HAPPENS</span><textarea name="detail" rows="2" maxlength="240" placeholder="Short description"></textarea></label></div><div class="timeline-row-actions"><button class="button" type="button" data-move="up" aria-label="Move step up">↑</button><button class="button" type="button" data-move="down" aria-label="Move step down">↓</button><button class="button hot" type="button" data-remove-step>Remove</button></div>`;
    timelineRows.append(row); row.querySelector('[name=title]').focus();
  });
  timelineRows.addEventListener('click', event => {
    const row = event.target.closest('.timeline-edit-row'); if (!row) return;
    if (event.target.closest('[data-remove-step]')) row.remove();
    if (event.target.closest('[data-move=up]') && row.previousElementSibling) timelineRows.insertBefore(row, row.previousElementSibling);
    if (event.target.closest('[data-move=down]') && row.nextElementSibling) timelineRows.insertBefore(row.nextElementSibling, row);
  });
  document.getElementById('timelineEditor').addEventListener('submit', async event => {
    event.preventDefault();
    const items = [...timelineRows.querySelectorAll('.timeline-edit-row')].map(row => ({ id: row.dataset.id, time: row.querySelector('[name=time]').value.trim(), title: row.querySelector('[name=title]').value.trim(), detail: row.querySelector('[name=detail]').value.trim() }));
    if (!items.length) return notify('Add at least one event step.');
    try { await api('saveTimeline', { timeline: items }, sessionStorage.getItem('matrix27.admin')); notify('Event timeline saved.'); }
    catch (error) { notify(error.message); }
  });
  document.querySelectorAll('.team-status-form').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const team = teams.find(item => item.id === form.dataset.team);
    if (!team) return notify('That team no longer exists. Refresh the list.');
    const button = form.querySelector('button');
    button.disabled = true;
    try {
      const result = await api('setParticipationStatus', { teamId: team.id, status: form.elements.status.value }, sessionStorage.getItem('matrix27.admin'));
      team.participationStatus = result.status;
      team.statusUpdatedAt = result.updatedAt;
      const feedback = form.querySelector('.status-feedback');
      feedback.textContent = `Saved · ${participationLabel(result.status)}`;
      feedback.className = `status-feedback ${result.status}`;
      notify(`Zonal-round result saved for ${team.name}.`);
    } catch (error) { notify(error.message); }
    finally { button.disabled = false; }
  }));
  document.querySelectorAll('.team-award-form').forEach(form=>form.addEventListener('submit',async event=>{
    event.preventDefault();const team=teams.find(item=>item.id===form.dataset.team);if(!team)return notify('That team no longer exists. Refresh the list.');
    const button=form.querySelector('button'),wasFinished=!!timer?.isFinished;button.disabled=true;
    try{const result=await api('setTeamAward',{teamId:team.id,awardRank:form.elements.awardRank.value},sessionStorage.getItem('matrix27.admin'));team.awardRank=result.awardRank;if(wasFinished)await adminDashboard();notify(`${team.name} award placement saved.`);}
    catch(error){notify(error.message);}finally{button.disabled=false;}
  }));
  document.querySelectorAll('[data-delete-team]').forEach(button => button.addEventListener('click', async () => {
    const team = teams.find(item => item.id === button.dataset.deleteTeam);
    if (!team || !window.confirm(`Remove ${team.name} and its members from ByteStorm? This cannot be undone.`)) return;
    button.disabled = true;
    try {
      await api('deleteTeam', { teamId: team.id }, sessionStorage.getItem('matrix27.admin'));
      await adminDashboard();
      notify(`${team.name} was removed.`);
    } catch (error) { button.disabled = false; notify(error.message); }
  }));
  // hide cards instead of re-rendering, so unsaved edits survive a search
  document.getElementById('teamSearch').addEventListener('input', event => {
    const term = event.target.value.toLowerCase();
    let shown = 0;
    document.querySelectorAll('.team-card').forEach(card => { card.hidden = !card.dataset.search.includes(term); if (!card.hidden) shown++; });
    const empty = document.getElementById('noTeams');
    empty.hidden = shown > 0;
    empty.textContent = 'No matching teams found.';
  });
  document.querySelectorAll('.team-card form:not(.team-status-form):not(.team-award-form)').forEach(form => {
    form.addEventListener('input', () => { form.querySelector('button').textContent = 'Save changes'; });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const team = teams.find(item => item.id === form.dataset.team);
      if (!team) return notify('That team no longer exists. Refresh the list.');
      const problem = form.elements.problem.value.trim();
      try {
        await api('saveStatement', { teamId: team.id, problem }, sessionStorage.getItem('matrix27.admin'));
        team.problem = problem;
        document.querySelectorAll('.admin-kpi strong')[2].textContent = `${teams.filter(item => item.problem).length}/${teams.length}`;
        form.closest('.team-card').dataset.search = searchText(team);
        form.querySelector('button').textContent = 'Saved ✓';
        notify(`Problem statement saved for ${team.name}.`);
      } catch (error) { notify(error.message); }
    });
  });
  fx.view('admin');
}
function roleName(person) { return person.role === 'Leader' ? 'Captain' : 'Member'; }
function adminTimelineEditor(items = []) {
  return `<section class="card admin-timeline"><header class="admin-toolbar"><div><p class="kicker">Public event flow</p><h2>Edit the timeline</h2></div><button class="button" id="addTimelineStep" type="button">+ Add step</button></header><p class="sub">These steps appear beneath the team sign-in. Use the arrows to set their order.</p><form id="timelineEditor"><div class="timeline-rows" id="timelineRows">${items.map(item => `<article class="timeline-edit-row" data-id="${esc(item.id)}"><div class="timeline-edit-fields"><label class="field"><span>TIME / PHASE</span><input name="time" maxlength="40" value="${esc(item.time || '')}" placeholder="e.g. 10:30 AM"></label><label class="field"><span>STEP TITLE</span><input name="title" maxlength="80" value="${esc(item.title || '')}" placeholder="Event step" required></label><label class="field"><span>WHAT HAPPENS</span><textarea name="detail" rows="2" maxlength="240" placeholder="Short description">${esc(item.detail || '')}</textarea></label></div><div class="timeline-row-actions"><button class="button" type="button" data-move="up" aria-label="Move step up">↑</button><button class="button" type="button" data-move="down" aria-label="Move step down">↓</button><button class="button hot" type="button" data-remove-step>Remove</button></div></article>`).join('')}</div><button class="button primary" type="submit">Save event timeline</button><p class="form-note">Changes appear below the login form and in the graph’s event view.</p></form></section>`;
}
function searchText(team) { return [team.name, team.code, team.domain, team.problem, ...team.members.flatMap(member => [member.name, member.email])].join(' ').toLowerCase(); }
function adminCard(team) {
  const progress = team.tasks.filter(Boolean).length;
  const captain = team.members.find(member => member.role === 'Leader');
  const logins = team.members.reduce((count, member) => count + (member.loginCount || 0), 0);
  const status = team.participationStatus || 'pending';
  return `<article class="card team-card" data-team-card="${esc(team.id)}" data-search="${esc(searchText(team))}">
    <header class="team-head"><h3>${esc(team.name)}</h3><div class="team-admin-actions"><span class="label tag">${esc(team.code)}</span><button class="button hot team-delete-button" type="button" data-delete-team="${esc(team.id)}">Remove team</button></div></header>
    <p class="captain"><span class="label">Team captain</span><strong>★ ${esc(captain?.name || '—')}</strong></p>
    <span class="label">Members · ${team.members.length} of 4</span>
    <ul class="roster">${team.members.map(member => `<li><span class="avatar">${esc(initials(member.name))}</span><div><strong>${esc(member.name)}</strong><small>${esc(member.email)}</small></div><span class="label">${roleName(member)}</span></li>`).join('')}</ul>
    <form class="team-status-form" data-team="${esc(team.id)}"><label class="field"><span>ZONAL ROUND RESULT</span><select name="status"><option value="pending"${status === 'pending' ? ' selected' : ''}>Awaiting decision</option><option value="passed"${status === 'passed' ? ' selected' : ''}>Passed · selected</option><option value="rejected"${status === 'rejected' ? ' selected' : ''}>Not selected</option></select></label><button class="button" type="submit">Save result</button><p class="status-feedback ${esc(status)}">${esc(participationLabel(status))}</p></form>
    <form class="team-award-form" data-team="${esc(team.id)}"><label class="field"><span>FINAL DOMAIN PLACEMENT</span><select name="awardRank"><option value="none"${!team.awardRank?' selected':''}>No award</option><option value="winner"${team.awardRank==='winner'?' selected':''}>Winner · ${esc(team.domain||'set domain first')}</option><option value="runner_up"${team.awardRank==='runner_up'?' selected':''}>Runner-up · ${esc(team.domain||'set domain first')}</option></select></label><button class="button" type="submit">Save placement</button></form>
    <form data-team="${esc(team.id)}">
      <label class="field"><span>PROBABLE PROBLEM STATEMENT</span><textarea name="problem" rows="4" maxlength="600" placeholder="Write the problem statement this team will see">${esc(team.problem || '')}</textarea></label>
      <button class="button primary">Save changes</button>
    </form>
    <div class="admin-progress"><div><strong>Progress</strong><span data-progress-label>${Math.round(progress/tasks.length*100)}% · ${progress}/${tasks.length}</span></div><progress data-progress-bar max="100" value="${Math.round(progress/tasks.length*100)}" aria-label="${esc(team.name)} progress"></progress></div><p class="team-meta">${logins} logins · last ${lastLogin(team)}</p>
  </article>`;
}
function lastLogin(team){const latest=team.members.map(member=>member.lastLoginAt||member.joinedAt).filter(Boolean).sort((a,b)=>b-a)[0];return latest?new Date(latest).toLocaleString(): '—';}
async function init(){
  if(routeIsAdmin()){if(sessionStorage.getItem('matrix27.admin')) await adminDashboard(); else adminLoginView();return;}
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
