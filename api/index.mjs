import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';

const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const json = (status, body) => Response.json(body, { status, headers });
const cleanEmail = value => String(value || '').trim().toLowerCase();
const cleanName = value => String(value || '').trim().replace(/\s+/g, ' ');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const makeCode = () => Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');

function env(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable: ${name}`);
  return value;
}

function sign(value) {
  const payload = Buffer.from(JSON.stringify({ ...value, exp: Date.now() + 1000 * 60 * 60 * 24 * 7 })).toString('base64url');
  const signature = createHmac('sha256', env('APP_SESSION_SECRET')).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function verify(token) {
  if (!token) return null;
  const [payload, signature] = token.split('.');
  if (!payload || !signature) return null;
  const expected = createHmac('sha256', env('APP_SESSION_SECRET')).update(payload).digest();
  let received;
  try { received = Buffer.from(signature, 'base64url'); } catch { return null; }
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return session.exp > Date.now() ? session : null;
  } catch { return null; }
}

async function db(path, options = {}) {
  const base = env('SUPABASE_URL').replace(/\/$/, '');
  const key = env('SUPABASE_SECRET_KEY');
  const response = await fetch(`${base}/rest/v1/${path}`, {
    ...options,
    headers: { apikey: key, 'content-type': 'application/json', ...(options.headers || {}) }
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Database request failed (${response.status}): ${body}`);
  return body ? JSON.parse(body) : [];
}

function teamShape(team, members, timerElapsedMs = 0, timerRunning = false) {
  const complete = (team.tasks || [false, false, false]).every(Boolean);
  const frozenMs = team.team_timer_frozen_ms == null ? null : Number(team.team_timer_frozen_ms);
  return {
    id: team.id, name: team.name, code: team.code, domain: team.domain, problem: team.problem,
    participationStatus: team.participation_status || 'pending',
    statusUpdatedAt: team.status_updated_at ? new Date(team.status_updated_at).getTime() : null,
    tasks: team.tasks || [false, false, false], createdAt: new Date(team.created_at).getTime(),
    taskElapsedMs: team.task_elapsed_ms || [null, null, null],
    teamTimerMs: complete && frozenMs != null ? frozenMs : timerElapsedMs,
    teamTimerRunning: timerRunning && !(complete && frozenMs != null),
    awardRank: team.award_rank || null,
    members: members.map(member => ({
      id: member.id, name: member.name, email: member.email, role: member.role,
      joinedAt: new Date(member.joined_at).getTime(), lastLoginAt: new Date(member.last_login_at).getTime(),
      loginCount: member.login_count
    }))
  };
}

async function getTeam(id) {
  const teams = await db(`teams?id=eq.${encodeURIComponent(id)}&select=*`);
  if (!teams.length) return null;
  const members = await db(`members?team_id=eq.${encodeURIComponent(id)}&select=*&order=joined_at.asc`);
  const timer = await getCompetitionTimer(true);
  return teamShape(teams[0], members, timer.elapsedMs, timer.isRunning);
}

async function getCompetitionTimer(allowUnavailable = false) {
  try {
    const rows = await db('competition_control?id=eq.1&select=*');
    if (!rows.length) throw new Error('Competition timer is not initialized. Run competition_map_2027.sql.');
    const timer = rows[0];
    const elapsedMs = Number(timer.accumulated_ms || 0) + (timer.is_running && timer.started_at ? Math.max(0, Date.now() - Date.parse(timer.started_at)) : 0);
    return { isRunning: timer.is_running, elapsedMs, startedAt: timer.started_at, accumulatedMs: Number(timer.accumulated_ms || 0), isFinished: !!timer.is_finished };
  } catch (error) {
    if (!allowUnavailable) throw error;
    return { isRunning: false, elapsedMs: 0, startedAt: null, accumulatedMs: 0, setupRequired: true, isFinished: false };
  }
}

async function getCoordinators() {
  try { return await db('coordinators?select=id,kind,domain,name&order=created_at.asc'); } catch { return null; }
}

export default {
  async fetch(request) {
    if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
    try {
      const input = await request.json();
      const action = input.action;
      const session = verify((request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));

      if (action === 'adminLogin') {
        if (String(input.username || '').trim() !== env('ADMIN_USERNAME') || input.password !== env('ADMIN_PASSWORD')) return json(401, { error: 'Admin username or password is incorrect.' });
        return json(200, { token: sign({ type: 'admin' }) });
      }

      if (action === 'createTeam') {
        const name = cleanName(input.team), memberName = cleanName(input.name), email = cleanEmail(input.email);
        const domain = String(input.domain || '');
        if (!name || name.length > 32 || !memberName || memberName.length > 40 || !/^\S+@\S+\.\S+$/.test(email)) return json(400, { error: 'Enter a valid team name, name, and email.' });
        if (!['Hardware', 'Software'].includes(domain)) return json(400, { error: 'Choose Hardware or Software for your team domain.' });
        if ((await db(`members?email=eq.${encodeURIComponent(email)}&select=id&limit=1`)).length) return json(409, { error: 'That email is already registered on a team.' });
        let code;
        for (let attempt = 0; attempt < 12; attempt++) {
          code = makeCode();
          if (!(await db(`teams?code=eq.${code}&select=id&limit=1`)).length) break;
        }
        const created = await db('teams?select=*', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ name, code, domain }) });
        const team = created[0];
        let inserted;
        try {
          inserted = await db('members?select=*', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ team_id: team.id, name: memberName, email, role: 'Leader' }) });
        } catch (error) {
          await db(`teams?id=eq.${team.id}`, { method: 'DELETE' });
          throw error;
        }
        const timer = await getCompetitionTimer(true);
        return json(200, { team: teamShape(team, inserted, timer.elapsedMs, timer.isRunning), memberId: inserted[0].id, token: sign({ type: 'team', teamId: team.id, memberId: inserted[0].id }) });
      }

      if (action === 'joinTeam' || action === 'teamLogin') {
        const code = String(input.code || '').trim().toUpperCase(), email = cleanEmail(input.email);
        const rows = await db(`teams?code=eq.${encodeURIComponent(code)}&select=*`), team = rows[0];
        if (!team) return json(404, { error: 'We couldn’t find a team with that code.' });
        const members = await db(`members?team_id=eq.${encodeURIComponent(team.id)}&select=*&order=joined_at.asc`);
        if (action === 'teamLogin') {
          const member = members.find(item => item.email === email);
          if (!member) return json(401, { error: 'Code and email did not match a team member.' });
          await db(`members?id=eq.${member.id}`, { method: 'PATCH', body: JSON.stringify({ last_login_at: new Date().toISOString(), login_count: member.login_count + 1 }) });
          return json(200, { team: await getTeam(team.id), memberId: member.id, token: sign({ type: 'team', teamId: team.id, memberId: member.id }) });
        }
        const name = cleanName(input.name);
        if (!name || name.length > 40 || !/^\S+@\S+\.\S+$/.test(email)) return json(400, { error: 'Enter a valid name and email.' });
        if (members.length >= 4) return json(409, { error: 'This team has reached the 4-member limit.' });
        if ((await db(`members?email=eq.${encodeURIComponent(email)}&select=id&limit=1`)).length) return json(409, { error: 'That email is already registered on a team.' });
        const inserted = await db('members?select=*', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ team_id: team.id, name, email, role: 'Member' }) });
        return json(200, { team: await getTeam(team.id), memberId: inserted[0].id, token: sign({ type: 'team', teamId: team.id, memberId: inserted[0].id }) });
      }

      if (action === 'team') {
        if (session?.type !== 'team') return json(401, { error: 'Sign in again to continue.' });
        const team = await getTeam(session.teamId);
        if (!team || !team.members.some(member => member.id === session.memberId)) return json(401, { error: 'Your team session has expired.' });
        return json(200, { team, memberId: session.memberId });
      }

      if (action === 'eventSnapshot') {
        const teams = await db('teams?select=id,name,domain,tasks,team_timer_frozen_ms,award_rank&order=created_at.asc');
        const members = teams.length ? await db(`members?team_id=in.(${teams.map(team => team.id).join(',')})&select=team_id,name,role&order=joined_at.asc`) : [];
        const settings = await db('event_timeline?id=eq.1&select=items');
        const timer = await getCompetitionTimer(true);
        const publicTeams = teams.map(team => {
          const roster = members.filter(member => member.team_id === team.id);
          const tasksDone = (team.tasks || []).filter(Boolean).length;
          const complete = tasksDone === 3;
          const frozen = team.team_timer_frozen_ms == null ? null : Number(team.team_timer_frozen_ms);
          return { id: team.id, name: team.name, domain: team.domain, tasks: team.tasks || [false,false,false], progress: Math.round(tasksDone / 3 * 100), teamTimerMs: complete && frozen != null ? frozen : timer.elapsedMs, members: roster.map(member => member.name), captain: roster.find(member => member.role === 'Leader')?.name || '', awardRank: team.award_rank || null };
        });
        const winners = publicTeams.filter(team => team.awardRank).map(team => ({ id: team.id, name: team.name, domain: team.domain, awardRank: team.awardRank }));
        return json(200, { teams: publicTeams, winners, finished: !!timer.isFinished, memberCount: members.length, timeline: settings[0]?.items || [], coordinators: await getCoordinators() });
      }

      if (action === 'saveDomain') {
        if (session?.type !== 'team' || !['Hardware', 'Software'].includes(String(input.domain || ''))) return json(400, { error: 'Choose Hardware or Software for your team domain.' });
        const members = await db(`members?id=eq.${encodeURIComponent(session.memberId)}&team_id=eq.${encodeURIComponent(session.teamId)}&select=role`);
        if (!members.length || members[0].role !== 'Leader') return json(403, { error: 'Only the team captain can change the domain.' });
        if ((await getCompetitionTimer(true)).isFinished) return json(409, { error: 'Results are published, so the domain is locked.' });
        const teamRows = await db(`teams?id=eq.${encodeURIComponent(session.teamId)}&select=domain`);
        const changed = teamRows[0]?.domain !== input.domain;
        await db(`teams?id=eq.${encodeURIComponent(session.teamId)}`, { method: 'PATCH', body: JSON.stringify({ domain: input.domain, ...(changed ? { award_rank: null } : {}) }) });
        return json(200, { ok: true });
      }

      if (action === 'toggleTask') {
        if (session?.type !== 'team' || !Array.isArray(input.tasks) || input.tasks.length !== 3 || input.tasks.some(value => typeof value !== 'boolean')) return json(401, { error: 'Sign in again to continue.' });
        const members = await db(`members?team_id=eq.${session.teamId}&select=id`);
        if (!members.some(member => member.id === session.memberId)) return json(401, { error: 'Your team session has expired.' });
        const rows = await db(`teams?id=eq.${session.teamId}&select=tasks,task_elapsed_ms,team_timer_frozen_ms`);
        if (!rows.length) return json(404, { error: 'That team was not found.' });
        const previous = rows[0].tasks || [false, false, false];
        const elapsed = await getCompetitionTimer();
        const hasStarted = elapsed.isRunning || elapsed.accumulatedMs > 0;
        const taskElapsedMs = rows[0].task_elapsed_ms || [null, null, null];
        const nextElapsed = input.tasks.map((done, index) => {
          if (!done) return null;
          if (done && !previous[index]) return hasStarted ? elapsed.elapsedMs : null;
          return taskElapsedMs[index] ?? null;
        });
        const wasComplete = previous.every(Boolean), isComplete = input.tasks.every(Boolean);
        const frozenMs = !wasComplete && isComplete ? elapsed.elapsedMs : wasComplete && !isComplete ? null : rows[0].team_timer_frozen_ms;
        await db(`teams?id=eq.${session.teamId}`, { method: 'PATCH', body: JSON.stringify({ tasks: input.tasks, task_elapsed_ms: nextElapsed, team_timer_frozen_ms: frozenMs }) });
        return json(200, { ok: true, teamTimerMs: isComplete && frozenMs != null ? Number(frozenMs) : elapsed.elapsedMs, teamTimerRunning: elapsed.isRunning && !(isComplete && frozenMs != null) });
      }

      if (action === 'setParticipationStatus') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const status = String(input.status || '');
        if (!['pending', 'passed', 'rejected'].includes(status)) return json(400, { error: 'Choose pending, passed, or rejected.' });
        const updatedAt = new Date().toISOString();
        await db(`teams?id=eq.${encodeURIComponent(input.teamId)}`, { method: 'PATCH', body: JSON.stringify({ participation_status: status, status_updated_at: updatedAt }) });
        return json(200, { ok: true, status, updatedAt: new Date(updatedAt).getTime() });
      }

      if (action === 'deleteTeam') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const removed = await db(`teams?id=eq.${encodeURIComponent(input.teamId)}&select=id,name`, { method: 'DELETE', headers: { prefer: 'return=representation' } });
        if (!removed.length) return json(404, { error: 'That team was not found.' });
        return json(200, { ok: true, name: removed[0].name });
      }

      if (action === 'setTeamAward') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const rank = input.awardRank === 'none' || !input.awardRank ? null : String(input.awardRank);
        if (rank && !['winner', 'runner_up'].includes(rank)) return json(400, { error: 'Choose winner, runner-up, or no award.' });
        const teamRows = await db(`teams?id=eq.${encodeURIComponent(input.teamId)}&select=id,name,domain`);
        if (!teamRows.length) return json(404, { error: 'That team was not found.' });
        const team = teamRows[0];
        if (rank && !['Hardware', 'Software'].includes(team.domain)) return json(400, { error: 'Choose this team’s domain before setting an award.' });
        if (rank) {
          const existing = await db(`teams?domain=eq.${encodeURIComponent(team.domain)}&award_rank=eq.${encodeURIComponent(rank)}&select=id,name`);
          const other = existing.find(item => item.id !== team.id);
          if (other) return json(409, { error: `${team.domain} already has a ${rank === 'winner' ? 'winner' : 'runner-up'}: ${other.name}. Clear or change that award first.` });
        }
        await db(`teams?id=eq.${encodeURIComponent(team.id)}`, { method: 'PATCH', body: JSON.stringify({ award_rank: rank }) });
        await db('competition_control?id=eq.1', { method: 'PATCH', body: JSON.stringify({ is_finished: false, updated_at: new Date().toISOString() }) });
        return json(200, { ok: true, awardRank: rank });
      }

      if (action === 'finishCompetition') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const awarded = await db('teams?select=domain,award_rank');
        const required = ['Hardware:winner', 'Hardware:runner_up', 'Software:winner', 'Software:runner_up'];
        const available = new Set(awarded.filter(team => team.award_rank).map(team => `${team.domain}:${team.award_rank}`));
        if (required.some(key => !available.has(key))) return json(400, { error: 'Choose a winner and runner-up for both Hardware and Software before publishing.' });
        const timer = await getCompetitionTimer();
        await db('competition_control?id=eq.1', { method: 'PATCH', body: JSON.stringify({ is_finished: true, is_running: false, started_at: null, accumulated_ms: timer.elapsedMs, updated_at: new Date().toISOString() }) });
        return json(200, { ok: true });
      }

      if (action === 'restartCompetition') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const teams = await db('teams?select=id');
        if (teams.length) {
          const ids = teams.map(team => encodeURIComponent(team.id)).join(',');
          await db(`teams?id=in.(${ids})`, { method: 'PATCH', body: JSON.stringify({ tasks: [false, false, false], task_elapsed_ms: [null, null, null], team_timer_frozen_ms: null, award_rank: null }) });
        }
        await db('competition_control?id=eq.1', { method: 'PATCH', body: JSON.stringify({ is_finished: false, is_running: false, started_at: null, accumulated_ms: 0, updated_at: new Date().toISOString() }) });
        return json(200, { ok: true });
      }

      if (action === 'timerControl') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const mode = String(input.mode || '');
        if (!['play', 'pause', 'restart'].includes(mode)) return json(400, { error: 'Unknown timer action.' });
        const timer = await getCompetitionTimer();
        if (timer.isFinished) return json(409, { error: 'The competition is finished. Change an award placement to reopen the timer.' });
        const now = new Date();
        let patch;
        if (mode === 'play') {
          patch = timer.isRunning ? {} : { is_running: true, started_at: now.toISOString() };
        } else if (mode === 'pause') {
          patch = timer.isRunning ? { is_running: false, started_at: null, accumulated_ms: timer.elapsedMs } : {};
        } else {
          patch = { is_running: false, started_at: null, accumulated_ms: 0 };
        }
        if (Object.keys(patch).length) await db('competition_control?id=eq.1', { method: 'PATCH', body: JSON.stringify({ ...patch, updated_at: now.toISOString() }) });
        return json(200, { timer: await getCompetitionTimer() });
      }

      if (action === 'adminData' || action === 'saveStatement' || action === 'saveTimeline') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        if (action === 'saveTimeline') {
          if (!Array.isArray(input.timeline) || input.timeline.length < 1 || input.timeline.length > 12) return json(400, { error: 'The timeline must have between 1 and 12 steps.' });
          const timeline = input.timeline.map((item, index) => ({ id: String(item.id || `step-${index + 1}`).slice(0, 80), time: String(item.time || '').trim().slice(0, 40), title: String(item.title || '').trim().slice(0, 80), detail: String(item.detail || '').trim().slice(0, 240) }));
          if (timeline.some(item => !item.title)) return json(400, { error: 'Every timeline step needs a title.' });
          await db('event_timeline?id=eq.1', { method: 'PATCH', body: JSON.stringify({ items: timeline, updated_at: new Date().toISOString() }) });
          return json(200, { ok: true });
        }
        if (action === 'saveStatement') {
          const problem = String(input.problem || '').trim();
          if (problem.length > 600) return json(400, { error: 'Statement is too long.' });
          await db(`teams?id=eq.${encodeURIComponent(input.teamId)}`, { method: 'PATCH', body: JSON.stringify({ problem }) });
          return json(200, { ok: true });
        }
        const teams = await db('teams?select=*&order=created_at.desc');
        const members = teams.length ? await db(`members?team_id=in.(${teams.map(team => team.id).join(',')})&select=*&order=joined_at.asc`) : [];
        const settings = await db('event_timeline?id=eq.1&select=items');
        const timer = await getCompetitionTimer(true);
        return json(200, { teams: teams.map(team => teamShape(team, members.filter(member => member.team_id === team.id), timer.elapsedMs, timer.isRunning)), timeline: settings[0]?.items || [], timer, coordinators: await getCoordinators() });
      }

      if (action === 'addCoordinator') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const kind = String(input.kind || ''), domain = String(input.domain || ''), name = cleanName(input.name);
        if (!['faculty', 'student'].includes(kind) || !['Hardware', 'Software'].includes(domain) || !name || name.length > 60) return json(400, { error: 'Choose a domain and enter a name of up to 60 characters.' });
        const rows = await db('coordinators?select=id,kind,domain,name', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ kind, domain, name }) });
        return json(200, { coordinator: rows[0] });
      }

      if (action === 'updateCoordinator') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const id = String(input.id || ''), kind = String(input.kind || ''), domain = String(input.domain || ''), name = cleanName(input.name);
        if (!id || !['faculty', 'student'].includes(kind) || !['Hardware', 'Software'].includes(domain) || !name || name.length > 60) return json(400, { error: 'Choose a domain and type and enter a name of up to 60 characters.' });
        const rows = await db(`coordinators?id=eq.${encodeURIComponent(id)}&select=id,kind,domain,name`, { method: 'PATCH', headers: { prefer: 'return=representation' }, body: JSON.stringify({ name, kind, domain }) });
        if (!rows.length) return json(404, { error: 'Coordinator not found.' });
        return json(200, { coordinator: rows[0] });
      }

      if (action === 'deleteCoordinator') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        await db(`coordinators?id=eq.${encodeURIComponent(input.id)}`, { method: 'DELETE' });
        return json(200, { ok: true });
      }

      return json(400, { error: 'Unknown action.' });
    } catch (error) {
      console.error(error);
      const detail = String(error?.message || '').toLowerCase();
      if (detail.includes('coordinator') && (detail.includes('domain') || detail.includes('permission') || detail.includes('privilege') || detail.includes('schema cache'))) {
        return json(503, { error: 'Coordinator database setup is incomplete. Run supabase/coordinator_domains_2027.sql in Supabase SQL Editor, then refresh the admin page.' });
      }
      return json(500, { error: 'The server could not complete that request.' });
    }
  }
};
