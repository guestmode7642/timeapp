import crypto from 'crypto';

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB safety cap

function timingSafeEqualHex(hexA, hexB) {
    if (typeof hexA !== 'string' || typeof hexB !== 'string') return false;
    if (hexA.length !== hexB.length || hexA.length === 0) return false;
    try {
        const bufA = Buffer.from(hexA, 'hex');
        const bufB = Buffer.from(hexB, 'hex');
        if (bufA.length !== bufB.length || bufA.length === 0) return false;
        return crypto.timingSafeEqual(bufA, bufB);
    } catch {
        return false;
    }
}

export default async function handler(req, res) {
    const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
    const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

    if (!REDIS_URL || !REDIS_TOKEN) {
        return res.status(500).json({ error: 'Redis environment variables not configured in Vercel.' });
    }

    const SECRET = process.env.AUTH_SECRET
        || crypto.createHash('sha256').update(`time-ledger-auth:${REDIS_TOKEN}`).digest('hex');

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    async function redisCmd(commandArray) {
        const response = await fetch(REDIS_URL, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${REDIS_TOKEN}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(commandArray)
        });

        let payload;
        try {
            payload = await response.json();
        } catch {
            throw new Error(`Redis returned invalid JSON (HTTP ${response.status}).`);
        }

        if (!response.ok || payload.error) {
            throw new Error(payload.error || `Redis command failed (HTTP ${response.status}).`);
        }
        return payload;
    }

    function hashPassword(password, salt) {
        return crypto.scryptSync(password, salt, 64).toString('hex');
    }

    function createToken(username) {
        const sig = crypto.createHmac('sha256', SECRET).update(username).digest('hex');
        return `${username}.${sig}`;
    }

    function verifyToken(token) {
        if (!token || typeof token !== 'string' || !token.includes('.')) return null;
        const lastDot = token.lastIndexOf('.');
        const username = token.slice(0, lastDot);
        const sig = token.slice(lastDot + 1);
        if (!/^[a-z0-9_.-]{3,30}$/.test(username)) return null;
        const expectedSig = crypto.createHmac('sha256', SECRET).update(username).digest('hex');
        return timingSafeEqualHex(sig, expectedSig) ? username : null;
    }

    try {
        let body = {};
        if (typeof req.body === 'string') {
            body = req.body ? JSON.parse(req.body) : {};
        } else if (req.body && typeof req.body === 'object') {
            body = req.body;
        }

        // 1. SIGNUP / LOGIN ACTION (POST without auth token)
        if (req.method === 'POST' && (body.action === 'login' || body.action === 'signup')) {
            const rawUser = String(body.username || '').trim().toLowerCase();
            const password = String(body.password || '');

            if (!/^[a-z0-9_.-]{3,30}$/.test(rawUser)) {
                return res.status(400).json({ error: 'Username must be 3–30 characters (letters, numbers, _ . -).' });
            }
            if (password.length < 4 || password.length > 128) {
                return res.status(400).json({ error: 'Password must be 4–128 characters.' });
            }

            const authKey = `user:${rawUser}:auth`;
            const existingRes = await redisCmd(['GET', authKey]);
            const existingAuth = existingRes.result ? JSON.parse(existingRes.result) : null;

            if (body.action === 'signup') {
                if (existingAuth) {
                    return res.status(409).json({ error: 'Username already taken. Please switch to Login.' });
                }
                const salt = crypto.randomBytes(16).toString('hex');
                const passwordHash = hashPassword(password, salt);
                await redisCmd(['SET', authKey, JSON.stringify({ salt, passwordHash, createdAt: Date.now() })]);

                const token = createToken(rawUser);
                return res.status(200).json({ token, username: rawUser, data: null });
            }

            if (body.action === 'login') {
                if (!existingAuth) {
                    return res.status(404).json({ error: 'Account not found. Please Sign Up first.' });
                }
                const attemptHash = hashPassword(password, existingAuth.salt);
                if (!timingSafeEqualHex(attemptHash, existingAuth.passwordHash)) {
                    return res.status(401).json({ error: 'Incorrect password.' });
                }

                const dataRes = await redisCmd(['GET', `user:${rawUser}:data`]);
                const userData = dataRes.result ? JSON.parse(dataRes.result) : null;
                const token = createToken(rawUser);
                return res.status(200).json({ token, username: rawUser, data: userData });
            }
        }

        // 2. AUTHENTICATED DATA SYNC (GET & POST)
        const authHeader = req.headers.authorization || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
        const username = verifyToken(token);

        if (!username) {
            return res.status(401).json({ error: 'Unauthorized. Please log in.' });
        }

        const userDataKey = `user:${username}:data`;

        if (req.method === 'GET') {
            const response = await redisCmd(['GET', userDataKey]);
            const parsed = response.result ? JSON.parse(response.result) : null;
            return res.status(200).json({ data: parsed, username });
        }

        if (req.method === 'POST') {
            const dataPayload = body.data !== undefined ? body.data : body;
            if (!dataPayload || typeof dataPayload !== 'object' || Array.isArray(dataPayload)) {
                return res.status(400).json({ error: 'Invalid sync payload.' });
            }

            const serialized = JSON.stringify(dataPayload);
            if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
                return res.status(413).json({ error: 'Sync payload exceeds maximum allowed size.' });
            }

            await redisCmd(['SET', userDataKey, serialized]);
            return res.status(200).json({ ok: true });
        }

        return res.status(405).json({ error: 'Method not allowed' });
    } catch (err) {
        return res.status(500).json({ error: err.message || 'Internal server error' });
    }
}
