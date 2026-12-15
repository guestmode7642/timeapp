// ==========================================================================
// EVENT HANDLERS, CRUD ACTIONS & INITIALIZATION (V8)
// ==========================================================================

// --- Tab Navigation, Refresh Persistence & Mobile Back-Gesture / Escape History ---
const TAB_ORDER = ['dashboard', 'calendar', 'tasks', 'templates'];
let activeTabId = 'dashboard';

function normalizeTabId(rawTab) {
    if (!rawTab) return '';
    const base = String(rawTab).replace(/^#/, '').split('-')[0].trim();
    if (base === 'analytics') return 'calendar'; // Legacy V7 hash compatibility
    return TAB_ORDER.includes(base) ? base : '';
}

function resolveInitialTab() {
    const fromHash = normalizeTabId(window.location.hash);
    if (fromHash) return fromHash;
    const fromStorage = normalizeTabId(localStorage.getItem('timeLedgerActiveTab'));
    if (fromStorage) return fromStorage;
    return 'dashboard';
}

function pushModalHistory(modalName) {
    if (!history.state || history.state.modal !== modalName) {
        history.pushState({ tab: activeTabId, modal: modalName }, '', `#${activeTabId}-${modalName}`);
    }
}

function closeTopModal(fromPopState = false) {
    if (typeof isPushModalOpen !== 'undefined' && isPushModalOpen) {
        closePushChecklistModal(fromPopState);
        return true;
    }
    if (typeof activeChecklistModalState !== 'undefined' && activeChecklistModalState) {
        closeBlockChecklistModal(fromPopState);
        return true;
    }
    if (typeof activeLogDetailId !== 'undefined' && activeLogDetailId) {
        closeLogDetailModal(fromPopState);
        return true;
    }
    if (typeof activeTemplateDetailId !== 'undefined' && activeTemplateDetailId) {
        closeTemplateDetailModal(fromPopState);
        return true;
    }
    if (typeof activeBreakdownModalCatId !== 'undefined' && activeBreakdownModalCatId) {
        closeCategoryBreakdownModal(fromPopState);
        return true;
    }
    if (typeof activeDayInspectorDateStr !== 'undefined' && activeDayInspectorDateStr) {
        closeDayInspectorModal(fromPopState);
        return true;
    }
    return false;
}

function switchTab(tabId, pushHistory = true, slideDirection = null, forceApply = false) {
    tabId = normalizeTabId(tabId) || 'dashboard';

    const isChangingTab = (tabId !== activeTabId);

    TAB_ORDER.forEach(t => {
        const sec = document.getElementById(`tab-${t}`);
        const btn = document.getElementById(`btn-${t}`);
        if (sec) {
            sec.classList.add('hidden');
            sec.classList.remove('tab-slide-from-right', 'tab-slide-from-left');
        }
        if (btn) btn.classList.remove('active');
    });

    const targetSec = document.getElementById(`tab-${tabId}`);
    const targetBtn = document.getElementById(`btn-${tabId}`);
    if (targetSec) {
        targetSec.classList.remove('hidden');
        if (slideDirection === 'next') {
            targetSec.classList.add('tab-slide-from-right');
        } else if (slideDirection === 'prev') {
            targetSec.classList.add('tab-slide-from-left');
        }
    }
    if (targetBtn) targetBtn.classList.add('active');

    localStorage.setItem('timeLedgerActiveTab', tabId);

    if (pushHistory && isChangingTab) {
        history.pushState({ tab: tabId, modal: null }, '', `#${tabId}`);
    }

    activeTabId = tabId;

    if (isChangingTab && !forceApply) {
        window.scrollTo({ top: 0, behavior: 'instant' });
    }

    if (tabId === 'calendar') {
        renderCalendarMatrix();
    } else if (tabId === 'tasks') {
        switchTasksSubtab(activeTasksSubtab || 'action', false);
    }
}

function switchTasksSubtab(subtab, savePref = true) {
    activeTasksSubtab = (subtab === 'packs') ? 'packs' : 'action';
    if (savePref) {
        localStorage.setItem('timeLedgerTasksSubtab', activeTasksSubtab);
    }
    const actionBtn = document.getElementById('subbtn-action-tasks');
    const packsBtn = document.getElementById('subbtn-checklist-packs');
    const actionPanel = document.getElementById('tasksSubtab-action');
    const packsPanel = document.getElementById('tasksSubtab-packs');

    if (actionBtn) actionBtn.classList.toggle('active', activeTasksSubtab === 'action');
    if (packsBtn) packsBtn.classList.toggle('active', activeTasksSubtab === 'packs');
    if (actionPanel) actionPanel.classList.toggle('hidden', activeTasksSubtab !== 'action');
    if (packsPanel) packsPanel.classList.toggle('hidden', activeTasksSubtab !== 'packs');

    if (activeTasksSubtab === 'packs') {
        renderChecklistPacksList();
        renderPackDraftItems();
    } else {
        renderTaskQueueList();
    }
}

window.addEventListener('popstate', (event) => {
    if (closeTopModal(true)) return;
    const targetTab = (event.state && event.state.tab)
        ? normalizeTabId(event.state.tab) || 'dashboard'
        : resolveInitialTab();
    switchTab(targetTab, false);
});

document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
        closeTopModal(false);
    }
});

// ==========================================================================
// MIDDLE-SCREEN MOBILE SWIPE NAVIGATION (EDGE-SAFE & SCROLL-SAFE)
// ==========================================================================

(function initMobileTabSwipe() {
    const EDGE_SAFE_PX = 35;
    const MIN_SWIPE_PX = 70;
    const HORIZONTAL_RATIO = 1.8;
    const MAX_SWIPE_MS = 750;

    let swipeStart = null;

    function isInsideHorizontalScroller(target) {
        let el = target;
        while (el && el !== document.body) {
            const style = window.getComputedStyle(el);
            const overflowX = style ? style.overflowX : '';
            if ((overflowX === 'auto' || overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 6) {
                return true;
            }
            el = el.parentElement;
        }
        return false;
    }

    document.addEventListener('touchstart', (e) => {
        if (!e.touches || e.touches.length !== 1) {
            swipeStart = null;
            return;
        }
        if (document.querySelector('.modal-backdrop:not(.hidden)')) {
            swipeStart = null;
            return;
        }

        const touch = e.touches[0];
        if (touch.clientX < EDGE_SAFE_PX || touch.clientX > window.innerWidth - EDGE_SAFE_PX) {
            swipeStart = null;
            return;
        }

        const target = e.target;
        if (!target || target.closest('input, textarea, select, .drag-handle, .split-slider, .modal-backdrop, .app-header, [data-no-swipe]')) {
            swipeStart = null;
            return;
        }
        if (isInsideHorizontalScroller(target)) {
            swipeStart = null;
            return;
        }

        swipeStart = {
            x: touch.clientX,
            y: touch.clientY,
            time: Date.now()
        };
    }, { passive: true });

    document.addEventListener('touchcancel', () => {
        swipeStart = null;
    }, { passive: true });

    document.addEventListener('touchend', (e) => {
        if (!swipeStart || !e.changedTouches || e.changedTouches.length !== 1) {
            swipeStart = null;
            return;
        }

        const touch = e.changedTouches[0];
        const dx = touch.clientX - swipeStart.x;
        const dy = touch.clientY - swipeStart.y;
        const dt = Date.now() - swipeStart.time;
        swipeStart = null;

        if (dt > MAX_SWIPE_MS) return;
        if (Math.abs(dx) < MIN_SWIPE_PX) return;
        if (Math.abs(dx) < Math.abs(dy) * HORIZONTAL_RATIO) return;

        const currentIdx = TAB_ORDER.indexOf(activeTabId);
        if (currentIdx === -1) return;

        if (dx < 0 && currentIdx < TAB_ORDER.length - 1) {
            triggerHaptic(10);
            switchTab(TAB_ORDER[currentIdx + 1], true, 'next');
        } else if (dx > 0 && currentIdx > 0) {
            triggerHaptic(10);
            switchTab(TAB_ORDER[currentIdx - 1], true, 'prev');
        }
    }, { passive: true });
})();

// ==========================================================================
// HYBRID DATE SWITCHER (TAB 1) & 3-MODE CALENDAR / INSPECTOR
// ==========================================================================

function setActiveViewDate(dateStr) {
    const todayStr = getLocalDateKey();
    if (!dateStr || dateStr === todayStr) {
        activeViewDateStr = '';
    } else {
        activeViewDateStr = dateStr;
    }
    closeQuickCheckForm();
    renderTodayBanner();
    renderTodayChecklists();
}

function stepActiveViewDate(deltaDays) {
    const nextKey = shiftDateKey(getEffectiveViewDateStr(), deltaDays);
    setActiveViewDate(nextKey);
}

function resetActiveViewDateToToday() {
    setActiveViewDate('');
}

function setCalendarViewMode(mode) {
    if (mode === 'map' || mode === 'checklists') {
        calendarViewMode = mode;
    } else {
        calendarViewMode = 'discipline';
        selectedDatesSet.clear();
    }
    localStorage.setItem('timeLedgerCalMode', calendarViewMode);
    renderCalendarMatrix();
}

function openDayInspectorModal(dateStr) {
    if (!dateStr) return;
    activeDayInspectorDateStr = dateStr;
    const modal = document.getElementById('dayInspectorModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderDayInspectorModalContent();
    pushModalHistory('dayInspector');
}

function closeDayInspectorModal(fromPopState = false) {
    activeDayInspectorDateStr = null;
    const modal = document.getElementById('dayInspectorModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'dayInspector') {
        history.back();
    }
}

function handleDayInspectorBackdropClick(event) {
    if (event.target && event.target.id === 'dayInspectorModal') {
        closeDayInspectorModal();
    }
}

function stepDayInspectorDate(deltaDays) {
    if (!activeDayInspectorDateStr) return;
    activeDayInspectorDateStr = shiftDateKey(activeDayInspectorDateStr, deltaDays);
    renderDayInspectorModalContent();
}

function openInspectorDateInTodayTab() {
    if (!activeDayInspectorDateStr) return;
    const targetDate = activeDayInspectorDateStr;
    closeDayInspectorModal();
    setActiveViewDate(targetDate);
    switchTab('dashboard');
}

function prefillLogFromDayInspector(dateStr, startTime, endTime, categoryId, fallbackLabel, blockId) {
    let resolvedLabel = fallbackLabel;
    const tplId = appData.dayMappings[dateStr];
    if (tplId && blockId) {
        const tpl = appData.templates.find(t => t.id === tplId);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === blockId) : null;
        if (block && block.label) resolvedLabel = block.label;
    }

    closeDayInspectorModal();
    setActiveViewDate(dateStr);
    switchTab('dashboard');
    prefillLogFromBlock(dateStr, startTime, endTime, categoryId, resolvedLabel, blockId);
}

function prefillBlankLogForDate(dateStr) {
    closeDayInspectorModal();
    setActiveViewDate(dateStr);
    switchTab('dashboard');

    editingTaskId = null;
    isLogPrefilledFromSchedule = false;
    setLogFormEditMode(false);

    const dayLogs = getTasksForDate(dateStr).filter(t => {
        const f = new Date(t.from).getTime();
        const to = new Date(t.to).getTime();
        return !isNaN(f) && !isNaN(to) && to > f;
    });

    let fromVal = `${dateStr}T09:00`;
    let toVal = `${dateStr}T10:00`;

    if (dayLogs.length > 0) {
        const latestOnDay = dayLogs[dayLogs.length - 1];
        const latestEnd = new Date(latestOnDay.to);
        if (getLocalDateKey(latestEnd) === dateStr) {
            fromVal = toLocalDatetimeString(latestEnd);
            const plusOneHr = new Date(latestEnd.getTime() + 3600000);
            toVal = toLocalDatetimeString(plusOneHr);
        }
    }

    document.getElementById('logFromTime').value = fromVal;
    document.getElementById('logToTime').value = toVal;
    document.getElementById('logTitle').value = '';
    document.getElementById('logNote').value = '';

    const splitToggle = document.getElementById('enableSplitToggle');
    const splitSection = document.getElementById('splitSection');
    if (splitToggle) splitToggle.checked = false;
    if (splitSection) splitSection.classList.add('hidden');

    showLogContextBanner(`📅 Logging new time block for ${formatDateKeyReadable(dateStr)}.`, false);
    document.getElementById('logSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('logTitle').focus();
}

function editLogFromDayInspector(taskId) {
    closeDayInspectorModal();
    editLoggedTask(taskId);
}

// ==========================================================================
// GUARDRAIL SLIP PROMPT HELPER & AVOID RULE TOGGLERS
// ==========================================================================

function promptForAvoidSlipNote(itemTitle, weight) {
    const wLabel = formatWeightBadge(weight);
    const note = prompt(
        `Record slip for "${itemTitle}" (${wLabel} weight)?\n\nOptional trigger note for future analysis (leave blank & click OK to record, or Cancel to keep Clean):`,
        ''
    );
    return note; // null if cancelled, string (possibly empty) if confirmed
}

function toggleAdHocAvoidSlip(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const item = list.find(it => it.id === itemId);
    if (!item) return;

    if (item.slipped) {
        item.slipped = false;
        item.slipNote = '';
        saveData();
        showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
    } else {
        const note = promptForAvoidSlipNote(item.title, getItemWeight(item));
        if (note === null) return;
        item.slipped = true;
        item.slipNote = note.trim();
        saveData();
        showQuickToast(`⚠️ Recorded slip on "${item.title}"`);
    }
}

function togglePackAvoidSlip(packId, itemId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !Array.isArray(pack.items)) return;
    const item = pack.items.find(it => it.id === itemId);
    if (!item) return;

    if (!Array.isArray(item.slippedDates)) item.slippedDates = [];
    if (!item.slipNotes || typeof item.slipNotes !== 'object') item.slipNotes = {};

    if (item.slippedDates.includes(dateStr)) {
        item.slippedDates = item.slippedDates.filter(d => d !== dateStr);
        delete item.slipNotes[dateStr];
        saveData();
        showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
    } else {
        const note = promptForAvoidSlipNote(item.title, getItemWeight(item));
        if (note === null) return;
        item.slippedDates.push(dateStr);
        if (note.trim()) item.slipNotes[dateStr] = note.trim();
        saveData();
        showQuickToast(`⚠️ Recorded slip on "${item.title}"`);
    }
}

function toggleBlockAvoidSlip(tplId, blockId, chkId, dateStr) {
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl || !tpl.blocks) return;
    const block = tpl.blocks.find(b => b.id === blockId);
    if (!block || !block.checklist) return;
    const item = block.checklist.find(c => c.id === chkId);
    if (!item) return;

    if (!Array.isArray(item.slippedDates)) item.slippedDates = [];
    if (!item.slipNotes || typeof item.slipNotes !== 'object') item.slipNotes = {};

    if (item.slippedDates.includes(dateStr)) {
        item.slippedDates = item.slippedDates.filter(d => d !== dateStr);
        delete item.slipNotes[dateStr];
        saveData();
        showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
    } else {
        const note = promptForAvoidSlipNote(item.title, getItemWeight(item));
        if (note === null) return;
        item.slippedDates.push(dateStr);
        if (note.trim()) item.slipNotes[dateStr] = note.trim();
        saveData();
        showQuickToast(`⚠️ Recorded slip on "${item.title}"`);
    }
}

// ==========================================================================
// AUTO-SURFACED DUE / OVERDUE ACTION TASKS TWO-WAY SYNC
// ==========================================================================

function toggleActionTaskFromChecklist(taskId, dateStr) {
    const task = (appData.tasksQueue || []).find(t => t.id === taskId);
    if (!task) return;

    if (!task.completed) {
        if (editingQueueTaskId === taskId) cancelQueueTaskEdit();
        const todayStr = getLocalDateKey();
        const stamp = (!dateStr || dateStr === todayStr)
            ? toLocalDatetimeString(new Date())
            : `${dateStr}T12:00`;

        task.completed = true;
        task.completedAt = stamp;

        const taskTitle = task.title || task.text;
        const subId = task.subcategoryId || 'sub_general';
        appData.tasks.push({
            id: 'log_' + Date.now(),
            sourceTaskId: task.id,
            categoryId: task.categoryId,
            subcategoryId: subId,
            from: stamp,
            to: stamp,
            title: `[Completed Task] ${taskTitle}`,
            note: task.description || '',
            splits: [{ categoryId: task.categoryId, subcategoryId: subId, percentage: 100 }]
        });
        saveData();
        showQuickToast(`✅ Completed "${taskTitle}"`);
    } else {
        task.completed = false;
        task.completedAt = null;
        // Remove the auto-generated point-in-time completion marker log
        appData.tasks = (appData.tasks || []).filter(t => !(t.sourceTaskId === task.id && t.from === t.to));
        saveData();
        showQuickToast(`↩ Reopened "${task.title || task.text}"`);
    }
}

function jumpToEditActionTask(taskId) {
    switchTab('tasks');
    switchTasksSubtab('action');
    editQueueTask(taskId);
}

// ==========================================================================
// ON-THE-GO QUICK CHECKS (TODAY TAB & DAY INSPECTOR MODAL)
// ==========================================================================

let editingAdHocState = null; // { dateStr, itemId }

function toggleQuickCheckForm() {
    const box = document.getElementById('quickCheckEntryBox');
    if (!box) return;
    if (!box.classList.contains('hidden') && !editingAdHocState) {
        closeQuickCheckForm();
        return;
    }
    editingAdHocState = null;
    document.getElementById('quickCheckTitle').value = '';
    document.getElementById('quickCheckDesc').value = '';
    if (document.getElementById('quickCheckKind')) document.getElementById('quickCheckKind').value = 'do';
    if (document.getElementById('quickCheckWeight')) document.getElementById('quickCheckWeight').value = '1';
    document.getElementById('quickCheckDisciplineToggle').checked = true;
    const saveBtn = box.querySelector('.btn-success');
    if (saveBtn) saveBtn.innerText = 'Add Quick Check ✓';
    box.classList.remove('hidden');
    document.getElementById('quickCheckTitle').focus();
}

function closeQuickCheckForm() {
    const box = document.getElementById('quickCheckEntryBox');
    if (box) box.classList.add('hidden');
    editingAdHocState = null;
    const tEl = document.getElementById('quickCheckTitle');
    const dEl = document.getElementById('quickCheckDesc');
    const kEl = document.getElementById('quickCheckKind');
    const wEl = document.getElementById('quickCheckWeight');
    const cEl = document.getElementById('quickCheckDisciplineToggle');
    if (tEl) tEl.value = '';
    if (dEl) dEl.value = '';
    if (kEl) kEl.value = 'do';
    if (wEl) wEl.value = '1';
    if (cEl) cEl.checked = true;
}

function saveQuickCheckItem() {
    const titleEl = document.getElementById('quickCheckTitle');
    const descEl = document.getElementById('quickCheckDesc');
    const kindEl = document.getElementById('quickCheckKind');
    const weightEl = document.getElementById('quickCheckWeight');
    const discEl = document.getElementById('quickCheckDisciplineToggle');
    if (!titleEl) return;

    const title = titleEl.value.trim();
    const description = descEl ? descEl.value.trim() : '';
    const kind = (kindEl && kindEl.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightEl ? weightEl.value : 1);
    const countInDiscipline = discEl ? discEl.checked : true;

    if (!title) {
        alert('Please enter a quick check title.');
        return;
    }

    ensureChecklistCollections(appData);

    if (editingAdHocState) {
        const list = appData.adHocChecklists[editingAdHocState.dateStr] || [];
        const target = list.find(it => it.id === editingAdHocState.itemId);
        if (target) {
            target.title = title;
            target.description = description;
            target.kind = kind;
            target.weight = weight;
            target.countInDiscipline = countInDiscipline;
        }
        closeQuickCheckForm();
        saveData();
        showQuickToast('✅ Quick check updated');
    } else {
        const dateStr = getEffectiveViewDateStr();
        if (!Array.isArray(appData.adHocChecklists[dateStr])) {
            appData.adHocChecklists[dateStr] = [];
        }
        appData.adHocChecklists[dateStr].push({
            id: 'adhoc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            done: false,
            slipped: false,
            slipNote: '',
            countInDiscipline
        });
        closeQuickCheckForm();
        saveData();
        showQuickToast(`⚡ Added to ${dateStr}`);
    }
}

function editAdHocChecklistItem(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const item = list.find(it => it.id === itemId);
    if (!item) return;

    editingAdHocState = { dateStr, itemId };
    const box = document.getElementById('quickCheckEntryBox');
    if (!box) return;
    document.getElementById('quickCheckTitle').value = item.title || '';
    document.getElementById('quickCheckDesc').value = item.description || '';
    if (document.getElementById('quickCheckKind')) document.getElementById('quickCheckKind').value = getItemKind(item);
    if (document.getElementById('quickCheckWeight')) document.getElementById('quickCheckWeight').value = String(getItemWeight(item));
    document.getElementById('quickCheckDisciplineToggle').checked = (item.countInDiscipline !== false);
    const saveBtn = box.querySelector('.btn-success');
    if (saveBtn) saveBtn.innerText = 'Update Quick Check ✓';
    box.classList.remove('hidden');
    document.getElementById('quickCheckTitle').focus();
}

function toggleAdHocChecklistItem(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const item = list.find(it => it.id === itemId);
    if (!item) return;
    item.done = !item.done;
    saveData();
}

function toggleAdHocItemDiscipline(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const item = list.find(it => it.id === itemId);
    if (!item) return;
    item.countInDiscipline = (item.countInDiscipline === false) ? true : false;
    saveData();
}

function deleteAdHocChecklistItem(dateStr, itemId) {
    if (!confirm('Delete this quick check item?')) return;
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    appData.adHocChecklists[dateStr] = list.filter(it => it.id !== itemId);
    if (appData.adHocChecklists[dateStr].length === 0) {
        delete appData.adHocChecklists[dateStr];
    }
    if (editingAdHocState && editingAdHocState.dateStr === dateStr && editingAdHocState.itemId === itemId) {
        closeQuickCheckForm();
    }
    saveData();
}

function toggleInspectorQuickCheckForm(forceShow = null) {
    const box = document.getElementById('inspectorQuickCheckBox');
    if (!box) return;
    const shouldShow = (forceShow === null) ? box.classList.contains('hidden') : Boolean(forceShow);
    box.classList.toggle('hidden', !shouldShow);
    if (shouldShow) {
        const titleEl = document.getElementById('inspectorQuickCheckTitle');
        if (titleEl) titleEl.focus();
    }
}

function saveInspectorQuickCheckItem(dateStr) {
    const titleEl = document.getElementById('inspectorQuickCheckTitle');
    const descEl = document.getElementById('inspectorQuickCheckDesc');
    const kindEl = document.getElementById('inspectorQuickCheckKind');
    const weightEl = document.getElementById('inspectorQuickCheckWeight');
    const discEl = document.getElementById('inspectorQuickCheckDiscipline');
    if (!titleEl) return;

    const title = titleEl.value.trim();
    const description = descEl ? descEl.value.trim() : '';
    const kind = (kindEl && kindEl.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightEl ? weightEl.value : 1);
    const countInDiscipline = discEl ? discEl.checked : true;

    if (!title) {
        alert('Please enter a quick check title.');
        return;
    }

    ensureChecklistCollections(appData);
    if (!Array.isArray(appData.adHocChecklists[dateStr])) {
        appData.adHocChecklists[dateStr] = [];
    }
    appData.adHocChecklists[dateStr].push({
        id: 'adhoc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
        title,
        description,
        kind,
        weight,
        done: false,
        slipped: false,
        slipNote: '',
        countInDiscipline
    });
    saveData();
    showQuickToast(`⚡ Quick check added to ${dateStr}`);
}

// ==========================================================================
// INDEPENDENT CHECKLIST PACKS BUILDER (WITH PER-ITEM MIXED SCHEDULES & WEIGHTS)
// ==========================================================================

let editingPackId = null;
let currentPackWeekdays = [new Date().getDay()];
let currentPackDraftItems = [];
let editingDraftPackItemId = null;
let currentPackItemWeekdays = [new Date().getDay()];

function syncPackColorText(val) {
    const hexEl = document.getElementById('packColorHex');
    if (hexEl) hexEl.value = val;
}

function syncPackColorPicker(val) {
    if (/^#([0-9A-F]{3}){1,2}$/i.test(val)) {
        const pickEl = document.getElementById('packColor');
        if (pickEl) pickEl.value = val;
    }
}

function renderPackWeekdayPills() {
    document.querySelectorAll('#packWeekdayPicker .weekday-pill').forEach(btn => {
        const dayNum = Number(btn.dataset.day);
        btn.classList.toggle('active', currentPackWeekdays.includes(dayNum));
    });
}

function togglePackWeekday(dayNum) {
    const d = Number(dayNum);
    if (currentPackWeekdays.includes(d)) {
        currentPackWeekdays = currentPackWeekdays.filter(x => x !== d);
    } else {
        currentPackWeekdays.push(d);
    }
    renderPackWeekdayPills();
}

function handlePackIntervalWeeksChange() {
    const iv = parseInt(document.getElementById('packIntervalWeeks')?.value, 10) || 1;
    const wrap = document.getElementById('packStartWeekOffsetWrap');
    if (wrap) wrap.classList.toggle('hidden', iv <= 1);
}

function handlePackScheduleTypeChange() {
    const typeEl = document.getElementById('packScheduleType');
    if (!typeEl) return;
    const type = typeEl.value;

    const weeklyBox = document.getElementById('packWeeklyOptions');
    const everyNBox = document.getElementById('packEveryNDaysOptions');
    const monthlyBox = document.getElementById('packMonthlyOptions');

    if (weeklyBox) weeklyBox.classList.toggle('hidden', type !== 'weekly');
    if (everyNBox) everyNBox.classList.toggle('hidden', type !== 'every_n_days');
    if (monthlyBox) monthlyBox.classList.toggle('hidden', type !== 'monthly');
    handlePackIntervalWeeksChange();
}

// --- Per-Item Schedule Override Controls inside Pack Item Builder ---
function renderPackItemWeekdayPills() {
    document.querySelectorAll('#packItemWeekdayPicker .weekday-pill').forEach(btn => {
        const dayNum = Number(btn.dataset.day);
        btn.classList.toggle('active', currentPackItemWeekdays.includes(dayNum));
    });
}

function togglePackItemWeekday(dayNum) {
    const d = Number(dayNum);
    if (currentPackItemWeekdays.includes(d)) {
        currentPackItemWeekdays = currentPackItemWeekdays.filter(x => x !== d);
    } else {
        currentPackItemWeekdays.push(d);
    }
    renderPackItemWeekdayPills();
}

function handlePackItemIntervalWeeksChange() {
    const iv = parseInt(document.getElementById('packItemIntervalWeeks')?.value, 10) || 1;
    const wrap = document.getElementById('packItemStartWeekOffsetWrap');
    if (wrap) wrap.classList.toggle('hidden', iv <= 1);
}

function handlePackItemScheduleTypeChange() {
    const typeEl = document.getElementById('packItemScheduleType');
    if (!typeEl) return;
    const type = typeEl.value;

    const weeklyBox = document.getElementById('packItemWeeklyOptions');
    const everyNBox = document.getElementById('packItemEveryNDaysOptions');
    const monthlyBox = document.getElementById('packItemMonthlyOptions');

    if (weeklyBox) weeklyBox.classList.toggle('hidden', type !== 'weekly');
    if (everyNBox) everyNBox.classList.toggle('hidden', type !== 'every_n_days');
    if (monthlyBox) monthlyBox.classList.toggle('hidden', type !== 'monthly');
    handlePackItemIntervalWeeksChange();
}

function togglePackItemCustomSchedule(enabled) {
    const box = document.getElementById('packItemScheduleOverrideBox');
    if (box) box.classList.toggle('hidden', !enabled);
    if (enabled) {
        renderPackItemWeekdayPills();
        handlePackItemScheduleTypeChange();
    }
}

function openPackItemEntryBox(editItemId = null) {
    const box = document.getElementById('packItemEntryBox');
    const titleInp = document.getElementById('packItemTitle');
    const descInp = document.getElementById('packItemDesc');
    const kindSel = document.getElementById('packItemKind');
    const weightInp = document.getElementById('packItemWeight');
    const discToggle = document.getElementById('packItemDisciplineToggle');
    const customSchToggle = document.getElementById('packItemCustomScheduleToggle');
    const saveBtn = document.getElementById('savePackItemBtn');
    if (!box || !titleInp) return;

    box.classList.remove('hidden');
    if (editItemId) {
        const item = currentPackDraftItems.find(it => it.id === editItemId);
        if (item) {
            editingDraftPackItemId = editItemId;
            titleInp.value = item.title || '';
            descInp.value = item.description || '';
            if (kindSel) kindSel.value = getItemKind(item);
            if (weightInp) weightInp.value = String(getItemWeight(item));
            if (discToggle) discToggle.checked = (item.countInDiscipline !== false);

            const hasCustom = Boolean(item.schedule && item.schedule.type);
            if (customSchToggle) customSchToggle.checked = hasCustom;

            if (hasCustom) {
                const isch = item.schedule;
                if (document.getElementById('packItemScheduleType')) {
                    document.getElementById('packItemScheduleType').value = isch.type || 'weekly';
                }
                currentPackItemWeekdays = Array.isArray(isch.weekdays) ? isch.weekdays.map(Number) : [new Date().getDay()];
                if (document.getElementById('packItemIntervalWeeks')) {
                    document.getElementById('packItemIntervalWeeks').value = String(isch.intervalWeeks || 1);
                }
                if (document.getElementById('packItemStartWeekOffset')) {
                    document.getElementById('packItemStartWeekOffset').value = String(isch.startWeekOffset || 0);
                }
                if (document.getElementById('packItemIntervalDays')) {
                    document.getElementById('packItemIntervalDays').value = String(isch.intervalDays || 2);
                }
                if (document.getElementById('packItemMonthDays')) {
                    document.getElementById('packItemMonthDays').value = Array.isArray(isch.monthDays) ? isch.monthDays.join(', ') : '';
                }
            } else {
                currentPackItemWeekdays = [new Date().getDay()];
                if (document.getElementById('packItemScheduleType')) document.getElementById('packItemScheduleType').value = 'weekly';
                if (document.getElementById('packItemIntervalWeeks')) document.getElementById('packItemIntervalWeeks').value = '2';
                if (document.getElementById('packItemStartWeekOffset')) document.getElementById('packItemStartWeekOffset').value = '0';
                if (document.getElementById('packItemIntervalDays')) document.getElementById('packItemIntervalDays').value = '2';
                if (document.getElementById('packItemMonthDays')) document.getElementById('packItemMonthDays').value = '';
            }

            togglePackItemCustomSchedule(hasCustom);
            if (saveBtn) saveBtn.innerText = 'Update Entry ✓';
        }
    } else {
        editingDraftPackItemId = null;
        titleInp.value = '';
        descInp.value = '';
        if (kindSel) kindSel.value = 'do';
        if (weightInp) weightInp.value = '1';
        if (discToggle) discToggle.checked = true;
        if (customSchToggle) customSchToggle.checked = false;
        currentPackItemWeekdays = [new Date().getDay()];
        if (document.getElementById('packItemScheduleType')) document.getElementById('packItemScheduleType').value = 'weekly';
        if (document.getElementById('packItemIntervalWeeks')) document.getElementById('packItemIntervalWeeks').value = '2';
        if (document.getElementById('packItemStartWeekOffset')) document.getElementById('packItemStartWeekOffset').value = '0';
        if (document.getElementById('packItemIntervalDays')) document.getElementById('packItemIntervalDays').value = '2';
        if (document.getElementById('packItemMonthDays')) document.getElementById('packItemMonthDays').value = '';
        togglePackItemCustomSchedule(false);
        if (saveBtn) saveBtn.innerText = 'Add Entry ✓';
    }
    titleInp.focus();
}

function closePackItemEntryBox() {
    const box = document.getElementById('packItemEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftPackItemId = null;
    const tEl = document.getElementById('packItemTitle');
    const dEl = document.getElementById('packItemDesc');
    const kEl = document.getElementById('packItemKind');
    const wEl = document.getElementById('packItemWeight');
    const cEl = document.getElementById('packItemDisciplineToggle');
    const sEl = document.getElementById('packItemCustomScheduleToggle');
    if (tEl) tEl.value = '';
    if (dEl) dEl.value = '';
    if (kEl) kEl.value = 'do';
    if (wEl) wEl.value = '1';
    if (cEl) cEl.checked = true;
    if (sEl) sEl.checked = false;
    togglePackItemCustomSchedule(false);
}

function saveDraftPackItem() {
    const titleInp = document.getElementById('packItemTitle');
    const descInp = document.getElementById('packItemDesc');
    const kindSel = document.getElementById('packItemKind');
    const weightInp = document.getElementById('packItemWeight');
    const discToggle = document.getElementById('packItemDisciplineToggle');
    const customSchToggle = document.getElementById('packItemCustomScheduleToggle');
    if (!titleInp) return;

    const title = titleInp.value.trim();
    const description = descInp ? descInp.value.trim() : '';
    const kind = (kindSel && kindSel.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightInp ? weightInp.value : 1);
    const countInDiscipline = discToggle ? discToggle.checked : true;

    if (!title) {
        alert('Please enter a checklist item title.');
        return;
    }

    const existing = editingDraftPackItemId
        ? currentPackDraftItems.find(it => it.id === editingDraftPackItemId)
        : null;

    let itemSchedule = null;
    if (customSchToggle && customSchToggle.checked) {
        const sType = document.getElementById('packItemScheduleType')?.value || 'weekly';
        let monthDays = [];
        if (sType === 'weekly' && currentPackItemWeekdays.length === 0) {
            alert('Please select at least one weekday for this item\'s custom schedule.');
            return;
        }
        if (sType === 'monthly') {
            const raw = (document.getElementById('packItemMonthDays')?.value || '').trim();
            monthDays = Array.from(new Set(
                raw.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n >= 1 && n <= 31)
            )).sort((a, b) => a - b);
            if (monthDays.length === 0) {
                alert('Please enter valid days of the month (1–31) for this item\'s custom schedule.');
                return;
            }
        }
        const ivWeeks = Math.max(1, parseInt(document.getElementById('packItemIntervalWeeks')?.value, 10) || 1);
        const startWeekOffset = ivWeeks > 1
            ? (parseInt(document.getElementById('packItemStartWeekOffset')?.value, 10) || 0)
            : 0;
        const preservedStart = (existing && existing.schedule && existing.schedule.startDate)
            ? existing.schedule.startDate
            : getLocalDateKey();

        itemSchedule = {
            type: sType,
            weekdays: [...currentPackItemWeekdays],
            intervalWeeks: ivWeeks,
            startWeekOffset,
            intervalDays: Math.max(1, parseInt(document.getElementById('packItemIntervalDays')?.value, 10) || 2),
            monthDays,
            startDate: sType === 'manual' ? '' : preservedStart
        };
    }

    if (existing) {
        existing.title = title;
        existing.description = description;
        existing.kind = kind;
        existing.weight = weight;
        existing.countInDiscipline = countInDiscipline;
        existing.schedule = itemSchedule;
    } else {
        currentPackDraftItems.push({
            id: 'pi_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            schedule: itemSchedule,
            createdAt: getLocalDateKey(),
            completedDates: [],
            slippedDates: [],
            slipNotes: {}
        });
    }

    closePackItemEntryBox();
    renderPackDraftItems();
}

function toggleDraftPackItemDiscipline(itemId) {
    const item = currentPackDraftItems.find(it => it.id === itemId);
    if (!item) return;
    item.countInDiscipline = (item.countInDiscipline === false) ? true : false;
    renderPackDraftItems();
}

function deleteDraftPackItem(itemId) {
    if (!confirm('Remove this checklist item from the pack?')) return;
    currentPackDraftItems = currentPackDraftItems.filter(it => it.id !== itemId);
    if (editingDraftPackItemId === itemId) closePackItemEntryBox();
    renderPackDraftItems();
}

function resetChecklistPackForm() {
    editingPackId = null;
    currentPackWeekdays = [new Date().getDay()];
    currentPackDraftItems = [];
    closePackItemEntryBox();

    const form = document.getElementById('checklistPackForm');
    if (form) form.reset();

    syncPackColorText('#10b981');
    const colorEl = document.getElementById('packColor');
    if (colorEl) colorEl.value = '#10b981';

    const typeEl = document.getElementById('packScheduleType');
    if (typeEl) typeEl.value = 'weekly';
    const ivWeeksEl = document.getElementById('packIntervalWeeks');
    if (ivWeeksEl) ivWeeksEl.value = '1';
    const offsetEl = document.getElementById('packStartWeekOffset');
    if (offsetEl) offsetEl.value = '0';
    const ivDaysEl = document.getElementById('packIntervalDays');
    if (ivDaysEl) ivDaysEl.value = '2';

    const formTitle = document.getElementById('packFormTitle');
    if (formTitle) formTitle.innerText = '📋 Create Checklist Pack';
    const submitBtn = document.getElementById('packSubmitBtn');
    if (submitBtn) submitBtn.innerText = 'Save Checklist Pack';
    const cancelBtn = document.getElementById('cancelPackEditBtn');
    if (cancelBtn) cancelBtn.classList.add('hidden');

    handlePackScheduleTypeChange();
    renderPackWeekdayPills();
    renderPackDraftItems();
}

function cancelChecklistPackEdit() {
    resetChecklistPackForm();
}

function handleChecklistPackSubmit(e) {
    e.preventDefault();
    const name = document.getElementById('packName').value.trim();
    const color = document.getElementById('packColorHex').value.trim();
    const type = document.getElementById('packScheduleType').value;
    const categoryId = document.getElementById('packCategorySelect') ? document.getElementById('packCategorySelect').value : '';

    if (!name) return;
    if (!/^#([0-9A-F]{3}){1,2}$/i.test(color)) {
        alert('Invalid hex color format. Please use a valid hex code like #10b981.');
        return;
    }

    // Flush any unsaved inline pack item before submitting
    const pendingItemTitle = document.getElementById('packItemTitle') ? document.getElementById('packItemTitle').value.trim() : '';
    if (pendingItemTitle) {
        saveDraftPackItem();
    }

    if (currentPackDraftItems.length === 0) {
        alert('Please add at least one checklist item to this pack.');
        return;
    }

    const existingPack = editingPackId ? appData.checklistPacks.find(p => p.id === editingPackId) : null;
    const existingSpecificDates = (existingPack && existingPack.schedule && Array.isArray(existingPack.schedule.specificDates))
        ? [...existingPack.schedule.specificDates]
        : [];
    const existingExcluded = (existingPack && existingPack.schedule && Array.isArray(existingPack.schedule.excludedDates))
        ? [...existingPack.schedule.excludedDates]
        : [];

    if (type === 'weekly' && currentPackWeekdays.length === 0 && existingSpecificDates.length === 0) {
        alert('Please select at least one weekday (Mon–Sun), or switch the pack rule to Calendar-Mapped Only.');
        return;
    }

    let monthDays = [];
    if (type === 'monthly') {
        const raw = (document.getElementById('packMonthDays')?.value || '').trim();
        monthDays = raw.split(',')
            .map(s => parseInt(s.trim(), 10))
            .filter(n => !isNaN(n) && n >= 1 && n <= 31);
        monthDays = Array.from(new Set(monthDays)).sort((a, b) => a - b);
        if (monthDays.length === 0 && existingSpecificDates.length === 0) {
            alert('Please enter at least one valid day of the month (1–31), e.g. 1, 15.');
            return;
        }
    }

    ensureChecklistCollections(appData);

    const ivWeeks = Math.max(1, parseInt(document.getElementById('packIntervalWeeks')?.value, 10) || 1);
    const startWeekOffset = ivWeeks > 1
        ? (parseInt(document.getElementById('packStartWeekOffset')?.value, 10) || 0)
        : 0;

    // Auto-anchor Start Date to Today on creation (or preserve original startDate on edit)
    const preservedStartDate = (existingPack && existingPack.schedule && existingPack.schedule.startDate)
        ? existingPack.schedule.startDate
        : getLocalDateKey();

    const schedule = {
        type,
        weekdays: [...currentPackWeekdays],
        intervalWeeks: ivWeeks,
        startWeekOffset,
        intervalDays: Math.max(1, parseInt(document.getElementById('packIntervalDays')?.value, 10) || 2),
        monthDays,
        startDate: type === 'manual' ? '' : preservedStartDate,
        specificDates: existingSpecificDates,
        excludedDates: existingExcluded
    };

    const itemsToSave = currentPackDraftItems.map(it => ({
        ...it,
        kind: getItemKind(it),
        weight: getItemWeight(it),
        countInDiscipline: it.countInDiscipline !== false,
        schedule: (it.schedule && it.schedule.type) ? { ...it.schedule } : null,
        createdAt: it.createdAt || getLocalDateKey(),
        completedDates: Array.isArray(it.completedDates) ? [...it.completedDates] : [],
        slippedDates: Array.isArray(it.slippedDates) ? [...it.slippedDates] : [],
        slipNotes: (it.slipNotes && typeof it.slipNotes === 'object') ? { ...it.slipNotes } : {}
    }));

    if (existingPack) {
        existingPack.name = name;
        existingPack.color = color;
        existingPack.categoryId = categoryId;
        existingPack.schedule = schedule;
        existingPack.items = itemsToSave;
        showQuickToast(`✅ Updated pack "${name}"`);
    } else {
        appData.checklistPacks.push({
            id: 'pack_' + Date.now(),
            name,
            color,
            categoryId,
            schedule,
            items: itemsToSave
        });
        showQuickToast(`📋 Created pack "${name}"`);
    }

    resetChecklistPackForm();
    saveData();
}

function editChecklistPack(packId, focusItemId = null) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack) return;

    editingPackId = packId;
    const sch = pack.schedule || { type: 'manual' };

    document.getElementById('packName').value = pack.name || '';
    document.getElementById('packColor').value = pack.color || '#10b981';
    document.getElementById('packColorHex').value = pack.color || '#10b981';
    document.getElementById('packScheduleType').value = sch.type || 'manual';

    const catEl = document.getElementById('packCategorySelect');
    if (catEl) catEl.value = pack.categoryId || '';

    currentPackWeekdays = Array.isArray(sch.weekdays) ? sch.weekdays.map(Number) : [];
    const ivWeeksEl = document.getElementById('packIntervalWeeks');
    if (ivWeeksEl) ivWeeksEl.value = String(sch.intervalWeeks || 1);
    const offsetEl = document.getElementById('packStartWeekOffset');
    if (offsetEl) offsetEl.value = String(sch.startWeekOffset || 0);
    const ivDaysEl = document.getElementById('packIntervalDays');
    if (ivDaysEl) ivDaysEl.value = String(sch.intervalDays || 2);
    const monthDaysEl = document.getElementById('packMonthDays');
    if (monthDaysEl) monthDaysEl.value = Array.isArray(sch.monthDays) ? sch.monthDays.join(', ') : '';

    currentPackDraftItems = (pack.items || []).map(it => ({
        ...it,
        kind: getItemKind(it),
        weight: getItemWeight(it),
        countInDiscipline: it.countInDiscipline !== false,
        schedule: (it.schedule && it.schedule.type) ? { ...it.schedule } : null,
        completedDates: Array.isArray(it.completedDates) ? [...it.completedDates] : [],
        slippedDates: Array.isArray(it.slippedDates) ? [...it.slippedDates] : [],
        slipNotes: (it.slipNotes && typeof it.slipNotes === 'object') ? { ...it.slipNotes } : {}
    }));

    const formTitle = document.getElementById('packFormTitle');
    if (formTitle) formTitle.innerText = `✏️ Editing Pack: ${pack.name}`;
    const submitBtn = document.getElementById('packSubmitBtn');
    if (submitBtn) submitBtn.innerText = 'Update Checklist Pack ✓';
    const cancelBtn = document.getElementById('cancelPackEditBtn');
    if (cancelBtn) cancelBtn.classList.remove('hidden');

    handlePackScheduleTypeChange();
    renderPackWeekdayPills();
    closePackItemEntryBox();
    renderPackDraftItems();

    const panel = document.getElementById('checklistPackFormPanel');
    if (panel) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });

    if (focusItemId) {
        openPackItemEntryBox(focusItemId);
    } else {
        document.getElementById('packName').focus();
    }
}

function duplicateChecklistPack(packId) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack) return;

    const sch = pack.schedule || {};
    const todayKey = getLocalDateKey();
    const cloned = {
        id: 'pack_' + Date.now(),
        name: `${pack.name} (Copy)`,
        color: pack.color || '#10b981',
        categoryId: pack.categoryId || '',
        schedule: {
            ...sch,
            weekdays: Array.isArray(sch.weekdays) ? [...sch.weekdays] : [],
            monthDays: Array.isArray(sch.monthDays) ? [...sch.monthDays] : [],
            specificDates: [],
            excludedDates: [],
            startDate: sch.type === 'manual' ? '' : todayKey
        },
        items: (pack.items || []).map((it, idx) => ({
            ...it,
            id: `pi_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 5)}`,
            kind: getItemKind(it),
            weight: getItemWeight(it),
            countInDiscipline: it.countInDiscipline !== false,
            schedule: (it.schedule && it.schedule.type)
                ? { ...it.schedule, startDate: it.schedule.type === 'manual' ? '' : todayKey }
                : null,
            createdAt: todayKey,
            completedDates: [],
            slippedDates: [],
            slipNotes: {}
        }))
    };

    appData.checklistPacks.push(cloned);
    saveData();
    showQuickToast(`📋 Duplicated "${pack.name}"`);
}

function deleteChecklistPack(packId) {
    if (!confirm('Are you sure you want to delete this Checklist Pack?')) return;
    ensureChecklistCollections(appData);
    appData.checklistPacks = appData.checklistPacks.filter(p => p.id !== packId);
    if (editingPackId === packId) resetChecklistPackForm();
    if (activeChecklistModalState && activeChecklistModalState.mode === 'pack' && activeChecklistModalState.packId === packId) {
        closeBlockChecklistModal();
    }
    saveData();
}

function togglePackChecklistItem(packId, itemId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !Array.isArray(pack.items)) return;
    const item = pack.items.find(it => it.id === itemId);
    if (!item) return;

    if (!Array.isArray(item.completedDates)) item.completedDates = [];
    if (item.completedDates.includes(dateStr)) {
        item.completedDates = item.completedDates.filter(d => d !== dateStr);
    } else {
        item.completedDates.push(dateStr);
    }
    saveData();
}

function skipPackOnDate(packId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack) return;
    if (!pack.schedule) pack.schedule = { type: 'manual', specificDates: [], excludedDates: [] };
    if (!Array.isArray(pack.schedule.excludedDates)) pack.schedule.excludedDates = [];
    if (!pack.schedule.excludedDates.includes(dateStr)) {
        pack.schedule.excludedDates.push(dateStr);
    }
    saveData();
    showQuickToast(`Skipped "${pack.name}" for ${dateStr}`);
}

function unskipPackOnDate(packId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !pack.schedule || !Array.isArray(pack.schedule.excludedDates)) return;
    pack.schedule.excludedDates = pack.schedule.excludedDates.filter(d => d !== dateStr);
    saveData();
    showQuickToast(`Restored "${pack.name}" for ${dateStr}`);
}

function jumpToEditPackItem(packId, itemId) {
    switchTab('tasks');
    switchTasksSubtab('packs');
    editChecklistPack(packId, itemId);
}

function deletePackItemFromToday(packId, itemId) {
    if (!confirm('Remove this checklist item from the pack?')) return;
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !Array.isArray(pack.items)) return;
    pack.items = pack.items.filter(it => it.id !== itemId);
    saveData();
}

function openPackChecklistModal(packId, initialFilter = 'all') {
    activeChecklistModalState = { mode: 'pack', packId, filter: initialFilter };
    const modal = document.getElementById('blockChecklistModal');
    if (modal) modal.classList.remove('hidden');
    renderBlockChecklistModalContent();
    pushModalHistory('blockChecklist');
}

function editPackItemFromModal(packId, itemId) {
    closeBlockChecklistModal();
    jumpToEditPackItem(packId, itemId);
}

// ==========================================================================
// CALENDAR CHECKLIST MAPPER ACTIONS (PACKS & INDIVIDUAL CHECKS ON DATES)
// ==========================================================================

function pinPackToSelectedDates(packId, action = 'pin') {
    if (selectedDatesSet.size === 0) {
        alert('Please select at least one date on the calendar first.');
        return;
    }
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack) return;
    if (!pack.schedule) pack.schedule = { type: 'manual', specificDates: [], excludedDates: [] };
    if (!Array.isArray(pack.schedule.specificDates)) pack.schedule.specificDates = [];
    if (!Array.isArray(pack.schedule.excludedDates)) pack.schedule.excludedDates = [];

    const count = selectedDatesSet.size;
    selectedDatesSet.forEach(dateKey => {
        if (action === 'pin') {
            if (!pack.schedule.specificDates.includes(dateKey)) {
                pack.schedule.specificDates.push(dateKey);
            }
            pack.schedule.excludedDates = pack.schedule.excludedDates.filter(d => d !== dateKey);
        } else {
            pack.schedule.specificDates = pack.schedule.specificDates.filter(d => d !== dateKey);
        }
    });
    pack.schedule.specificDates.sort();

    selectedDatesSet.clear();
    saveData();
    renderCalendarMatrix();
    showQuickToast(`📌 Pinned "${pack.name}" to ${count} day(s)`);
}

function clearChecksOnSelectedDates(scope = 'packs') {
    if (selectedDatesSet.size === 0) {
        alert('Please select at least one date on the calendar first.');
        return;
    }
    ensureChecklistCollections(appData);
    const count = selectedDatesSet.size;

    if (scope === 'packs') {
        appData.checklistPacks.forEach(pack => {
            if (pack.schedule && Array.isArray(pack.schedule.specificDates)) {
                pack.schedule.specificDates = pack.schedule.specificDates.filter(d => !selectedDatesSet.has(d));
            }
        });
    }

    selectedDatesSet.clear();
    saveData();
    renderCalendarMatrix();
    showQuickToast(`Cleared pinned packs on ${count} day(s)`);
}

function assignIndividualCheckToSelectedDates() {
    if (selectedDatesSet.size === 0) {
        alert('Please select at least one date on the calendar first.');
        return;
    }
    const titleEl = document.getElementById('calIndCheckTitle');
    const descEl = document.getElementById('calIndCheckDesc');
    const kindEl = document.getElementById('calIndCheckKind');
    const weightEl = document.getElementById('calIndCheckWeight');
    const discEl = document.getElementById('calIndCheckDiscipline');
    if (!titleEl) return;

    const title = titleEl.value.trim();
    const description = descEl ? descEl.value.trim() : '';
    const kind = (kindEl && kindEl.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightEl ? weightEl.value : 1);
    const countInDiscipline = discEl ? discEl.checked : true;

    if (!title) {
        alert('Please enter a checklist title first.');
        titleEl.focus();
        return;
    }

    ensureChecklistCollections(appData);
    const count = selectedDatesSet.size;
    const nowTs = Date.now();
    let idx = 0;

    selectedDatesSet.forEach(dateKey => {
        if (!Array.isArray(appData.adHocChecklists[dateKey])) {
            appData.adHocChecklists[dateKey] = [];
        }
        appData.adHocChecklists[dateKey].push({
            id: `adhoc_${nowTs}_${idx++}_${Math.random().toString(36).substring(2, 5)}`,
            title,
            description,
            kind,
            weight,
            done: false,
            slipped: false,
            slipNote: '',
            countInDiscipline
        });
    });

    titleEl.value = '';
    if (descEl) descEl.value = '';
    if (kindEl) kindEl.value = 'do';
    if (weightEl) weightEl.value = '1';
    selectedDatesSet.clear();
    saveData();
    renderCalendarMatrix();
    showQuickToast(`✅ Added "${title}" to ${count} date(s)`);
}

// --- Action Task -> Today's Quick Check Bridge (for pulling future tasks early) ---
function sendQueueTaskToTodayCheck(taskId) {
    const task = (appData.tasksQueue || []).find(t => t.id === taskId);
    if (!task) return;

    ensureChecklistCollections(appData);
    const targetDate = getEffectiveViewDateStr();
    if (!Array.isArray(appData.adHocChecklists[targetDate])) {
        appData.adHocChecklists[targetDate] = [];
    }

    const title = task.title || task.text || 'Task';
    const alreadyExists = appData.adHocChecklists[targetDate].some(
        it => it.sourceTaskId === task.id || (it.title || '').trim().toLowerCase() === title.trim().toLowerCase()
    );
    if (alreadyExists) {
        showQuickToast(`Already in Quick Checks for ${targetDate}`);
        return;
    }

    appData.adHocChecklists[targetDate].push({
        id: 'adhoc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
        title,
        description: task.description || '',
        kind: 'do',
        weight: getItemWeight(task),
        done: false,
        slipped: false,
        slipNote: '',
        countInDiscipline: true,
        sourceTaskId: task.id
    });

    saveData();
    showQuickToast(`⚡ Sent "${title}" to Quick Checks (${targetDate})`);
}

// --- Logger Context Banner & Partial/Edit State ---
let isLogPrefilledFromSchedule = false;
let editingTaskId = null;

function showLogContextBanner(text, isEditing = false) {
    const banner = document.getElementById('logContextBanner');
    const textEl = document.getElementById('logContextBannerText');
    if (!banner || !textEl) return;
    textEl.innerText = text;
    banner.classList.toggle('is-editing', Boolean(isEditing));
    banner.classList.remove('hidden');
}

function hideLogContextBanner() {
    const banner = document.getElementById('logContextBanner');
    if (banner) banner.classList.add('hidden');
}

function setLogFormEditMode(isEditing) {
    const submitBtn = document.getElementById('logSubmitBtn');
    const modeBadge = document.getElementById('logModeBadge');
    if (submitBtn) {
        submitBtn.innerText = isEditing ? 'Update Time Block ✓' : 'Commit Time Block ✦';
    }
    if (modeBadge) {
        modeBadge.innerText = isEditing ? 'Editing / Assigning' : 'Primary Action';
    }
}

// --- Edit Existing Logged Task ---
function editLoggedTask(taskId, scheduleContext = null) {
    const task = appData.tasks.find(t => t.id === taskId);
    if (!task || task.from === task.to) return;

    if (activeTabId !== 'dashboard') {
        switchTab('dashboard');
    }

    editingTaskId = task.id;
    isLogPrefilledFromSchedule = Boolean(scheduleContext && scheduleContext.fromSchedule);
    setLogFormEditMode(true);

    document.getElementById('logFromTime').value = toLocalDatetimeString(task.from);
    document.getElementById('logToTime').value = toLocalDatetimeString(task.to);

    const activeSplits = Array.isArray(task.splits)
        ? task.splits.filter(s => (parseFloat(s.percentage) || 0) > 0)
        : [];
    const primaryCatId = activeSplits[0] ? activeSplits[0].categoryId : task.categoryId;
    const primarySubId = activeSplits[0] ? (activeSplits[0].subcategoryId || 'sub_general') : (task.subcategoryId || 'sub_general');

    const fallbackCatId = appData.categories[0] ? appData.categories[0].id : '';
    const resolvedPrimaryCat = appData.categories.some(c => c.id === primaryCatId) ? primaryCatId : fallbackCatId;

    document.getElementById('logCategory').value = resolvedPrimaryCat;
    populateSubcategorySelect(document.getElementById('logSubcategory'), resolvedPrimaryCat, primarySubId);

    document.getElementById('logTitle').value = task.title || task.note || '';
    document.getElementById('logNote').value = (task.title && task.note) ? task.note : '';

    const allocatedPct = getTaskAllocatedPct(task);
    const totalHrs = Math.max(0, (new Date(task.to) - new Date(task.from)) / 3600000);
    const unallocatedHrs = Math.max(0, totalHrs * ((100 - allocatedPct) / 100));
    const hasUnallocated = (100 - allocatedPct) > 0.05 && Math.round(unallocatedHrs * 60) > 0;
    const shouldOpenSplits = activeSplits.length > 1 || hasUnallocated;

    const splitToggle = document.getElementById('enableSplitToggle');
    const splitSection = document.getElementById('splitSection');

    if (shouldOpenSplits) {
        splitToggle.checked = true;
        splitSection.classList.remove('hidden');
        const rowsPreset = activeSplits.map(s => ({ ...s }));
        if (hasUnallocated) {
            rowsPreset.push({ categoryId: fallbackCatId, subcategoryId: 'sub_general', percentage: 0 });
        }
        rebuildSplitRows(rowsPreset);
    } else {
        splitToggle.checked = false;
        splitSection.classList.add('hidden');
    }

    if (scheduleContext && scheduleContext.remainingHrs > 0.001) {
        showLogContextBanner(
            `⏳ ${formatHours(scheduleContext.remainingHrs)} left to assign on "${scheduleContext.blockLabel}" (${formatHours(scheduleContext.coveredHrs)} / ${formatHours(scheduleContext.totalBlockHrs)} logged). Add or adjust splits below.`,
            true
        );
    } else if (hasUnallocated) {
        showLogContextBanner(
            `⏳ ${formatHours(unallocatedHrs)} remaining out of ${formatHours(totalHrs)} on "${task.title || 'this log'}". Assign whenever & however you want.`,
            true
        );
    } else {
        showLogContextBanner(`✏️ Editing "${task.title || 'time block'}" (${formatHours(totalHrs)}).`, true);
    }

    document.getElementById('logSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// --- Prefill Logger from Timetable Block (Smart Partial-Progress Aware) ---
function prefillLogFromBlock(dateStr, startTime, endTime, categoryId, note, blockId = null) {
    const progress = getScheduleBlockProgress(dateStr, startTime, endTime);

    if (progress.partialLogs && progress.partialLogs.length > 0) {
        editLoggedTask(progress.partialLogs[0].id, {
            fromSchedule: true,
            blockLabel: note,
            remainingHrs: progress.remainingHrs,
            totalBlockHrs: progress.totalHrs,
            coveredHrs: progress.coveredHrs
        });
        return;
    }

    editingTaskId = null;
    setLogFormEditMode(false);

    let fromVal;
    let toVal;

    if (progress.coveredHrs > 0.001 && !progress.isCompleted && progress.uncoveredGap) {
        fromVal = toLocalDatetimeString(new Date(progress.uncoveredGap.startMs));
        toVal = toLocalDatetimeString(new Date(progress.uncoveredGap.endMs));
    } else {
        let endDateStr = dateStr;
        if (endTime === '00:00' && startTime !== '00:00') {
            const [y, m, d] = dateStr.split('-').map(Number);
            const nextDay = new Date(y, m - 1, d + 1);
            endDateStr = `${nextDay.getFullYear()}-${String(nextDay.getMonth() + 1).padStart(2, '0')}-${String(nextDay.getDate()).padStart(2, '0')}`;
        }
        fromVal = `${dateStr}T${startTime}`;
        toVal = `${endDateStr}T${endTime}`;
    }

    document.getElementById('logFromTime').value = fromVal;
    document.getElementById('logToTime').value = toVal;
    document.getElementById('logCategory').value = categoryId;

    let matchedBlock = null;
    const tplId = appData.dayMappings[dateStr];
    if (tplId && blockId) {
        const tpl = appData.templates.find(t => t.id === tplId);
        if (tpl && tpl.blocks) {
            matchedBlock = tpl.blocks.find(b => b.id === blockId);
        }
    }

    const subId = (matchedBlock && matchedBlock.subcategoryId) ? matchedBlock.subcategoryId : 'sub_general';
    populateSubcategorySelect(document.getElementById('logSubcategory'), categoryId, subId);

    document.getElementById('logTitle').value = note;
    document.getElementById('logNote').value = '';

    const splitToggle = document.getElementById('enableSplitToggle');
    const splitSection = document.getElementById('splitSection');
    const userSplits = (matchedBlock && Array.isArray(matchedBlock.splits))
        ? matchedBlock.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
        : [];
    const hasCustomSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);

    if (hasCustomSplits) {
        splitToggle.checked = true;
        splitSection.classList.remove('hidden');
        rebuildSplitRows(userSplits);
    } else {
        splitToggle.checked = false;
        splitSection.classList.add('hidden');
    }

    if (progress.coveredHrs > 0.001 && !progress.isCompleted) {
        showLogContextBanner(
            `⏳ ${formatHours(progress.remainingHrs)} remaining to finish "${note}" (${formatHours(progress.coveredHrs)} / ${formatHours(progress.totalHrs)} logged).`,
            false
        );
    } else {
        showLogContextBanner(
            `📅 Logging "${note}" (${dateStr} • ${startTime} ➔ ${endTime}) — ${formatHours(progress.totalHrs)} to log.`,
            false
        );
    }

    isLogPrefilledFromSchedule = true;
    document.getElementById('logSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function cancelLogForm() {
    const fromInput = document.getElementById('logFromTime');
    const toInput = document.getElementById('logToTime');
    const catSelect = document.getElementById('logCategory');
    const subSelect = document.getElementById('logSubcategory');
    const titleInput = document.getElementById('logTitle');
    const noteInput = document.getElementById('logNote');
    const splitToggle = document.getElementById('enableSplitToggle');
    const splitSection = document.getElementById('splitSection');
    const dynamicSplitRows = document.getElementById('dynamicSplitRows');

    editingTaskId = null;
    setLogFormEditMode(false);
    hideLogContextBanner();

    if (toInput) toInput.value = '';
    if (titleInput) titleInput.value = '';
    if (noteInput) noteInput.value = '';

    if (fromInput) {
        const latestTimed = getLatestTimedLog();
        if (latestTimed) {
            fromInput.value = toLocalDatetimeString(latestTimed.to);
        } else if (appData.tenure && appData.tenure.start) {
            fromInput.value = appData.tenure.start;
        } else {
            fromInput.value = '';
        }
    }

    if (catSelect && appData.categories && appData.categories.length > 0) {
        catSelect.value = appData.categories[0].id;
        if (subSelect) {
            populateSubcategorySelect(subSelect, catSelect.value, 'sub_general');
        }
    }

    if (splitToggle) splitToggle.checked = false;
    if (splitSection) splitSection.classList.add('hidden');
    if (dynamicSplitRows) dynamicSplitRows.innerHTML = '';
    updateSplitMath();

    if (isLogPrefilledFromSchedule) {
        isLogPrefilledFromSchedule = false;
        const todayBanner = document.getElementById('todayBanner');
        if (todayBanner) {
            todayBanner.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }
}

// --- Tenure & Category Handlers ---
function handleTenureSubmit(e) {
    e.preventDefault();
    const start = document.getElementById('startDate').value;
    const end = document.getElementById('endDate').value;

    if (new Date(end) <= new Date(start)) {
        alert('End date must be after start date.');
        return;
    }

    appData.tenure = { start, end };
    saveData();
    renderCalendarMatrix();
    showQuickToast('✅ Tenure saved');
}

function syncCatColorText(val) {
    document.getElementById('catColorHex').value = val;
}
function syncCatColorPicker(val) {
    if (/^#([0-9A-F]{3}){1,2}$/i.test(val)) {
        document.getElementById('catColor').value = val;
    }
}
function syncTplColorText(val) {
    document.getElementById('tplColorHex').value = val;
}
function syncTplColorPicker(val) {
    if (/^#([0-9A-F]{3}){1,2}$/i.test(val)) {
        document.getElementById('tplColor').value = val;
    }
}

// --- In-Form Edit State & UI Helper ---
let editingCategoryId = null;
let editingQueueTaskId = null;
let editingTemplateId = null;
let editingBlockState = null; // { tplId, blockId }

function setFormEditMode(formId, isEditing, updateText, defaultText, onCancel) {
    const form = document.getElementById(formId);
    if (!form) return;
    const submitBtn = form.querySelector('button[type="submit"]');
    const actionsDiv = form.querySelector('.form-actions');
    if (submitBtn) submitBtn.innerText = isEditing ? updateText : defaultText;

    const existingCancel = form.querySelector('.cancel-edit-btn');
    if (existingCancel) existingCancel.remove();

    if (isEditing && actionsDiv) {
        actionsDiv.style.gap = '0.5rem';
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'btn btn-secondary cancel-edit-btn';
        cancelBtn.innerText = 'Cancel';
        cancelBtn.onclick = onCancel;
        actionsDiv.insertBefore(cancelBtn, submitBtn);
    }
}

let currentCategoryDraftSubcategories = [];
let currentCategoryGeneralDiscipline = true;
let editingDraftSubcategoryId = null;

function toggleGeneralSubcategoryDiscipline() {
    currentCategoryGeneralDiscipline = !currentCategoryGeneralDiscipline;
    renderCategoryDraftSubcategories();
}

function toggleDraftSubcategoryDiscipline(subId) {
    const sub = currentCategoryDraftSubcategories.find(s => s.id === subId);
    if (!sub) return;
    sub.countInDiscipline = (sub.countInDiscipline === false) ? true : false;
    renderCategoryDraftSubcategories();
}

function openSubcategoryEntryBox(editSubId = null) {
    const box = document.getElementById('catSubcategoryEntryBox');
    const inp = document.getElementById('subCatNameInput');
    const discToggle = document.getElementById('subCatDisciplineToggle');
    const btn = document.getElementById('saveSubCatBtn');
    if (!box || !inp) return;

    box.classList.remove('hidden');
    if (editSubId) {
        const sub = currentCategoryDraftSubcategories.find(s => s.id === editSubId);
        if (sub) {
            editingDraftSubcategoryId = editSubId;
            inp.value = sub.name;
            if (discToggle) discToggle.checked = (sub.countInDiscipline !== false);
            btn.innerText = 'Update Subcategory ✓';
        }
    } else {
        editingDraftSubcategoryId = null;
        inp.value = '';
        if (discToggle) discToggle.checked = true;
        btn.innerText = 'Add Subcategory ✓';
    }
    inp.focus();
}

function closeSubcategoryEntryBox() {
    const box = document.getElementById('catSubcategoryEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftSubcategoryId = null;
    const inp = document.getElementById('subCatNameInput');
    if (inp) inp.value = '';
    const discToggle = document.getElementById('subCatDisciplineToggle');
    if (discToggle) discToggle.checked = true;
}

function saveDraftSubcategory() {
    const inp = document.getElementById('subCatNameInput');
    const discToggle = document.getElementById('subCatDisciplineToggle');
    if (!inp) return;
    const name = inp.value.trim();
    if (!name) {
        alert('Please enter a subcategory name.');
        return;
    }

    const countInDiscipline = discToggle ? discToggle.checked : true;

    if (editingDraftSubcategoryId) {
        const sub = currentCategoryDraftSubcategories.find(s => s.id === editingDraftSubcategoryId);
        if (sub) {
            sub.name = name;
            sub.countInDiscipline = countInDiscipline;
        }
    } else {
        currentCategoryDraftSubcategories.push({
            id: 'sub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            name,
            countInDiscipline
        });
    }
    closeSubcategoryEntryBox();
    renderCategoryDraftSubcategories();
}

function deleteDraftSubcategory(subId) {
    if (subId === 'sub_general') return;
    currentCategoryDraftSubcategories = currentCategoryDraftSubcategories.filter(s => s.id !== subId);
    if (editingDraftSubcategoryId === subId) closeSubcategoryEntryBox();
    renderCategoryDraftSubcategories();
}

function cancelCategoryEdit() {
    editingCategoryId = null;
    currentCategoryDraftSubcategories = [];
    currentCategoryGeneralDiscipline = true;
    closeSubcategoryEntryBox();
    document.getElementById('categoryForm').reset();
    const catDiscToggle = document.getElementById('catDisciplineToggle');
    if (catDiscToggle) catDiscToggle.checked = true;
    syncCatColorText('#9333ea');
    renderCategoryDraftSubcategories();
    setFormEditMode('categoryForm', false, 'Update Category ✓', 'Add Category');
}

function handleCategorySubmit(e) {
    e.preventDefault();
    const name = document.getElementById('catName').value.trim();
    const descInput = document.getElementById('catDesc');
    const description = descInput ? descInput.value.trim() : '';
    const color = document.getElementById('catColorHex').value.trim();
    const catDiscToggle = document.getElementById('catDisciplineToggle');
    const countInDiscipline = catDiscToggle ? catDiscToggle.checked : true;

    if (!name) return;
    if (!/^#([0-9A-F]{3}){1,2}$/i.test(color)) {
        alert('Invalid hex color format. Please use a valid hex code like #9333ea.');
        return;
    }

    const pendingSubName = document.getElementById('subCatNameInput') ? document.getElementById('subCatNameInput').value.trim() : '';
    if (pendingSubName) {
        saveDraftSubcategory();
    }

    const finalSubcategories = [
        { id: 'sub_general', name: 'General', countInDiscipline: currentCategoryGeneralDiscipline !== false },
        ...currentCategoryDraftSubcategories
            .filter(s => s.id !== 'sub_general')
            .map(s => ({ ...s, countInDiscipline: s.countInDiscipline !== false }))
    ];

    if (editingCategoryId) {
        const cat = appData.categories.find(c => c.id === editingCategoryId);
        if (cat) {
            cat.name = name;
            cat.description = description;
            cat.color = color;
            cat.countInDiscipline = countInDiscipline;
            cat.subcategories = finalSubcategories;

            const validSubIds = new Set(finalSubcategories.map(s => s.id));
            appData.tasks.forEach(t => {
                if (t.categoryId === editingCategoryId && !validSubIds.has(t.subcategoryId)) {
                    t.subcategoryId = 'sub_general';
                }
                if (Array.isArray(t.splits)) {
                    t.splits.forEach(s => {
                        if (s.categoryId === editingCategoryId && !validSubIds.has(s.subcategoryId)) {
                            s.subcategoryId = 'sub_general';
                        }
                    });
                }
            });
            (appData.tasksQueue || []).forEach(tq => {
                if (tq.categoryId === editingCategoryId && !validSubIds.has(tq.subcategoryId)) {
                    tq.subcategoryId = 'sub_general';
                }
            });
            appData.templates.forEach(tpl => {
                (tpl.blocks || []).forEach(b => {
                    if (b.categoryId === editingCategoryId && !validSubIds.has(b.subcategoryId)) {
                        b.subcategoryId = 'sub_general';
                    }
                    if (Array.isArray(b.splits)) {
                        b.splits.forEach(s => {
                            if (s.categoryId === editingCategoryId && !validSubIds.has(s.subcategoryId)) {
                                s.subcategoryId = 'sub_general';
                            }
                        });
                    }
                });
            });
        }
        cancelCategoryEdit();
    } else {
        const id = 'cat_' + Date.now();
        appData.categories.push({ id, name, description, color, countInDiscipline, subcategories: finalSubcategories });
        currentCategoryDraftSubcategories = [];
        currentCategoryGeneralDiscipline = true;
        closeSubcategoryEntryBox();
        document.getElementById('categoryForm').reset();
        if (catDiscToggle) catDiscToggle.checked = true;
        syncCatColorText('#9333ea');
        renderCategoryDraftSubcategories();
    }
    saveData();
}

function editCategory(id) {
    const cat = appData.categories.find(c => c.id === id);
    if (!cat) return;

    editingCategoryId = id;
    document.getElementById('catName').value = cat.name;
    if (document.getElementById('catDesc')) {
        document.getElementById('catDesc').value = cat.description || '';
    }
    document.getElementById('catColor').value = cat.color;
    document.getElementById('catColorHex').value = cat.color;

    const catDiscToggle = document.getElementById('catDisciplineToggle');
    if (catDiscToggle) catDiscToggle.checked = (cat.countInDiscipline !== false);

    const subs = getCategorySubcategories(cat);
    const genSub = subs.find(s => s.id === 'sub_general');
    currentCategoryGeneralDiscipline = genSub ? (genSub.countInDiscipline !== false) : true;

    currentCategoryDraftSubcategories = subs
        .filter(s => s.id !== 'sub_general')
        .map(s => ({ ...s, countInDiscipline: s.countInDiscipline !== false }));
    closeSubcategoryEntryBox();
    renderCategoryDraftSubcategories();

    setFormEditMode('categoryForm', true, 'Update Category ✓', 'Add Category', cancelCategoryEdit);
    document.getElementById('categoryForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('catName').focus();
}

function deleteCategory(id) {
    if (appData.categories.length <= 1) {
        alert('You must keep at least one category.');
        return;
    }

    const remainingCategories = appData.categories.filter(c => c.id !== id);
    const fallbackCat = remainingCategories.find(c => c.id === 'cat-unassigned') || remainingCategories[0];
    const fallbackCatId = fallbackCat.id;

    if (confirm(`Are you sure you want to delete this category? Any logs, tasks, or schedule blocks using it will be moved to "${fallbackCat.name}".`)) {
        appData.categories = remainingCategories;
        appData.tasks.forEach(t => {
            if (t.categoryId === id) {
                t.categoryId = fallbackCatId;
                t.subcategoryId = 'sub_general';
            }
            if (Array.isArray(t.splits)) {
                t.splits.forEach(s => {
                    if (s.categoryId === id) {
                        s.categoryId = fallbackCatId;
                        s.subcategoryId = 'sub_general';
                    }
                });
            }
        });
        (appData.tasksQueue || []).forEach(tq => {
            if (tq.categoryId === id) {
                tq.categoryId = fallbackCatId;
                tq.subcategoryId = 'sub_general';
            }
        });
        appData.templates.forEach(tpl => {
            (tpl.blocks || []).forEach(b => {
                if (b.categoryId === id) {
                    b.categoryId = fallbackCatId;
                    b.subcategoryId = 'sub_general';
                }
                if (Array.isArray(b.splits)) {
                    b.splits.forEach(s => {
                        if (s.categoryId === id) {
                            s.categoryId = fallbackCatId;
                            s.subcategoryId = 'sub_general';
                        }
                    });
                }
            });
        });
        (appData.checklistPacks || []).forEach(pack => {
            if (pack.categoryId === id) pack.categoryId = '';
        });
        if (editingCategoryId === id) cancelCategoryEdit();
        if (activeBreakdownModalCatId === id) closeCategoryBreakdownModal();
        saveData();
    }
}

// --- Task Queue Handlers ---
function handleQueueCategoryChange() {
    const catSelect = document.getElementById('queueTaskCategory');
    const subSelect = document.getElementById('queueTaskSubcategory');
    if (catSelect && subSelect) {
        populateSubcategorySelect(subSelect, catSelect.value, 'sub_general');
    }
}

function handleTaskFilterCategoryChange() {
    const filterSubSelect = document.getElementById('taskFilterSubcategory');
    if (filterSubSelect) {
        filterSubSelect.value = 'all';
    }
    renderTaskQueueList();
}

function cancelQueueTaskEdit() {
    editingQueueTaskId = null;
    document.getElementById('queueTaskTitle').value = '';
    document.getElementById('queueTaskText').value = '';
    document.getElementById('queueTaskCustomDeadline').value = '';
    const wEl = document.getElementById('queueTaskWeight');
    if (wEl) wEl.value = '1';
    handleQueueCategoryChange();
    setFormEditMode('taskQueueForm', false, 'Update Task ✓', '+ Add Action Task');
}

function handleTaskQueueSubmit(e) {
    e.preventDefault();
    const titleInput = document.getElementById('queueTaskTitle');
    const textInput = document.getElementById('queueTaskText');
    const catSelect = document.getElementById('queueTaskCategory');
    const subSelect = document.getElementById('queueTaskSubcategory');
    const horizonSelect = document.getElementById('queueTaskHorizon');
    const customDeadlineInput = document.getElementById('queueTaskCustomDeadline');
    const weightInput = document.getElementById('queueTaskWeight');

    const title = titleInput.value.trim();
    const description = textInput.value.trim();
    if (!title) return;

    const subcategoryId = subSelect ? subSelect.value : 'sub_general';
    const weight = normalizeWeight(weightInput ? weightInput.value : 1);

    if (!appData.tasksQueue) appData.tasksQueue = [];

    let deadlineIso;
    const customVal = customDeadlineInput.value;
    if (customVal) {
        deadlineIso = new Date(customVal).toISOString();
    } else {
        deadlineIso = calculateDeadlineDate(horizonSelect.value);
    }

    if (editingQueueTaskId) {
        const task = appData.tasksQueue.find(t => t.id === editingQueueTaskId);
        if (task) {
            task.title = title;
            task.text = title;
            task.description = description;
            task.categoryId = catSelect.value;
            task.subcategoryId = subcategoryId;
            task.deadline = deadlineIso;
            task.weight = weight;
            task.countInDiscipline = true;
        }
        cancelQueueTaskEdit();
    } else {
        appData.tasksQueue.push({
            id: 'tq_' + Date.now(),
            title: title,
            description: description,
            text: title,
            categoryId: catSelect.value,
            subcategoryId: subcategoryId,
            deadline: deadlineIso,
            weight: weight,
            countInDiscipline: true,
            createdAt: new Date().toISOString(),
            completed: false,
            completedAt: null
        });
        titleInput.value = '';
        textInput.value = '';
        customDeadlineInput.value = '';
        if (weightInput) weightInput.value = '1';
        handleQueueCategoryChange();
    }

    saveData();
}

function editQueueTask(id) {
    const task = (appData.tasksQueue || []).find(t => t.id === id);
    if (!task) return;

    editingQueueTaskId = id;
    document.getElementById('queueTaskTitle').value = task.title || task.text || '';
    document.getElementById('queueTaskText').value = task.description || '';
    document.getElementById('queueTaskCategory').value = task.categoryId;
    populateSubcategorySelect(
        document.getElementById('queueTaskSubcategory'),
        task.categoryId,
        task.subcategoryId || 'sub_general'
    );
    document.getElementById('queueTaskHorizon').value = getEffectiveHorizon(task.deadline);
    document.getElementById('queueTaskCustomDeadline').value = toLocalDatetimeString(task.deadline);
    const weightInput = document.getElementById('queueTaskWeight');
    if (weightInput) weightInput.value = String(getItemWeight(task));

    setFormEditMode('taskQueueForm', true, 'Update Task ✓', '+ Add Action Task', cancelQueueTaskEdit);
    document.getElementById('taskQueueForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('queueTaskTitle').focus();
}

function completeQueueTaskDirectly(id) {
    const task = (appData.tasksQueue || []).find(t => t.id === id);
    if (!task) return;

    if (editingQueueTaskId === id) cancelQueueTaskEdit();

    const localTimestamp = toLocalDatetimeString(new Date());
    task.completed = true;
    task.completedAt = localTimestamp;

    const taskTitle = task.title || task.text;
    const subId = task.subcategoryId || 'sub_general';
    const completionLogId = 'log_' + Date.now();
    appData.tasks.push({
        id: completionLogId,
        sourceTaskId: task.id,
        categoryId: task.categoryId,
        subcategoryId: subId,
        from: localTimestamp,
        to: localTimestamp,
        title: `[Completed Task] ${taskTitle}`,
        note: task.description || '',
        splits: [{ categoryId: task.categoryId, subcategoryId: subId, percentage: 100 }]
    });

    saveData();
}

function deleteQueueTask(id) {
    if (confirm('Are you sure you want to delete this action task?')) {
        appData.tasksQueue = (appData.tasksQueue || []).filter(t => t.id !== id);
        if (editingQueueTaskId === id) cancelQueueTaskEdit();
        saveData();
    }
}

// --- Time Logging & Unlimited Split Handlers ---
function toggleSplitSection(checkbox) {
    const section = document.getElementById('splitSection');
    if (checkbox.checked) {
        section.classList.remove('hidden');
        rebuildSplitRows();
    } else {
        section.classList.add('hidden');
    }
}

function syncPrimaryCategoryDropdown() {
    const primarySelect = document.getElementById('splitPrimaryCatSelect');
    const primarySubSelect = document.getElementById('splitPrimarySubSelect');
    if (primarySelect) {
        document.getElementById('logCategory').value = primarySelect.value;
        populateSubcategorySelect(document.getElementById('logSubcategory'), primarySelect.value);
        if (primarySubSelect && document.getElementById('logSubcategory')) {
            document.getElementById('logSubcategory').value = primarySubSelect.value;
        }
    }
    updateSplitMath();
}

function handleTaskSubmit(e) {
    e.preventDefault();
    const from = document.getElementById('logFromTime').value;
    const to = document.getElementById('logToTime').value;
    const mainCategoryId = document.getElementById('logCategory').value;
    const mainSubcategoryId = document.getElementById('logSubcategory')
        ? document.getElementById('logSubcategory').value
        : 'sub_general';
    const title = document.getElementById('logTitle').value.trim();
    const label = document.getElementById('logNote').value.trim();
    const isSplitEnabled = document.getElementById('enableSplitToggle').checked;

    const fDate = new Date(from);
    const tDate = new Date(to);
    if (isNaN(fDate) || isNaN(tDate) || tDate <= fDate) {
        alert('Please enter valid start and end times (To Time must be after From Time).');
        return;
    }

    let splits = [];
    let totalPct = 0;

    if (isSplitEnabled) {
        const rowsState = readLogSplitRowsState();
        rowsState.forEach(r => {
            const pVal = parseFloat(r.percentage) || 0;
            if (pVal > 0) {
                splits.push({
                    categoryId: r.categoryId,
                    subcategoryId: r.subcategoryId || 'sub_general',
                    percentage: pVal
                });
                totalPct += pVal;
            }
        });

        if (totalPct > 100.05) {
            alert('Total split percentage cannot exceed 100%. Please adjust your durations or sliders.');
            return;
        }
        if (splits.length === 0) {
            alert('Please allocate at least some time to one category split (or uncheck the Split option).');
            return;
        }
    } else {
        splits.push({ categoryId: mainCategoryId, subcategoryId: mainSubcategoryId, percentage: 100 });
        totalPct = 100;
    }

    const resolvedPrimaryCat = splits[0] ? splits[0].categoryId : mainCategoryId;
    const resolvedPrimarySub = splits[0] ? splits[0].subcategoryId : mainSubcategoryId;
    const totalHrs = (tDate - fDate) / 3600000;
    const unallocatedHrs = Math.max(0, totalHrs * ((100 - totalPct) / 100));

    if (editingTaskId) {
        const existing = appData.tasks.find(t => t.id === editingTaskId);
        if (existing) {
            existing.categoryId = resolvedPrimaryCat;
            existing.subcategoryId = resolvedPrimarySub;
            existing.from = from;
            existing.to = to;
            existing.title = title;
            existing.note = label;
            existing.splits = splits;
        }
        editingTaskId = null;
        setLogFormEditMode(false);
        hideLogContextBanner();
        showQuickToast(
            unallocatedHrs > 0.01
                ? `✅ Updated (${formatHours(unallocatedHrs)} still free to assign)`
                : '✅ Time block updated & fully assigned'
        );
    } else {
        const taskId = 't_' + Date.now();
        appData.tasks.push({
            id: taskId,
            categoryId: resolvedPrimaryCat,
            subcategoryId: resolvedPrimarySub,
            from,
            to,
            title,
            note: label,
            splits
        });
        hideLogContextBanner();
        if (unallocatedHrs > 0.01) {
            showQuickToast(`✅ Logged — ${formatHours(unallocatedHrs)} kept free to assign later`);
        }
    }

    isLogPrefilledFromSchedule = false;
    saveData();

    document.getElementById('taskLogForm').reset();
    document.getElementById('splitSection').classList.add('hidden');
    document.getElementById('dynamicSplitRows').innerHTML = '';

    const latestTimed = getLatestTimedLog();
    document.getElementById('logFromTime').value = latestTimed ? toLocalDatetimeString(latestTimed.to) : to;
    populateSubcategorySelect(document.getElementById('logSubcategory'), document.getElementById('logCategory').value);
}

function deleteTask(id) {
    if (!confirm('Are you sure you want to delete this log permanently?')) {
        return;
    }

    appData.tasks = appData.tasks.filter(t => t.id !== id);
    if (editingTaskId === id) cancelLogForm();
    if (activeLogDetailId === id) closeLogDetailModal();

    document.getElementById('logFromTime').value = '';
    saveData();
}

function revertActionTaskLog(id) {
    const taskLog = appData.tasks.find(t => t.id === id);
    if (!taskLog) return;

    if (!confirm('Revert this completed task back to your Action Tasks list?')) {
        return;
    }

    const logHeader = taskLog.title || taskLog.note || '';
    const originalTitle = logHeader.replace(/^\[Completed Task\]\s*/, '');

    if (!appData.tasksQueue) appData.tasksQueue = [];

    let queuedTask = taskLog.sourceTaskId
        ? appData.tasksQueue.find(t => t.id === taskLog.sourceTaskId)
        : null;

    if (!queuedTask) {
        queuedTask = appData.tasksQueue.find(
            t => (t.title === originalTitle || t.text === originalTitle) && t.completed
        );
    }

    if (queuedTask) {
        queuedTask.completed = false;
        queuedTask.completedAt = null;
    } else if (originalTitle) {
        const fallbackCatId = taskLog.categoryId
            || (taskLog.splits && taskLog.splits[0] ? taskLog.splits[0].categoryId : '')
            || (appData.categories[0] ? appData.categories[0].id : '');
        const fallbackSubId = taskLog.subcategoryId
            || (taskLog.splits && taskLog.splits[0] ? taskLog.splits[0].subcategoryId : 'sub_general');

        appData.tasksQueue.push({
            id: taskLog.sourceTaskId || ('tq_' + Date.now()),
            title: originalTitle,
            description: taskLog.title ? (taskLog.note || '') : '',
            text: originalTitle,
            categoryId: fallbackCatId,
            subcategoryId: fallbackSubId,
            deadline: calculateDeadlineDate('day'),
            weight: 1,
            countInDiscipline: true,
            createdAt: new Date().toISOString(),
            completed: false,
            completedAt: null
        });
    }

    appData.tasks = appData.tasks.filter(t => t.id !== id);
    if (activeLogDetailId === id) closeLogDetailModal();
    document.getElementById('logFromTime').value = '';
    saveData();
}

// --- Search Input Clear Helpers ---
function toggleSearchClearBtn(inputEl) {
    if (!inputEl) return;
    const btn = inputEl.parentElement && inputEl.parentElement.querySelector('.search-clear-btn');
    if (btn) {
        btn.classList.toggle('hidden', !inputEl.value);
    }
}

function clearSearchInput(inputId) {
    const inputEl = document.getElementById(inputId);
    if (!inputEl) return;
    inputEl.value = '';
    toggleSearchClearBtn(inputEl);
    inputEl.dispatchEvent(new Event('input', { bubbles: true }));
    inputEl.focus();
}

function clearLogs() {
    if (confirm('Are you sure you want to clear all logged time history?')) {
        appData.tasks = [];
        if (editingTaskId) cancelLogForm();
        if (activeLogDetailId) closeLogDetailModal();
        document.getElementById('logFromTime').value = '';
        saveData();
    }
}

// --- Schedule Template & Block Handlers ---
function cancelTemplateEdit() {
    editingTemplateId = null;
    document.getElementById('templateForm').reset();
    syncTplColorText('#3b82f6');
    setFormEditMode('templateForm', false, 'Update Template ✓', 'Save Template');
}

function handleTemplateSubmit(e) {
    e.preventDefault();
    const name = document.getElementById('tplName').value.trim();
    const color = document.getElementById('tplColorHex').value.trim();
    if (!name) return;
    if (!/^#([0-9A-F]{3}){1,2}$/i.test(color)) {
        alert('Invalid hex color format. Please use a valid hex code like #3b82f6.');
        return;
    }

    if (editingTemplateId) {
        const tpl = appData.templates.find(t => t.id === editingTemplateId);
        if (tpl) {
            tpl.name = name;
            tpl.color = color;
        }
        cancelTemplateEdit();
    } else {
        const id = 'tpl_' + Date.now();
        appData.templates.push({ id, name, color, blocks: [] });
        document.getElementById('templateForm').reset();
        syncTplColorText('#3b82f6');
    }
    saveData();
    renderCalendarMatrix();
}

function editTemplate(id) {
    const tpl = appData.templates.find(t => t.id === id);
    if (!tpl) return;

    editingTemplateId = id;
    document.getElementById('tplName').value = tpl.name;
    document.getElementById('tplColor').value = tpl.color;
    document.getElementById('tplColorHex').value = tpl.color;

    setFormEditMode('templateForm', true, 'Update Template ✓', 'Save Template', cancelTemplateEdit);
    document.getElementById('templateForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('tplName').focus();
}

function duplicateTemplate(id) {
    const tpl = appData.templates.find(t => t.id === id);
    if (!tpl) return;

    const todayKey = getLocalDateKey();
    const clonedBlocks = (tpl.blocks || []).map((b, index) => ({
        ...b,
        id: 'b_' + Date.now() + '_' + index + '_' + Math.random().toString(36).substring(2, 5),
        splits: Array.isArray(b.splits) ? b.splits.map(s => ({ ...s })) : undefined,
        checklist: (b.checklist || []).map((chk, cIdx) => ({
            ...chk,
            id: 'chk_' + Date.now() + '_' + index + '_' + cIdx + '_' + Math.random().toString(36).substring(2, 5),
            kind: getItemKind(chk),
            weight: getItemWeight(chk),
            countInDiscipline: chk.countInDiscipline !== false,
            createdAt: todayKey,
            completedDates: [],
            slippedDates: [],
            slipNotes: {}
        }))
    }));

    const newTemplate = {
        id: 'tpl_' + Date.now(),
        name: `${tpl.name} (Copy)`,
        color: tpl.color,
        blocks: clonedBlocks
    };

    appData.templates.push(newTemplate);
    saveData();
    renderCalendarMatrix();
}

function deleteTemplate(id) {
    if (confirm('Are you sure you want to delete this schedule template and its mappings?')) {
        appData.templates = appData.templates.filter(t => t.id !== id);
        for (let date in appData.dayMappings) {
            if (appData.dayMappings[date] === id) delete appData.dayMappings[date];
        }
        if (editingTemplateId === id) cancelTemplateEdit();
        if (editingBlockState && editingBlockState.tplId === id) cancelBlockEdit();
        if (activeTemplateDetailId === id) closeTemplateDetailModal();
        saveData();
        renderCalendarMatrix();
    }
}

// --- Draft Checklist State for Block Form ---
let currentBlockDraftChecklist = [];
let editingDraftChecklistId = null;

function toggleDraftChecklistDiscipline(itemId) {
    const item = currentBlockDraftChecklist.find(c => c.id === itemId);
    if (!item) return;
    item.countInDiscipline = (item.countInDiscipline === false) ? true : false;
    renderBlockDraftChecklist();
}

function openChecklistEntryBox(editItemId = null) {
    const box = document.getElementById('blockChecklistEntryBox');
    const titleInp = document.getElementById('chkItemTitle');
    const descInp = document.getElementById('chkItemDesc');
    const kindSel = document.getElementById('chkItemKind');
    const weightInp = document.getElementById('chkItemWeight');
    const discToggle = document.getElementById('chkItemDisciplineToggle');
    const saveBtn = document.getElementById('saveChkItemBtn');
    if (!box) return;

    box.classList.remove('hidden');

    if (editItemId) {
        const item = currentBlockDraftChecklist.find(c => c.id === editItemId);
        if (item) {
            editingDraftChecklistId = editItemId;
            titleInp.value = item.title || '';
            descInp.value = item.description || '';
            if (kindSel) kindSel.value = getItemKind(item);
            if (weightInp) weightInp.value = String(getItemWeight(item));
            if (discToggle) discToggle.checked = (item.countInDiscipline !== false);
            saveBtn.innerText = 'Update Entry ✓';
        }
    } else {
        editingDraftChecklistId = null;
        titleInp.value = '';
        descInp.value = '';
        if (kindSel) kindSel.value = 'do';
        if (weightInp) weightInp.value = '1';
        if (discToggle) discToggle.checked = true;
        saveBtn.innerText = 'Add Entry ✓';
    }
    titleInp.focus();
}

function closeChecklistEntryBox() {
    const box = document.getElementById('blockChecklistEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftChecklistId = null;
    document.getElementById('chkItemTitle').value = '';
    document.getElementById('chkItemDesc').value = '';
    if (document.getElementById('chkItemKind')) document.getElementById('chkItemKind').value = 'do';
    if (document.getElementById('chkItemWeight')) document.getElementById('chkItemWeight').value = '1';
    const discToggle = document.getElementById('chkItemDisciplineToggle');
    if (discToggle) discToggle.checked = true;
}

function saveDraftChecklistItem() {
    const titleInp = document.getElementById('chkItemTitle');
    const descInp = document.getElementById('chkItemDesc');
    const kindSel = document.getElementById('chkItemKind');
    const weightInp = document.getElementById('chkItemWeight');
    const discToggle = document.getElementById('chkItemDisciplineToggle');
    const title = titleInp.value.trim();
    const description = descInp.value.trim();
    const kind = (kindSel && kindSel.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightInp ? weightInp.value : 1);
    const countInDiscipline = discToggle ? discToggle.checked : true;

    if (!title) {
        alert('Please enter a checklist title.');
        return;
    }

    if (editingDraftChecklistId) {
        const existing = currentBlockDraftChecklist.find(c => c.id === editingDraftChecklistId);
        if (existing) {
            existing.title = title;
            existing.description = description;
            existing.kind = kind;
            existing.weight = weight;
            existing.countInDiscipline = countInDiscipline;
        }
    } else {
        currentBlockDraftChecklist.push({
            id: 'chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            createdAt: getLocalDateKey(),
            completedDates: [],
            slippedDates: [],
            slipNotes: {}
        });
    }

    closeChecklistEntryBox();
    renderBlockDraftChecklist();
}

function deleteDraftChecklistItem(itemId) {
    if (!confirm('Are you sure you want to delete this checklist item?')) return;
    currentBlockDraftChecklist = currentBlockDraftChecklist.filter(c => c.id !== itemId);
    if (editingDraftChecklistId === itemId) {
        closeChecklistEntryBox();
    }
    renderBlockDraftChecklist();
}

function toggleBlockSplitSection(checkbox) {
    const section = document.getElementById('blockSplitSection');
    if (!section) return;
    if (checkbox.checked) {
        section.classList.remove('hidden');
        rebuildBlockSplitRows();
    } else {
        section.classList.add('hidden');
    }
}

function syncBlockPrimaryCategoryDropdown() {
    const primaryCat = document.getElementById('blockSplitPrimaryCatSelect');
    const primarySub = document.getElementById('blockSplitPrimarySubSelect');
    if (primaryCat) {
        document.getElementById('blockCategorySelect').value = primaryCat.value;
        populateSubcategorySelect(document.getElementById('blockSubcategorySelect'), primaryCat.value);
        if (primarySub && document.getElementById('blockSubcategorySelect')) {
            document.getElementById('blockSubcategorySelect').value = primarySub.value;
        }
    }
    updateBlockSplitMath();
}

function cancelBlockEdit() {
    editingBlockState = null;
    currentBlockDraftChecklist = [];
    closeChecklistEntryBox();
    closePasteOptionsBar();
    hideBlockCopyBanner();
    renderBlockDraftChecklist();
    document.getElementById('blockLabel').value = '';
    const splitToggle = document.getElementById('enableBlockSplitToggle');
    const splitSection = document.getElementById('blockSplitSection');
    if (splitToggle) splitToggle.checked = false;
    if (splitSection) splitSection.classList.add('hidden');
    const rowsEl = document.getElementById('dynamicBlockSplitRows');
    if (rowsEl) rowsEl.innerHTML = '';
    setFormEditMode('blockForm', false, 'Update Schedule Block ✓', '+ Add Schedule Block');
}

function handleBlockSubmit(e) {
    e.preventDefault();
    const tplId = document.getElementById('blockTemplateSelect').value;
    const start = document.getElementById('blockStartTime').value;
    const end = document.getElementById('blockEndTime').value;
    const categoryId = document.getElementById('blockCategorySelect').value;
    const subcategoryId = document.getElementById('blockSubcategorySelect')
        ? document.getElementById('blockSubcategorySelect').value
        : 'sub_general';
    const label = document.getElementById('blockLabel').value.trim();
    const isSplitEnabled = document.getElementById('enableBlockSplitToggle') && document.getElementById('enableBlockSplitToggle').checked;

    if (getBlockDurationMins(start, end) <= 0) {
        alert('End time must be after start time (use 00:00 for midnight at the end of the day).');
        return;
    }

    const pendingChkTitle = document.getElementById('chkItemTitle') ? document.getElementById('chkItemTitle').value.trim() : '';
    if (pendingChkTitle) {
        saveDraftChecklistItem();
    }

    let splits = [];
    let totalPct = 0;

    if (isSplitEnabled) {
        const rowsState = readBlockSplitRowsState();
        rowsState.forEach(r => {
            const pVal = parseFloat(r.percentage) || 0;
            if (pVal > 0) {
                splits.push({
                    categoryId: r.categoryId,
                    subcategoryId: r.subcategoryId || 'sub_general',
                    percentage: pVal
                });
                totalPct += pVal;
            }
        });

        if (totalPct > 100.05) {
            alert('Total block split percentage cannot exceed 100%. Please adjust your durations or sliders.');
            return;
        }
        if (splits.length === 0) {
            alert('Please allocate at least some time to one split (or uncheck the Split option).');
            return;
        }
    } else {
        splits.push({ categoryId, subcategoryId, percentage: 100 });
    }

    const resolvedPrimaryCat = splits[0] ? splits[0].categoryId : categoryId;
    const resolvedPrimarySub = splits[0] ? splits[0].subcategoryId : subcategoryId;

    const targetTpl = appData.templates.find(t => t.id === tplId);
    if (!targetTpl) return;
    if (!targetTpl.blocks) targetTpl.blocks = [];

    const checklistToSave = currentBlockDraftChecklist.map(c => ({
        ...c,
        kind: getItemKind(c),
        weight: getItemWeight(c),
        countInDiscipline: c.countInDiscipline !== false,
        createdAt: c.createdAt || getLocalDateKey(),
        completedDates: Array.isArray(c.completedDates) ? [...c.completedDates] : [],
        slippedDates: Array.isArray(c.slippedDates) ? [...c.slippedDates] : [],
        slipNotes: (c.slipNotes && typeof c.slipNotes === 'object') ? { ...c.slipNotes } : {}
    }));

    if (editingBlockState) {
        const sourceTpl = appData.templates.find(t => t.id === editingBlockState.tplId);
        const existingBlock = sourceTpl && sourceTpl.blocks
            ? sourceTpl.blocks.find(b => b.id === editingBlockState.blockId)
            : null;

        if (existingBlock) {
            if (editingBlockState.tplId !== tplId) {
                sourceTpl.blocks = sourceTpl.blocks.filter(b => b.id !== editingBlockState.blockId);
                targetTpl.blocks.push({
                    ...existingBlock,
                    start,
                    end,
                    categoryId: resolvedPrimaryCat,
                    subcategoryId: resolvedPrimarySub,
                    label,
                    splits,
                    checklist: checklistToSave
                });
            } else {
                existingBlock.start = start;
                existingBlock.end = end;
                existingBlock.categoryId = resolvedPrimaryCat;
                existingBlock.subcategoryId = resolvedPrimarySub;
                existingBlock.label = label;
                existingBlock.splits = splits;
                existingBlock.checklist = checklistToSave;
            }
        }
        cancelBlockEdit();
    } else {
        const blockId = 'b_' + Date.now();
        targetTpl.blocks.push({
            id: blockId,
            start,
            end,
            categoryId: resolvedPrimaryCat,
            subcategoryId: resolvedPrimarySub,
            label,
            splits,
            checklist: checklistToSave
        });
        document.getElementById('blockLabel').value = '';
        document.getElementById('blockStartTime').value = end;
        currentBlockDraftChecklist = [];
        closeChecklistEntryBox();
        closePasteOptionsBar();
        hideBlockCopyBanner();
        renderBlockDraftChecklist();
        const splitToggle = document.getElementById('enableBlockSplitToggle');
        const splitSection = document.getElementById('blockSplitSection');
        if (splitToggle) splitToggle.checked = false;
        if (splitSection) splitSection.classList.add('hidden');
        const rowsEl = document.getElementById('dynamicBlockSplitRows');
        if (rowsEl) rowsEl.innerHTML = '';
    }

    saveData();
}

function editBlock(tplId, blockId, focusChecklistId = null) {
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl || !tpl.blocks) return;
    const block = tpl.blocks.find(b => b.id === blockId);
    if (!block) return;

    editingBlockState = { tplId, blockId };
    document.getElementById('blockTemplateSelect').value = tplId;
    document.getElementById('blockStartTime').value = block.start;
    document.getElementById('blockEndTime').value = block.end;
    document.getElementById('blockCategorySelect').value = block.categoryId;
    populateSubcategorySelect(
        document.getElementById('blockSubcategorySelect'),
        block.categoryId,
        block.subcategoryId || 'sub_general'
    );
    document.getElementById('blockLabel').value = block.label;

    const splitToggle = document.getElementById('enableBlockSplitToggle');
    const splitSection = document.getElementById('blockSplitSection');
    const userSplits = Array.isArray(block.splits)
        ? block.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
        : [];
    const hasCustomSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);

    if (splitToggle && splitSection) {
        if (hasCustomSplits) {
            splitToggle.checked = true;
            splitSection.classList.remove('hidden');
            rebuildBlockSplitRows(userSplits);
        } else {
            splitToggle.checked = false;
            splitSection.classList.add('hidden');
        }
    }

    currentBlockDraftChecklist = (block.checklist || []).map(c => ({
        ...c,
        kind: getItemKind(c),
        weight: getItemWeight(c),
        countInDiscipline: c.countInDiscipline !== false,
        completedDates: Array.isArray(c.completedDates) ? [...c.completedDates] : [],
        slippedDates: Array.isArray(c.slippedDates) ? [...c.slippedDates] : [],
        slipNotes: (c.slipNotes && typeof c.slipNotes === 'object') ? { ...c.slipNotes } : {}
    }));
    closeChecklistEntryBox();
    renderBlockDraftChecklist();

    setFormEditMode('blockForm', true, 'Update Schedule Block ✓', '+ Add Schedule Block', cancelBlockEdit);
    document.getElementById('blockForm').scrollIntoView({ behavior: 'smooth', block: 'center' });

    if (focusChecklistId) {
        openChecklistEntryBox(focusChecklistId);
    } else {
        document.getElementById('blockLabel').focus();
    }
}

function deleteBlock(tplId, blockId) {
    if (confirm('Remove this hourly block from the template?')) {
        const tpl = appData.templates.find(t => t.id === tplId);
        if (!tpl || !tpl.blocks) return;
        tpl.blocks = tpl.blocks.filter(b => b.id !== blockId);
        if (editingBlockState && editingBlockState.tplId === tplId && editingBlockState.blockId === blockId) {
            cancelBlockEdit();
        }
        saveData();
    }
}

// --- Checklist Actions (Works for Today and Any Past/Selected Date) ---
function toggleChecklistItemToday(tplId, blockId, chkId, dateKey) {
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl || !tpl.blocks) return;
    const block = tpl.blocks.find(b => b.id === blockId);
    if (!block || !block.checklist) return;
    const item = block.checklist.find(c => c.id === chkId);
    if (!item) return;

    if (!Array.isArray(item.completedDates)) item.completedDates = [];
    if (item.completedDates.includes(dateKey)) {
        item.completedDates = item.completedDates.filter(d => d !== dateKey);
    } else {
        item.completedDates.push(dateKey);
    }
    saveData();
}

function jumpToEditChecklistItem(tplId, blockId, chkId) {
    switchTab('templates');
    editBlock(tplId, blockId, chkId);
}

function deleteChecklistItemFromToday(tplId, blockId, chkId) {
    if (!confirm('Remove this item from the template checklist?')) return;
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl || !tpl.blocks) return;
    const block = tpl.blocks.find(b => b.id === blockId);
    if (!block || !block.checklist) return;
    block.checklist = block.checklist.filter(c => c.id !== chkId);
    saveData();
}

// --- Calendar Selection & Template Mapping Handlers ---
function assignSelectedDays(tplId) {
    if (selectedDatesSet.size === 0) {
        alert('Please click and select at least one day in the calendar grid first.');
        return;
    }

    selectedDatesSet.forEach(dateKey => {
        if (tplId === null) {
            delete appData.dayMappings[dateKey];
        } else {
            appData.dayMappings[dateKey] = tplId;
        }
    });

    selectedDatesSet.clear();
    saveData();
    renderCalendarMatrix();
}

function selectAllDays() {
    const startStr = appData.tenure.start;
    const endStr = appData.tenure.end;
    if (!startStr || !endStr) return;

    const startDate = new Date(startStr);
    let curr = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const end = new Date(endStr);
    selectedDatesSet.clear();

    while (curr < end) {
        const year = curr.getFullYear();
        const month = String(curr.getMonth() + 1).padStart(2, '0');
        const day = String(curr.getDate()).padStart(2, '0');
        selectedDatesSet.add(`${year}-${month}-${day}`);
        curr.setDate(curr.getDate() + 1);
    }
    renderCalendarMatrix();
}

function clearDaySelection() {
    selectedDatesSet.clear();
    renderCalendarMatrix();
}

// ==========================================================================
// LOG DETAILS & FULL TEMPLATE INSPECTOR MODAL HANDLERS
// ==========================================================================

function openLogDetailModal(taskId) {
    activeLogDetailId = taskId;
    const modal = document.getElementById('logDetailModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderLogDetailModalContent();
    pushModalHistory('logDetail');
}

function closeLogDetailModal(fromPopState = false) {
    activeLogDetailId = null;
    const modal = document.getElementById('logDetailModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'logDetail') {
        history.back();
    }
}

function handleLogDetailBackdropClick(event) {
    if (event.target && event.target.id === 'logDetailModal') {
        closeLogDetailModal();
    }
}

function openTemplateDetailModal(tplId) {
    activeTemplateDetailId = tplId;
    const modal = document.getElementById('templateDetailModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderTemplateDetailModalContent();
    pushModalHistory('templateDetail');
}

function openActiveTodayTemplateModal() {
    if (activeTodayTemplateId) {
        openTemplateDetailModal(activeTodayTemplateId);
    }
}

function closeTemplateDetailModal(fromPopState = false) {
    activeTemplateDetailId = null;
    const modal = document.getElementById('templateDetailModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'templateDetail') {
        history.back();
    }
}

function handleTemplateDetailBackdropClick(event) {
    if (event.target && event.target.id === 'templateDetailModal') {
        closeTemplateDetailModal();
    }
}

function editBlockFromTemplateModal(tplId, blockId) {
    closeTemplateDetailModal();
    switchTab('templates');
    editBlock(tplId, blockId);
}

// ==========================================================================
// FULL BLOCK / PACK CHECKLIST MODAL HANDLERS
// ==========================================================================

let activeChecklistModalState = null; // { mode: 'block' | 'pack', tplId?, blockId?, packId?, filter }

function openBlockChecklistModal(tplId, blockId, initialFilter = 'all') {
    activeChecklistModalState = { mode: 'block', tplId, blockId, filter: initialFilter };
    const modal = document.getElementById('blockChecklistModal');
    if (modal) modal.classList.remove('hidden');
    renderBlockChecklistModalContent();
    pushModalHistory('blockChecklist');
}

function closeBlockChecklistModal(fromPopState = false) {
    activeChecklistModalState = null;
    const modal = document.getElementById('blockChecklistModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'blockChecklist') {
        history.back();
    }
}

function switchChecklistModalFilter(filter) {
    if (!activeChecklistModalState) return;
    activeChecklistModalState.filter = filter;
    renderBlockChecklistModalContent();
}

function handleChecklistModalBackdropClick(event) {
    if (event.target && event.target.id === 'blockChecklistModal') {
        closeBlockChecklistModal();
    }
}

function editChecklistItemFromModal(tplId, blockId, chkId) {
    closeBlockChecklistModal();
    jumpToEditChecklistItem(tplId, blockId, chkId);
}

// ==========================================================================
// MULTI-USER AUTH HANDLERS
// ==========================================================================

function toggleAuthMode() {
    const actionInput = document.getElementById('authActionInput');
    const titleEl = document.getElementById('authModalTitle');
    const submitBtn = document.getElementById('authSubmitBtn');
    const switchBtn = document.getElementById('authSwitchModeBtn');
    const errEl = document.getElementById('authErrorMsg');
    if (errEl) errEl.classList.add('hidden');

    if (actionInput.value === 'login') {
        actionInput.value = 'signup';
        titleEl.innerText = '✨ Create Time Ledger Account';
        submitBtn.innerText = 'Sign Up ➔';
        switchBtn.innerText = 'Have an account? Login';
    } else {
        actionInput.value = 'login';
        titleEl.innerText = '🔐 Sign In to Time Ledger';
        submitBtn.innerText = 'Login ➔';
        switchBtn.innerText = 'Need an account? Sign Up';
    }
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    const action = document.getElementById('authActionInput').value;
    const username = document.getElementById('authUsername').value.trim().toLowerCase();
    const password = document.getElementById('authPassword').value;
    const errEl = document.getElementById('authErrorMsg');
    const submitBtn = document.getElementById('authSubmitBtn');

    errEl.classList.add('hidden');
    submitBtn.disabled = true;

    try {
        const res = await fetch('/api/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action, username, password })
        });
        const result = await res.json();

        if (!res.ok) {
            errEl.innerText = result.error || 'Authentication failed.';
            errEl.classList.remove('hidden');
            submitBtn.disabled = false;
            return;
        }

        authSession = { username: result.username, token: result.token };
        localStorage.setItem('timeLedgerSession', JSON.stringify(authSession));

        if (result.data) {
            ensureChecklistCollections(result.data);
            appData = result.data;
            localStorage.setItem(getActiveStorageKey(), JSON.stringify(appData));
        } else {
            const existingUserLocal = JSON.parse(localStorage.getItem(getActiveStorageKey()));
            appData = existingUserLocal || getDefaultAppData();
            ensureChecklistCollections(appData);
            localStorage.setItem(getActiveStorageKey(), JSON.stringify(appData));
            await pushToCloud(true);
        }

        document.getElementById('authModal').classList.add('hidden');
        document.getElementById('authForm').reset();
        updateAccountHeaderUI();
        setSyncBadgeState('synced', '☁️ Synced');
        renderApp();
    } catch (err) {
        errEl.innerText = 'Network error. Please try again.';
        errEl.classList.remove('hidden');
    } finally {
        submitBtn.disabled = false;
    }
}

function handleAccountButtonClick() {
    if (authSession && authSession.username) {
        if (confirm(`Logged in as "${authSession.username}". Do you want to log out on this device?`)) {
            authSession = null;
            localStorage.removeItem('timeLedgerSession');
            appData = getDefaultAppData();
            updateAccountHeaderUI();
            setSyncBadgeState('offline', '☁️ Logged Out');
            renderApp();
            document.getElementById('authModal').classList.remove('hidden');
        }
    } else {
        document.getElementById('authModal').classList.remove('hidden');
    }
}

// ==========================================================================
// UNIVERSAL DRAG-AND-DROP ENGINE WITH FLIP ANIMATION & HAPTIC VIBRATION
// ==========================================================================

function triggerHaptic(pattern = 12) {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(pattern); } catch (e) {}
    }
}

function reorderArrayBySubsetIds(fullArray, orderedSubsetIds) {
    if (!Array.isArray(fullArray)) return [];
    const idSet = new Set(orderedSubsetIds);
    const idToItem = new Map(fullArray.map(item => [item.id, item]));
    const reorderedSubset = orderedSubsetIds.map(id => idToItem.get(id)).filter(Boolean);
    let subsetIdx = 0;
    return fullArray.map(item => idSet.has(item.id) ? reorderedSubset[subsetIdx++] : item);
}

function updateContainerNumbersLive(container) {
    if (!container) return;
    const items = container.querySelectorAll(':scope > .sortable-item');
    items.forEach((el, idx) => {
        const badge = el.querySelector('.sortable-index');
        if (badge) badge.innerText = `${idx + 1}.`;
    });
}

function animateSortableSwap(container, mutateDomFn) {
    const items = Array.from(container.querySelectorAll(':scope > .sortable-item'));
    const firstRects = new Map(items.map(el => [el, el.getBoundingClientRect()]));

    mutateDomFn();

    items.forEach(el => {
        const first = firstRects.get(el);
        const last = el.getBoundingClientRect();
        const dx = first.left - last.left;
        const dy = first.top - last.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            el.style.transition = 'none';
            el.style.transform = `translate(${dx}px, ${dy}px)`;
            void el.offsetHeight;
            el.style.transition = 'transform 220ms cubic-bezier(0.2, 0, 0, 1)';
            el.style.transform = '';
        }
    });
}

function applyNewSortableOrder(containerId, orderedIds) {
    if (!orderedIds || orderedIds.length === 0) return;

    if (containerId === 'categoryListContainer' || containerId === 'categoryBreakdownList') {
        appData.categories = reorderArrayBySubsetIds(appData.categories, orderedIds);
        saveData();
    } else if (containerId === 'templateListContainer') {
        appData.templates = reorderArrayBySubsetIds(appData.templates, orderedIds);
        saveData();
        renderCalendarMatrix();
    } else if (containerId === 'checklistPacksListContainer') {
        ensureChecklistCollections(appData);
        appData.checklistPacks = reorderArrayBySubsetIds(appData.checklistPacks, orderedIds);
        saveData();
    } else if (containerId === 'packDraftItemsContainer') {
        currentPackDraftItems = reorderArrayBySubsetIds(currentPackDraftItems, orderedIds);
        renderPackDraftItems();
    } else if (containerId === 'catDraftSubcategoriesList') {
        currentCategoryDraftSubcategories = reorderArrayBySubsetIds(currentCategoryDraftSubcategories, orderedIds);
        renderCategoryDraftSubcategories();
    } else if (containerId === 'blockDraftChecklistContainer') {
        currentBlockDraftChecklist = reorderArrayBySubsetIds(currentBlockDraftChecklist, orderedIds);
        renderBlockDraftChecklist();
    } else if (containerId === 'modalSubcategoryBarsList' && activeBreakdownModalCatId) {
        const cat = appData.categories.find(c => c.id === activeBreakdownModalCatId);
        if (cat && Array.isArray(cat.subcategories)) {
            cat.subcategories = reorderArrayBySubsetIds(cat.subcategories, orderedIds);
            saveData();
        }
    } else if (containerId === 'modalChecklistItemsList' && activeChecklistModalState) {
        if (activeChecklistModalState.mode === 'pack') {
            ensureChecklistCollections(appData);
            const pack = appData.checklistPacks.find(p => p.id === activeChecklistModalState.packId);
            if (pack && Array.isArray(pack.items)) {
                pack.items = reorderArrayBySubsetIds(pack.items, orderedIds);
                saveData();
            }
        } else {
            const tpl = appData.templates.find(t => t.id === activeChecklistModalState.tplId);
            const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === activeChecklistModalState.blockId) : null;
            if (block && Array.isArray(block.checklist)) {
                block.checklist = reorderArrayBySubsetIds(block.checklist, orderedIds);
                saveData();
            }
        }
    }
}

(function initSortableDragEngine() {
    let dragState = null;

    document.addEventListener('pointerdown', e => {
        const handle = e.target.closest('.drag-handle');
        if (!handle) return;

        const item = handle.closest('.sortable-item');
        const container = item ? item.parentElement : null;
        if (!item || !container) return;

        e.preventDefault();
        e.stopPropagation();
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}

        item.classList.add('is-dragging');
        triggerHaptic(18);

        dragState = {
            pointerId: e.pointerId,
            item,
            container,
            lastSwapTime: 0,
            initialOrder: Array.from(container.querySelectorAll(':scope > .sortable-item')).map(el => el.dataset.id).join(',')
        };
    });

    document.addEventListener('pointermove', e => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        e.preventDefault();

        const { item, container } = dragState;
        const now = Date.now();
        if (now - dragState.lastSwapTime < 110) return;

        const edgeThreshold = 55;
        if (container.scrollHeight > container.clientHeight) {
            const cRect = container.getBoundingClientRect();
            if (e.clientY - cRect.top < edgeThreshold) container.scrollTop -= 8;
            else if (cRect.bottom - e.clientY < edgeThreshold) container.scrollTop += 8;
        } else {
            if (e.clientY < edgeThreshold) window.scrollBy(0, -10);
            else if (window.innerHeight - e.clientY < edgeThreshold) window.scrollBy(0, 10);
        }

        item.style.pointerEvents = 'none';
        const elemBelow = document.elementFromPoint(e.clientX, e.clientY);
        item.style.pointerEvents = '';

        if (!elemBelow) return;
        const targetItem = elemBelow.closest('.sortable-item');
        if (!targetItem || targetItem === item || targetItem.parentElement !== container) return;

        const siblings = Array.from(container.querySelectorAll(':scope > .sortable-item'));
        const dragIndex = siblings.indexOf(item);
        const targetIndex = siblings.indexOf(targetItem);
        if (dragIndex === -1 || targetIndex === -1) return;

        animateSortableSwap(container, () => {
            if (dragIndex < targetIndex) {
                container.insertBefore(item, targetItem.nextSibling);
            } else {
                container.insertBefore(item, targetItem);
            }
            updateContainerNumbersLive(container);
        });

        dragState.lastSwapTime = now;
        triggerHaptic(10);
    });

    function finishDrag(e) {
        if (!dragState || (e && e.pointerId !== undefined && e.pointerId !== dragState.pointerId)) return;
        const { item, container, initialOrder } = dragState;
        dragState = null;

        item.classList.remove('is-dragging');
        item.style.transform = '';
        item.style.transition = '';

        const newOrderedIds = Array.from(container.querySelectorAll(':scope > .sortable-item'))
            .map(el => el.dataset.id)
            .filter(Boolean);

        if (newOrderedIds.join(',') !== initialOrder) {
            triggerHaptic([12, 30, 16]);
            applyNewSortableOrder(container.id, newOrderedIds);
        }
    }

    document.addEventListener('pointerup', finishDrag);
    document.addEventListener('pointercancel', finishDrag);
})();

// ==========================================================================
// COPY BLOCK, CHECKLIST CLIPBOARD & PUSH TO MULTIPLE TEMPLATES
// ==========================================================================

let copiedChecklistItems = [];
let pushChecklistMode = 'replace'; // 'replace' | 'append'
let isPushModalOpen = false;

function showQuickToast(message) {
    let toast = document.getElementById('quickToastEl');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'quickToastEl';
        toast.className = 'quick-toast';
        document.body.appendChild(toast);
    }
    toast.innerText = message;
    toast.classList.add('show');
    clearTimeout(toast._hideTimer);
    toast._hideTimer = setTimeout(() => toast.classList.remove('show'), 2600);
}

function showBlockCopyBanner(text) {
    const banner = document.getElementById('blockCopyBanner');
    const textEl = document.getElementById('blockCopyBannerText');
    if (banner && textEl) {
        textEl.innerText = text;
        banner.classList.remove('hidden');
    }
}

function hideBlockCopyBanner() {
    const banner = document.getElementById('blockCopyBanner');
    if (banner) banner.classList.add('hidden');
}

function makeFreshChecklistClones(items) {
    const nowTs = Date.now();
    const todayKey = getLocalDateKey();
    return (items || []).map((c, idx) => ({
        id: `chk_${nowTs}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
        title: c.title || '',
        description: c.description || '',
        kind: getItemKind(c),
        weight: getItemWeight(c),
        countInDiscipline: c.countInDiscipline !== false,
        createdAt: todayKey,
        completedDates: [],
        slippedDates: [],
        slipNotes: {}
    }));
}

function updateChecklistClipboardUI() {
    const copyBtn = document.getElementById('copyDraftChecklistBtn');
    const pasteBtn = document.getElementById('pasteDraftChecklistBtn');
    const pushBtn = document.getElementById('pushDraftChecklistBtn');
    const hasDraftItems = Array.isArray(currentBlockDraftChecklist) && currentBlockDraftChecklist.length > 0;
    const copiedCount = copiedChecklistItems.length;

    if (copyBtn) copyBtn.classList.toggle('hidden', !hasDraftItems);
    if (pushBtn) pushBtn.classList.toggle('hidden', !hasDraftItems);

    if (pasteBtn) {
        pasteBtn.classList.toggle('hidden', copiedCount === 0);
        if (copiedCount > 0) {
            pasteBtn.innerText = `📥 Paste (${copiedCount})`;
        }
    }
}

function copyDraftChecklist() {
    if (!currentBlockDraftChecklist || currentBlockDraftChecklist.length === 0) return;
    copiedChecklistItems = currentBlockDraftChecklist.map(c => ({
        title: c.title || '',
        description: c.description || '',
        kind: getItemKind(c),
        weight: getItemWeight(c),
        countInDiscipline: c.countInDiscipline !== false
    }));
    updateChecklistClipboardUI();
    showQuickToast(`📋 Copied ${copiedChecklistItems.length} checklist item(s)`);
}

function handlePasteDraftChecklistClick() {
    if (copiedChecklistItems.length === 0) return;
    if (!currentBlockDraftChecklist || currentBlockDraftChecklist.length === 0) {
        applyPastedChecklist('append');
        return;
    }
    const bar = document.getElementById('checklistPasteOptionsBar');
    const summary = document.getElementById('pasteOptionsSummary');
    if (summary) {
        summary.innerText = `Paste ${copiedChecklistItems.length} copied item(s) into this block:`;
    }
    if (bar) bar.classList.toggle('hidden');
}

function closePasteOptionsBar() {
    const bar = document.getElementById('checklistPasteOptionsBar');
    if (bar) bar.classList.add('hidden');
}

function applyPastedChecklist(mode) {
    if (copiedChecklistItems.length === 0) return;
    const freshClones = makeFreshChecklistClones(copiedChecklistItems);
    if (mode === 'replace') {
        currentBlockDraftChecklist = freshClones;
    } else {
        currentBlockDraftChecklist = [...(currentBlockDraftChecklist || []), ...freshClones];
    }
    closePasteOptionsBar();
    renderBlockDraftChecklist();
    showQuickToast(mode === 'replace'
        ? `↻ Replaced checklist with ${freshClones.length} item(s)`
        : `📥 Appended ${freshClones.length} checklist item(s)`);
}

function copyBlockToForm(tplId, blockId) {
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl || !tpl.blocks) return;
    const block = tpl.blocks.find(b => b.id === blockId);
    if (!block) return;

    editingBlockState = null;
    setFormEditMode('blockForm', false, 'Update Schedule Block ✓', '+ Add Schedule Block');

    document.getElementById('blockStartTime').value = block.start;
    document.getElementById('blockEndTime').value = block.end;
    document.getElementById('blockCategorySelect').value = block.categoryId;
    populateSubcategorySelect(
        document.getElementById('blockSubcategorySelect'),
        block.categoryId,
        block.subcategoryId || 'sub_general'
    );
    document.getElementById('blockLabel').value = block.label;

    const splitToggle = document.getElementById('enableBlockSplitToggle');
    const splitSection = document.getElementById('blockSplitSection');
    const userSplits = Array.isArray(block.splits)
        ? block.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
        : [];
    const hasCustomSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);

    if (splitToggle && splitSection) {
        if (hasCustomSplits) {
            splitToggle.checked = true;
            splitSection.classList.remove('hidden');
            rebuildBlockSplitRows(userSplits);
        } else {
            splitToggle.checked = false;
            splitSection.classList.add('hidden');
        }
    }

    currentBlockDraftChecklist = makeFreshChecklistClones(block.checklist || []);
    if (currentBlockDraftChecklist.length > 0) {
        copiedChecklistItems = currentBlockDraftChecklist.map(c => ({
            title: c.title,
            description: c.description,
            kind: getItemKind(c),
            weight: getItemWeight(c),
            countInDiscipline: c.countInDiscipline !== false
        }));
    }

    closeChecklistEntryBox();
    closePasteOptionsBar();
    renderBlockDraftChecklist();

    showBlockCopyBanner(`📋 Cloned "${block.label}" (${block.start}–${block.end}) — pick Target Template & click "+ Add Schedule Block"`);
    document.getElementById('blockForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('blockTemplateSelect').focus();
}

function openPushChecklistModal() {
    if (!currentBlockDraftChecklist || currentBlockDraftChecklist.length === 0) {
        showQuickToast('Add at least one checklist item first.');
        return;
    }

    pushChecklistMode = 'replace';
    isPushModalOpen = true;
    const modal = document.getElementById('pushChecklistModal');
    if (modal) modal.classList.remove('hidden');

    updatePushModeButtonsUI();
    renderPushChecklistTargets();
    pushModalHistory('pushChecklist');
}

function closePushChecklistModal(fromPopState = false) {
    isPushModalOpen = false;
    const modal = document.getElementById('pushChecklistModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'pushChecklist') {
        history.back();
    }
}

function handlePushModalBackdropClick(event) {
    if (event.target && event.target.id === 'pushChecklistModal') {
        closePushChecklistModal();
    }
}

function setPushChecklistMode(mode) {
    pushChecklistMode = mode;
    updatePushModeButtonsUI();
}

function updatePushModeButtonsUI() {
    const repBtn = document.getElementById('pushModeReplaceBtn');
    const appBtn = document.getElementById('pushModeAppendBtn');
    if (repBtn) repBtn.classList.toggle('active', pushChecklistMode === 'replace');
    if (appBtn) appBtn.classList.toggle('active', pushChecklistMode === 'append');
}

function renderPushChecklistTargets() {
    const listEl = document.getElementById('pushTargetBlocksList');
    const subEl = document.getElementById('pushModalSubtitle');
    if (!listEl) return;

    const currentLabel = (document.getElementById('blockLabel')?.value || '').trim().toLowerCase();
    const currentCatId = document.getElementById('blockCategorySelect')?.value || '';
    const currentStart = document.getElementById('blockStartTime')?.value || '';
    const currentEnd = document.getElementById('blockEndTime')?.value || '';

    if (subEl) {
        subEl.innerText = `Pushing ${currentBlockDraftChecklist.length} checklist item(s). Matching blocks are pre-selected.`;
    }

    listEl.innerHTML = '';
    let renderedBlocksCount = 0;

    appData.templates.forEach(tpl => {
        const blocks = [...(tpl.blocks || [])]
            .filter(b => !(editingBlockState && editingBlockState.tplId === tpl.id && editingBlockState.blockId === b.id))
            .sort((a, b) => a.start.localeCompare(b.start));

        if (blocks.length === 0) return;

        const groupDiv = document.createElement('div');
        groupDiv.className = 'push-template-group';

        const blocksHtml = blocks.map(b => {
            renderedBlocksCount++;
            const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Category', color: '#6366f1' };
            const bLabelLower = (b.label || '').trim().toLowerCase();
            const isExactLabelMatch = currentLabel && bLabelLower === currentLabel;
            const isSameSlotAndCat = currentCatId && b.categoryId === currentCatId && b.start === currentStart && b.end === currentEnd;
            const isStrongMatch = Boolean(isExactLabelMatch || isSameSlotAndCat);
            const existingChkCount = (b.checklist && b.checklist.length) ? b.checklist.length : 0;

            return `
                <label class="push-block-option ${isStrongMatch ? 'is-match' : ''}">
                    <div style="display:flex; align-items:center; gap:0.55rem; min-width:0;">
                        <input type="checkbox" class="form-checkbox push-target-checkbox"
                            data-tpl-id="${tpl.id}" data-block-id="${b.id}" data-is-match="${isStrongMatch ? '1' : '0'}"
                            ${isStrongMatch ? 'checked' : ''}
                            onchange="updatePushApplyCount()">
                        <div style="min-width:0;">
                            <div style="font-size:0.8rem; font-weight:700; color:#fff; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">
                                <span class="font-mono" style="color:var(--accent-cyan);">${escapeHtml(b.start)}-${escapeHtml(b.end)}</span> • ${escapeHtml(b.label)}
                            </div>
                            <div style="font-size:0.71rem; color:var(--text-secondary);">
                                ${escapeHtml(cat.name)} • Currently ${existingChkCount} item(s)
                            </div>
                        </div>
                    </div>
                    ${isStrongMatch ? '<span class="push-match-badge">✨ Match</span>' : ''}
                </label>
            `;
        }).join('');

        groupDiv.innerHTML = `
            <div class="push-template-header">
                <span class="color-dot" style="background-color:${tpl.color};"></span>
                <span>${escapeHtml(tpl.name)}</span>
            </div>
            ${blocksHtml}
        `;
        listEl.appendChild(groupDiv);
    });

    if (renderedBlocksCount === 0) {
        listEl.innerHTML = `<div class="empty-state">No other template blocks available to push to yet.</div>`;
    }

    updatePushApplyCount();
}

function selectPushTargets(mode) {
    document.querySelectorAll('#pushTargetBlocksList .push-target-checkbox').forEach(cb => {
        if (mode === 'all') cb.checked = true;
        else if (mode === 'none') cb.checked = false;
        else if (mode === 'matches') cb.checked = cb.dataset.isMatch === '1';
    });
    updatePushApplyCount();
}

function updatePushApplyCount() {
    const checked = document.querySelectorAll('#pushTargetBlocksList .push-target-checkbox:checked').length;
    const btn = document.getElementById('pushApplyBtn');
    if (btn) {
        btn.innerText = `Apply to Selected (${checked})`;
        btn.disabled = checked === 0;
    }
}

function applyPushChecklistToTargets() {
    const checkboxes = Array.from(document.querySelectorAll('#pushTargetBlocksList .push-target-checkbox:checked'));
    if (checkboxes.length === 0) return;

    let updatedCount = 0;

    checkboxes.forEach(cb => {
        const tpl = appData.templates.find(t => t.id === cb.dataset.tplId);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === cb.dataset.blockId) : null;
        if (!block) return;

        const existingList = Array.isArray(block.checklist) ? block.checklist : [];

        if (pushChecklistMode === 'replace') {
            const existingMetaByTitle = new Map(
                existingList.map(c => [(c.title || '').trim().toLowerCase(), {
                    completedDates: Array.isArray(c.completedDates) ? [...c.completedDates] : [],
                    slippedDates: Array.isArray(c.slippedDates) ? [...c.slippedDates] : [],
                    slipNotes: (c.slipNotes && typeof c.slipNotes === 'object') ? { ...c.slipNotes } : {},
                    createdAt: c.createdAt || getLocalDateKey()
                }])
            );
            block.checklist = makeFreshChecklistClones(currentBlockDraftChecklist).map(item => {
                const key = item.title.trim().toLowerCase();
                if (existingMetaByTitle.has(key)) {
                    const prev = existingMetaByTitle.get(key);
                    item.completedDates = prev.completedDates;
                    item.slippedDates = prev.slippedDates;
                    item.slipNotes = prev.slipNotes;
                    item.createdAt = prev.createdAt;
                }
                return item;
            });
        } else {
            block.checklist = [...existingList, ...makeFreshChecklistClones(currentBlockDraftChecklist)];
        }
        updatedCount++;
    });

    saveData();
    closePushChecklistModal();
    showQuickToast(`✅ Updated checklist in ${updatedCount} block(s)`);
}

// ==========================================================================
// DOM LISTENERS & APP BOOTSTRAP (WITH TAB PERSISTENCE ON REFRESH)
// ==========================================================================

document.getElementById('logCategory').addEventListener('change', function () {
    populateSubcategorySelect(document.getElementById('logSubcategory'), this.value);
    const primarySplitSelect = document.getElementById('splitPrimaryCatSelect');
    const primarySplitSubSelect = document.getElementById('splitPrimarySubSelect');
    if (primarySplitSelect) {
        primarySplitSelect.value = this.value;
        if (primarySplitSubSelect) {
            populateSubcategorySelect(primarySplitSubSelect, this.value);
        }
    }
});

const logSubSelectEl = document.getElementById('logSubcategory');
if (logSubSelectEl) {
    logSubSelectEl.addEventListener('change', function () {
        const primarySplitSubSelect = document.getElementById('splitPrimarySubSelect');
        if (primarySplitSubSelect) {
            primarySplitSubSelect.value = this.value;
        }
    });
}

['logFromTime', 'logToTime'].forEach(inputId => {
    document.getElementById(inputId).addEventListener('change', function () {
        if (document.getElementById('enableSplitToggle').checked && typeof window.syncSplitInput === 'function') {
            document.querySelectorAll('#dynamicSplitRows .split-pct-input').forEach((inp, idx) => {
                window.syncSplitInput(inp, idx, 'init');
            });
        }
    });
});

const blockCatSelectEl = document.getElementById('blockCategorySelect');
if (blockCatSelectEl) {
    blockCatSelectEl.addEventListener('change', function () {
        populateSubcategorySelect(document.getElementById('blockSubcategorySelect'), this.value);
        const primarySplitCat = document.getElementById('blockSplitPrimaryCatSelect');
        const primarySplitSub = document.getElementById('blockSplitPrimarySubSelect');
        if (primarySplitCat) {
            primarySplitCat.value = this.value;
            if (primarySplitSub) {
                populateSubcategorySelect(primarySplitSub, this.value);
            }
        }
    });
}

const blockSubSelectEl = document.getElementById('blockSubcategorySelect');
if (blockSubSelectEl) {
    blockSubSelectEl.addEventListener('change', function () {
        const primarySplitSub = document.getElementById('blockSplitPrimarySubSelect');
        if (primarySplitSub) {
            primarySplitSub.value = this.value;
        }
    });
}

['blockStartTime', 'blockEndTime'].forEach(inputId => {
    const el = document.getElementById(inputId);
    if (el) {
        el.addEventListener('change', function () {
            const toggle = document.getElementById('enableBlockSplitToggle');
            if (toggle && toggle.checked && typeof window.syncBlockSplitInput === 'function') {
                document.querySelectorAll('#dynamicBlockSplitRows .block-split-pct-input').forEach((inp, idx) => {
                    window.syncBlockSplitInput(inp, idx, 'init');
                });
            }
        });
    }
});

if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js').catch(err => {
            console.warn('Service worker registration skipped:', err);
        });
    });
}

// Restore active tab on reload instead of resetting to Today
const initialTab = resolveInitialTab();
history.replaceState({ tab: initialTab, modal: null }, '', `#${initialTab}`);

// Initial local render + immediate cloud sync
renderCategoryDraftSubcategories();
resetChecklistPackForm();
switchTab(initialTab, false, null, true);
renderApp();
pullFromCloud();

// Auto-pull latest data on tab focus
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        pullFromCloud();
    }
});

// Keep "● LIVE NOW" block & checklist highlights fresh every minute without touching open forms
setInterval(() => {
    if (document.visibilityState === 'visible') {
        renderTodayBanner();
        renderTodayChecklists();
    }
}, 60000);
