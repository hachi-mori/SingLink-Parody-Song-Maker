import { transposeSingQueryJSON } from '../shared/src/vvproj.ts';

const maxScoreBytes = 65536;

function base64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function identityToken(env) {
  const account = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT);
  const keyBytes = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0));
  const algorithm = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const key = await crypto.subtle.importKey('pkcs8', keyBytes, algorithm, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const endpoint = 'https://oauth2.googleapis.com/token';
  const encode = value => base64url(new TextEncoder().encode(JSON.stringify(value)));
  const jwt = encode({ alg: 'RS256', kid: account.private_key_id }) + '.' +
    encode({ iss: account.client_email, sub: account.client_email, aud: endpoint, target_audience: env.ENGINE, iat: now, exp: now + 600 });
  const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(jwt));
  const response = await fetch(endpoint, { method: 'POST', body: new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt + '.' + base64url(signature)
  }) });
  if (!response.ok) throw new Error('token exchange ' + response.status);
  const { id_token } = await response.json();
  if (!id_token) throw new Error('Missing Google identity token');
  return id_token;
}

function validSegment(segment) {
  if (!segment || ![3003, 3076].includes(segment.speakerId) ||
      !Number.isInteger(segment.keyShift) || Math.abs(segment.keyShift) > 36) return false;
  const notes = segment.score?.notes;
  return Array.isArray(notes) && notes.length > 0 && notes.length <= 1024 &&
    notes.every(note => note && Number.isInteger(note.frame_length) && note.frame_length > 0 &&
      (note.key === null || (Number.isInteger(note.key) && note.key >= 0 && note.key <= 127)) &&
      typeof note.lyric === 'string' && note.lyric.length <= 64) &&
    notes.reduce((sum, note) => sum + note.frame_length, 0) <= 10000;
}

export default {
  async fetch(request, env) {
    const headers = { 'Access-Control-Allow-Origin': env.APP_ORIGIN, 'Vary': 'Origin',
      'Cache-Control': 'no-store', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type' };
    const reply = (status, body = null, type = 'text/plain') => new Response(body, {
      status, headers: { ...headers, 'Content-Type': type }
    });
    if (request.headers.get('Origin') !== env.APP_ORIGIN) return reply(403);
    const path = new URL(request.url).pathname;
    if (!['/version', '/segment'].includes(path)) return reply(404);
    if (request.method === 'OPTIONS') return reply(204);
    if (request.method !== (path === '/version' ? 'GET' : 'POST')) return reply(405);
    if (!(await env.REQUEST_LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'unknown' })).success) return reply(429);
    let segment;
    if (path === '/segment') {
      if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return reply(415);
      const length = Number(request.headers.get('Content-Length'));
      if (!length || length > maxScoreBytes) return reply(413);
      try { segment = await request.json(); } catch { return reply(400); }
      if (!validSegment(segment)) return reply(400);
    }
    try {
      const authorization = 'Bearer ' + await identityToken(env);
      const engine = (route, body) => fetch(env.ENGINE + route, {
        method: body ? 'POST' : 'GET', redirect: 'manual',
        headers: { Authorization: authorization, 'Content-Type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {})
      });
      if (path === '/version') {
        const version = await engine('/version');
        return version.ok ? reply(200, version.body, 'application/json') : reply(502, 'Engine version ' + version.status);
      }
      const score = { notes: segment.score.notes.map(({ frame_length, key, lyric }) => ({ frame_length, key, lyric })) };
      const queryResponse = await engine('/sing_frame_audio_query?speaker=6000', score);
      if (!queryResponse.ok) return reply(502);
      const query = transposeSingQueryJSON(await queryResponse.json(), segment.keyShift);
      const wav = await engine('/frame_synthesis?speaker=' + segment.speakerId, {
        ...query, volumeScale: 1, outputSamplingRate: 44100, outputStereo: true
      });
      return wav.ok ? reply(200, wav.body, 'audio/wav') : reply(502);
    } catch (error) {
      console.error('VOICEVOX request failed', error.name, error.message.startsWith('token exchange') ? error.message : 'upstream failure');
      return reply(502);
    }
  }
};
