// ==========================================================================
// STATE MANAGEMENT, STORAGE & CORE MATH ENGINE
// ==========================================================================

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getDefaultAppData() {
    return {
        tenure: { start: '', end: '' },
        categories: [
            { id: 'cat-unassigned', name: 'Unassigned', color: '#562828' },
            { id: 'cat-sleep', name: 'Sleep', color: '#3b82f6' },
            { id: 'cat-work', name: 'Work', color: '#10b981' }
        ],
        tasks: [],
        templates: [
            {
                id: 'tpl-work',
                name: 'Workday PG',
                color: '#10b981',
                blocks: [
                    { id: 'b1', start: '00:00', end: '07:00', categoryId: 'cat-sleep', label: 'Sleep' },
                    { id: 'b2', start: '09:00', end: '17:00', categoryId: 'cat-work', label: 'Office Hours' }
                ]
            }
        ],
        dayMappings: {},
        tasksQueue: []
    };
}

let authSession = JSON.parse(localStorage.getItem('timeLedgerSession')) || null; // { username, token }

function getActiveStorageKey() {
    return authSession && authSession.username
        ? `timeLedgerData_${authSession.username}`
        : 'timeLedgerData';
}

function loadInitialAppData() {
    const activeData = JSON.parse(localStorage.getItem(getActiveStorageKey()));
    if (activeData) return activeData;

    // Only read legacy unprefixed localStorage when logged out (prevents cross-account leaks)
    if (!authSession || !authSession.username) {
        const legacy = JSON.parse(localStorage.getItem('timeLedgerData'));
        if (legacy) return legacy;
    }
    return getDefaultAppData();
}

let appData = loadInitialAppData();
let selectedDatesSet = new Set();

function hasMeaningfulLocalData(data) {
    if (!data || typeof data !== 'object') return false;
    if (data.updatedAt && data.updatedAt > 0) return true;
    if (data.tenure && (data.tenure.start || data.tenure.end)) return true;
    if (Array.isArray(data.tasks) && data.tasks.length > 0) return true;
    if (Array.isArray(data.tasksQueue) && data.tasksQueue.length > 0) return true;
    if (data.dayMappings && Object.keys(data.dayMappings).length > 0) return true;
    return false;
}

// --- Helper: Format Date into local "YYYY-MM-DDTHH:mm" for datetime-local inputs ---
function toLocalDatetimeString(dateInput = new Date()) {
    const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
    if (isNaN(d)) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

// --- Helper: Convert decimal hours to "X hrs", "Y mins", or "Xh:Ym" ---
function formatHours(decimalHours) {
    if (isNaN(decimalHours) || decimalHours === 0) return '0 hrs';
    const sign = decimalHours < 0 ? '-' : '';
    const totalMinutes = Math.round(Math.abs(decimalHours) * 60);
    if (totalMinutes === 0) return '0 hrs';
    const hrs = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    if (hrs === 0) return `${sign}${mins} mins`;
    if (mins === 0) return `${sign}${hrs} hrs`;
    return `${sign}${hrs}h:${mins}m`;
}

// --- Helper: Get Latest Actual Timed Log (Ignores 0-Duration Completed Action Tasks) ---
function getLatestTimedLog() {
    const timedLogs = (appData.tasks || []).filter(t => {
        const f = new Date(t.from).getTime();
        const to = new Date(t.to).getTime();
        return !isNaN(f) && !isNaN(to) && to > f;
    });
    if (timedLogs.length === 0) return null;
    timedLogs.sort((a, b) => new Date(b.to).getTime() - new Date(a.to).getTime());
    return timedLogs[0];
}

// --- Helper: Percentage & Fraction Allocated on a Logged Task (0..100 / 0..1) ---
function getTaskAllocatedPct(task) {
    if (!task) return 0;
    if (Array.isArray(task.splits)) {
        if (task.splits.length === 0) return 0;
        const sum = task.splits.reduce((acc, s) => acc + (parseFloat(s.percentage) || 0), 0);
        return Math.max(0, Math.min(100, sum));
    }
    return 100;
}

function getTaskAllocatedFraction(task) {
    return getTaskAllocatedPct(task) / 100;
}

function getBlockDurationMins(startTime, endTime) {
    if (!startTime || !endTime) return 0;
    const [sH, sM] = startTime.split(':').map(Number);
    const [eH, eM] = endTime.split(':').map(Number);
    if ([sH, sM, eH, eM].some(isNaN)) return 0;
    const startMins = sH * 60 + sM;
    let endMins = eH * 60 + eM;
    if (endMins === 0 && startMins > 0) endMins = 1440;
    return Math.max(0, endMins - startMins);
}

// --- Sweep-Line Progress Calculator for Today's Planned Schedule Blocks ---
function getScheduleBlockProgress(dateStr, startTime, endTime) {
    const [y, m, d] = dateStr.split('-').map(Number);
    const [startH, startM] = startTime.split(':').map(Number);
    const [endH, endM] = endTime.split(':').map(Number);

    const startMins = startH * 60 + startM;
    let endMins = endH * 60 + endM;
    if (endMins === 0 && startMins > 0) endMins = 1440;

    if (endMins <= startMins) {
        return {
            totalMs: 0,
            totalHrs: 0,
            coveredMs: 0,
            coveredHrs: 0,
            remainingMs: 0,
            remainingHrs: 0,
            isCompleted: false,
            partialLogs: [],
            uncoveredGap: null
        };
    }

    const blockStartMs = new Date(y, m - 1, d, 0, startMins, 0, 0).getTime();
    const blockEndMs = new Date(y, m - 1, d, 0, endMins, 0, 0).getTime();
    const totalMs = blockEndMs - blockStartMs;

    const overlapping = [];
    const pointsSet = new Set([blockStartMs, blockEndMs]);

    (appData.tasks || []).forEach(t => {
        const f = new Date(t.from).getTime();
        const to = new Date(t.to).getTime();
        if (isNaN(f) || isNaN(to) || to <= f) return;

        const os = Math.max(f, blockStartMs);
        const oe = Math.min(to, blockEndMs);
        if (oe > os) {
            const allocatedPct = getTaskAllocatedPct(t);
            overlapping.push({
                task: t,
                os,
                oe,
                overlapMs: oe - os,
                allocatedPct,
                frac: allocatedPct / 100
            });
            pointsSet.add(os);
            pointsSet.add(oe);
        }
    });

    const points = Array.from(pointsSet).sort((a, b) => a - b);
    let coveredMs = 0;
    let uncoveredGap = null;

    for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        if (b <= a) continue;
        const mid = (a + b) / 2;

        let segFrac = 0;
        for (let j = 0; j < overlapping.length; j++) {
            const ov = overlapping[j];
            if (ov.os <= mid && ov.oe >= mid) {
                segFrac += ov.frac;
            }
        }
        const clampedFrac = Math.min(1, segFrac);
        coveredMs += (b - a) * clampedFrac;

        if (clampedFrac < 0.999) {
            if (!uncoveredGap) {
                uncoveredGap = { startMs: a, endMs: b };
            } else if (uncoveredGap.endMs === a) {
                uncoveredGap.endMs = b;
            }
        }
    }

    const remainingMs = Math.max(0, totalMs - coveredMs);
    const isCompleted = remainingMs < 30000; // < 30 sec rounding tolerance

    const partialLogs = overlapping
        .filter(ov => ov.allocatedPct < 99.95)
        .sort((a, b) => b.overlapMs - a.overlapMs)
        .map(ov => ov.task);

    return {
        totalMs,
        totalHrs: totalMs / 3600000,
        coveredMs,
        coveredHrs: coveredMs / 3600000,
        remainingMs,
        remainingHrs: remainingMs / 3600000,
        isCompleted,
        partialLogs,
        uncoveredGap
    };
}

// --- Cloud Sync Queue (Debounced & Serialized to Prevent Race Overwrites) ---
let cloudPushTimer = null;
let isCloudPushInFlight = false;
let hasQueuedCloudPush = false;

function updateAccountHeaderUI() {
    const btn = document.getElementById('userAccountBtn');
    if (!btn) return;
    if (authSession && authSession.username) {
        btn.innerText = `👤 ${authSession.username} (Logout)`;
    } else {
        btn.innerText = '👤 Login';
    }
}

function setSyncBadgeState(status, label) {
    const badge = document.getElementById('cloudSyncBadge');
    if (!badge) return;
    badge.innerText = label;
    if (status === 'synced') {
        badge.style.color = '#34d399';
        badge.style.borderColor = 'rgba(52, 211, 153, 0.5)';
    } else if (status === 'syncing') {
        badge.style.color = '#67e8f9';
        badge.style.borderColor = 'rgba(34, 211, 238, 0.5)';
    } else {
        badge.style.color = '#94a3b8';
        badge.style.borderColor = 'rgba(148, 163, 184, 0.3)';
    }
}

async function flushCloudPush() {
    if (window.location.protocol === 'file:' || !authSession || !authSession.token) return;
    if (isCloudPushInFlight) {
        hasQueuedCloudPush = true;
        return;
    }

    isCloudPushInFlight = true;
    hasQueuedCloudPush = false;
    setSyncBadgeState('syncing', '🔄 Saving...');

    try {
        const res = await fetch('/api/sync', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${authSession.token}`
            },
            body: JSON.stringify({ data: appData })
        });
        if (res.ok) {
            setSyncBadgeState('synced', '☁️ Synced');
        } else if (res.status === 401) {
            authSession = null;
            localStorage.removeItem('timeLedgerSession');
            updateAccountHeaderUI();
            setSyncBadgeState('offline', '⚠️ Sign In Needed');
            const modal = document.getElementById('authModal');
            if (modal) modal.classList.remove('hidden');
        } else {
            setSyncBadgeState('offline', '⚠️ Sync Error');
        }
    } catch (err) {
        setSyncBadgeState('offline', '⚠️ Offline');
    } finally {
        isCloudPushInFlight = false;
        if (hasQueuedCloudPush) {
            hasQueuedCloudPush = false;
            flushCloudPush();
        }
    }
}

function pushToCloud(immediate = false) {
    if (window.location.protocol === 'file:' || !authSession || !authSession.token) return Promise.resolve();
    clearTimeout(cloudPushTimer);
    if (immediate) {
        return flushCloudPush();
    }
    setSyncBadgeState('syncing', '🔄 Saving...');
    return new Promise(resolve => {
        cloudPushTimer = setTimeout(async () => {
            await flushCloudPush();
            resolve();
        }, 300);
    });
}

async function pullFromCloud(forceOverwrite = false) {
    updateAccountHeaderUI();
    if (window.location.protocol === 'file:') return;

    if (!authSession || !authSession.token) {
        const modal = document.getElementById('authModal');
        if (modal) modal.classList.remove('hidden');
        return;
    }

    setSyncBadgeState('syncing', '🔄 Syncing...');
    try {
        const res = await fetch('/api/sync', {
            headers: { Authorization: `Bearer ${authSession.token}` }
        });
        if (res.status === 401) {
            authSession = null;
            localStorage.removeItem('timeLedgerSession');
            updateAccountHeaderUI();
            const modal = document.getElementById('authModal');
            if (modal) modal.classList.remove('hidden');
            return;
        }
        if (!res.ok) {
            setSyncBadgeState('offline', '⚠️ Local Only');
            return;
        }

        const { data: cloudData } = await res.json();

        if (!cloudData) {
            await pushToCloud(true);
            return;
        }

        const localTime = appData.updatedAt || 0;
        const cloudTime = cloudData.updatedAt || 0;
        const isLocalFreshInstall = !hasMeaningfulLocalData(appData);

        if (forceOverwrite || isLocalFreshInstall || cloudTime >= localTime) {
            appData = cloudData;
            localStorage.setItem(getActiveStorageKey(), JSON.stringify(appData));
            if (typeof renderApp === 'function') renderApp();
            setSyncBadgeState('synced', '☁️ Synced');
        } else {
            await pushToCloud(true);
        }
    } catch (err) {
        setSyncBadgeState('offline', '⚠️ Offline');
    }
}

function saveData() {
    appData.updatedAt = Date.now();
    localStorage.setItem(getActiveStorageKey(), JSON.stringify(appData));
    renderApp();
    pushToCloud(false);
}

// --- Helper: Guarantee every category has at least the default 'General' subcategory ---
function getCategorySubcategories(cat) {
    if (!cat) return [{ id: 'sub_general', name: 'General' }];
    if (!Array.isArray(cat.subcategories) || cat.subcategories.length === 0) {
        cat.subcategories = [{ id: 'sub_general', name: 'General' }];
    } else if (!cat.subcategories.some(s => s.id === 'sub_general')) {
        cat.subcategories.unshift({ id: 'sub_general', name: 'General' });
    }
    return cat.subcategories;
}

// --- Core Calculations & Template-Driven Budgets (Categories + Subcategories) ---
function calculateCategoryBudgets() {
    let budgets = {};
    let subcategoryBudgets = {};

    appData.categories.forEach(cat => {
        budgets[cat.id] = 0;
        subcategoryBudgets[cat.id] = {};
        getCategorySubcategories(cat).forEach(sub => {
            subcategoryBudgets[cat.id][sub.id] = 0;
        });
    });

    const startStr = appData.tenure.start;
    const endStr = appData.tenure.end;
    if (!startStr || !endStr) return { budgets, subcategoryBudgets };

    const tenureStart = new Date(startStr);
    const tenureEnd = new Date(endStr);
    if (isNaN(tenureStart) || isNaN(tenureEnd) || tenureEnd <= tenureStart) {
        return { budgets, subcategoryBudgets };
    }

    const addBudgetShare = (catId, subId, hrs) => {
        if (budgets[catId] === undefined) budgets[catId] = 0;
        budgets[catId] += hrs;

        if (!subcategoryBudgets[catId]) subcategoryBudgets[catId] = {};
        const targetSubId = subId || 'sub_general';
        if (subcategoryBudgets[catId][targetSubId] === undefined) {
            subcategoryBudgets[catId][targetSubId] = 0;
        }
        subcategoryBudgets[catId][targetSubId] += hrs;
    };

    for (let dateStr in appData.dayMappings) {
        const [y, m, d] = dateStr.split('-').map(Number);
        if (!y || !m || !d) continue;

        const tplId = appData.dayMappings[dateStr];
        const tpl = appData.templates.find(t => t.id === tplId);
        if (tpl && tpl.blocks) {
            tpl.blocks.forEach(b => {
                const [startH, startM] = b.start.split(':').map(Number);
                const [endH, endM] = b.end.split(':').map(Number);
                let startMins = startH * 60 + startM;
                let endMins = endH * 60 + endM;

                if (endMins === 0 && startMins > 0) {
                    endMins = 1440;
                }
                if (endMins <= startMins) return;

                const blockStart = new Date(y, m - 1, d, 0, startMins, 0, 0);
                const blockEnd = new Date(y, m - 1, d, 0, endMins, 0, 0);

                const overlapStart = Math.max(blockStart.getTime(), tenureStart.getTime());
                const overlapEnd = Math.min(blockEnd.getTime(), tenureEnd.getTime());

                if (overlapEnd > overlapStart) {
                    const durationHrs = (overlapEnd - overlapStart) / (1000 * 60 * 60);
                    if (Array.isArray(b.splits) && b.splits.length > 0) {
                        b.splits.forEach(s => {
                            if (s.isRemainder) return; // Legacy remainders belong in natural reserve
                            const shareHrs = durationHrs * ((parseFloat(s.percentage) || 0) / 100);
                            if (shareHrs > 0) {
                                addBudgetShare(s.categoryId, s.subcategoryId || 'sub_general', shareHrs);
                            }
                        });
                    } else {
                        addBudgetShare(b.categoryId, b.subcategoryId || 'sub_general', durationHrs);
                    }
                }
            });
        }
    }
    return { budgets, subcategoryBudgets };
}

function calculateMetrics() {
    const start = appData.tenure.start ? new Date(appData.tenure.start) : null;
    const end = appData.tenure.end ? new Date(appData.tenure.end) : null;

    if (!start || !end || isNaN(start) || isNaN(end) || end <= start) {
        return {
            totalHours: 0,
            burnedHours: 0,
            availableBalance: 0,
            bufferHours: 0,
            daysCount: 0,
            categoryBudgets: {},
            subcategoryBudgets: {}
        };
    }

    const diffMs = end - start;
    const totalHours = diffMs / (1000 * 60 * 60);
    const daysCount = totalHours / 24;

    const { budgets: categoryBudgets, subcategoryBudgets } = calculateCategoryBudgets();

    let totalBudgeted = 0;
    appData.categories.forEach(cat => {
        if (cat.id !== 'cat-unassigned') {
            totalBudgeted += categoryBudgets[cat.id] || 0;
        }
    });

    const bufferHours = totalHours - totalBudgeted;
    if (appData.categories.some(c => c.id === 'cat-unassigned')) {
        if (!subcategoryBudgets['cat-unassigned']) subcategoryBudgets['cat-unassigned'] = {};
        const customUnassignedSubHrs = Object.entries(subcategoryBudgets['cat-unassigned'])
            .reduce((sum, [sId, val]) => (sId !== 'sub_general' ? sum + val : sum), 0);
        categoryBudgets['cat-unassigned'] = bufferHours;
        subcategoryBudgets['cat-unassigned']['sub_general'] = bufferHours - customUnassignedSubHrs;
    }

    // Count ONLY allocated split hours inside the tenure window
    let burnedHours = 0;
    appData.tasks.forEach(t => {
        const f = new Date(t.from);
        const to = new Date(t.to);
        if (!isNaN(f) && !isNaN(to) && to > f) {
            const overlapStart = Math.max(f.getTime(), start.getTime());
            const overlapEnd = Math.min(to.getTime(), end.getTime());
            if (overlapEnd > overlapStart) {
                const overlapHrs = (overlapEnd - overlapStart) / (1000 * 60 * 60);
                burnedHours += overlapHrs * getTaskAllocatedFraction(t);
            }
        }
    });

    const availableBalance = totalHours - burnedHours;

    return {
        totalHours,
        burnedHours,
        availableBalance,
        bufferHours,
        daysCount,
        categoryBudgets,
        subcategoryBudgets
    };
}

// --- Task Queue Deadline Helpers ---
function calculateDeadlineDate(horizonKey) {
    const now = new Date();
    if (horizonKey === 'day') now.setHours(now.getHours() + 24);
    else if (horizonKey === 'week') now.setDate(now.getDate() + 7);
    else if (horizonKey === 'month') now.setDate(now.getDate() + 30);
    else if (horizonKey === 'year') now.setDate(now.getDate() + 365);
    return now.toISOString();
}

function getEffectiveHorizon(deadlineStr) {
    const diffMs = new Date(deadlineStr) - new Date();
    const diffHours = diffMs / (1000 * 60 * 60);
    const diffDays = diffHours / 24;

    if (diffHours <= 24) return 'day';
    if (diffDays <= 7) return 'week';
    if (diffDays <= 30) return 'month';
    return 'year';
}
