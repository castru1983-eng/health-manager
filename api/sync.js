// Vercel Serverless Function: Cross-device sync + iPhone Shortcuts background burn sync
// Uses Upstash Redis / Vercel KV REST API (zero external dependencies)

function getRedisConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

async function redisCommand(config, args) {
    const res = await fetch(config.url, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${config.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify(args)
    });
    if (!res.ok) {
        throw new Error(`Redis REST error: ${res.status}`);
    }
    const json = await res.json();
    return json.result;
}

async function redisGetJson(config, key) {
    const raw = await redisCommand(config, ["GET", key]);
    if (!raw) return null;
    try {
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

async function redisSetJson(config, key, value) {
    await redisCommand(config, ["SET", key, JSON.stringify(value)]);
}

function sanitizeSyncId(raw) {
    return String(raw || "").trim().replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48);
}

function parseBurnValue(raw) {
    const cleaned = String(raw || "").replace(/,/g, "");
    const match = cleaned.match(/[\d.]+/);
    return match ? Math.round(parseFloat(match[0])) : NaN;
}

function getTodayTaipei() {
    const now = new Date(Date.now() + 8 * 60 * 60 * 1000);
    return now.toISOString().slice(0, 10);
}

async function upsertAppleBurn(config, syncId, dateKey, burnedVal) {
    const logKey = `bb:${syncId}:log:${dateKey}`;
    let dayLog = await redisGetJson(config, logKey);
    if (!dayLog || typeof dayLog !== "object") {
        dayLog = {
            currentDate: dateKey,
            meals: { breakfast: [], lunch: [], dinner: [], snack: [] },
            burns: [],
            water: 0
        };
    }
    if (!Array.isArray(dayLog.burns)) dayLog.burns = [];
    dayLog.burns = dayLog.burns.filter((b) => b.id !== "mock-burn-1");
    const idx = dayLog.burns.findIndex((b) => b.id === "apple-health-sync");
    const entry = {
        id: "apple-health-sync",
        name: "Apple 健康活動同步",
        kcal: burnedVal,
        duration: 0
    };
    if (idx >= 0) {
        dayLog.burns[idx] = entry;
    } else {
        dayLog.burns.unshift(entry);
    }
    await redisSetJson(config, logKey, dayLog);
    return dayLog;
}

export default async function handler(req, res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    if (req.method === "OPTIONS") {
        return res.status(200).end();
    }

    const config = getRedisConfig();
    if (!config) {
        return res.status(503).json({
            configured: false,
            error: "Cloud database not configured. Connect Upstash Redis in Vercel Storage."
        });
    }

    try {
        if (req.method === "GET") {
            const syncId = sanitizeSyncId(req.query.syncId);
            if (!syncId) {
                return res.status(400).json({ configured: true, error: "Missing syncId" });
            }
            const dateKey = String(req.query.date || getTodayTaipei()).slice(0, 10);

            // Allow background iPhone Shortcut GET /api/sync?syncId=xxx&burned=450
            if (req.query.burned !== undefined) {
                const burnedVal = parseBurnValue(req.query.burned);
                if (!Number.isFinite(burnedVal) || burnedVal < 0) {
                    return res.status(400).json({ configured: true, error: "Invalid burned value" });
                }
                const dayLog = await upsertAppleBurn(config, syncId, dateKey, burnedVal);
                return res.status(200).json({ ok: true, configured: true, burned: burnedVal, date: dateKey, dayLog });
            }

            const [profile, foodDatabase, reminderSettings, dayLog] = await Promise.all([
                redisGetJson(config, `bb:${syncId}:profile`),
                redisGetJson(config, `bb:${syncId}:food_db`),
                redisGetJson(config, `bb:${syncId}:reminder`),
                redisGetJson(config, `bb:${syncId}:log:${dateKey}`)
            ]);

            return res.status(200).json({
                configured: true,
                syncId,
                date: dateKey,
                profile,
                foodDatabase,
                reminderSettings,
                dayLog
            });
        }

        if (req.method === "POST") {
            const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
            const syncId = sanitizeSyncId(body.syncId);
            if (!syncId) {
                return res.status(400).json({ configured: true, error: "Missing syncId" });
            }

            if (body.burned !== undefined) {
                const dateKey = String(body.date || getTodayTaipei()).slice(0, 10);
                const burnedVal = parseBurnValue(body.burned);
                if (!Number.isFinite(burnedVal) || burnedVal < 0) {
                    return res.status(400).json({ configured: true, error: "Invalid burned value" });
                }
                const dayLog = await upsertAppleBurn(config, syncId, dateKey, burnedVal);
                return res.status(200).json({ ok: true, configured: true, burned: burnedVal, date: dateKey, dayLog });
            }

            const { type, date, data } = body;
            if (type === "profile") {
                await redisSetJson(config, `bb:${syncId}:profile`, data);
            } else if (type === "food_db") {
                await redisSetJson(config, `bb:${syncId}:food_db`, data);
            } else if (type === "reminder") {
                await redisSetJson(config, `bb:${syncId}:reminder`, data);
            } else if (type === "day_log" && date) {
                await redisSetJson(config, `bb:${syncId}:log:${String(date).slice(0, 10)}`, data);
            } else if (type === "full_push" && data) {
                const tasks = [];
                if (data.profile) tasks.push(redisSetJson(config, `bb:${syncId}:profile`, data.profile));
                if (data.foodDatabase) tasks.push(redisSetJson(config, `bb:${syncId}:food_db`, data.foodDatabase));
                if (data.reminderSettings) tasks.push(redisSetJson(config, `bb:${syncId}:reminder`, data.reminderSettings));
                if (data.dayLog && date) tasks.push(redisSetJson(config, `bb:${syncId}:log:${String(date).slice(0, 10)}`, data.dayLog));
                await Promise.all(tasks);
            } else {
                return res.status(400).json({ configured: true, error: "Invalid sync type" });
            }

            return res.status(200).json({ ok: true, configured: true });
        }

        return res.status(405).json({ error: "Method not allowed" });
    } catch (err) {
        return res.status(500).json({ configured: true, error: err.message });
    }
}
