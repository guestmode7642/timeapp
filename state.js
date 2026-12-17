// ==========================================================================
// STATE MANAGEMENT, STORAGE & CORE MATH ENGINE (V16 — FINAL PRODUCTION)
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

function safeJsonParse(raw, fallback = null) {
    if (!raw || typeof raw !== 'string') return fallback;
    try {
        return JSON.parse(raw);
    } catch (e) {
        console.warn('Recovered from invalid stored JSON:', e);
        return fallback;
    }
}

let authSession = safeJsonParse(localStorage.getItem('timeLedgerSession'), null); // { username, token }

function getActiveStorageKey() {
    return authSession && authSession.username
        ? `timeLedgerData_${authSession.username}`
        : 'timeLedgerData';
}

function loadInitialAppData() {
    const activeData = safeJsonParse(localStorage.getItem(getActiveStorageKey()), null);
    if (activeData && typeof activeData === 'object') {
        ensureChecklistCollections(activeData);
        return activeData;
    }

    // Only read legacy unprefixed localStorage when logged out (prevents cross-account leaks)
    if (!authSession || !authSession.username) {
        const legacy = safeJsonParse(localStorage.getItem('timeLedgerData'), null);
        if (legacy && typeof legacy === 'object') {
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
let calendarViewMode = localStorage.getItem('timeLedgerCalMode') || 'discipline'; // 'discipline' | 'map' | 'checklists'
let activeTasksSubtab = localStorage.getItem('timeLedgerTasksSubtab') || 'action'; // 'action' | 'packs'
let historyFilterType = 'all'; // 'all' | 'partial' | 'tasks'
let actionTasksViewMode = 'pending'; // 'pending' | 'completed'

// Persistent Live Stopwatch State
let stopwatchState = safeJsonParse(localStorage.getItem('timeLedgerStopwatch'), null) || {
    running: false,
    startedAtMs: null,
    elapsedMs: 0,
    initialStartMs: null
};

function saveStopwatchState() {
    try {
        localStorage.setItem('timeLedgerStopwatch', JSON.stringify(stopwatchState));
    } catch (e) {}
}

function getStopwatchElapsedMs() {
    const base = Number(stopwatchState.elapsedMs) || 0;
    if (stopwatchState.running && stopwatchState.startedAtMs) {
        return Math.max(0, base + (Date.now() - stopwatchState.startedAtMs));
    }
    return Math.max(0, base);
}

function formatStopwatchHMS(ms) {
    const totalSec = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

// Keeps checklist items ticked in this session visible so they never vanish under your finger
const sessionTouchedChecklistKeys = new Set();
// Calendar Checklist Directory & Spotlight State (V12)
let calendarSpotlight = null; // { type: 'pack' | 'adhoc', id: string }
let calendarDirFilter = 'all'; // 'all' | 'packs' | 'individual'
// ==========================================================================
// V13: CUSTOMIZABLE PANEL LAYOUT REGISTRY (REORDER & MOVE ACROSS TABS)
// ==========================================================================

let isLayoutMode = false;

const PANEL_REGISTRY = {
    'panel-today-schedule':      { label: "📅 Today's Planned Schedule",      defaultTab: 'dashboard' },
    'panel-today-checklists':    { label: "✅ Today's Checklists",            defaultTab: 'dashboard' },
    'panel-log-form':            { label: '⏱️ Log Time Block',                defaultTab: 'dashboard' },
    'panel-logged-history':      { label: '📜 Logged History',                defaultTab: 'dashboard' },
    'panel-tenure':              { label: '⏳ Define Tenure Period',           defaultTab: 'calendar' },
    'panel-calendar':            { label: '🗓️ Discipline Calendar & Mapper',  defaultTab: 'calendar' },
    'panel-kpi-metrics':         { label: '🏛️ Tenure KPI Cards (4 Metrics)',  defaultTab: 'calendar' },
    'panel-category-breakdown':  { label: '📊 Category Breakdown',            defaultTab: 'calendar' },
    'panel-action-tasks':        { label: '📌 Action Tasks & Deadlines',      defaultTab: 'tasks' },
    'panel-checklist-packs':     { label: '📋 Checklist Packs',               defaultTab: 'tasks' },
    'panel-schedule-templates':  { label: '🗓️ Schedule Templates & Blocks',   defaultTab: 'templates' },
    'panel-category-manager':    { label: '🎨 Manage Categories',             defaultTab: 'templates' },
    'panel-configured-categories': { label: '🗂️ Configured Categories',       defaultTab: 'templates' },
    'panel-data-backup':           { label: '💾 Data Backup & Export',         defaultTab: 'templates' }
};

const DEFAULT_PANEL_LAYOUT = {
    dashboard: ['panel-today-schedule', 'panel-today-checklists', 'panel-log-form', 'panel-logged-history'],
    calendar: ['panel-tenure', 'panel-calendar', 'panel-kpi-metrics', 'panel-category-breakdown'],
    tasks: ['panel-action-tasks', 'panel-checklist-packs'],
    templates: ['panel-schedule-templates', 'panel-category-manager', 'panel-configured-categories', 'panel-data-backup']
};

function getNormalizedPanelLayout() {
    const validTabs = ['dashboard', 'calendar', 'tasks', 'templates'];
    const raw = (appData && appData.panelLayout && typeof appData.panelLayout === 'object')
        ? appData.panelLayout
        : null;

    const normalized = { dashboard: [], calendar: [], tasks: [], templates: [] };
    const seen = new Set();

    if (raw) {
        validTabs.forEach(tabId => {
            const list = Array.isArray(raw[tabId]) ? raw[tabId] : [];
            list.forEach(pid => {
                if (PANEL_REGISTRY[pid] && !seen.has(pid)) {
                    normalized[tabId].push(pid);
                    seen.add(pid);
                }
            });
        });
    }

    // Ensure every registered panel is placed (fills in defaults for fresh installs or newly added panels)
    validTabs.forEach(tabId => {
        DEFAULT_PANEL_LAYOUT[tabId].forEach(pid => {
            if (!seen.has(pid)) {
                normalized[tabId].push(pid);
                seen.add(pid);
            }
        });
    });

    return normalized;
}

function getPanelCurrentTab(panelId) {
    const layout = getNormalizedPanelLayout();
    for (const tabId of Object.keys(layout)) {
        if (layout[tabId].includes(panelId)) return tabId;
    }
    return PANEL_REGISTRY[panelId] ? PANEL_REGISTRY[panelId].defaultTab : 'dashboard';
}

function isPanelCurrentlyVisible(panelId) {
    const el = document.querySelector(`[data-panel-id="${panelId}"]`);
    if (!el || el.classList.contains('hidden')) return false;
    const sec = el.closest('.tab-section');
    return Boolean(sec && !sec.classList.contains('hidden'));
}

function setAllDescendantLeavesDiscipline(item, enabled) {
    if (!item || !hasSubItems(item)) return;
    item.subItems.forEach(child => {
        if (hasSubItems(child)) {
            setAllDescendantLeavesDiscipline(child, enabled);
        } else {
            child.countInDiscipline = Boolean(enabled);
        }
    });
}

function hasAnyScoredDescendantLeaf(item) {
    if (!item || !hasSubItems(item)) return false;
    return item.subItems.some(child =>
        hasSubItems(child) ? hasAnyScoredDescendantLeaf(child) : (child.countInDiscipline !== false)
    );
}
function formatShortDateChip(dateStr) {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (isNaN(dt)) return dateStr;
    const currYear = new Date().getFullYear();
    return dt.toLocaleDateString('en-US', currYear === y
        ? { month: 'short', day: 'numeric' }
        : { month: 'short', day: 'numeric', year: '2-digit' });
}

function makeSafeGroupId(rawKey) {
    let h1 = 0xdeadbeef ^ rawKey.length;
    let h2 = 0x41c6ce57 ^ rawKey.length;
    for (let i = 0; i < rawKey.length; i++) {
        const ch = rawKey.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return 'ag_' + (h2 >>> 0).toString(36) + '_' + (h1 >>> 0).toString(36);
}

function makeAdHocRawGroupKey(item) {
    const title = (item.title || '').trim().toLowerCase();
    const desc = (item.description || '').trim().toLowerCase();
    const kind = getItemKind(item);
    const wt = getItemWeight(item);
    const counted = item.countInDiscipline !== false ? '1' : '0';
    return `${title}||${desc}||${kind}||${wt}||${counted}`;
}

function getGroupedAdHocChecklists() {
    ensureChecklistCollections(appData);
    const groupMap = new Map();
    const sortedDates = Object.keys(appData.adHocChecklists || {}).sort();

    sortedDates.forEach(dateStr => {
        const list = appData.adHocChecklists[dateStr];
        if (!Array.isArray(list) || list.length === 0) return;

        list.forEach(item => {
            const rawKey = makeAdHocRawGroupKey(item);
            const groupId = makeSafeGroupId(rawKey);
            if (!groupMap.has(groupId)) {
                groupMap.set(groupId, {
                    groupId,
                    rawKey,
                    title: item.title || 'Untitled Check',
                    description: item.description || '',
                    kind: getItemKind(item),
                    weight: getItemWeight(item),
                    countInDiscipline: item.countInDiscipline !== false,
                    occurrences: [],
                    hasSubItems: false,
                    totalSubLeaves: 0
                });
            }
            const g = groupMap.get(groupId);
            g.occurrences.push({ dateStr, item });
            if (hasSubItems(item)) {
                g.hasSubItems = true;
                g.totalSubLeaves = Math.max(g.totalSubLeaves, countTreeLeaves(item.subItems));
            }
        });
    });

    return Array.from(groupMap.values()).sort((a, b) => {
        const aDate = a.occurrences[0] ? a.occurrences[0].dateStr : '';
        const bDate = b.occurrences[0] ? b.occurrences[0].dateStr : '';
        return aDate.localeCompare(bDate);
    });
}

function resolveActiveSpotlightInfo() {
    if (!calendarSpotlight) return null;
    ensureChecklistCollections(appData);

    if (calendarSpotlight.type === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === calendarSpotlight.id);
        if (!pack) {
            calendarSpotlight = null;
            return null;
        }
        return {
            type: 'pack',
            id: pack.id,
            label: `📋 ${pack.name}`,
            color: pack.color || '#10b981',
            pack
        };
    }

    if (calendarSpotlight.type === 'adhoc') {
        const group = getGroupedAdHocChecklists().find(g => g.groupId === calendarSpotlight.id);
        if (!group || group.occurrences.length === 0) {
            calendarSpotlight = null;
            return null;
        }
        return {
            type: 'adhoc',
            id: group.groupId,
            label: `⚡ ${group.title}`,
            color: '#22d3ee',
            group
        };
    }

    calendarSpotlight = null;
    return null;
}

function getSpotlightMatchForDate(dateStr, spotlightInfo) {
    if (!spotlightInfo || !dateStr) return null;

    if (spotlightInfo.type === 'pack' && spotlightInfo.pack) {
        const pack = spotlightInfo.pack;
        if (isPackSkippedOnDate(pack, dateStr)) return 'none';
        if (isPackPinnedOnDate(pack, dateStr)) return 'pinned';
        if (isPackActiveOnDate(pack, dateStr)) return 'recurring';
        return 'none';
    }

    if (spotlightInfo.type === 'adhoc' && spotlightInfo.group) {
        const matched = spotlightInfo.group.occurrences.some(o => o.dateStr === dateStr);
        return matched ? 'pinned' : 'none';
    }

    return 'none';
}
// In-memory expand/collapse overrides for nested checklist trees (key -> boolean)
const treeExpandState = {};
const draftTreeExpandState = {};
let isBlockDraftChecklistCollapsed = false;

function isDraftTreeNodeExpanded(scopeKey, itemId) {
    const key = `${scopeKey}::${itemId}`;
    return Object.prototype.hasOwnProperty.call(draftTreeExpandState, key)
        ? Boolean(draftTreeExpandState[key])
        : true;
}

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

// Respects 00:00 midnight end-of-previous-day rule for Tenure End boundary
function getTenureEndDateKey() {
    if (!appData.tenure || !appData.tenure.end) return '';
    const endObj = new Date(appData.tenure.end);
    if (isNaN(endObj)) return '';
    const startObj = appData.tenure.start ? new Date(appData.tenure.start) : null;
    if (
        endObj.getHours() === 0 &&
        endObj.getMinutes() === 0 &&
        endObj.getSeconds() === 0 &&
        (!startObj || isNaN(startObj) || endObj > startObj)
    ) {
        return getLocalDateKey(new Date(endObj.getTime() - 1));
    }
    return getLocalDateKey(endObj);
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

// --- Helper: Overlap Detector for Timed Logs ---
function findOverlappingTimedLogs(fromStr, toStr, excludeTaskId = null) {
    if (!fromStr || !toStr) return [];
    const startMs = new Date(fromStr).getTime();
    const endMs = new Date(toStr).getTime();
    if (isNaN(startMs) || isNaN(endMs) || endMs <= startMs) return [];

    const overlaps = [];
    (appData.tasks || []).forEach(t => {
        if (excludeTaskId && t.id === excludeTaskId) return;
        const f = new Date(t.from).getTime();
        const to = new Date(t.to).getTime();
        if (isNaN(f) || isNaN(to) || to <= f) return;

        const ovStart = Math.max(startMs, f);
        const ovEnd = Math.min(endMs, to);
        if (ovEnd - ovStart >= 60000) {
            overlaps.push({
                task: t,
                overlapHrs: (ovEnd - ovStart) / 3600000
            });
        }
    });

    overlaps.sort((a, b) => new Date(a.task.from) - new Date(b.task.from));
    return overlaps;
}

// --- Helper: Custom Weight & Polarity ('do' | 'avoid') ---
function normalizeWeight(val) {
    const n = parseFloat(val);
    if (!isFinite(n) || n <= 0) return 1;
    return Math.round(n * 100) / 100;
}

function formatWeightBadge(weight) {
    const w = normalizeWeight(weight);
    return `${Number(w.toFixed(2))}x`;
}

function getItemKind(item) {
    return (item && item.kind === 'avoid') ? 'avoid' : 'do';
}

function getItemWeight(item) {
    return normalizeWeight(item ? item.weight : 1);
}

// ==========================================================================
// V9 RECURSIVE SUB-CHECKLIST TREE ENGINE (ARBITRARY DEPTH, LEAF-ONLY SCORING)
// ==========================================================================

function hasSubItems(item) {
    return Boolean(item && Array.isArray(item.subItems) && item.subItems.length > 0);
}

function countTreeDescendants(item) {
    if (!hasSubItems(item)) return 0;
    let total = 0;
    item.subItems.forEach(child => {
        total += 1 + countTreeDescendants(child);
    });
    return total;
}

function countTreeLeaves(items) {
    if (!Array.isArray(items)) return 0;
    let total = 0;
    items.forEach(it => {
        if (hasSubItems(it)) {
            total += countTreeLeaves(it.subItems);
        } else {
            total += 1;
        }
    });
    return total;
}

function findItemInTree(items, targetId, parent = null, ancestors = []) {
    if (!Array.isArray(items) || !targetId) return null;
    for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.id === targetId) {
            return { item: it, parent, list: items, index: i, ancestors };
        }
        if (hasSubItems(it)) {
            const found = findItemInTree(it.subItems, targetId, it, [...ancestors, it]);
            if (found) return found;
        }
    }
    return null;
}

function removeItemFromTree(items, targetId) {
    if (!Array.isArray(items) || !targetId) return false;
    for (let i = 0; i < items.length; i++) {
        if (items[i].id === targetId) {
            items.splice(i, 1);
            return true;
        }
        if (hasSubItems(items[i])) {
            if (removeItemFromTree(items[i].subItems, targetId)) {
                return true;
            }
        }
    }
    return false;
}

function cloneChecklistTreeFresh(items, mode = 'dated', idPrefix = 'chk') {
    if (!Array.isArray(items)) return [];
    const nowTs = Date.now();
    const todayKey = getLocalDateKey();
    return items.map((c, idx) => {
        const cloned = {
            id: `${idPrefix}_${nowTs}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
            title: c.title || '',
            description: c.description || '',
            kind: getItemKind(c),
            weight: getItemWeight(c),
            countInDiscipline: c.countInDiscipline !== false,
            parentCountInDiscipline: Boolean(c.parentCountInDiscipline),
            subItems: hasSubItems(c) ? cloneChecklistTreeFresh(c.subItems, mode, idPrefix) : []
        };
        if (c.schedule && c.schedule.type) {
            cloned.schedule = {
                ...c.schedule,
                weekdays: Array.isArray(c.schedule.weekdays) ? [...c.schedule.weekdays] : [],
                monthDays: Array.isArray(c.schedule.monthDays) ? [...c.schedule.monthDays] : [],
                startDate: c.schedule.type === 'manual' ? '' : todayKey
            };
        } else if (c.schedule !== undefined) {
            cloned.schedule = null;
        }
        if (mode === 'dated') {
            cloned.createdAt = todayKey;
            cloned.completedDates = [];
            cloned.slippedDates = [];
            cloned.ignoredDates = [];
            cloned.slipNotes = {};
        } else {
            cloned.done = false;
            cloned.slipped = false;
            cloned.slipNote = '';
        }
        return cloned;
    });
}

function cloneChecklistTreePreserveHistory(items, mode = 'dated') {
    if (!Array.isArray(items)) return [];
    return items.map(c => {
        const cloned = {
            ...c,
            kind: getItemKind(c),
            weight: getItemWeight(c),
            countInDiscipline: c.countInDiscipline !== false,
            parentCountInDiscipline: Boolean(c.parentCountInDiscipline),
            subItems: hasSubItems(c) ? cloneChecklistTreePreserveHistory(c.subItems, mode) : []
        };
        if (c.schedule && c.schedule.type) {
            cloned.schedule = {
                ...c.schedule,
                weekdays: Array.isArray(c.schedule.weekdays) ? [...c.schedule.weekdays] : [],
                monthDays: Array.isArray(c.schedule.monthDays) ? [...c.schedule.monthDays] : []
            };
        } else if (c.schedule !== undefined) {
            cloned.schedule = null;
        }
        if (mode === 'dated') {
            cloned.completedDates = Array.isArray(c.completedDates) ? [...c.completedDates] : [];
            cloned.slippedDates = Array.isArray(c.slippedDates) ? [...c.slippedDates] : [];
            cloned.ignoredDates = Array.isArray(c.ignoredDates) ? [...c.ignoredDates] : [];
            cloned.slipNotes = (c.slipNotes && typeof c.slipNotes === 'object') ? { ...c.slipNotes } : {};
        } else {
            cloned.done = Boolean(c.done);
            cloned.slipped = Boolean(c.slipped);
            cloned.slipNote = c.slipNote || '';
        }
        return cloned;
    });
}

function mergeChecklistTreeHistoryByTitle(oldItems, newItems) {
    if (!Array.isArray(newItems)) return [];
    const oldByTitle = new Map(
        (oldItems || []).map(c => [(c.title || '').trim().toLowerCase(), c])
    );
    return newItems.map(item => {
        const key = (item.title || '').trim().toLowerCase();
        const prev = oldByTitle.get(key);
        if (prev) {
            item.completedDates = Array.isArray(prev.completedDates) ? [...prev.completedDates] : [];
            item.slippedDates = Array.isArray(prev.slippedDates) ? [...prev.slippedDates] : [];
            item.ignoredDates = Array.isArray(prev.ignoredDates) ? [...prev.ignoredDates] : [];
            item.slipNotes = (prev.slipNotes && typeof prev.slipNotes === 'object') ? { ...prev.slipNotes } : {};
            item.createdAt = prev.createdAt || item.createdAt || getLocalDateKey();
            if (hasSubItems(item) && hasSubItems(prev)) {
                item.subItems = mergeChecklistTreeHistoryByTitle(prev.subItems, item.subItems);
            }
        }
        return item;
    });
}

function isItemIgnoredOnDate(item, dateStr) {
    if (!item || !dateStr) return false;
    return Array.isArray(item.ignoredDates) && item.ignoredDates.includes(dateStr);
}

function isNodeOrAncestorIgnoredOnDate(rootItems, targetId, dateStr) {
    if (!Array.isArray(rootItems) || !targetId || !dateStr) return false;
    const found = findItemInTree(rootItems, targetId);
    if (!found) return false;
    if (isItemIgnoredOnDate(found.item, dateStr)) return true;
    return (found.ancestors || []).some(anc => isItemIgnoredOnDate(anc, dateStr));
}

function collectIgnoredItemsInTree(items, dateStr, parentPath = '') {
    const out = [];
    if (!Array.isArray(items) || !dateStr) return out;
    items.forEach(it => {
        const label = parentPath ? `${parentPath} › ${it.title}` : it.title;
        if (isItemIgnoredOnDate(it, dateStr)) {
            out.push({ item: it, label, isParent: hasSubItems(it) });
            return;
        }
        if (hasSubItems(it)) {
            collectIgnoredItemsInTree(it.subItems, dateStr, label).forEach(x => out.push(x));
        }
    });
    return out;
}

function getEffectiveItemSchedule(item, inheritedSchedule) {
    if (item && item.schedule && item.schedule.type) return item.schedule;
    return inheritedSchedule || { type: 'manual' };
}

function isPackNodeActiveOnDate(pack, item, dateStr, inheritedSchedule = null) {
    if (!pack || !item || !dateStr) return false;
    if (isPackSkippedOnDate(pack, dateStr)) return false;

    const effSch = getEffectiveItemSchedule(item, inheritedSchedule || pack.schedule);
    const pinned = isPackPinnedOnDate(pack, dateStr);
    const selfActive = pinned || evaluateScheduleRule(effSch, dateStr);
    if (!selfActive) return false;

    if (hasSubItems(item)) {
        return item.subItems.some(child => isPackNodeActiveOnDate(pack, child, dateStr, effSch));
    }
    return true;
}

function getActivePackNodesForDate(pack, items, dateStr, inheritedSchedule = null) {
    if (!pack || !Array.isArray(items) || !dateStr) return [];
    if (isPackSkippedOnDate(pack, dateStr)) return [];
    const baseSch = inheritedSchedule || pack.schedule;
    return items.filter(item => isPackNodeActiveOnDate(pack, item, dateStr, baseSch));
}

function makeIgnoredEvalNode(item) {
    return {
        item,
        isLeaf: !hasSubItems(item),
        isIgnored: true,
        kind: hasSubItems(item) ? 'parent' : getItemKind(item),
        weight: 0,
        counted: false,
        isDone: true,
        isSlipped: false,
        isPartial: false,
        hasDoLeaves: false,
        allDoDone: true,
        someDoDone: false,
        totalLeaves: 0,
        doneLeaves: 0,
        doLeavesCount: 0,
        doDoneCount: 0,
        avoidLeavesCount: 0,
        avoidSlippedCount: 0,
        doTotalWeight: 0,
        doEarnedWeight: 0,
        displayWeight: 0,
        earnedDisplayWeight: 0,
        totalLeafWeightAll: 0,
        children: []
    };
}

// Evaluates any tree node (leaf or arbitrary-depth parent) and rolls up completion & scored weights
function evaluateChecklistTreeNode(item, opts = {}) {
    const mode = opts.mode || 'dated'; // 'dated' | 'boolean'
    const dateStr = opts.dateStr || getEffectiveViewDateStr();
    const pack = opts.pack || null;
    const inheritedSchedule = opts.inheritedSchedule || (pack ? pack.schedule : null);

    if (mode === 'dated' && isItemIgnoredOnDate(item, dateStr)) {
        return makeIgnoredEvalNode(item);
    }

    const effSchedule = pack ? getEffectiveItemSchedule(item, inheritedSchedule) : null;

    if (hasSubItems(item)) {
        const activeSubItems = pack
            ? getActivePackNodesForDate(pack, item.subItems, dateStr, effSchedule)
            : item.subItems;

        const childEvals = activeSubItems
            .map(child =>
                evaluateChecklistTreeNode(child, {
                    mode,
                    dateStr,
                    pack,
                    inheritedSchedule: effSchedule
                })
            )
            .filter(ce => !ce.isIgnored && ce.totalLeaves > 0);

        if (childEvals.length === 0) {
            return makeIgnoredEvalNode(item);
        }

        let totalLeaves = 0;
        let doneLeaves = 0;
        let doLeavesCount = 0;
        let doDoneCount = 0;
        let avoidLeavesCount = 0;
        let avoidSlippedCount = 0;
        let doTotalWeight = 0;
        let doEarnedWeight = 0;
        let totalLeafWeightAll = 0;

        childEvals.forEach(ce => {
            totalLeaves += ce.totalLeaves;
            doneLeaves += ce.doneLeaves;
            doLeavesCount += ce.doLeavesCount;
            doDoneCount += ce.doDoneCount;
            avoidLeavesCount += ce.avoidLeavesCount;
            avoidSlippedCount += ce.avoidSlippedCount;
            doTotalWeight += ce.doTotalWeight;
            doEarnedWeight += ce.doEarnedWeight;
            totalLeafWeightAll += ce.totalLeafWeightAll;
        });

        const isDone = totalLeaves > 0 && doneLeaves === totalLeaves;
        const isSlipped = avoidSlippedCount > 0;
        const hasDoLeaves = doLeavesCount > 0;
        const allDoDone = hasDoLeaves && doDoneCount === doLeavesCount;
        const someDoDone = doDoneCount > 0 && doDoneCount < doLeavesCount;
        const isPartial = !isDone && (doneLeaves > 0 || someDoDone);

        // Optional parent self-score (OFF by default unless parentCountInDiscipline === true)
        const parentSelfCounted = item.parentCountInDiscipline === true;
        const parentSelfWeight = getItemWeight(item);
        if (parentSelfCounted) {
            doTotalWeight += parentSelfWeight;
            if (isDone && !isSlipped) {
                doEarnedWeight += parentSelfWeight;
            }
        }

        const anyScoredInSubtree = parentSelfCounted || doTotalWeight > 0 || childEvals.some(ce => ce.counted);

        return {
            item,
            isLeaf: false,
            isIgnored: false,
            kind: 'parent',
            weight: parentSelfWeight,
            parentSelfCounted,
            parentSelfWeight,
            counted: anyScoredInSubtree,
            isDone,
            isSlipped,
            isPartial,
            hasDoLeaves,
            allDoDone,
            someDoDone,
            totalLeaves,
            doneLeaves,
            doLeavesCount,
            doDoneCount,
            avoidLeavesCount,
            avoidSlippedCount,
            doTotalWeight,
            doEarnedWeight,
            displayWeight: doTotalWeight,
            earnedDisplayWeight: doEarnedWeight,
            totalLeafWeightAll: totalLeafWeightAll + (parentSelfCounted ? parentSelfWeight : 0),
            children: childEvals
        };
    }

    // Leaf node (no sub-checklists)
    const selfCounted = item.countInDiscipline !== false;
    const kind = getItemKind(item);
    const weight = getItemWeight(item);
    const isSlipped = kind === 'avoid' && (
        mode === 'dated'
            ? (Array.isArray(item.slippedDates) && item.slippedDates.includes(dateStr))
            : Boolean(item.slipped)
    );
    const isDone = kind === 'avoid'
        ? !isSlipped
        : (mode === 'dated'
            ? (Array.isArray(item.completedDates) && item.completedDates.includes(dateStr))
            : Boolean(item.done));

    return {
        item,
        isLeaf: true,
        isIgnored: false,
        kind,
        weight,
        parentSelfCounted: false,
        parentSelfWeight: weight,
        counted: selfCounted,
        isDone,
        isSlipped,
        isPartial: false,
        hasDoLeaves: kind === 'do',
        allDoDone: kind === 'do' ? isDone : true,
        someDoDone: false,
        totalLeaves: 1,
        doneLeaves: isDone ? 1 : 0,
        doLeavesCount: kind === 'do' ? 1 : 0,
        doDoneCount: (kind === 'do' && isDone) ? 1 : 0,
        avoidLeavesCount: kind === 'avoid' ? 1 : 0,
        avoidSlippedCount: isSlipped ? 1 : 0,
        doTotalWeight: (selfCounted && kind === 'do') ? weight : 0,
        doEarnedWeight: (selfCounted && kind === 'do' && isDone) ? weight : 0,
        displayWeight: (selfCounted && kind === 'do') ? weight : 0,
        earnedDisplayWeight: (selfCounted && kind === 'do' && isDone) ? weight : 0,
        totalLeafWeightAll: selfCounted ? weight : 0,
        children: []
    };
}

// Collects active non-ignored leaves + any parent nodes opted-in via parentCountInDiscipline === true
function collectActiveLeavesFromTree(items, opts, buildEntry) {
    const out = [];
    if (!Array.isArray(items)) return out;

    const mode = opts.mode || 'dated';
    const dateStr = opts.dateStr || getEffectiveViewDateStr();
    const pack = opts.pack || null;
    const inheritedSchedule = opts.inheritedSchedule || (pack ? pack.schedule : null);

    const activeItems = pack
        ? getActivePackNodesForDate(pack, items, dateStr, inheritedSchedule)
        : items;

    activeItems.forEach(item => {
        if (mode === 'dated' && isItemIgnoredOnDate(item, dateStr)) return;

        const effSchedule = pack ? getEffectiveItemSchedule(item, inheritedSchedule) : null;

        if (hasSubItems(item)) {
            const activeChildren = pack
                ? getActivePackNodesForDate(pack, item.subItems, dateStr, effSchedule)
                : item.subItems;

            if (activeChildren.length > 0) {
                const nested = collectActiveLeavesFromTree(
                    activeChildren,
                    {
                        mode,
                        dateStr,
                        pack,
                        inheritedSchedule: effSchedule
                    },
                    buildEntry
                );
                nested.forEach(e => out.push(e));

                // If parent itself is opted-in to Discipline Score, emit its completion bonus entry
                if (item.parentCountInDiscipline === true && nested.length > 0) {
                    const ev = evaluateChecklistTreeNode(item, {
                        mode,
                        dateStr,
                        pack,
                        inheritedSchedule
                    });
                    if (!ev.isIgnored && ev.totalLeaves > 0) {
                        out.push(buildEntry(item, {
                            kind: 'do',
                            weight: getItemWeight(item),
                            countInDiscipline: true,
                            isDone: ev.isDone && !ev.isSlipped,
                            isSlipped: false,
                            isParentScore: true
                        }));
                    }
                }
            }
            return;
        }

        const selfCounted = item.countInDiscipline !== false;
        const kind = getItemKind(item);
        const isSlipped = kind === 'avoid' && (
            mode === 'dated'
                ? (Array.isArray(item.slippedDates) && item.slippedDates.includes(dateStr))
                : Boolean(item.slipped)
        );
        const isDone = kind === 'avoid'
            ? !isSlipped
            : (mode === 'dated'
                ? (Array.isArray(item.completedDates) && item.completedDates.includes(dateStr))
                : Boolean(item.done));

        out.push(buildEntry(item, {
            kind,
            weight: getItemWeight(item),
            countInDiscipline: selfCounted,
            isDone,
            isSlipped,
            isParentScore: false
        }));
    });

    return out;
}
// Recursively checks/unchecks all active, non-ignored 'do' leaves under a node (Avoid guardrails stay protected)
function toggleTreeNodeDoState(item, targetChecked, opts = {}) {
    if (!item) return;
    const mode = opts.mode || 'dated';
    const dateStr = opts.dateStr || getEffectiveViewDateStr();
    if (mode === 'dated' && isItemIgnoredOnDate(item, dateStr)) return;

    const pack = opts.pack || null;
    const inheritedSchedule = opts.inheritedSchedule || (pack ? pack.schedule : null);
    const effSchedule = pack ? getEffectiveItemSchedule(item, inheritedSchedule) : null;

    if (hasSubItems(item)) {
        const activeChildren = pack
            ? getActivePackNodesForDate(pack, item.subItems, dateStr, effSchedule)
            : item.subItems;
        activeChildren.forEach(child => {
            toggleTreeNodeDoState(child, targetChecked, {
                mode,
                dateStr,
                pack,
                inheritedSchedule: effSchedule
            });
        });
        return;
    }

    if (getItemKind(item) === 'avoid') return;

    if (mode === 'boolean') {
        item.done = Boolean(targetChecked);
    } else {
        if (!Array.isArray(item.completedDates)) item.completedDates = [];
        if (targetChecked) {
            if (!item.completedDates.includes(dateStr)) {
                item.completedDates.push(dateStr);
            }
        } else {
            item.completedDates = item.completedDates.filter(d => d !== dateStr);
        }
    }
}

// Auto-collapse & expand helpers for nested UI rows
function makeTreeNodeKey(scopeKey, itemId) {
    return `${scopeKey}::${itemId}`;
}

function isTreeNodeExpanded(scopeKey, itemId, evalNode) {
    const key = makeTreeNodeKey(scopeKey, itemId);
    if (Object.prototype.hasOwnProperty.call(treeExpandState, key)) {
        return Boolean(treeExpandState[key]);
    }
    // Default: auto-collapse completed parents, keep incomplete/slipped parents expanded
    if (evalNode && evalNode.isDone && !evalNode.isSlipped) {
        return false;
    }
    return true;
}

function setTreeNodeExpanded(scopeKey, itemId, expanded) {
    treeExpandState[makeTreeNodeKey(scopeKey, itemId)] = Boolean(expanded);
}

function collapseCompletedSubtree(item, scopeKey, opts) {
    if (!item || !hasSubItems(item)) return;
    const ev = evaluateChecklistTreeNode(item, opts);
    if (ev.isDone && !ev.isSlipped) {
        setTreeNodeExpanded(scopeKey, item.id, false);
    }
    item.subItems.forEach(child => {
        if (hasSubItems(child)) {
            collapseCompletedSubtree(child, scopeKey, opts);
        }
    });
}

// Runs right after any toggle to auto-collapse newly completed parents & ancestors
function syncTreeCollapseAfterToggle(rootList, targetId, scopeKey, opts, targetChecked) {
    const found = findItemInTree(rootList, targetId);
    if (!found) return null;

    let topAutoCompletedTitle = null;

    // If toggled node itself is a parent
    if (hasSubItems(found.item)) {
        const ev = evaluateChecklistTreeNode(found.item, opts);
        if (targetChecked && ev.isDone && !ev.isSlipped) {
            collapseCompletedSubtree(found.item, scopeKey, opts);
            topAutoCompletedTitle = found.item.title;
        } else if (!targetChecked) {
            setTreeNodeExpanded(scopeKey, found.item.id, true);
        }
    }

    // Walk up ancestors: auto-collapse any ancestor that is now 100% done
    const ancestors = found.ancestors || [];
    for (let i = ancestors.length - 1; i >= 0; i--) {
        const anc = ancestors[i];
        const ancEval = evaluateChecklistTreeNode(anc, opts);
        if (ancEval.isDone && !ancEval.isSlipped) {
            setTreeNodeExpanded(scopeKey, anc.id, false);
            topAutoCompletedTitle = anc.title;
        } else {
            setTreeNodeExpanded(scopeKey, anc.id, true);
        }
    }

    return topAutoCompletedTitle;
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

function isOvernightBlock(startTime, endTime) {
    if (!startTime || !endTime) return false;
    const [sH, sM] = startTime.split(':').map(Number);
    const [eH, eM] = endTime.split(':').map(Number);
    if ([sH, sM, eH, eM].some(isNaN)) return false;
    const startMins = sH * 60 + sM;
    const endMins = eH * 60 + eM;
    return endMins > 0 && endMins < startMins;
}

function getBlockDurationMins(startTime, endTime) {
    if (!startTime || !endTime) return 0;
    const [sH, sM] = startTime.split(':').map(Number);
    const [eH, eM] = endTime.split(':').map(Number);
    if ([sH, sM, eH, eM].some(isNaN)) return 0;
    const startMins = sH * 60 + sM;
    let endMins = eH * 60 + eM;
    if (endMins === startMins) return 0;
    if (endMins < startMins) endMins += 1440;
    return Math.max(0, endMins - startMins);
}

// ==========================================================================
// INDEPENDENT CHECKLIST PACKS, MIXED ITEM SCHEDULES & AD-HOC QUICK CHECKS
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

// Evaluates a pack-level OR per-item schedule rule (auto-anchored from startDate to Tenure End)
function evaluateScheduleRule(sch, dateStr) {
    if (!sch || !dateStr) return false;
    const type = sch.type || 'manual';
    if (type === 'manual') return false;

    const startDate = sch.startDate || '';
    if (startDate && dateStr < startDate) return false;

    // Auto-bounded by Tenure End (respecting 00:00 rule)
    const tenureEndKey = getTenureEndDateKey();
    if (tenureEndKey && dateStr > tenureEndKey) return false;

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
        if (intervalWeeks === 1) return dayDiff >= 0;

        // Monday-based ISO calendar week anchor + optional startWeekOffset (0 = This week, 1 = Next week)
        const anchorDow = new Date(anchorUtc).getUTCDay();
        const anchorMonOffset = (anchorDow + 6) % 7;
        const targetMonOffset = (targetDow + 6) % 7;
        const anchorWeekStart = anchorUtc - anchorMonOffset * 86400000;
        const targetWeekStart = targetUtc - targetMonOffset * 86400000;
        const weekOffset = Math.max(0, parseInt(sch.startWeekOffset, 10) || 0);
        const weekDiff = Math.round((targetWeekStart - anchorWeekStart) / (7 * 86400000)) - weekOffset;

        return dayDiff >= 0 && weekDiff >= 0 && (weekDiff % intervalWeeks === 0);
    }

    if (type === 'every_n_days') {
        const intervalDays = Math.max(1, parseInt(sch.intervalDays, 10) || 1);
        return dayDiff >= 0 && (dayDiff % intervalDays === 0);
    }

    if (type === 'monthly') {
        const monthDays = Array.isArray(sch.monthDays) ? sch.monthDays.map(Number) : [];
        return dayDiff >= 0 && monthDays.includes(d);
    }

    return false;
}

// Per-item schedule resolver (tree-aware): respects pack skip, pack pin, and optional item.schedule override
function isPackItemActiveOnDate(pack, item, dateStr, inheritedSchedule = null) {
    return isPackNodeActiveOnDate(pack, item, dateStr, inheritedSchedule);
}

function getActiveItemsForPackOnDate(pack, dateStr) {
    if (!pack || !Array.isArray(pack.items)) return [];
    if (isPackSkippedOnDate(pack, dateStr)) return [];
    return getActivePackNodesForDate(pack, pack.items, dateStr, pack.schedule);
}

function isPackActiveOnDate(pack, dateStr) {
    if (!pack || !dateStr) return false;
    if (isPackSkippedOnDate(pack, dateStr)) return false;
    if (isPackPinnedOnDate(pack, dateStr)) return true;
    if (Array.isArray(pack.items) && pack.items.length > 0) {
        return getActiveItemsForPackOnDate(pack, dateStr).length > 0;
    }
    return evaluateScheduleRule(pack.schedule || { type: 'manual' }, dateStr);
}

function formatScheduleRuleSummary(sch, pinnedCount = 0) {
    if (!sch) return 'Calendar-Mapped';
    const type = sch.type || 'manual';

    let base = 'Calendar-Mapped';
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
        return pinnedCount > 0 ? `Calendar (${pinnedCount}d)` : 'Calendar-Mapped';
    }

    return pinnedCount > 0 ? `${base} +${pinnedCount}d` : base;
}

function countCustomSchedulesInTree(items) {
    if (!Array.isArray(items)) return 0;
    let count = 0;
    items.forEach(it => {
        if (it.schedule && it.schedule.type) count++;
        if (hasSubItems(it)) count += countCustomSchedulesInTree(it.subItems);
    });
    return count;
}

function formatPackScheduleSummary(pack) {
    if (!pack || !pack.schedule) return 'Calendar-Mapped';
    const pinnedCount = Array.isArray(pack.schedule.specificDates) ? pack.schedule.specificDates.length : 0;
    const base = formatScheduleRuleSummary(pack.schedule, pinnedCount);
    const customCount = countCustomSchedulesInTree(pack.items || []);
    return customCount > 0 ? `${base} • ${customCount} custom` : base;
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

// Auto-surface Action Tasks whose deadline is today or earlier (and keep tasks completed on dateStr visible as Done)
function getActionTasksForChecklistDate(dateStr) {
    const todayStr = getLocalDateKey();
    const queue = Array.isArray(appData.tasksQueue) ? appData.tasksQueue : [];
    const results = [];

    queue.forEach(task => {
        const deadlineKey = task.deadline ? getLocalDateKey(task.deadline) : '';
        const completedKey = (task.completed && task.completedAt) ? getLocalDateKey(task.completedAt) : '';

        let include = false;
        if (task.completed) {
            include = (completedKey === dateStr);
        } else if (deadlineKey) {
            if (dateStr === todayStr) {
                include = (deadlineKey <= todayStr);
            } else {
                include = (deadlineKey === dateStr);
            }
        }

        if (include) {
            const evalNode = hasSubItems(task)
                ? evaluateChecklistTreeNode(task, { mode: 'boolean', dateStr, parentCounted: task.countInDiscipline !== false })
                : null;
            const isDone = evalNode ? evalNode.isDone : Boolean(task.completed);
            results.push({
                task,
                evalNode,
                deadlineKey,
                isDone,
                isOverdue: !isDone && deadlineKey < dateStr,
                isDueToday: !isDone && deadlineKey === dateStr
            });
        }
    });

    results.sort((a, b) => {
        if (a.isDone !== b.isDone) return a.isDone ? 1 : -1;
        return new Date(a.task.deadline || 0) - new Date(b.task.deadline || 0);
    });

    return results;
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
    const dueTasks = getActionTasksForChecklistDate(dateStr);
    if (dueTasks.length > 0 && !colors.includes('#f43f5e')) {
        colors.push('#f43f5e');
    }
    return colors.slice(0, 4);
}

// ==========================================================================
// STREAK ENGINE (LEAVES + 100% SUBTREE PARENT STREAKS)
// ==========================================================================

function calculateItemStreak(context, upToDateStr = getLocalDateKey()) {
    const todayStr = getLocalDateKey();
    const capDate = upToDateStr > todayStr ? todayStr : upToDateStr;
    if (!capDate || !context || !context.item) return 0;

    const item = context.item;
    const isParent = hasSubItems(item);
    const kind = isParent ? 'parent' : getItemKind(item);
    const maxLookback = 180;

    // Resolve inherited schedule if nested inside a pack
    let inheritedSchedule = context.inheritedSchedule || (context.pack ? context.pack.schedule : null);

    // Determine earliest valid anchor date so new habits don't show fake streaks from before they existed
    let minStartDate = '';
    if (context.source === 'pack' && context.pack) {
        minStartDate = (item.schedule && item.schedule.startDate)
            || (inheritedSchedule && inheritedSchedule.startDate)
            || (context.pack.schedule && context.pack.schedule.startDate)
            || item.createdAt
            || '';
    } else if (item.createdAt) {
        minStartDate = item.createdAt;
    } else if (appData.tenure && appData.tenure.start) {
        minStartDate = getLocalDateKey(appData.tenure.start);
    }

    const isActiveOn = (dStr) => {
        if (context.source === 'pack' && context.pack) {
            return isPackNodeActiveOnDate(context.pack, item, dStr, inheritedSchedule);
        }
        if (context.source === 'template' && context.tplId) {
            return Boolean(appData.dayMappings && appData.dayMappings[dStr] === context.tplId);
        }
        return false;
    };

    let rootTreeList = null;
    if (context.source === 'pack' && context.pack) {
        rootTreeList = context.pack.items || [];
    } else if (context.source === 'template' && context.tplId) {
        const tplObj = (appData.templates || []).find(t => t.id === context.tplId);
        const blkObj = tplObj && Array.isArray(tplObj.blocks)
            ? tplObj.blocks.find(b => Boolean(findItemInTree(b.checklist || [], item.id)))
            : null;
        if (blkObj) rootTreeList = blkObj.checklist || [];
    }

    let streak = 0;
    let cursor = capDate;

    for (let i = 0; i < maxLookback; i++) {
        if (minStartDate && cursor < minStartDate) break;

        if (isActiveOn(cursor)) {
            // Ignored dates freeze the streak without breaking or inflating it
            if (rootTreeList && isNodeOrAncestorIgnoredOnDate(rootTreeList, item.id, cursor)) {
                cursor = shiftDateKey(cursor, -1);
                continue;
            }

            if (isParent) {
                const ev = evaluateChecklistTreeNode(item, {
                    mode: 'dated',
                    dateStr: cursor,
                    pack: context.pack || null,
                    inheritedSchedule
                });
                if (ev.isIgnored || ev.totalLeaves === 0) {
                    cursor = shiftDateKey(cursor, -1);
                    continue;
                }
                if (ev.isDone && !ev.isSlipped) {
                    streak++;
                } else {
                    if (cursor === todayStr && i === 0 && !ev.isSlipped) {
                        cursor = shiftDateKey(cursor, -1);
                        continue;
                    }
                    break;
                }
            } else if (kind === 'avoid') {
                const slipped = Array.isArray(item.slippedDates) && item.slippedDates.includes(cursor);
                if (slipped) break;
                streak++;
            } else {
                const done = Array.isArray(item.completedDates) && item.completedDates.includes(cursor);
                if (done) {
                    streak++;
                } else {
                    // For Today, don't break streak yet if the day is still underway
                    if (cursor === todayStr && i === 0) {
                        cursor = shiftDateKey(cursor, -1);
                        continue;
                    }
                    break;
                }
            }
        }
        cursor = shiftDateKey(cursor, -1);
    }

    return streak;
}

// ==========================================================================
// UNIFIED 4-LAYER LEAF-ONLY CHECKLIST COLLECTOR (ZERO DOUBLE-COUNTING)
// ==========================================================================

function getAllChecklistsForDate(dateStr) {
    ensureChecklistCollections(appData);
    const all = [];
    const surfacedTaskIds = new Set();

    // Layer 0: Auto-surfaced Due / Overdue Action Tasks
    getActionTasksForChecklistDate(dateStr).forEach(entry => {
        const t = entry.task;
        surfacedTaskIds.add(t.id);
        if (hasSubItems(t)) {
            const leaves = collectActiveLeavesFromTree(
                t.subItems,
                { mode: 'boolean', dateStr },
                (leaf, info) => ({
                    source: 'action_task',
                    taskId: t.id,
                    id: leaf.id,
                    title: leaf.title || 'Sub-task',
                    description: leaf.description || '',
                    kind: info.kind,
                    weight: info.weight,
                    countInDiscipline: info.countInDiscipline,
                    isDone: info.isDone,
                    isSlipped: info.isSlipped,
                    isParentScore: Boolean(info.isParentScore),
                    isOverdue: entry.isOverdue,
                    isDueToday: entry.isDueToday,
                    item: leaf
                })
            );
            leaves.forEach(l => all.push(l));

            if (t.parentCountInDiscipline === true) {
                const ev = entry.evalNode || evaluateChecklistTreeNode(t, { mode: 'boolean', dateStr });
                all.push({
                    source: 'action_task',
                    taskId: t.id,
                    id: t.id,
                    title: t.title || t.text || 'Task',
                    description: t.description || '',
                    kind: 'do',
                    weight: getItemWeight(t),
                    countInDiscipline: true,
                    isDone: ev.isDone && !ev.isSlipped,
                    isSlipped: false,
                    isParentScore: true,
                    isOverdue: entry.isOverdue,
                    isDueToday: entry.isDueToday,
                    item: t
                });
            }
        } else {
            all.push({
                source: 'action_task',
                taskId: t.id,
                id: t.id,
                title: t.title || t.text || 'Task',
                description: t.description || '',
                kind: 'do',
                weight: getItemWeight(t),
                countInDiscipline: t.countInDiscipline !== false,
                isDone: entry.isDone,
                isSlipped: false,
                isParentScore: false,
                isOverdue: entry.isOverdue,
                isDueToday: entry.isDueToday,
                item: t
            });
        }
    });

    // Layer 1: On-the-go Individual Quick Checks pinned to dateStr
    const adHocRoots = getAdHocChecklistsForDate(dateStr).filter(
        it => !(it.sourceTaskId && surfacedTaskIds.has(it.sourceTaskId))
    );
    const adHocEntries = collectActiveLeavesFromTree(
        adHocRoots,
        { mode: 'boolean', dateStr },
        (leaf, info) => ({
            source: 'adhoc',
            id: leaf.id,
            title: leaf.title,
            description: leaf.description || '',
            kind: info.kind,
            weight: info.weight,
            countInDiscipline: info.countInDiscipline,
            isDone: info.isDone,
            isSlipped: info.isSlipped,
            isParentScore: Boolean(info.isParentScore),
            item: leaf
        })
    );
    adHocEntries.forEach(l => all.push(l));

    // Layer 2: Template-Independent Checklist Packs
    getActivePacksForDate(dateStr).forEach(pack => {
        const packEntries = collectActiveLeavesFromTree(
            pack.items || [],
            { mode: 'dated', dateStr, pack, inheritedSchedule: pack.schedule },
            (leaf, info) => ({
                source: 'pack',
                packId: pack.id,
                pack,
                id: leaf.id,
                title: leaf.title,
                description: leaf.description || '',
                kind: info.kind,
                weight: info.weight,
                countInDiscipline: info.countInDiscipline,
                isDone: info.isDone,
                isSlipped: info.isSlipped,
                isParentScore: Boolean(info.isParentScore),
                item: leaf
            })
        );
        packEntries.forEach(l => all.push(l));
    });

    // Layer 3: Mapped Template Block Checklists
    const tplId = appData.dayMappings ? appData.dayMappings[dateStr] : null;
    const tpl = tplId ? (appData.templates || []).find(t => t.id === tplId) : null;
    if (tpl && Array.isArray(tpl.blocks)) {
        tpl.blocks.forEach(block => {
            const blockEntries = collectActiveLeavesFromTree(
                block.checklist || [],
                { mode: 'dated', dateStr },
                (leaf, info) => ({
                    source: 'template',
                    tplId: tpl.id,
                    blockId: block.id,
                    block,
                    id: leaf.id,
                    title: leaf.title,
                    description: leaf.description || '',
                    kind: info.kind,
                    weight: info.weight,
                    countInDiscipline: info.countInDiscipline,
                    isDone: info.isDone,
                    isSlipped: info.isSlipped,
                    isParentScore: Boolean(info.isParentScore),
                    item: leaf
                })
            );
            blockEntries.forEach(l => all.push(l));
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
    if (endMins < startMins) endMins += 1440;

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
// GUARDRAIL-WEIGHTED DISCIPLINE ENGINE (PLAN + WEIGHTED DO + AVOID PENALTIES)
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

// Computes Guardrail-Weighted daily discipline using LEAF-ONLY checklist entries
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

    // 1. Collect planned hours from mapped template
    if (tpl && Array.isArray(tpl.blocks)) {
        tpl.blocks.forEach(b => {
            const [startH, startM] = (b.start || '').split(':').map(Number);
            const [endH, endM] = (b.end || '').split(':').map(Number);
            if (![startH, startM, endH, endM].some(isNaN)) {
                const startMins = startH * 60 + startM;
                let endMins = endH * 60 + endM;
                if (endMins < startMins) endMins += 1440;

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

    // 2. Collect ALL 4 checklist layers (LEAF-ONLY) with custom weights & polarity
    const allChecks = getAllChecklistsForDate(dateStr);
    let totalChecklist = 0;
    let doneChecklist = 0;
    let doTotalWeight = 0;
    let doEarnedWeight = 0;
    let avoidTotalCount = 0;
    let avoidSlippedCount = 0;
    let avoidTotalWeight = 0;
    let slippedAvoidWeight = 0;

    allChecks.forEach(entry => {
        if (!entry.countInDiscipline) return;
        const w = getItemWeight(entry);
        if (entry.kind === 'avoid') {
            avoidTotalCount++;
            avoidTotalWeight += w;
            if (entry.isSlipped) {
                avoidSlippedCount++;
                slippedAvoidWeight += w;
            }
        } else {
            totalChecklist++;
            doTotalWeight += w;
            if (entry.isDone) {
                doneChecklist++;
                doEarnedWeight += w;
            }
        }
    });

    // 3. Collect logged & allocated hours for this date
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

    // 4. Flexible Plan Alignment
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
    const hasDo = doTotalWeight > 0;
    const hasAvoid = avoidTotalCount > 0;

    const planRatio = hasPlan ? Math.min(1, matchedHrs / plannedHrs) : null;
    const planPct = planRatio === null ? null : Math.round(planRatio * 100);

    // Checklist pillar readout (weighted Do + any Avoid penalties)
    let checklistPct = null;
    if (hasDo) {
        checklistPct = Math.round((doEarnedWeight / (doTotalWeight + slippedAvoidWeight)) * 100);
    } else if (hasAvoid) {
        const intactWeight = Math.max(0, avoidTotalWeight - slippedAvoidWeight);
        checklistPct = avoidTotalWeight > 0 ? Math.round((intactWeight / avoidTotalWeight) * 100) : 100;
    }

    // Unified Guardrail-Weighted Discipline Units
    let earnedUnits = 0;
    let totalUnits = 0;
    let rawScore = null;

    if (hasPlan && hasDo) {
        const planTotalUnits = doTotalWeight * (65 / 35);
        const planEarnedUnits = planTotalUnits * planRatio;
        earnedUnits = planEarnedUnits + doEarnedWeight;
        totalUnits = planTotalUnits + doTotalWeight + slippedAvoidWeight;
        rawScore = totalUnits > 0 ? (earnedUnits / totalUnits) * 100 : null;
    } else if (hasPlan) {
        const planTotalUnits = 10;
        const planEarnedUnits = planTotalUnits * planRatio;
        earnedUnits = planEarnedUnits;
        totalUnits = planTotalUnits + slippedAvoidWeight;
        rawScore = totalUnits > 0 ? (earnedUnits / totalUnits) * 100 : null;
    } else if (hasDo) {
        earnedUnits = doEarnedWeight;
        totalUnits = doTotalWeight + slippedAvoidWeight;
        rawScore = totalUnits > 0 ? (earnedUnits / totalUnits) * 100 : null;
    } else if (hasAvoid) {
        const intactWeight = Math.max(0, avoidTotalWeight - slippedAvoidWeight);
        earnedUnits = intactWeight;
        totalUnits = avoidTotalWeight;
        rawScore = totalUnits > 0 ? (earnedUnits / totalUnits) * 100 : 100;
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
        planPct,
        checklistPct,
        plannedHrs,
        matchedHrs,
        loggedCountedHrs,
        totalChecklist,
        doneChecklist,
        doTotalWeight,
        doEarnedWeight,
        avoidTotalCount,
        avoidSlippedCount,
        avoidTotalWeight,
        slippedAvoidWeight,
        earnedUnits,
        totalUnits,
        allChecklistCount: allChecks.length,
        buckets
    };
}

// Aggregates monthly discipline using weighted units so heavy slips carry proportional monthly impact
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
            totalSlips: 0,
            usingLiveTodayOnly: false
        };
    }

    const sumEarned = activeSet.reduce((s, r) => s + (r.earnedUnits || 0), 0);
    const sumTotal = activeSet.reduce((s, r) => s + (r.totalUnits || 0), 0);
    const avgScore = sumTotal > 0
        ? Math.round((sumEarned / sumTotal) * 100)
        : Math.round(activeSet.reduce((s, r) => s + r.score, 0) / activeSet.length);

    const planDays = activeSet.filter(r => r.planPct !== null);
    const checkDays = activeSet.filter(r => r.checklistPct !== null);

    const avgPlanPct = planDays.length > 0
        ? Math.round(planDays.reduce((s, r) => s + r.planPct, 0) / planDays.length)
        : null;
    const avgChecklistPct = checkDays.length > 0
        ? Math.round(checkDays.reduce((s, r) => s + r.checklistPct, 0) / checkDays.length)
        : null;
    const consistentDays = activeSet.filter(r => r.score >= 70).length;
    const totalSlips = activeSet.reduce((s, r) => s + (r.avoidSlippedCount || 0), 0);

    return {
        hasData: true,
        avgScore,
        avgPlanPct,
        avgChecklistPct,
        consistentDays,
        evaluatedDaysCount: activeSet.length,
        totalSlips,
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

        if (forceOverwrite || isLocalFreshInstall || cloudTime > localTime) {
            ensureChecklistCollections(cloudData);
            appData = cloudData;
            localStorage.setItem(getActiveStorageKey(), JSON.stringify(appData));
            setSyncBadgeState('synced', '☁️ Synced');
            if (typeof renderApp === 'function') {
                try {
                    renderApp();
                } catch (renderErr) {
                    console.error('renderApp error after cloud pull:', renderErr);
                }
            }
        } else if (cloudTime === localTime) {
            setSyncBadgeState('synced', '☁️ Synced');
        } else {
            await pushToCloud(true);
        }
    } catch (err) {
        console.warn('Cloud pull failed:', err);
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

                if (endMins < startMins) {
                    endMins += 1440;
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
                            if (s.isRemainder) return;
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

// ==========================================================================
// V16: TENURE ANALYSIS REPORT ENGINE (TRENDS, ADHERENCE, STREAKS & SLIPS)
// ==========================================================================

function calculateTenureReport() {
    ensureChecklistCollections(appData);
    const metrics = calculateMetrics();
    const todayKey = getLocalDateKey();

    const startStr = appData.tenure && appData.tenure.start ? appData.tenure.start : '';
    const endStr = appData.tenure && appData.tenure.end ? appData.tenure.end : '';
    const hasTenure = Boolean(startStr && endStr && new Date(endStr) > new Date(startStr));

    const trendDays = [];
    let bestDay = null;
    let worstDay = null;
    let consistentDays = 0;
    let totalSlips = 0;
    let sumEarnedUnits = 0;
    let sumTotalUnits = 0;
    let planDaysSum = 0;
    let planDaysCount = 0;
    let chkDaysSum = 0;
    let chkDaysCount = 0;

    if (hasTenure) {
        const sObj = new Date(startStr);
        const eObj = new Date(endStr);
        let curr = new Date(sObj.getFullYear(), sObj.getMonth(), sObj.getDate());

        while (curr < eObj) {
            const dKey = getLocalDateKey(curr);
            if (dKey > todayKey) break;

            const disc = calculateDayDiscipline(dKey);
            if (disc.hasScore) {
                trendDays.push({
                    dateStr: dKey,
                    score: disc.score,
                    planPct: disc.planPct,
                    checklistPct: disc.checklistPct,
                    slips: disc.avoidSlippedCount || 0,
                    isToday: disc.isToday
                });

                sumEarnedUnits += (disc.earnedUnits || 0);
                sumTotalUnits += (disc.totalUnits || 0);
                if (disc.score >= 70) consistentDays++;
                totalSlips += (disc.avoidSlippedCount || 0);

                if (disc.planPct !== null) {
                    planDaysSum += disc.planPct;
                    planDaysCount++;
                }
                if (disc.checklistPct !== null) {
                    chkDaysSum += disc.checklistPct;
                    chkDaysCount++;
                }

                const considerForExtremes = !disc.isToday || trendDays.length === 1;
                if (considerForExtremes) {
                    if (!bestDay || disc.score > bestDay.score) bestDay = { dateStr: dKey, score: disc.score };
                    if (!worstDay || disc.score < worstDay.score) worstDay = { dateStr: dKey, score: disc.score };
                }
            }
            curr.setDate(curr.getDate() + 1);
        }
    }

    const overallScore = sumTotalUnits > 0
        ? Math.round((sumEarnedUnits / sumTotalUnits) * 100)
        : (trendDays.length > 0 ? Math.round(trendDays.reduce((a, b) => a + b.score, 0) / trendDays.length) : null);

    const tStart = hasTenure ? new Date(startStr).getTime() : null;
    const tEnd = hasTenure ? new Date(endStr).getTime() : null;
    const catLoggedMap = {};
    (appData.tasks || []).forEach(t => {
        const f = new Date(t.from).getTime();
        const to = new Date(t.to).getTime();
        if (isNaN(f) || isNaN(to) || to <= f) return;
        const os = tStart ? Math.max(f, tStart) : f;
        const oe = tEnd ? Math.min(to, tEnd) : to;
        if (oe <= os) return;
        const hrs = (oe - os) / 3600000;
        if (Array.isArray(t.splits)) {
            t.splits.forEach(sp => {
                const share = hrs * ((parseFloat(sp.percentage) || 0) / 100);
                if (share > 0) catLoggedMap[sp.categoryId] = (catLoggedMap[sp.categoryId] || 0) + share;
            });
        } else {
            catLoggedMap[t.categoryId] = (catLoggedMap[t.categoryId] || 0) + hrs;
        }
    });

    const categoryComparison = (appData.categories || [])
        .filter(c => c.id !== 'cat-unassigned')
        .map(c => {
            const plannedHrs = metrics.categoryBudgets[c.id] || 0;
            const loggedHrs = catLoggedMap[c.id] || 0;
            const adherencePct = plannedHrs > 0.001
                ? Math.round((loggedHrs / plannedHrs) * 100)
                : (loggedHrs > 0.001 ? 100 : 0);
            return {
                cat: c,
                plannedHrs,
                loggedHrs,
                adherencePct,
                deltaHrs: loggedHrs - plannedHrs
            };
        })
        .filter(row => row.plannedHrs > 0.01 || row.loggedHrs > 0.01)
        .sort((a, b) => b.loggedHrs - a.loggedHrs);

    const streakEntries = [];
    const seenStreakIds = new Set();

    const walkPackForStreaks = (pack, items, inheritedSchedule) => {
        if (!Array.isArray(items)) return;
        items.forEach(it => {
            const st = calculateItemStreak({ source: 'pack', pack, item: it, inheritedSchedule }, todayKey);
            if (st >= 1 && !seenStreakIds.has(it.id)) {
                seenStreakIds.add(it.id);
                streakEntries.push({
                    title: it.title || 'Habit',
                    sourceLabel: `📋 ${pack.name}`,
                    color: pack.color || '#10b981',
                    kind: hasSubItems(it) ? 'parent' : getItemKind(it),
                    weight: getItemWeight(it),
                    streak: st
                });
            }
            if (hasSubItems(it)) {
                walkPackForStreaks(pack, it.subItems, getEffectiveItemSchedule(it, inheritedSchedule));
            }
        });
    };

    (appData.checklistPacks || []).forEach(pack => {
        walkPackForStreaks(pack, pack.items || [], pack.schedule);
    });

    const walkTemplateForStreaks = (tpl, block, items) => {
        if (!Array.isArray(items)) return;
        const cat = (appData.categories || []).find(c => c.id === block.categoryId);
        items.forEach(it => {
            const st = calculateItemStreak({ source: 'template', tplId: tpl.id, item: it }, todayKey);
            if (st >= 1 && !seenStreakIds.has(it.id)) {
                seenStreakIds.add(it.id);
                streakEntries.push({
                    title: it.title || 'Routine',
                    sourceLabel: `🗓️ ${tpl.name} • ${block.label}`,
                    color: (cat && cat.color) || tpl.color || '#6366f1',
                    kind: hasSubItems(it) ? 'parent' : getItemKind(it),
                    weight: getItemWeight(it),
                    streak: st
                });
            }
            if (hasSubItems(it)) {
                walkTemplateForStreaks(tpl, block, it.subItems);
            }
        });
    };

    (appData.templates || []).forEach(tpl => {
        (tpl.blocks || []).forEach(block => {
            walkTemplateForStreaks(tpl, block, block.checklist || []);
        });
    });

    streakEntries.sort((a, b) => (b.streak - a.streak) || (b.weight - a.weight));

    const slipLogs = [];
    const triggerCounts = {};
    const recordSlipTrigger = (title, sourceLabel, dateStr, note, weight) => {
        slipLogs.push({ title, sourceLabel, dateStr, note: note || '', weight });
        if (note && note.trim()) {
            note.split(/[,;\n]+/).forEach(rawTag => {
                const cleaned = rawTag.trim();
                if (!cleaned) return;
                const key = cleaned.toLowerCase();
                if (!triggerCounts[key]) triggerCounts[key] = { label: cleaned, count: 0 };
                triggerCounts[key].count++;
            });
        }
    };

    const walkDatedSlips = (items, sourceLabel) => {
        if (!Array.isArray(items)) return;
        items.forEach(it => {
            if (Array.isArray(it.slippedDates) && it.slippedDates.length > 0) {
                it.slippedDates.forEach(dStr => {
                    const note = (it.slipNotes && it.slipNotes[dStr]) ? it.slipNotes[dStr] : '';
                    recordSlipTrigger(it.title || 'Guardrail', sourceLabel, dStr, note, getItemWeight(it));
                });
            }
            if (hasSubItems(it)) walkDatedSlips(it.subItems, sourceLabel);
        });
    };

    (appData.checklistPacks || []).forEach(pack => walkDatedSlips(pack.items || [], `📋 ${pack.name}`));
    (appData.templates || []).forEach(tpl => {
        (tpl.blocks || []).forEach(b => walkDatedSlips(b.checklist || [], `🗓️ ${tpl.name} • ${b.label}`));
    });

    const walkBoolSlips = (items, sourceLabel, dateStr) => {
        if (!Array.isArray(items)) return;
        items.forEach(it => {
            if (it.slipped) {
                recordSlipTrigger(it.title || 'Guardrail', sourceLabel, dateStr, it.slipNote || '', getItemWeight(it));
            }
            if (hasSubItems(it)) walkBoolSlips(it.subItems, sourceLabel, dateStr);
        });
    };

    Object.entries(appData.adHocChecklists || {}).forEach(([dStr, list]) => {
        walkBoolSlips(list, '⚡ Quick Check', dStr);
    });
    (appData.tasksQueue || []).forEach(tq => {
        if (hasSubItems(tq)) {
            const dStr = tq.deadline ? getLocalDateKey(tq.deadline) : todayKey;
            walkBoolSlips(tq.subItems, `📌 ${tq.title || tq.text || 'Task'}`, dStr);
        }
    });

    slipLogs.sort((a, b) => String(b.dateStr).localeCompare(String(a.dateStr)));
    const topTriggers = Object.values(triggerCounts).sort((a, b) => b.count - a.count).slice(0, 8);

    return {
        hasTenure,
        metrics,
        overallScore,
        avgPlanPct: planDaysCount > 0 ? Math.round(planDaysSum / planDaysCount) : null,
        avgChecklistPct: chkDaysCount > 0 ? Math.round(chkDaysSum / chkDaysCount) : null,
        evaluatedDays: trendDays.length,
        consistentDays,
        totalSlips,
        bestDay,
        worstDay,
        trendDays,
        categoryComparison,
        topStreaks: streakEntries.slice(0, 10),
        topTriggers,
        recentSlips: slipLogs.slice(0, 12)
    };
}
