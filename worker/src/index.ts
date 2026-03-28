import { createClient } from '@supabase/supabase-js';

export interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
  JWT_SECRET: string;
  RATE_LIMIT_KV: KVNamespace;
}

const encoder = new TextEncoder();

// --- Crypto Utilities ---
async function sha256(message: string): Promise<string> {
  const msgBuffer = new TextEncoder().encode(message);
  const hashBuffer = await crypto.subtle.digest('SHA-256', msgBuffer);
  return Array.from(new Uint8Array(hashBuffer)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(arrayBuffer: ArrayBuffer) {
  const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlDecode(base64Url: string) {
  const padding = '='.repeat((4 - base64Url.length % 4) % 4);
  const base64 = (base64Url + padding).replace(/-/g, '+').replace(/_/g, '/');
  return new Uint8Array(atob(base64).split('').map(c => c.charCodeAt(0)));
}

async function signJWT(payload: any, secret: string) {
  const header = { alg: 'HS256', typ: 'JWT' };
  const encodedHeader = base64UrlEncode(encoder.encode(JSON.stringify(header)));
  const encodedPayload = base64UrlEncode(encoder.encode(JSON.stringify(payload)));
  const data = `${encodedHeader}.${encodedPayload}`;
  
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['sign']
  );
  
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(data));
  return `${data}.${base64UrlEncode(signature)}`;
}

async function verifyJWT(request: Request, secret: string): Promise<string> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new Error('Missing or invalid token');
  
  const token = authHeader.substring(7);
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Invalid token format');
  
  const [header, payload, signature] = parts;
  const data = `${header}.${payload}`;
  
  const key = await crypto.subtle.importKey(
    'raw', encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false, ['verify']
  );
  
  const isValid = await crypto.subtle.verify(
    'HMAC', key,
    base64UrlDecode(signature),
    encoder.encode(data)
  );
  
  if (!isValid) throw new Error('Invalid signature');
  
  const decodedPayload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payload)));
  if (decodedPayload.exp < Math.floor(Date.now() / 1000)) throw new Error('Token expired');
  
  return decodedPayload.userId;
}

// --- Rate Limiting Middleware ---
async function checkRateLimit(request: Request, env: Env): Promise<boolean> {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const key = `rl:${ip}`;
  const countStr = await env.RATE_LIMIT_KV.get(key);
  const count = countStr ? parseInt(countStr) : 0;
  
  if (count >= 30) return false;
  
  await env.RATE_LIMIT_KV.put(key, (count + 1).toString(), { expirationTtl: 60 });
  return true;
}

const jsonResponse = (data: any, status = 200, origin = '*') =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const origin = request.headers.get('Origin') || '*';
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: {
        'Access-Control-Allow-Origin': origin,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      }});
    }

    if (!(await checkRateLimit(request, env))) {
      return jsonResponse({ error: 'Too Many Requests' }, 429);
    }

    const url = new URL(request.url);
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);

    try {
      if (url.pathname === '/api/register' && request.method === 'POST') {
        const randomValues = new Uint8Array(32);
        crypto.getRandomValues(randomValues);
        const token = Array.from(randomValues).map(b => b.toString(16).padStart(2, '0')).join('');
        const tokenHash = await sha256(token);

        const { data, error } = await supabase
          .from('users')
          .insert([{ token_hash: tokenHash }])
          .select('id')
          .single();

        if (error) throw error;
        return jsonResponse({ message: 'Save this token immediately.', token, userId: data.id });
      }

      if (url.pathname === '/api/login' && request.method === 'POST') {
        const body: { token?: string } = await request.json();
        if (!body.token) return jsonResponse({ error: 'Token required' }, 400);

        const tokenHash = await sha256(body.token);
        const { data: user, error } = await supabase
          .from('users')
          .select('id, username, avatar')
          .eq('token_hash', tokenHash)
          .single();

        if (error || !user) return jsonResponse({ error: 'Invalid token' }, 401);

        const now = Math.floor(Date.now() / 1000);
        const jwt = await signJWT({ userId: user.id, iat: now, exp: now + 86400 }, env.JWT_SECRET);

        return jsonResponse({ message: 'Login successful', user, sessionToken: jwt });
      }

      if (url.pathname === '/api/post' && request.method === 'POST') {
        let userId;
        try {
          userId = await verifyJWT(request, env.JWT_SECRET);
        } catch {
          return jsonResponse({ error: 'Unauthorized' }, 401);
        }

        const body: { title?: string, content?: string } = await request.json();
        if (!body.title || !body.content) return jsonResponse({ error: 'Title and content required' }, 400);

        const { data, error } = await supabase
          .from('posts')
          .insert([{ author_id: userId, title: body.title, content: body.content }])
          .select('id')
          .single();

        if (error) throw error;
        return jsonResponse({ message: 'Post created', postId: data.id });
      }

      return jsonResponse({ error: 'Not Found' }, 404);
    } catch (e: any) {
      return jsonResponse({ error: e.message || 'Server Error' }, 500);
    }
  },

  async scheduled(event: ScheduledEvent, env: Env, ctx: ExecutionContext): Promise<void> {
    const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
    
    // Delete chats older than 58 hours
    const fiftyEightHoursAgo = new Date(Date.now() - 58 * 60 * 60 * 1000).toISOString();
    await supabase.from('chats').delete().lt('created_at', fiftyEightHoursAgo);

    // Call RPC to delete unpopular posts dynamically computed from post_votes
    await supabase.rpc('delete_unpopular_posts');
  }
};