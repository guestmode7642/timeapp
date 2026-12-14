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
        tasksQueue: [],
        checklistPacks: [],
        adHocChecklists: {}
    };
}

function ensureChecklistCollections(data) {
    if (!data || typeof data !== 'object') return;
    if (!Array.isArray(data.checklistPacks)) data.checklistPacks = [];
    if (!data.adHocChecklists || typeof data.adHocChecklists !== 'object' || Array.isArray(data.adHocChecklists)) {
        data.adHocChecklists = {};
    }
}

let authSession = JSON.parse(localStorage.getItem('timeLedgerSession')) || null; // { username, token }

function getActiveStorageKey() {
    return authSession && authSession.username
        ? `timeLedgerData_${authSession.username}`
        : 'timeLedgerData';
}

function loadInitialAppData() {
    const activeData = JSON.parse(localStorage.getItem(getActiveStorageKey()));
    if (activeData) {
        ensureChecklistCollections(activeData);
        return activeData;
    }

    // Only read legacy unprefixed localStorage when logged out (prevents cross-account leaks)
    if (!authSession || !authSession.username) {
        const legacy = JSON.parse(localStorage.getItem('timeLedgerData'));
        if (legacy) {
            ensureChecklistCollections(legacy);
            return legacy;
        }
    }
    return getDefaultAppData();
}

let appData = loadInitialAppData();
let selectedDatesSet = new Set();

// UI State for Hybrid Past-Day Editing, 3-Mode Calendar & Tasks Subtabs
let activeViewDateStr = ''; // Empty string = real Today; 'YYYY-MM-DD' = selected date
let calendarViewMode = 'discipline'; // 'discipline' | 'map' | 'checklists'
let activeTasksSubtab = 'action'; // 'action' | 'packs'

function hasMeaningfulLocalData(data) {
    if (!data || typeof data !== 'object') return false;
    if (data.updatedAt && data.updatedAt > 0) return true;
    if (data.tenure && (data.tenure.start || data.tenure.end)) return true;
    if (Array.isArray(data.tasks) && data.tasks.length > 0) return true;
    if (Array.isArray(data.tasksQueue) && data.tasksQueue.length > 0) return true;
    if (data.dayMappings && Object.keys(data.dayMappings).length > 0) return true;
    if (Array.isArray(data.checklistPacks) && data.checklistPacks.length > 0) return true;
    if (data.adHocChecklists && Object.keys(data.adHocChecklists).length > 0) return true;
    return false;
}

// --- Helper: Local YYYY-MM-DD Date Keys & Navigation ---
function getLocalDateKey(dateInput = new Date()) {
    const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
    if (isNaN(d)) return '';
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getEffectiveViewDateStr() {
    return activeViewDateStr || getLocalDateKey();
}

function shiftDateKey(dateStr, deltaDays) {
    const [y, m, d] = (dateStr || getLocalDateKey()).split('-').map(Number);
    const shifted = new Date(y, m - 1, d + deltaDays);
    return getLocalDateKey(shifted);
}

function formatDateKeyReadable(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (isNaN(dt)) return dateStr;
    return dt.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        year: 'numeric'
    });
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

// ==========================================================================
// INDEPENDENT CHECKLIST PACKS & AD-HOC QUICK CHECKS ENGINE
// ==========================================================================

const WEEKDAY_SHORT_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isPackPinnedOnDate(pack, dateStr) {
    if (!pack || !pack.schedule || !Array.isArray(pack.schedule.specificDates)) return false;
    return pack.schedule.specificDates.includes(dateStr);
}

function isPackSkippedOnDate(pack, dateStr) {
    if (!pack || !pack.schedule || !Array.isArray(pack.schedule.excludedDates)) return false;
    return pack.schedule.excludedDates.includes(dateStr);
}

function isPackActiveOnDate(pack, dateStr) {
    if (!pack || !dateStr) return false;
    const sch = pack.schedule || { type: 'manual' };

    // Explicit per-date skip override always wins
    if (Array.isArray(sch.excludedDates) && sch.excludedDates.includes(dateStr)) {
        return false;
    }

    // Explicit pinned specific date always activates (works standalone or as bonus date)
    if (Array.isArray(sch.specificDates) && sch.specificDates.includes(dateStr)) {
        return true;
    }

    const type = sch.type || 'manual';
    if (type === 'manual') return false;

    const startDate = sch.startDate || '';
    const endDate = sch.endDate || '';
    if (startDate && dateStr < startDate) return false;
    if (endDate && dateStr > endDate) return false;

    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return false;
    const targetUtc = Date.UTC(y, m - 1, d);
    const targetDow = new Date(targetUtc).getUTCDay();

    const anchorStr = startDate || getLocalDateKey();
    const [ay, am, ad] = anchorStr.split('-').map(Number);
    const anchorUtc = Date.UTC(ay, am - 1, ad);
    const dayDiff = Math.round((targetUtc - anchorUtc) / 86400000);

    if (type === 'daily') {
        return dayDiff >= 0;
    }

    if (type === 'weekly') {
        const weekdays = Array.isArray(sch.weekdays) ? sch.weekdays.map(Number) : [];
        if (!weekdays.includes(targetDow)) return false;

        const intervalWeeks = Math.max(1, parseInt(sch.intervalWeeks, 10) || 1);
        if (intervalWeeks === 1) return true;

        // Monday-based ISO calendar week anchor so multi-day packs (e.g. Mon+Wed every 2w) stay in sync
        const anchorDow = new Date(anchorUtc).getUTCDay();
        const anchorMonOffset = (anchorDow + 6) % 7;
        const targetMonOffset = (targetDow + 6) % 7;
        const anchorWeekStart = anchorUtc - anchorMonOffset * 86400000;
        const targetWeekStart = targetUtc - targetMonOffset * 86400000;
        const weekDiff = Math.round((targetWeekStart - anchorWeekStart) / (7 * 86400000));

        return weekDiff >= 0 && (weekDiff % intervalWeeks === 0);
    }

    if (type === 'every_n_days') {
        const intervalDays = Math.max(1, parseInt(sch.intervalDays, 10) || 1);
        return dayDiff >= 0 && (dayDiff % intervalDays === 0);
    }

    if (type === 'monthly') {
        const monthDays = Array.isArray(sch.monthDays) ? sch.monthDays.map(Number) : [];
        return monthDays.includes(d);
    }

    return false;
}

function formatPackScheduleSummary(pack) {
    if (!pack || !pack.schedule) return 'Manual';
    const sch = pack.schedule;
    const type = sch.type || 'manual';
    const pinnedCount = Array.isArray(sch.specificDates) ? sch.specificDates.length : 0;

    let base = 'Pinned Dates';
    if (type === 'daily') {
        base = 'Every Day';
    } else if (type === 'weekly') {
        const days = Array.isArray(sch.weekdays) ? sch.weekdays.map(Number) : [];
        const ordered = [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d));
        const dayNames = ordered.length === 7
            ? 'Mon–Sun'
            : (ordered.length > 0 ? ordered.map(d => WEEKDAY_SHORT_NAMES[d]).join(', ') : 'No days');
        const iv = Math.max(1, parseInt(sch.intervalWeeks, 10) || 1);
        if (iv === 1) base = `Every ${dayNames}`;
        else if (iv === 2) base = `Alt ${dayNames} (2w)`;
        else base = `Every ${iv}w: ${dayNames}`;
    } else if (type === 'every_n_days') {
        const iv = Math.max(1, parseInt(sch.intervalDays, 10) || 1);
        base = iv === 1 ? 'Every Day' : `Every ${iv} Days`;
    } else if (type === 'monthly') {
        const md = Array.isArray(sch.monthDays) ? sch.monthDays.map(Number).filter(n => n >= 1 && n <= 31) : [];
        base = md.length > 0 ? `Monthly: ${md.join(', ')}` : 'Monthly';
    } else if (type === 'manual') {
        return pinnedCount > 0 ? `Pinned (${pinnedCount}d)` : 'Manual (Unpinned)';
    }

    return pinnedCount > 0 ? `${base} +${pinnedCount}d` : base;
}

function getActivePacksForDate(dateStr) {
    ensureChecklistCollections(appData);
    return appData.checklistPacks.filter(p => isPackActiveOnDate(p, dateStr));
}

function getSkippedPacksForDate(dateStr) {
    ensureChecklistCollections(appData);
    return appData.checklistPacks.filter(p => isPackSkippedOnDate(p, dateStr));
}

function getAdHocChecklistsForDate(dateStr) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr];
    return Array.isArray(list) ? list : [];
}

function getDayChecklistDotColors(dateStr) {
    ensureChecklistCollections(appData);
    const colors = [];
    const activePacks = getActivePacksForDate(dateStr);
    activePacks.forEach(p => {
        if (p.color && !colors.includes(p.color)) colors.push(p.color);
    });
    const adHoc = getAdHocChecklistsForDate(dateStr);
    if (adHoc.length > 0 && !colors.includes('#22d3ee')) {
        colors.push('#22d3ee');
    }
    return colors.slice(0, 4);
}

// Unified 3-layer checklist collector (Quick Checks + Active Packs + Template Blocks)
function getAllChecklistsForDate(dateStr) {
    ensureChecklistCollections(appData);
    const all = [];

    // Layer 1: On-the-go Individual Quick Checks pinned to dateStr
    getAdHocChecklistsForDate(dateStr).forEach(item => {
        all.push({
            source: 'adhoc',
            id: item.id,
            title: item.title,
            description: item.description || '',
            countInDiscipline: item.countInDiscipline !== false,
            isDone: Boolean(item.done),
            item
        });
    });

    // Layer 2: Template-Independent Checklist Packs active on dateStr
    getActivePacksForDate(dateStr).forEach(pack => {
        (pack.items || []).forEach(item => {
            all.push({
                source: 'pack',
                packId: pack.id,
                pack,
                id: item.id,
                title: item.title,
                description: item.description || '',
                countInDiscipline: item.countInDiscipline !== false,
                isDone: Array.isArray(item.completedDates) && item.completedDates.includes(dateStr),
                item
            });
        });
    });

    // Layer 3: Mapped Template Block Checklists
    const tplId = appData.dayMappings ? appData.dayMappings[dateStr] : null;
    const tpl = tplId ? (appData.templates || []).find(t => t.id === tplId) : null;
    if (tpl && Array.isArray(tpl.blocks)) {
        tpl.blocks.forEach(block => {
            (block.checklist || []).forEach(item => {
                all.push({
                    source: 'template',
                    tplId: tpl.id,
                    blockId: block.id,
                    block,
                    id: item.id,
                    title: item.title,
                    description: item.description || '',
                    countInDiscipline: item.countInDiscipline !== false,
                    isDone: Array.isArray(item.completedDates) && item.completedDates.includes(dateStr),
                    item
                });
            });
        });
    }

    return all;
}

// --- Sweep-Line Progress Calculator for Planned Schedule Blocks ---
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

// ==========================================================================
// DISCIPLINE SCORING ENGINE (FLEXIBLE ALIGNMENT + 3-LAYER CHECKLISTS)
// ==========================================================================

// Smooth continuous Red (0%) -> Amber (50%) -> Emerald Green (100%)
function getDisciplineColor(pct) {
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const hue = p <= 50
        ? (p / 50) * 40
        : 40 + ((p - 50) / 50) * 105;
    const h = Math.round(hue);
    return {
        hue: h,
        solid: `hsl(${h}, 84%, 52%)`,
        text: `hsl(${h}, 94%, 76%)`,
        border: `hsla(${h}, 84%, 56%, 0.68)`,
        fillTop: `hsla(${h}, 84%, 50%, 0.44)`,
        fillBottom: `hsla(${h}, 86%, 38%, 0.68)`,
        waterline: `hsla(${h}, 94%, 68%, 0.85)`,
        glow: `hsla(${h}, 85%, 52%, 0.30)`,
        badgeBg: `hsla(${h}, 76%, 22%, 0.62)`
    };
}

function isCategoryCountedInDiscipline(catId) {
    const cat = (appData.categories || []).find(c => c.id === catId);
    if (!cat) return false;
    return cat.countInDiscipline !== false;
}

function isSubcategoryCountedInDiscipline(catId, subId) {
    if (!isCategoryCountedInDiscipline(catId)) return false;
    const cat = (appData.categories || []).find(c => c.id === catId);
    if (!cat) return false;
    const targetSubId = subId || 'sub_general';
    const sub = getCategorySubcategories(cat).find(s => s.id === targetSubId);
    if (!sub) return true;
    return sub.countInDiscipline !== false;
}

function isChecklistItemCountedInDiscipline(item) {
    if (!item) return false;
    return item.countInDiscipline !== false;
}

// Returns all time logs (and completed action tasks) touching dateStr
function getTasksForDate(dateStr) {
    if (!dateStr) return [];
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return [];

    const dayStartMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const dayEndMs = new Date(y, m - 1, d + 1, 0, 0, 0, 0).getTime();

    return (appData.tasks || [])
        .filter(t => {
            const f = new Date(t.from).getTime();
            const to = new Date(t.to).getTime();
            if (isNaN(f) || isNaN(to)) return false;
            if (to === f) {
                return f >= dayStartMs && f < dayEndMs;
            }
            return to > dayStartMs && f < dayEndMs;
        })
        .sort((a, b) => new Date(a.from).getTime() - new Date(b.from).getTime());
}

// Computes flexible daily discipline (65% Plan Adherence + 35% Checklists, auto-weighted).
// Evaluates days even with NO template mapped if Checklist Packs or Quick Checks exist;
// exempts days that have neither scored planned hours nor scored checklists.
function calculateDayDiscipline(dateStr) {
    const todayStr = getLocalDateKey();
    const isToday = dateStr === todayStr;
    const isFuture = dateStr > todayStr;
    const isPast = dateStr < todayStr;

    const tplId = appData.dayMappings ? appData.dayMappings[dateStr] : null;
    const tpl = tplId ? (appData.templates || []).find(t => t.id === tplId) : null;

    const [y, m, d] = dateStr.split('-').map(Number);
    const dayStartMs = new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
    const dayEndMs = new Date(y, m - 1, d + 1, 0, 0, 0, 0).getTime();

    // Clip to active tenure boundaries if this day intersects the tenure
    let winStartMs = dayStartMs;
    let winEndMs = dayEndMs;
    if (appData.tenure && appData.tenure.start && appData.tenure.end) {
        const tStart = new Date(appData.tenure.start).getTime();
        const tEnd = new Date(appData.tenure.end).getTime();
        if (!isNaN(tStart) && !isNaN(tEnd) && tEnd > tStart) {
            const clippedStart = Math.max(dayStartMs, tStart);
            const clippedEnd = Math.min(dayEndMs, tEnd);
            if (clippedEnd > clippedStart) {
                winStartMs = clippedStart;
                winEndMs = clippedEnd;
            }
        }
    }

    const plannedMap = {};
    const loggedMap = {};

    const addMapVal = (map, catId, subId, hrs) => {
        const key = `${catId}::${subId || 'sub_general'}`;
        map[key] = (map[key] || 0) + hrs;
    };

    // 1. Collect planned hours from mapped template (if mapped)
    if (tpl && Array.isArray(tpl.blocks)) {
        tpl.blocks.forEach(b => {
            const [startH, startM] = (b.start || '').split(':').map(Number);
            const [endH, endM] = (b.end || '').split(':').map(Number);
            if (![startH, startM, endH, endM].some(isNaN)) {
                const startMins = startH * 60 + startM;
                let endMins = endH * 60 + endM;
                if (endMins === 0 && startMins > 0) endMins = 1440;

                if (endMins > startMins) {
                    const blockStartMs = new Date(y, m - 1, d, 0, startMins, 0, 0).getTime();
                    const blockEndMs = new Date(y, m - 1, d, 0, endMins, 0, 0).getTime();
                    const ovStart = Math.max(blockStartMs, winStartMs);
                    const ovEnd = Math.min(blockEndMs, winEndMs);

                    if (ovEnd > ovStart) {
                        const durHrs = (ovEnd - ovStart) / 3600000;
                        if (Array.isArray(b.splits) && b.splits.length > 0) {
                            b.splits.forEach(s => {
                                if (s.isRemainder) return;
                                const pct = parseFloat(s.percentage) || 0;
                                const shareHrs = durHrs * (pct / 100);
                                const subId = s.subcategoryId || 'sub_general';
                                if (shareHrs > 0 && isSubcategoryCountedInDiscipline(s.categoryId, subId)) {
                                    addMapVal(plannedMap, s.categoryId, subId, shareHrs);
                                }
                            });
                        } else {
                            const subId = b.subcategoryId || 'sub_general';
                            if (isSubcategoryCountedInDiscipline(b.categoryId, subId)) {
                                addMapVal(plannedMap, b.categoryId, subId, durHrs);
                            }
                        }
                    }
                }
            }
        });
    }

    // 2. Collect ALL 3 checklist layers (Quick Checks + Active Packs + Template Blocks)
    const allChecks = getAllChecklistsForDate(dateStr);
    let totalChecklist = 0;
    let doneChecklist = 0;
    const allChecklistCount = allChecks.length;

    allChecks.forEach(entry => {
        if (entry.countInDiscipline) {
            totalChecklist++;
            if (entry.isDone) doneChecklist++;
        }
    });

    // 3. Collect logged & allocated hours for this date (only needed if planned hours exist)
    if (Object.keys(plannedMap).length > 0) {
        (appData.tasks || []).forEach(t => {
            const f = new Date(t.from).getTime();
            const to = new Date(t.to).getTime();
            if (isNaN(f) || isNaN(to) || to <= f) return;

            const ovStart = Math.max(f, winStartMs);
            const ovEnd = Math.min(to, winEndMs);
            if (ovEnd <= ovStart) return;

            const ovHrs = (ovEnd - ovStart) / 3600000;
            if (Array.isArray(t.splits)) {
                t.splits.forEach(s => {
                    const pct = parseFloat(s.percentage) || 0;
                    const shareHrs = ovHrs * (pct / 100);
                    const subId = s.subcategoryId || 'sub_general';
                    if (shareHrs > 0 && isSubcategoryCountedInDiscipline(s.categoryId, subId)) {
                        addMapVal(loggedMap, s.categoryId, subId, shareHrs);
                    }
                });
            } else {
                const subId = t.subcategoryId || 'sub_general';
                if (isSubcategoryCountedInDiscipline(t.categoryId, subId)) {
                    addMapVal(loggedMap, t.categoryId, subId, ovHrs);
                }
            }
        });
    }

    // 4. Flexible Alignment Calculation (capped per Category+Subcategory bucket)
    let plannedHrs = 0;
    let matchedHrs = 0;
    const buckets = [];

    Object.entries(plannedMap).forEach(([key, pHrs]) => {
        const [catId, subId] = key.split('::');
        const lHrs = loggedMap[key] || 0;
        const mHrs = Math.min(pHrs, lHrs);
        plannedHrs += pHrs;
        matchedHrs += mHrs;
        buckets.push({
            catId,
            subId,
            plannedHrs: pHrs,
            loggedHrs: lHrs,
            matchedHrs: mHrs
        });
    });

    const loggedCountedHrs = Object.values(loggedMap).reduce((sum, v) => sum + v, 0);
    const hasPlan = plannedHrs > 0.001;
    const hasChecklists = totalChecklist > 0;

    const planPct = hasPlan ? Math.min(100, (matchedHrs / plannedHrs) * 100) : null;
    const checklistPct = hasChecklists ? (doneChecklist / totalChecklist) * 100 : null;

    let rawScore = null;
    if (hasPlan && hasChecklists) {
        rawScore = (planPct * 0.65) + (checklistPct * 0.35);
    } else if (hasPlan) {
        rawScore = planPct;
    } else if (hasChecklists) {
        rawScore = checklistPct;
    }

    const score = rawScore === null ? null : Math.round(rawScore);

    return {
        dateStr,
        hasTemplate: Boolean(tpl),
        template: tpl,
        isToday,
        isFuture,
        isPast,
        hasScore: score !== null,
        score,
        planPct: planPct === null ? null : Math.round(planPct),
        checklistPct: checklistPct === null ? null : Math.round(checklistPct),
        plannedHrs,
        matchedHrs,
        loggedCountedHrs,
        totalChecklist,
        doneChecklist,
        allChecklistCount,
        buckets
    };
}

// Aggregates monthly discipline across completed past scored days (falls back to Today if Day 1)
function calculateMonthDiscipline(year, monthIndex) {
    const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
    const tenureStart = appData.tenure && appData.tenure.start ? new Date(appData.tenure.start) : null;
    const tenureEnd = appData.tenure && appData.tenure.end ? new Date(appData.tenure.end) : null;
    const hasValidTenure = tenureStart && tenureEnd && !isNaN(tenureStart) && !isNaN(tenureEnd) && tenureEnd > tenureStart;

    const pastScored = [];
    let todayScored = null;

    for (let day = 1; day <= daysInMonth; day++) {
        if (hasValidTenure) {
            const dStart = new Date(year, monthIndex, day, 0, 0, 0, 0).getTime();
            const dEnd = new Date(year, monthIndex, day + 1, 0, 0, 0, 0).getTime();
            if (dEnd <= tenureStart.getTime() || dStart >= tenureEnd.getTime()) continue;
        }

        const dateStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const result = calculateDayDiscipline(dateStr);
        if (!result.hasScore) continue;

        if (result.isPast) {
            pastScored.push(result);
        } else if (result.isToday) {
            todayScored = result;
        }
    }

    const usingLiveTodayOnly = pastScored.length === 0 && !!todayScored;
    const activeSet = usingLiveTodayOnly ? [todayScored] : pastScored;

    if (activeSet.length === 0) {
        return {
            hasData: false,
            avgScore: null,
            avgPlanPct: null,
            avgChecklistPct: null,
            consistentDays: 0,
            evaluatedDaysCount: 0,
            usingLiveTodayOnly: false
        };
    }

    const avgScore = Math.round(activeSet.reduce((s, r) => s + r.score, 0) / activeSet.length);
    const planDays = activeSet.filter(r => r.planPct !== null);
    const checkDays = activeSet.filter(r => r.checklistPct !== null);

    const avgPlanPct = planDays.length > 0
        ? Math.round(planDays.reduce((s, r) => s + r.planPct, 0) / planDays.length)
        : null;
    const avgChecklistPct = checkDays.length > 0
        ? Math.round(checkDays.reduce((s, r) => s + r.checklistPct, 0) / checkDays.length)
        : null;
    const consistentDays = activeSet.filter(r => r.score >= 70).length;

    return {
        hasData: true,
        avgScore,
        avgPlanPct,
        avgChecklistPct,
        consistentDays,
        evaluatedDaysCount: activeSet.length,
        usingLiveTodayOnly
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
            ensureChecklistCollections(cloudData);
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
    ensureChecklistCollections(appData);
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
