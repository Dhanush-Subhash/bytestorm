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

function teamShape(team, members) {
  return {
    id: team.id, name: team.name, code: team.code, domain: team.domain, problem: team.problem,
    participationStatus: team.participation_status || 'pending',
    statusUpdatedAt: team.status_updated_at ? new Date(team.status_updated_at).getTime() : null,
    tasks: team.tasks || [false, false, false], createdAt: new Date(team.created_at).getTime(),
    taskElapsedMs: team.task_elapsed_ms || [null, null, null],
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
  return teamShape(teams[0], members);
}

async function getCompetitionTimer(allowUnavailable = false) {
  try {
    const rows = await db('competition_control?id=eq.1&select=*');
    if (!rows.length) throw new Error('Competition timer is not initialized. Run competition_map_2027.sql.');
    const timer = rows[0];
    const elapsedMs = Number(timer.accumulated_ms || 0) + (timer.is_running && timer.started_at ? Math.max(0, Date.now() - Date.parse(timer.started_at)) : 0);
    return { isRunning: timer.is_running, elapsedMs, startedAt: timer.started_at, accumulatedMs: Number(timer.accumulated_ms || 0) };
  } catch (error) {
    if (!allowUnavailable) throw error;
    return { isRunning: false, elapsedMs: 0, startedAt: null, accumulatedMs: 0, setupRequired: true };
  }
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
        const inserted = await db('members?select=*', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ team_id: team.id, name: memberName, email, role: 'Leader' }) });
        return json(200, { team: teamShape(team, inserted), memberId: inserted[0].id, token: sign({ type: 'team', teamId: team.id, memberId: inserted[0].id }) });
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
        return json(200, { team: teamShape(team, [...members, inserted[0]]), memberId: inserted[0].id, token: sign({ type: 'team', teamId: team.id, memberId: inserted[0].id }) });
      }

      if (action === 'team') {
        if (session?.type !== 'team') return json(401, { error: 'Sign in again to continue.' });
        const team = await getTeam(session.teamId);
        if (!team || !team.members.some(member => member.id === session.memberId)) return json(401, { error: 'Your team session has expired.' });
        return json(200, { team, memberId: session.memberId });
      }

      if (action === 'eventSnapshot') {
        const teams = await db('teams?select=id,name&order=created_at.asc');
        const members = teams.length ? await db(`members?team_id=in.(${teams.map(team => team.id).join(',')})&select=team_id,name&order=joined_at.asc`) : [];
        const settings = await db('event_timeline?id=eq.1&select=items');
        return json(200, { teams: teams.map(team => ({ name: team.name, members: members.filter(member => member.team_id === team.id).map(member => member.name) })), memberCount: members.length, timeline: settings[0]?.items || [] });
      }

      if (action === 'saveDomain') {
        if (session?.type !== 'team' || !['Hardware', 'Software'].includes(String(input.domain || ''))) return json(400, { error: 'Choose Hardware or Software for your team domain.' });
        const members = await db(`members?id=eq.${encodeURIComponent(session.memberId)}&team_id=eq.${encodeURIComponent(session.teamId)}&select=role`);
        if (!members.length || members[0].role !== 'Leader') return json(403, { error: 'Only the team captain can change the domain.' });
        await db(`teams?id=eq.${encodeURIComponent(session.teamId)}`, { method: 'PATCH', body: JSON.stringify({ domain: input.domain }) });
        return json(200, { ok: true });
      }

      if (action === 'toggleTask') {
        if (session?.type !== 'team' || !Array.isArray(input.tasks) || input.tasks.length !== 3 || input.tasks.some(value => typeof value !== 'boolean')) return json(401, { error: 'Sign in again to continue.' });
        const members = await db(`members?team_id=eq.${session.teamId}&select=id`);
        if (!members.some(member => member.id === session.memberId)) return json(401, { error: 'Your team session has expired.' });
        const rows = await db(`teams?id=eq.${session.teamId}&select=tasks,task_elapsed_ms`);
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
        await db(`teams?id=eq.${session.teamId}`, { method: 'PATCH', body: JSON.stringify({ tasks: input.tasks, task_elapsed_ms: nextElapsed }) });
        return json(200, { ok: true });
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

      if (action === 'timerControl') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        const mode = String(input.mode || '');
        if (!['play', 'pause', 'restart'].includes(mode)) return json(400, { error: 'Unknown timer action.' });
        const timer = await getCompetitionTimer();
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
        return json(200, { teams: teams.map(team => teamShape(team, members.filter(member => member.team_id === team.id))), timeline: settings[0]?.items || [], timer: await getCompetitionTimer(true) });
      }

      return json(400, { error: 'Unknown action.' });
    } catch (error) {
      console.error(error);
      return json(500, { error: 'The server could not complete that request.' });
    }
  }
};
