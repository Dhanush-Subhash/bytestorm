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
    tasks: team.tasks || [false, false, false], createdAt: new Date(team.created_at).getTime(),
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
        if (!name || name.length > 32 || !memberName || memberName.length > 40 || !/^\S+@\S+\.\S+$/.test(email)) return json(400, { error: 'Enter a valid team name, name, and email.' });
        if ((await db(`members?email=eq.${encodeURIComponent(email)}&select=id&limit=1`)).length) return json(409, { error: 'That email is already registered on a team.' });
        let code;
        for (let attempt = 0; attempt < 12; attempt++) {
          code = makeCode();
          if (!(await db(`teams?code=eq.${code}&select=id&limit=1`)).length) break;
        }
        const created = await db('teams?select=*', { method: 'POST', headers: { prefer: 'return=representation' }, body: JSON.stringify({ name, code }) });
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

      if (action === 'timeline') {
        const rows = await db('timeline_events?select=id,title,date_label,details,sort_order&order=sort_order.asc');
        return json(200, { events: rows.map(event => ({ id: event.id, title: event.title, dateLabel: event.date_label, details: event.details, sortOrder: event.sort_order })) });
      }

      if (action === 'toggleTask') {
        if (session?.type !== 'team' || !Array.isArray(input.tasks) || input.tasks.length !== 3 || input.tasks.some(value => typeof value !== 'boolean')) return json(401, { error: 'Sign in again to continue.' });
        const members = await db(`members?team_id=eq.${session.teamId}&select=id`);
        if (!members.some(member => member.id === session.memberId)) return json(401, { error: 'Your team session has expired.' });
        await db(`teams?id=eq.${session.teamId}`, { method: 'PATCH', body: JSON.stringify({ tasks: input.tasks }) });
        return json(200, { ok: true });
      }

      if (action === 'adminData' || action === 'saveStatement' || action === 'saveTimeline' || action === 'removeTeam') {
        if (session?.type !== 'admin') return json(401, { error: 'Admin sign-in required.' });
        if (action === 'removeTeam') {
          const teamId = String(input.teamId || '');
          if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(teamId)) return json(400, { error: 'A valid team ID is required.' });
          const removed = await db(`teams?id=eq.${encodeURIComponent(teamId)}&select=id`, { method: 'DELETE', headers: { prefer: 'return=representation' } });
          if (!removed.length) return json(404, { error: 'That team was not found. Refresh the list.' });
          return json(200, { ok: true });
        }
        if (action === 'saveStatement') {
          const domain = String(input.domain || ''), problem = String(input.problem || '').trim();
          if (problem.length > 600 || domain.length > 80) return json(400, { error: 'Statement is too long.' });
          await db(`teams?id=eq.${encodeURIComponent(input.teamId)}`, { method: 'PATCH', body: JSON.stringify({ domain, problem }) });
          return json(200, { ok: true });
        }
        if (action === 'saveTimeline') {
          if (!Array.isArray(input.events) || input.events.length > 30) return json(400, { error: 'The timeline must contain 30 events or fewer.' });
          const events = input.events.map((event, index) => ({
            id: String(event.id || ''), title: String(event.title || '').trim(), date_label: String(event.dateLabel || '').trim(),
            details: String(event.details || '').trim(), sort_order: index + 1
          }));
          const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
          if (events.some(event => !uuid.test(event.id) || !event.title || event.title.length > 120 || !event.date_label || event.date_label.length > 80 || !event.details || event.details.length > 600)) return json(400, { error: 'Each event needs a valid ID, date, title, and details within the field limits.' });
          if (events.length) await db('timeline_events?on_conflict=id', { method: 'POST', headers: { prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify(events) });
          const ids = events.map(event => event.id);
          await db(ids.length ? `timeline_events?id=not.in.(${ids.join(',')})` : 'timeline_events?id=not.is.null', { method: 'DELETE' });
          return json(200, { ok: true });
        }
        const teams = await db('teams?select=*&order=created_at.desc');
        const members = teams.length ? await db(`members?team_id=in.(${teams.map(team => team.id).join(',')})&select=*&order=joined_at.asc`) : [];
        const rows = await db('timeline_events?select=id,title,date_label,details,sort_order&order=sort_order.asc');
        return json(200, { teams: teams.map(team => teamShape(team, members.filter(member => member.team_id === team.id))), events: rows.map(event => ({ id: event.id, title: event.title, dateLabel: event.date_label, details: event.details, sortOrder: event.sort_order })) });
      }

      return json(400, { error: 'Unknown action.' });
    } catch (error) {
      console.error(error);
      return json(500, { error: 'The server could not complete that request.' });
    }
  }
};
