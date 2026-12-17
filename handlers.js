// ==========================================================================
// EVENT HANDLERS, CRUD ACTIONS & INITIALIZATION (V16 — FINAL PRODUCTION)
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

function syncModalBodyLock() {
    const hasOpenModal = Boolean(document.querySelector('.modal-backdrop:not(.hidden)'));
    document.body.classList.toggle('modal-open', hasOpenModal);
}

(function initModalBodyLockObserver() {
    const observer = new MutationObserver(syncModalBodyLock);
    document.querySelectorAll('.modal-backdrop').forEach(el => {
        observer.observe(el, { attributes: true, attributeFilter: ['class'] });
    });
    syncModalBodyLock();
})();

function pushModalHistory(modalName) {
    if (!history.state || history.state.modal !== modalName) {
        history.pushState({ tab: activeTabId, modal: modalName }, '', `#${activeTabId}-${modalName}`);
    }
}

function closeAllModalsForNav() {
    while (closeTopModal(true)) {
        // Closes every open modal without firing async history.back() calls
    }
    if (history.state && history.state.modal) {
        history.replaceState({ tab: activeTabId, modal: null }, '', `#${activeTabId}`);
    }
}

function closeTopModal(fromPopState = false) {
    if (typeof appConfirmModalState !== 'undefined' && appConfirmModalState) {
        closeConfirmModal(fromPopState);
        return true;
    }
    if (typeof avoidSlipModalState !== 'undefined' && avoidSlipModalState) {
        closeAvoidSlipModal(fromPopState);
        return true;
    }
    if (typeof calEditAdHocState !== 'undefined' && calEditAdHocState) {
        closeCalEditAdHocModal(fromPopState);
        return true;
    }
    if (typeof quickSubModalState !== 'undefined' && quickSubModalState) {
        closeQuickSubItemModal(fromPopState);
        return true;
    }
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
    if (typeof isTenureReportOpen !== 'undefined' && isTenureReportOpen) {
        closeTenureReportModal(fromPopState);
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

    if (typeof applyPanelLayoutToDom === 'function') {
        applyPanelLayoutToDom();
    }

    if (tabId === 'tasks') {
        switchTasksSubtab(activeTasksSubtab || 'action', false);
    }
    if (typeof renderVisiblePanels === 'function') {
        renderVisiblePanels();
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
    const subtabBar = document.getElementById('tasksSubtabBar');

    const layout = getNormalizedPanelLayout();
    const bothInTasksTab = layout.tasks.includes('panel-action-tasks') && layout.tasks.includes('panel-checklist-packs');
    const useSubtabs = bothInTasksTab && !isLayoutMode;

    if (subtabBar) subtabBar.classList.toggle('hidden', !useSubtabs);
    if (actionBtn) actionBtn.classList.toggle('active', activeTasksSubtab === 'action');
    if (packsBtn) packsBtn.classList.toggle('active', activeTasksSubtab === 'packs');

    if (useSubtabs) {
        if (actionPanel) actionPanel.classList.toggle('hidden', activeTasksSubtab !== 'action');
        if (packsPanel) packsPanel.classList.toggle('hidden', activeTasksSubtab !== 'packs');
    } else {
        if (actionPanel) actionPanel.classList.remove('hidden');
        if (packsPanel) packsPanel.classList.remove('hidden');
    }

    if (activeTasksSubtab === 'packs' || !useSubtabs) {
        if (typeof _dirtyPanels !== 'undefined') _dirtyPanels.packs = true;
        renderChecklistPacksList();
        renderPackDraftItems();
        if (typeof _dirtyPanels !== 'undefined') _dirtyPanels.packs = false;
    }
    if (activeTasksSubtab === 'action' || !useSubtabs) {
        if (typeof _dirtyPanels !== 'undefined') _dirtyPanels.tasksQueue = true;
        renderTaskQueueList();
        renderTaskDraftSubItems();
        if (typeof _dirtyPanels !== 'undefined') _dirtyPanels.tasksQueue = false;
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

        if (isLayoutMode) {
            swipeStart = null;
            return;
        }

        const target = e.target;
        if (!target || target.closest('input, textarea, select, .drag-handle, .layout-panel-handle, .split-slider, .modal-backdrop, .app-header, [data-no-swipe]')) {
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
    sessionTouchedChecklistKeys.clear();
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
    if (calendarViewMode !== 'checklists') {
        calendarSpotlight = null;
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
    closeAllModalsForNav();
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

    closeAllModalsForNav();
    setActiveViewDate(dateStr);
    switchTab(getPanelCurrentTab('panel-log-form'));
    prefillLogFromBlock(dateStr, startTime, endTime, categoryId, resolvedLabel, blockId);
}

function prefillBlankLogForDate(dateStr) {
    closeAllModalsForNav();
    setActiveViewDate(dateStr);
    switchTab(getPanelCurrentTab('panel-log-form'));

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
    updateLogOverlapWarning();
    document.getElementById('logSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById('logTitle').focus();
}

function editLogFromDayInspector(taskId) {
    closeAllModalsForNav();
    editLoggedTask(taskId);
}

// ==========================================================================
// V9 UNIVERSAL RECURSIVE TREE ACTIONS (ALL 4 LAYERS + AUTO-COLLAPSE + +SUB)
// ==========================================================================

function resolveInheritedScheduleForAncestors(baseSchedule, ancestors) {
    let eff = baseSchedule || { type: 'manual' };
    if (Array.isArray(ancestors)) {
        ancestors.forEach(anc => {
            if (anc && anc.schedule && anc.schedule.type) {
                eff = anc.schedule;
            }
        });
    }
    return eff;
}

function toggleChecklistTreeExpand(scopeKey, itemId, defaultCollapsed = false) {
    const key = makeTreeNodeKey(scopeKey, itemId);
    const currentlyExpanded = Object.prototype.hasOwnProperty.call(treeExpandState, key)
        ? Boolean(treeExpandState[key])
        : !Boolean(defaultCollapsed);
    treeExpandState[key] = !currentlyExpanded;

    renderTodayChecklists();
    renderTaskQueueList();
    if (activeDayInspectorDateStr) renderDayInspectorModalContent();
    if (activeChecklistModalState) renderBlockChecklistModalContent();
}

function toggleBlockDraftChecklistSection() {
    isBlockDraftChecklistCollapsed = !isBlockDraftChecklistCollapsed;
    renderBlockDraftChecklist();
}

function toggleDraftTreeExpand(scopeKey, itemId) {
    const key = `${scopeKey}::${itemId}`;
    const currentlyExpanded = isDraftTreeNodeExpanded(scopeKey, itemId);
    draftTreeExpandState[key] = !currentlyExpanded;

    if (scopeKey === 'draft:block') renderBlockDraftChecklist();
    else if (scopeKey === 'draft:pack') renderPackDraftItems();
    else if (scopeKey === 'draft:task') renderTaskDraftSubItems();
}

function toggleIgnoreChecklistItem(layer, refA, refB, itemId, dateStr) {
    ensureChecklistCollections(appData);
    let rootList = null;

    if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        if (pack && Array.isArray(pack.items)) rootList = pack.items;
    } else if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        if (block && Array.isArray(block.checklist)) rootList = block.checklist;
    }
    if (!rootList) return;

    const found = findItemInTree(rootList, itemId);
    if (!found) return;
    const item = found.item;

    if (!Array.isArray(item.ignoredDates)) item.ignoredDates = [];
    if (item.ignoredDates.includes(dateStr)) {
        item.ignoredDates = item.ignoredDates.filter(d => d !== dateStr);
        saveData();
        showQuickToast(`↩ Restored "${item.title}" for ${dateStr}`);
    } else {
        item.ignoredDates.push(dateStr);
        saveData();
        showQuickToast(`⊘ Ignored "${item.title}" for ${dateStr}`);
    }
}

function syncActionTaskCompletionRecord(task, shouldComplete, dateStr) {
    if (!task) return;
    if (shouldComplete && !task.completed) {
        if (editingQueueTaskId === task.id) cancelQueueTaskEdit();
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
    } else if (!shouldComplete && task.completed) {
        task.completed = false;
        task.completedAt = null;
        appData.tasks = (appData.tasks || []).filter(t => !(t.sourceTaskId === task.id && t.from === t.to));
    }
}

function toggleLiveChecklistNode(layer, refA, refB, itemId, dateStr, scopeKey, targetChecked) {
    ensureChecklistCollections(appData);
    const checked = Boolean(targetChecked);

    if (layer === 'action_task') {
        const task = (appData.tasksQueue || []).find(t => t.id === refA);
        if (!task || !Array.isArray(task.subItems)) return;
        const found = findItemInTree(task.subItems, itemId);
        if (!found) return;

        const opts = { mode: 'boolean', dateStr };
        toggleTreeNodeDoState(found.item, checked, opts);
        const autoTitle = syncTreeCollapseAfterToggle(task.subItems, itemId, scopeKey, opts, checked);

        const taskEval = evaluateChecklistTreeNode(task, {
            mode: 'boolean',
            dateStr,
            parentCounted: task.countInDiscipline !== false
        });

        const wasCompleted = Boolean(task.completed);
        if (taskEval.isDone && !taskEval.isSlipped && !wasCompleted) {
            syncActionTaskCompletionRecord(task, true, dateStr);
            setTreeNodeExpanded(scopeKey, task.id, false);
            saveData();
            showQuickToast(`✅ Completed "${task.title || task.text}"`);
            return;
        }
        if ((!taskEval.isDone || taskEval.isSlipped) && wasCompleted) {
            syncActionTaskCompletionRecord(task, false, dateStr);
            setTreeNodeExpanded(scopeKey, task.id, true);
            saveData();
            showQuickToast(`↩ Reopened "${task.title || task.text}"`);
            return;
        }

        saveData();
        if (autoTitle) showQuickToast(`✅ Completed "${autoTitle}"`);
        return;
    }

    if (layer === 'adhoc') {
        const list = appData.adHocChecklists[refA] || [];
        const found = findItemInTree(list, itemId);
        if (!found) return;

        const opts = { mode: 'boolean', dateStr: refA };
        toggleTreeNodeDoState(found.item, checked, opts);
        const autoTitle = syncTreeCollapseAfterToggle(list, itemId, scopeKey, opts, checked);
        saveData();
        if (autoTitle) showQuickToast(`✅ Completed "${autoTitle}"`);
        return;
    }

    if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        if (!pack || !Array.isArray(pack.items)) return;
        const found = findItemInTree(pack.items, itemId);
        if (!found) return;

        const rootItemId = (found.ancestors && found.ancestors.length > 0) ? found.ancestors[0].id : found.item.id;
        sessionTouchedChecklistKeys.add(`pack:${refA}::${rootItemId}:${dateStr}`);

        const inheritedSchedule = resolveInheritedScheduleForAncestors(pack.schedule, found.ancestors);
        toggleTreeNodeDoState(found.item, checked, { mode: 'dated', dateStr, pack, inheritedSchedule });
        const autoTitle = syncTreeCollapseAfterToggle(
            pack.items,
            itemId,
            scopeKey,
            { mode: 'dated', dateStr, pack, inheritedSchedule: pack.schedule },
            checked
        );
        saveData();
        if (autoTitle) showQuickToast(`✅ Completed "${autoTitle}"`);
        return;
    }

    if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        if (!block || !Array.isArray(block.checklist)) return;
        const found = findItemInTree(block.checklist, itemId);
        if (!found) return;

        const rootItemId = (found.ancestors && found.ancestors.length > 0) ? found.ancestors[0].id : found.item.id;
        sessionTouchedChecklistKeys.add(`template:${refA}:${refB}:${rootItemId}:${dateStr}`);

        const opts = { mode: 'dated', dateStr };
        toggleTreeNodeDoState(found.item, checked, opts);
        const autoTitle = syncTreeCollapseAfterToggle(block.checklist, itemId, scopeKey, opts, checked);
        saveData();
        if (autoTitle) showQuickToast(`✅ Completed "${autoTitle}"`);
    }
}

let avoidSlipModalState = null; // { layer, refA, refB, itemId, dateStr, itemTitle }

function openAvoidSlipModal(layer, refA, refB, itemId, dateStr, itemTitle, weight) {
    avoidSlipModalState = { layer, refA, refB, itemId, dateStr, itemTitle };
    const modal = document.getElementById('avoidSlipModal');
    const titleEl = document.getElementById('avoidSlipModalTitle');
    const subEl = document.getElementById('avoidSlipModalSub');
    const noteEl = document.getElementById('avoidSlipNoteInput');

    if (titleEl) titleEl.innerText = `⚠️ Slip: ${itemTitle}`;
    if (subEl) subEl.innerText = `Recording guardrail slip (${formatWeightBadge(weight)} weight) on ${dateStr}. Add an optional trigger note below.`;
    if (noteEl) noteEl.value = '';

    if (modal) modal.classList.remove('hidden');
    pushModalHistory('avoidSlip');
    if (noteEl) noteEl.focus();
}

function closeAvoidSlipModal(fromPopState = false) {
    avoidSlipModalState = null;
    const modal = document.getElementById('avoidSlipModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'avoidSlip') {
        history.back();
    }
}

function handleAvoidSlipBackdropClick(event) {
    if (event.target && event.target.id === 'avoidSlipModal') {
        closeAvoidSlipModal();
    }
}

function appendAvoidSlipTag(tag) {
    const noteEl = document.getElementById('avoidSlipNoteInput');
    if (!noteEl) return;
    const current = noteEl.value.trim();
    if (!current) {
        noteEl.value = tag;
    } else if (!current.toLowerCase().includes(tag.toLowerCase())) {
        noteEl.value = `${current}, ${tag}`;
    }
    noteEl.focus();
}

function handleAvoidSlipSubmit(e) {
    e.preventDefault();
    if (!avoidSlipModalState) return;
    const { layer, refA, refB, itemId, dateStr } = avoidSlipModalState;
    const note = (document.getElementById('avoidSlipNoteInput')?.value || '').trim();
    closeAvoidSlipModal();

    ensureChecklistCollections(appData);

    if (layer === 'action_task') {
        const task = (appData.tasksQueue || []).find(t => t.id === refA);
        const found = task && Array.isArray(task.subItems) ? findItemInTree(task.subItems, itemId) : null;
        if (!found) return;
        found.item.slipped = true;
        found.item.slipNote = note;
        if (task.completed) syncActionTaskCompletionRecord(task, false, dateStr);
        saveData();
        showQuickToast(`⚠️ Recorded slip on "${found.item.title}"`);
        return;
    }

    if (layer === 'adhoc') {
        const found = findItemInTree(appData.adHocChecklists[refA] || [], itemId);
        if (!found) return;
        found.item.slipped = true;
        found.item.slipNote = note;
        saveData();
        showQuickToast(`⚠️ Recorded slip on "${found.item.title}"`);
        return;
    }

    let rootList = null;
    if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        if (pack && Array.isArray(pack.items)) rootList = pack.items;
    } else if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        if (block && Array.isArray(block.checklist)) rootList = block.checklist;
    }
    if (!rootList) return;

    const found = findItemInTree(rootList, itemId);
    if (!found) return;
    const item = found.item;
    if (!Array.isArray(item.slippedDates)) item.slippedDates = [];
    if (!item.slipNotes || typeof item.slipNotes !== 'object') item.slipNotes = {};
    if (!item.slippedDates.includes(dateStr)) item.slippedDates.push(dateStr);
    if (note) item.slipNotes[dateStr] = note;
    saveData();
    showQuickToast(`⚠️ Recorded slip on "${item.title}"`);
}

function toggleLiveAvoidSlip(layer, refA, refB, itemId, dateStr) {
    ensureChecklistCollections(appData);

    if (layer === 'action_task') {
        const task = (appData.tasksQueue || []).find(t => t.id === refA);
        if (!task || !Array.isArray(task.subItems)) return;
        const found = findItemInTree(task.subItems, itemId);
        if (!found) return;
        const item = found.item;

        if (item.slipped) {
            item.slipped = false;
            item.slipNote = '';
            const ev = evaluateChecklistTreeNode(task, { mode: 'boolean', dateStr, parentCounted: task.countInDiscipline !== false });
            if (ev.isDone && !ev.isSlipped && !task.completed) {
                syncActionTaskCompletionRecord(task, true, dateStr);
            }
            saveData();
            showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
        } else {
            openAvoidSlipModal(layer, refA, refB, itemId, dateStr, item.title, getItemWeight(item));
        }
        return;
    }

    if (layer === 'adhoc') {
        const list = appData.adHocChecklists[refA] || [];
        const found = findItemInTree(list, itemId);
        if (!found) return;
        const item = found.item;

        if (item.slipped) {
            item.slipped = false;
            item.slipNote = '';
            saveData();
            showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
        } else {
            openAvoidSlipModal(layer, refA, refB, itemId, dateStr, item.title, getItemWeight(item));
        }
        return;
    }

    let rootList = null;
    if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        if (pack && Array.isArray(pack.items)) rootList = pack.items;
    } else if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        if (block && Array.isArray(block.checklist)) rootList = block.checklist;
    }
    if (!rootList) return;

    const found = findItemInTree(rootList, itemId);
    if (!found) return;
    const item = found.item;

    if (!Array.isArray(item.slippedDates)) item.slippedDates = [];
    if (!item.slipNotes || typeof item.slipNotes !== 'object') item.slipNotes = {};

    if (item.slippedDates.includes(dateStr)) {
        item.slippedDates = item.slippedDates.filter(d => d !== dateStr);
        delete item.slipNotes[dateStr];
        saveData();
        showQuickToast(`🛡️ Restored "${item.title}" to Clean`);
    } else {
        openAvoidSlipModal(layer, refA, refB, itemId, dateStr, item.title, getItemWeight(item));
    }
}

// Legacy wrappers kept for safety
function toggleAdHocAvoidSlip(dateStr, itemId) {
    toggleLiveAvoidSlip('adhoc', dateStr, '', itemId, dateStr);
}
function togglePackAvoidSlip(packId, itemId, dateStr) {
    toggleLiveAvoidSlip('pack', packId, '', itemId, dateStr);
}
function toggleBlockAvoidSlip(tplId, blockId, chkId, dateStr) {
    toggleLiveAvoidSlip('template', tplId, blockId, chkId, dateStr);
}

// ==========================================================================
// QUICK SUB-CHECKLIST ADD MODAL (INLINE +SUB ON ANY LIVE ITEM AT ANY DEPTH)
// ==========================================================================

let quickSubModalState = null; // { layer, refA, refB, parentItemId, dateStr }

function openQuickSubItemModal(layer, refA, refB, parentItemId, dateStr) {
    ensureChecklistCollections(appData);
    let parentTitle = 'Item';

    if (layer === 'action_task') {
        const task = (appData.tasksQueue || []).find(t => t.id === refA);
        if (!task) return;
        if (parentItemId) {
            const found = findItemInTree(task.subItems || [], parentItemId);
            if (!found) return;
            parentTitle = found.item.title || 'Sub-item';
        } else {
            parentTitle = task.title || task.text || 'Action Task';
        }
    } else if (layer === 'adhoc') {
        const found = findItemInTree(appData.adHocChecklists[refA] || [], parentItemId);
        if (!found) return;
        parentTitle = found.item.title || 'Quick Check';
    } else if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        const found = pack ? findItemInTree(pack.items || [], parentItemId) : null;
        if (!found) return;
        parentTitle = found.item.title || 'Pack Item';
    } else if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        const found = block ? findItemInTree(block.checklist || [], parentItemId) : null;
        if (!found) return;
        parentTitle = found.item.title || 'Block Checklist Item';
    } else {
        return;
    }

    quickSubModalState = { layer, refA, refB, parentItemId, dateStr: dateStr || getEffectiveViewDateStr() };

    const modal = document.getElementById('quickSubItemModal');
    const titleEl = document.getElementById('quickSubModalTitle');
    const subEl = document.getElementById('quickSubModalSub');
    if (titleEl) titleEl.innerText = `↳ Add Sub-Checklist inside "${parentTitle}"`;
    if (subEl) subEl.innerText = 'Leaf sub-checklists carry the discipline score. Parent auto-completes when all sub-items finish.';

    const form = document.getElementById('quickSubItemForm');
    if (form) form.reset();
    if (document.getElementById('quickSubKind')) document.getElementById('quickSubKind').value = 'do';
    if (document.getElementById('quickSubWeight')) document.getElementById('quickSubWeight').value = '1';
    if (document.getElementById('quickSubDiscipline')) document.getElementById('quickSubDiscipline').checked = true;

    if (modal) modal.classList.remove('hidden');
    pushModalHistory('quickSubItem');
    const inp = document.getElementById('quickSubTitle');
    if (inp) inp.focus();
}

function closeQuickSubItemModal(fromPopState = false) {
    quickSubModalState = null;
    const modal = document.getElementById('quickSubItemModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'quickSubItem') {
        history.back();
    }
}

function handleQuickSubModalBackdropClick(event) {
    if (event.target && event.target.id === 'quickSubItemModal') {
        closeQuickSubItemModal();
    }
}

function handleQuickSubItemSubmit(e) {
    e.preventDefault();
    if (!quickSubModalState) return;

    const title = (document.getElementById('quickSubTitle')?.value || '').trim();
    const description = (document.getElementById('quickSubDesc')?.value || '').trim();
    const kind = (document.getElementById('quickSubKind')?.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(document.getElementById('quickSubWeight')?.value || 1);
    const countInDiscipline = document.getElementById('quickSubDiscipline')
        ? document.getElementById('quickSubDiscipline').checked
        : true;

    if (!title) return;

    const { layer, refA, refB, parentItemId, dateStr } = quickSubModalState;
    const todayKey = getLocalDateKey();
    const newId = `sub_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;

    const forceExpandParentAcrossScopes = (idToExpand) => {
        Object.keys(treeExpandState).forEach(k => {
            if (k.endsWith(`::${idToExpand}`)) {
                treeExpandState[k] = true;
            }
        });
    };

    if (layer === 'action_task') {
        const task = (appData.tasksQueue || []).find(t => t.id === refA);
        if (!task) return;
        if (!Array.isArray(task.subItems)) task.subItems = [];

        const newItem = {
            id: newId,
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            done: false,
            slipped: false,
            slipNote: '',
            subItems: []
        };

        if (parentItemId) {
            const found = findItemInTree(task.subItems, parentItemId);
            if (!found) return;
            if (!Array.isArray(found.item.subItems)) found.item.subItems = [];
            found.item.subItems.push(newItem);
            forceExpandParentAcrossScopes(parentItemId);
        } else {
            task.subItems.push(newItem);
        }
        forceExpandParentAcrossScopes(task.id);

        if (kind === 'do' && task.completed) {
            syncActionTaskCompletionRecord(task, false, dateStr);
        }
    } else if (layer === 'adhoc') {
        const list = appData.adHocChecklists[refA] || [];
        const found = findItemInTree(list, parentItemId);
        if (!found) return;
        if (!Array.isArray(found.item.subItems)) found.item.subItems = [];
        found.item.subItems.push({
            id: newId,
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            done: false,
            slipped: false,
            slipNote: '',
            subItems: []
        });
        forceExpandParentAcrossScopes(parentItemId);
    } else if (layer === 'pack') {
        const pack = appData.checklistPacks.find(p => p.id === refA);
        const found = pack ? findItemInTree(pack.items || [], parentItemId) : null;
        if (!found) return;
        if (!Array.isArray(found.item.subItems)) found.item.subItems = [];
        found.item.subItems.push({
            id: newId,
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            schedule: null,
            createdAt: todayKey,
            completedDates: [],
            slippedDates: [],
            ignoredDates: [],
            slipNotes: {},
            subItems: []
        });
        forceExpandParentAcrossScopes(parentItemId);
    } else if (layer === 'template') {
        const tpl = appData.templates.find(t => t.id === refA);
        const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
        const found = block ? findItemInTree(block.checklist || [], parentItemId) : null;
        if (!found) return;
        if (!Array.isArray(found.item.subItems)) found.item.subItems = [];
        found.item.subItems.push({
            id: newId,
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            createdAt: todayKey,
            completedDates: [],
            slippedDates: [],
            ignoredDates: [],
            slipNotes: {},
            subItems: []
        });
        forceExpandParentAcrossScopes(parentItemId);
    }

    closeQuickSubItemModal();
    saveData();
    showQuickToast(`↳ Added sub-checklist "${title}"`);
}

// ==========================================================================
// AUTO-SURFACED DUE / OVERDUE ACTION TASKS TWO-WAY SYNC (TREE-AWARE)
// ==========================================================================

function toggleActionTaskFromChecklist(taskId, dateStr) {
    const task = (appData.tasksQueue || []).find(t => t.id === taskId);
    if (!task) return;

    if (hasSubItems(task)) {
        const evBefore = evaluateChecklistTreeNode(task, {
            mode: 'boolean',
            dateStr,
            parentCounted: task.countInDiscipline !== false
        });
        const targetChecked = !evBefore.allDoDone;
        toggleTreeNodeDoState(task, targetChecked, { mode: 'boolean', dateStr });

        const evAfter = evaluateChecklistTreeNode(task, {
            mode: 'boolean',
            dateStr,
            parentCounted: task.countInDiscipline !== false
        });

        const todayScope = `today:${dateStr}:task:${task.id}`;
        const inspScope = `insp:${dateStr}:task:${task.id}`;

        if (evAfter.isDone && !evAfter.isSlipped) {
            syncActionTaskCompletionRecord(task, true, dateStr);
            collapseCompletedSubtree(task, todayScope, { mode: 'boolean', dateStr });
            collapseCompletedSubtree(task, inspScope, { mode: 'boolean', dateStr });
            saveData();
            showQuickToast(`✅ Completed "${task.title || task.text}"`);
        } else {
            syncActionTaskCompletionRecord(task, false, dateStr);
            setTreeNodeExpanded(todayScope, task.id, true);
            setTreeNodeExpanded(inspScope, task.id, true);
            saveData();
            showQuickToast(targetChecked
                ? `Checked all Do sub-items in "${task.title || task.text}"`
                : `↩ Reopened "${task.title || task.text}"`);
        }
        return;
    }

    if (!task.completed) {
        syncActionTaskCompletionRecord(task, true, dateStr);
        saveData();
        showQuickToast(`✅ Completed "${task.title || task.text}"`);
    } else {
        syncActionTaskCompletionRecord(task, false, dateStr);
        saveData();
        showQuickToast(`↩ Reopened "${task.title || task.text}"`);
    }
}

function deleteActionTaskSubItem(taskId, itemId) {
    const task = (appData.tasksQueue || []).find(t => t.id === taskId);
    if (!task || !Array.isArray(task.subItems)) return;
    const found = findItemInTree(task.subItems, itemId);
    if (!found) return;
    const removedTitle = found.item.title || 'sub-item';
    const prevSnapshot = snapshotAppDataForUndo();

    removeItemFromTree(task.subItems, itemId);
    if (hasSubItems(task)) {
        const ev = evaluateChecklistTreeNode(task, { mode: 'boolean', parentCounted: task.countInDiscipline !== false });
        if (ev.isDone && !ev.isSlipped && !task.completed) {
            syncActionTaskCompletionRecord(task, true, getEffectiveViewDateStr());
        }
    }
    saveData();
    showUndoToast(`🗑️ Removed "${removedTitle}"`, prevSnapshot);
}

function jumpToEditActionTask(taskId) {
    const targetTab = getPanelCurrentTab('panel-action-tasks');
    switchTab(targetTab);
    if (targetTab === 'tasks') switchTasksSubtab('action');
    editQueueTask(taskId);
}

// ==========================================================================
// ON-THE-GO QUICK CHECKS (TODAY TAB & DAY INSPECTOR MODAL — TREE-AWARE)
// ==========================================================================

let editingAdHocState = null; // { dateStr, itemId }
let quickCheckParentTargetId = null;


function clearQuickCheckParentTarget() {
    quickCheckParentTargetId = null;
    const banner = document.getElementById('quickCheckParentBanner');
    if (banner) banner.classList.add('hidden');
}

function toggleQuickCheckForm() {
    const box = document.getElementById('quickCheckEntryBox');
    if (!box) return;
    if (!box.classList.contains('hidden') && !editingAdHocState && !quickCheckParentTargetId) {
        closeQuickCheckForm();
        return;
    }
    editingAdHocState = null;
    clearQuickCheckParentTarget();
    updateQuickCheckScoreVisibility(false);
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
    clearQuickCheckParentTarget();
    updateQuickCheckScoreVisibility(false);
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

function updateQuickCheckScoreVisibility(isParentItem) {
    const kindWrap = document.getElementById('quickCheckKindWrap');
    const hint = document.getElementById('quickCheckParentScoreHint');
    const labelEl = document.getElementById('quickCheckDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', Boolean(isParentItem));
    if (hint) hint.classList.toggle('hidden', !Boolean(isParentItem));
    if (labelEl) {
        labelEl.innerText = isParentItem
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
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
        showErrorToast('Please enter a quick check title.');
        return;
    }

    ensureChecklistCollections(appData);

    if (editingAdHocState) {
        const list = appData.adHocChecklists[editingAdHocState.dateStr] || [];
        const found = findItemInTree(list, editingAdHocState.itemId);
        if (found) {
            found.item.title = title;
            found.item.description = description;
            found.item.weight = weight;
            if (hasSubItems(found.item)) {
                found.item.parentCountInDiscipline = countInDiscipline;
            } else {
                found.item.kind = kind;
                found.item.countInDiscipline = countInDiscipline;
            }
        }
        closeQuickCheckForm();
        saveData();
        showQuickToast('✅ Quick check updated');
    } else {
        const dateStr = getEffectiveViewDateStr();
        if (!Array.isArray(appData.adHocChecklists[dateStr])) {
            appData.adHocChecklists[dateStr] = [];
        }
        const newNode = {
            id: 'adhoc_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            done: false,
            slipped: false,
            slipNote: '',
            countInDiscipline,
            parentCountInDiscipline: false,
            subItems: []
        };
        if (quickCheckParentTargetId) {
            const parentFound = findItemInTree(appData.adHocChecklists[dateStr], quickCheckParentTargetId);
            if (parentFound) {
                if (!Array.isArray(parentFound.item.subItems)) parentFound.item.subItems = [];
                parentFound.item.subItems.push(newNode);
            } else {
                appData.adHocChecklists[dateStr].push(newNode);
            }
        } else {
            appData.adHocChecklists[dateStr].push(newNode);
        }
        closeQuickCheckForm();
        saveData();
        showQuickToast(`⚡ Added to ${dateStr}`);
    }
}

function editAdHocChecklistItem(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    const item = found.item;
    const isParent = hasSubItems(item);

    editingAdHocState = { dateStr, itemId };
    clearQuickCheckParentTarget();
    const box = document.getElementById('quickCheckEntryBox');
    if (!box) return;
    document.getElementById('quickCheckTitle').value = item.title || '';
    document.getElementById('quickCheckDesc').value = item.description || '';
    if (document.getElementById('quickCheckKind')) document.getElementById('quickCheckKind').value = getItemKind(item);
    if (document.getElementById('quickCheckWeight')) document.getElementById('quickCheckWeight').value = String(getItemWeight(item));
    document.getElementById('quickCheckDisciplineToggle').checked = isParent
        ? (item.parentCountInDiscipline === true)
        : (item.countInDiscipline !== false);
    updateQuickCheckScoreVisibility(isParent);
    const saveBtn = box.querySelector('.btn-success');
    if (saveBtn) saveBtn.innerText = 'Update Quick Check ✓';
    box.classList.remove('hidden');
    document.getElementById('quickCheckTitle').focus();
}

function toggleAdHocItemDiscipline(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    if (hasSubItems(found.item)) {
        found.item.parentCountInDiscipline = !(found.item.parentCountInDiscipline === true);
    } else {
        found.item.countInDiscipline = (found.item.countInDiscipline === false) ? true : false;
    }
    saveData();
}

function toggleAdHocSubItemsScore(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found || !hasSubItems(found.item)) return;

    const anySubScored = hasAnyScoredDescendantLeaf(found.item);
    if (anySubScored) {
        setAllDescendantLeavesDiscipline(found.item, false);
        found.item.parentCountInDiscipline = true;
        saveData();
        showQuickToast(`🎯 "${found.item.title}" counts as ${formatWeightBadge(getItemWeight(found.item))} (sub-items muted)`);
    } else {
        setAllDescendantLeavesDiscipline(found.item, true);
        found.item.parentCountInDiscipline = false;
        saveData();
        showQuickToast(`✓ Sub-items inside "${found.item.title}" re-enabled`);
    }
}

function toggleAdHocChecklistItem(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    const ev = evaluateChecklistTreeNode(found.item, { mode: 'boolean', dateStr });
    const targetChecked = hasSubItems(found.item) ? !ev.allDoDone : !found.item.done;
    toggleLiveChecklistNode('adhoc', dateStr, '', itemId, dateStr, `today:adhoc:${dateStr}`, targetChecked);
}


function deleteAdHocChecklistItem(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    const removedTitle = found.item.title || 'quick check';
    const prevSnapshot = snapshotAppDataForUndo();

    removeItemFromTree(list, itemId);
    if (list.length === 0) {
        delete appData.adHocChecklists[dateStr];
    }
    if (editingAdHocState && editingAdHocState.dateStr === dateStr && editingAdHocState.itemId === itemId) {
        closeQuickCheckForm();
    }
    saveData();
    showUndoToast(`🗑️ Deleted "${removedTitle}"`, prevSnapshot);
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
        showErrorToast('Please enter a quick check title.');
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
        countInDiscipline,
        subItems: []
    });
    saveData();
    showQuickToast(`⚡ Quick check added to ${dateStr}`);
}

// ==========================================================================
// INDEPENDENT CHECKLIST PACKS BUILDER (MIXED SCHEDULES + RECURSIVE SUB-ITEMS)
// ==========================================================================

let editingPackId = null;
let currentPackWeekdays = [new Date().getDay()];
let currentPackDraftItems = [];
let editingDraftPackItemId = null;
let targetDraftPackParentId = null;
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

function updatePackItemScoreVisibility(isParentItem) {
    const kindWrap = document.getElementById('packItemKindWrap');
    const hint = document.getElementById('packItemParentScoreHint');
    const labelEl = document.getElementById('packItemDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', Boolean(isParentItem));
    if (hint) hint.classList.toggle('hidden', !Boolean(isParentItem));
    if (labelEl) {
        labelEl.innerText = isParentItem
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
}
function clearPackItemParentTarget() {
    targetDraftPackParentId = null;
    const banner = document.getElementById('packItemParentBanner');
    if (banner) banner.classList.add('hidden');
}

function openPackItemEntryBoxForParent(parentId) {
    openPackItemEntryBox(null, parentId);
}

function openPackItemEntryBox(editItemId = null, parentId = null) {
    const box = document.getElementById('packItemEntryBox');
    const titleInp = document.getElementById('packItemTitle');
    const descInp = document.getElementById('packItemDesc');
    const kindSel = document.getElementById('packItemKind');
    const weightInp = document.getElementById('packItemWeight');
    const discToggle = document.getElementById('packItemDisciplineToggle');
    const customSchToggle = document.getElementById('packItemCustomScheduleToggle');
    const saveBtn = document.getElementById('savePackItemBtn');
    const parentBanner = document.getElementById('packItemParentBanner');
    const parentBannerText = document.getElementById('packItemParentBannerText');
    if (!box || !titleInp) return;

    box.classList.remove('hidden');
    if (editItemId) {
        const found = findItemInTree(currentPackDraftItems, editItemId);
        if (found) {
            const item = found.item;
            const isParent = hasSubItems(item);
            editingDraftPackItemId = editItemId;
            clearPackItemParentTarget();
            titleInp.value = item.title || '';
            descInp.value = item.description || '';
            if (kindSel) kindSel.value = getItemKind(item);
            if (weightInp) weightInp.value = String(getItemWeight(item));
            if (discToggle) {
                discToggle.checked = isParent
                    ? (item.parentCountInDiscipline === true)
                    : (item.countInDiscipline !== false);
            }
            updatePackItemScoreVisibility(isParent);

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
        targetDraftPackParentId = parentId || null;
        if (targetDraftPackParentId) {
            const pFound = findItemInTree(currentPackDraftItems, targetDraftPackParentId);
            if (pFound && parentBanner && parentBannerText) {
                parentBannerText.innerText = `↳ Adding sub-checklist inside "${pFound.item.title}"`;
                parentBanner.classList.remove('hidden');
            } else {
                clearPackItemParentTarget();
            }
        } else {
            clearPackItemParentTarget();
        }
        updatePackItemScoreVisibility(false);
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
        if (saveBtn) saveBtn.innerText = targetDraftPackParentId ? 'Add Sub-Entry ✓' : 'Add Entry ✓';
    }
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    titleInp.focus();
}

function closePackItemEntryBox() {
    const box = document.getElementById('packItemEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftPackItemId = null;
    clearPackItemParentTarget();
    updatePackItemScoreVisibility(false);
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
        showErrorToast('Please enter a checklist item title.');
        return;
    }

    const existingFound = editingDraftPackItemId
        ? findItemInTree(currentPackDraftItems, editingDraftPackItemId)
        : null;
    const existing = existingFound ? existingFound.item : null;

    let itemSchedule = null;
    if (customSchToggle && customSchToggle.checked) {
        const sType = document.getElementById('packItemScheduleType')?.value || 'weekly';
        let monthDays = [];
        if (sType === 'weekly' && currentPackItemWeekdays.length === 0) {
            showErrorToast('Please select at least one weekday for this item\'s custom schedule.');
            return;
        }
        if (sType === 'monthly') {
            const raw = (document.getElementById('packItemMonthDays')?.value || '').trim();
            monthDays = Array.from(new Set(
                raw.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n) && n >= 1 && n <= 31)
            )).sort((a, b) => a - b);
            if (monthDays.length === 0) {
                showErrorToast('Please enter valid days of the month (1–31) for this item\'s custom schedule.');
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
        existing.weight = weight;
        if (hasSubItems(existing)) {
            existing.parentCountInDiscipline = countInDiscipline;
        } else {
            existing.kind = kind;
            existing.countInDiscipline = countInDiscipline;
        }
        existing.schedule = itemSchedule;
    } else {
        const newItem = {
            id: 'pi_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            parentCountInDiscipline: false,
            schedule: itemSchedule,
            createdAt: getLocalDateKey(),
            completedDates: [],
            slippedDates: [],
            ignoredDates: [],
            slipNotes: {},
            subItems: []
        };
        if (targetDraftPackParentId) {
            const pFound = findItemInTree(currentPackDraftItems, targetDraftPackParentId);
            if (pFound) {
                if (!Array.isArray(pFound.item.subItems)) pFound.item.subItems = [];
                pFound.item.subItems.push(newItem);
            } else {
                currentPackDraftItems.push(newItem);
            }
        } else {
            currentPackDraftItems.push(newItem);
        }
    }

    closePackItemEntryBox();
    renderPackDraftItems();
}
function toggleDraftPackSubItemsMute(itemId) {
    const found = findItemInTree(currentPackDraftItems, itemId);
    if (!found || !hasSubItems(found.item)) return;
    const anySubScored = hasAnyScoredDescendantLeaf(found.item);
    if (anySubScored) {
        setAllDescendantLeavesDiscipline(found.item, false);
        found.item.parentCountInDiscipline = true;
        showQuickToast(`🎯 "${found.item.title}" counts as ${formatWeightBadge(getItemWeight(found.item))} (sub-items muted)`);
    } else {
        setAllDescendantLeavesDiscipline(found.item, true);
        found.item.parentCountInDiscipline = false;
        showQuickToast(`✓ Sub-items inside "${found.item.title}" re-enabled`);
    }
    renderPackDraftItems();
}
function toggleDraftPackItemDiscipline(itemId) {
    const found = findItemInTree(currentPackDraftItems, itemId);
    if (!found) return;
    if (hasSubItems(found.item)) {
        found.item.parentCountInDiscipline = !(found.item.parentCountInDiscipline === true);
    } else {
        found.item.countInDiscipline = (found.item.countInDiscipline === false) ? true : false;
    }
    renderPackDraftItems();
}

function deleteDraftPackItem(itemId) {
    const found = findItemInTree(currentPackDraftItems, itemId);
    if (!found) return;
    const title = found.item.title || 'item';
    const backup = JSON.parse(JSON.stringify(currentPackDraftItems));
    removeItemFromTree(currentPackDraftItems, itemId);
    if (editingDraftPackItemId === itemId || targetDraftPackParentId === itemId) closePackItemEntryBox();
    renderPackDraftItems();
    showQuickToast(`🗑️ Removed "${title}" from draft`, {
        undoLabel: '↩ Undo',
        duration: 5000,
        onUndo: () => {
            currentPackDraftItems = backup;
            renderPackDraftItems();
        }
    });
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
        showErrorToast('Invalid hex color format. Please use a valid hex code like #10b981.');
        return;
    }

    // Flush any unsaved inline pack item before submitting
    const pendingItemTitle = document.getElementById('packItemTitle') ? document.getElementById('packItemTitle').value.trim() : '';
    if (pendingItemTitle) {
        saveDraftPackItem();
    }

    if (currentPackDraftItems.length === 0) {
        showErrorToast('Please add at least one checklist item to this pack.');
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
        showErrorToast('Please select at least one weekday (Mon–Sun), or switch the pack rule to Calendar-Mapped Only.');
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
            showErrorToast('Please enter at least one valid day of the month (1–31), e.g. 1, 15.');
            return;
        }
    }

    ensureChecklistCollections(appData);

    const ivWeeks = Math.max(1, parseInt(document.getElementById('packIntervalWeeks')?.value, 10) || 1);
    const startWeekOffset = ivWeeks > 1
        ? (parseInt(document.getElementById('packStartWeekOffset')?.value, 10) || 0)
        : 0;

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

    const itemsToSave = cloneChecklistTreePreserveHistory(currentPackDraftItems, 'dated');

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

    currentPackDraftItems = cloneChecklistTreePreserveHistory(pack.items || [], 'dated');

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
        items: cloneChecklistTreeFresh(pack.items || [], 'dated', 'pi')
    };

    appData.checklistPacks.push(cloned);
    saveData();
    showQuickToast(`📋 Duplicated "${pack.name}"`);
}

function deleteChecklistPack(packId) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack) return;
    openConfirmModal({
        title: `Delete Pack "${pack.name}"?`,
        message: 'This will remove the Checklist Pack and its scheduled items. You can still Undo right after deleting.',
        confirmText: 'Delete Pack',
        danger: true,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
            appData.checklistPacks = appData.checklistPacks.filter(p => p.id !== packId);
            if (editingPackId === packId) resetChecklistPackForm();
            if (activeChecklistModalState && activeChecklistModalState.mode === 'pack' && activeChecklistModalState.packId === packId) {
                closeBlockChecklistModal();
            }
            saveData();
            showUndoToast(`🗑️ Deleted pack "${pack.name}"`, prevSnapshot);
        }
    });
}

function togglePackChecklistItem(packId, itemId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !Array.isArray(pack.items)) return;
    const found = findItemInTree(pack.items, itemId);
    if (!found) return;
    const inheritedSchedule = resolveInheritedScheduleForAncestors(pack.schedule, found.ancestors);
    const ev = evaluateChecklistTreeNode(found.item, { mode: 'dated', dateStr, pack, inheritedSchedule });
    const targetChecked = hasSubItems(found.item) ? !ev.allDoDone : !ev.isDone;
    toggleLiveChecklistNode('pack', packId, '', itemId, dateStr, `today:pack:${packId}:${dateStr}`, targetChecked);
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
    const targetTab = getPanelCurrentTab('panel-checklist-packs');
    switchTab(targetTab);
    if (targetTab === 'tasks') switchTasksSubtab('packs');
    editChecklistPack(packId, itemId);
}

function deletePackItemFromToday(packId, itemId) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !Array.isArray(pack.items)) return;
    const found = findItemInTree(pack.items, itemId);
    if (!found) return;
    const removedTitle = found.item.title || 'item';
    const prevSnapshot = snapshotAppDataForUndo();
    removeItemFromTree(pack.items, itemId);
    saveData();
    showUndoToast(`🗑️ Removed "${removedTitle}" from pack`, prevSnapshot);
}

function openPackChecklistModal(packId, initialFilter = 'all') {
    activeChecklistModalState = { mode: 'pack', packId, filter: initialFilter };
    const modal = document.getElementById('blockChecklistModal');
    if (modal) modal.classList.remove('hidden');
    renderBlockChecklistModalContent();
    pushModalHistory('blockChecklist');
}

function editPackItemFromModal(packId, itemId) {
    closeAllModalsForNav();
    jumpToEditPackItem(packId, itemId);
}

// ==========================================================================
// CALENDAR CHECKLIST MAPPER ACTIONS (PACKS & INDIVIDUAL CHECKS ON DATES)
// ==========================================================================

function pinPackToSelectedDates(packId, action = 'pin') {
    if (selectedDatesSet.size === 0) {
        showErrorToast('Please select at least one date on the calendar first.');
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
        showErrorToast('Please select at least one date on the calendar first.');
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
        showErrorToast('Please select at least one date on the calendar first.');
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
        showErrorToast('Please enter a checklist title first.');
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
            countInDiscipline,
            subItems: []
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
// ==========================================================================
// V12: CALENDAR CHECKLIST DIRECTORY, SPOTLIGHT, DETACH & INLINE EDIT/MOVE
// ==========================================================================

let calEditAdHocState = null; // { mode: 'single' | 'group', dateStr?, itemId?, groupId? }

function setCalendarDirFilter(filter) {
    calendarDirFilter = (filter === 'packs' || filter === 'individual') ? filter : 'all';
    renderCalendarChecklistDirectory();
}

function toggleCalendarSpotlight(type, id) {
    if (calendarSpotlight && calendarSpotlight.type === type && calendarSpotlight.id === id) {
        calendarSpotlight = null;
    } else {
        calendarSpotlight = { type, id };
    }
    renderCalendarMatrix();
    if (calendarSpotlight) {
        const grid = document.getElementById('calendarGridView');
        if (grid) grid.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function clearCalendarSpotlight() {
    calendarSpotlight = null;
    renderCalendarMatrix();
}

function selectSpotlightedDates() {
    const info = resolveActiveSpotlightInfo();
    if (!info) return;
    const startStr = appData.tenure.start;
    const endStr = appData.tenure.end;
    if (!startStr || !endStr) return;

    const startDate = new Date(startStr);
    let curr = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const end = new Date(endStr);

    selectedDatesSet.clear();
    while (curr < end) {
        const key = getLocalDateKey(curr);
        const match = getSpotlightMatchForDate(key, info);
        if (match === 'pinned' || match === 'recurring') {
            selectedDatesSet.add(key);
        }
        curr.setDate(curr.getDate() + 1);
    }
    renderCalendarMatrix();
    showQuickToast(`Selected ${selectedDatesSet.size} highlighted date(s)`);
}

function toggleCalendarDateSelection(dateStr) {
    if (!dateStr) return;
    if (selectedDatesSet.has(dateStr)) {
        selectedDatesSet.delete(dateStr);
    } else {
        selectedDatesSet.add(dateStr);
    }
    renderCalendarMatrix();
    const strip = document.getElementById('calSelectedDateSummaryBox');
    if (strip && !strip.classList.contains('hidden')) {
        strip.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function jumpToEditChecklistPack(packId) {
    const targetTab = getPanelCurrentTab('panel-checklist-packs');
    switchTab(targetTab);
    if (targetTab === 'tasks') switchTasksSubtab('packs');
    editChecklistPack(packId);
}

function unpinPackFromDate(packId, dateStr) {
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !pack.schedule || !Array.isArray(pack.schedule.specificDates)) return;
    pack.schedule.specificDates = pack.schedule.specificDates.filter(d => d !== dateStr);
    saveData();
    showQuickToast(`Detached "${pack.name}" from ${formatShortDateChip(dateStr)}`);
}

function unpinPackFromSelectedDates(packId) {
    if (selectedDatesSet.size === 0) return;
    ensureChecklistCollections(appData);
    const pack = appData.checklistPacks.find(p => p.id === packId);
    if (!pack || !pack.schedule || !Array.isArray(pack.schedule.specificDates)) return;

    const before = pack.schedule.specificDates.length;
    pack.schedule.specificDates = pack.schedule.specificDates.filter(d => !selectedDatesSet.has(d));
    const removed = before - pack.schedule.specificDates.length;
    saveData();
    showQuickToast(`Detached "${pack.name}" from ${removed} date(s)`);
}

function detachAdHocCheckFromDate(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    const removedTitle = found.item.title || 'check';
    const prevSnapshot = snapshotAppDataForUndo();

    removeItemFromTree(list, itemId);
    if (list.length === 0) {
        delete appData.adHocChecklists[dateStr];
    }
    saveData();
    showUndoToast(`🗑️ Detached "${removedTitle}" from ${formatShortDateChip(dateStr)}`, prevSnapshot);
}

function deleteGroupedAdHocCheck(groupId) {
    const group = getGroupedAdHocChecklists().find(g => g.groupId === groupId);
    if (!group) return;
    const count = group.occurrences.length;
    const prevSnapshot = snapshotAppDataForUndo();

    group.occurrences.forEach(({ dateStr, item }) => {
        const list = appData.adHocChecklists[dateStr];
        if (!Array.isArray(list)) return;
        appData.adHocChecklists[dateStr] = list.filter(it => it.id !== item.id);
        if (appData.adHocChecklists[dateStr].length === 0) {
            delete appData.adHocChecklists[dateStr];
        }
    });

    if (calendarSpotlight && calendarSpotlight.type === 'adhoc' && calendarSpotlight.id === groupId) {
        calendarSpotlight = null;
    }
    saveData();
    showUndoToast(`🗑️ Removed "${group.title}" (${count} date${count === 1 ? '' : 's'})`, prevSnapshot);
}

function copyGroupedAdHocToSelectedDates(groupId) {
    if (selectedDatesSet.size === 0) {
        showErrorToast('Please select at least one date on the calendar first.');
        return;
    }
    const group = getGroupedAdHocChecklists().find(g => g.groupId === groupId);
    if (!group || group.occurrences.length === 0) return;

    const templateItem = group.occurrences[0].item;
    const existingDates = new Set(group.occurrences.map(o => o.dateStr));
    let addedCount = 0;
    const nowTs = Date.now();

    selectedDatesSet.forEach(dateKey => {
        if (existingDates.has(dateKey)) return;
        if (!Array.isArray(appData.adHocChecklists[dateKey])) {
            appData.adHocChecklists[dateKey] = [];
        }
        appData.adHocChecklists[dateKey].push({
            id: `adhoc_${nowTs}_${addedCount}_${Math.random().toString(36).substring(2, 5)}`,
            title: templateItem.title,
            description: templateItem.description || '',
            kind: getItemKind(templateItem),
            weight: getItemWeight(templateItem),
            done: false,
            slipped: false,
            slipNote: '',
            countInDiscipline: templateItem.countInDiscipline !== false,
            subItems: hasSubItems(templateItem) ? cloneChecklistTreeFresh(templateItem.subItems, 'boolean', 'sub') : []
        });
        addedCount++;
    });

    selectedDatesSet.clear();
    if (addedCount === 0) {
        showQuickToast(`"${group.title}" is already on all selected dates`);
        renderCalendarMatrix();
        return;
    }
    saveData();
    showQuickToast(`✅ Added "${group.title}" to ${addedCount} new date(s)`);
}

function openCalEditSingleAdHoc(dateStr, itemId) {
    ensureChecklistCollections(appData);
    const list = appData.adHocChecklists[dateStr] || [];
    const found = findItemInTree(list, itemId);
    if (!found) return;
    const item = found.item;
    const isParent = hasSubItems(item);

    calEditAdHocState = { mode: 'single', dateStr, itemId };

    document.getElementById('calEditAdHocTitle').innerText = '✏️ Edit / Move Date Check';
    document.getElementById('calEditAdHocSub').innerText = `Attached to ${formatDateKeyReadable(dateStr)}. Change the date below to move it.`;
    document.getElementById('calEditAdHocName').value = item.title || '';
    document.getElementById('calEditAdHocDesc').value = item.description || '';
    document.getElementById('calEditAdHocDateWrap').classList.remove('hidden');
    document.getElementById('calEditAdHocDate').value = dateStr;
    document.getElementById('calEditAdHocKind').value = getItemKind(item);
    document.getElementById('calEditAdHocWeight').value = String(getItemWeight(item));
    document.getElementById('calEditAdHocDiscipline').checked = isParent
        ? (item.parentCountInDiscipline === true)
        : (item.countInDiscipline !== false);

    const kindWrap = document.getElementById('calEditAdHocKindWrap');
    const discLabel = document.getElementById('calEditAdHocDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', isParent);
    if (discLabel) {
        discLabel.innerText = isParent
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
    document.getElementById('calEditAdHocParentHint').classList.toggle('hidden', !isParent);

    document.getElementById('calEditAdHocModal').classList.remove('hidden');
    pushModalHistory('calEditAdHoc');
    document.getElementById('calEditAdHocName').focus();
}

function openCalEditGroupAdHoc(groupId) {
    const group = getGroupedAdHocChecklists().find(g => g.groupId === groupId);
    if (!group) return;
    const isParent = group.hasSubItems;
    const firstItem = group.occurrences[0] ? group.occurrences[0].item : null;

    calEditAdHocState = { mode: 'group', groupId };

    document.getElementById('calEditAdHocTitle').innerText = `✏️ Edit Across ${group.occurrences.length} Dates`;
    document.getElementById('calEditAdHocSub').innerText = `Updates this check on all ${group.occurrences.length} attached dates (completion status stays preserved).`;
    document.getElementById('calEditAdHocName').value = group.title || '';
    document.getElementById('calEditAdHocDesc').value = group.description || '';
    document.getElementById('calEditAdHocDateWrap').classList.add('hidden');
    document.getElementById('calEditAdHocKind').value = group.kind;
    document.getElementById('calEditAdHocWeight').value = String(group.weight);
    document.getElementById('calEditAdHocDiscipline').checked = isParent
        ? Boolean(firstItem && firstItem.parentCountInDiscipline === true)
        : group.countInDiscipline;

    const kindWrap = document.getElementById('calEditAdHocKindWrap');
    const discLabel = document.getElementById('calEditAdHocDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', isParent);
    if (discLabel) {
        discLabel.innerText = isParent
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
    document.getElementById('calEditAdHocParentHint').classList.toggle('hidden', !isParent);

    document.getElementById('calEditAdHocModal').classList.remove('hidden');
    pushModalHistory('calEditAdHoc');
    document.getElementById('calEditAdHocName').focus();
}

function closeCalEditAdHocModal(fromPopState = false) {
    calEditAdHocState = null;
    const modal = document.getElementById('calEditAdHocModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'calEditAdHoc') {
        history.back();
    }
}

function handleCalEditAdHocBackdropClick(event) {
    if (event.target && event.target.id === 'calEditAdHocModal') {
        closeCalEditAdHocModal();
    }
}

function handleCalEditAdHocSubmit(e) {
    e.preventDefault();
    if (!calEditAdHocState) return;

    const title = (document.getElementById('calEditAdHocName')?.value || '').trim();
    const description = (document.getElementById('calEditAdHocDesc')?.value || '').trim();
    const kind = (document.getElementById('calEditAdHocKind')?.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(document.getElementById('calEditAdHocWeight')?.value || 1);
    const countInDiscipline = document.getElementById('calEditAdHocDiscipline')
        ? document.getElementById('calEditAdHocDiscipline').checked
        : true;

    if (!title) return;
    ensureChecklistCollections(appData);

    if (calEditAdHocState.mode === 'single') {
        const { dateStr, itemId } = calEditAdHocState;
        const newDateStr = (document.getElementById('calEditAdHocDate')?.value || dateStr).trim();
        const list = appData.adHocChecklists[dateStr] || [];
        const idx = list.findIndex(it => it.id === itemId);
        if (idx === -1) {
            closeCalEditAdHocModal();
            return;
        }
        const item = list[idx];
        item.title = title;
        item.description = description;
        item.weight = weight;
        if (hasSubItems(item)) {
            item.parentCountInDiscipline = countInDiscipline;
        } else {
            item.kind = kind;
            item.countInDiscipline = countInDiscipline;
        }

        let movedMsg = '✅ Check updated';
        if (newDateStr && newDateStr !== dateStr) {
            list.splice(idx, 1);
            if (list.length === 0) delete appData.adHocChecklists[dateStr];
            if (!Array.isArray(appData.adHocChecklists[newDateStr])) {
                appData.adHocChecklists[newDateStr] = [];
            }
            appData.adHocChecklists[newDateStr].push(item);
            if (selectedDatesSet.has(dateStr)) {
                selectedDatesSet.delete(dateStr);
                selectedDatesSet.add(newDateStr);
            }
            movedMsg = `📅 Moved "${title}" to ${formatShortDateChip(newDateStr)}`;
        }

        closeCalEditAdHocModal();
        saveData();
        showQuickToast(movedMsg);
        return;
    }

    if (calEditAdHocState.mode === 'group') {
        const { groupId } = calEditAdHocState;
        const group = getGroupedAdHocChecklists().find(g => g.groupId === groupId);
        if (!group) {
            closeCalEditAdHocModal();
            return;
        }
        const wasSpotlighted = Boolean(calendarSpotlight && calendarSpotlight.type === 'adhoc' && calendarSpotlight.id === groupId);
        let newGroupId = groupId;

        group.occurrences.forEach(({ item }) => {
            item.title = title;
            item.description = description;
            item.weight = weight;
            if (hasSubItems(item)) {
                item.parentCountInDiscipline = countInDiscipline;
            } else {
                item.kind = kind;
                item.countInDiscipline = countInDiscipline;
            }
            newGroupId = makeSafeGroupId(makeAdHocRawGroupKey(item));
        });

        if (wasSpotlighted) {
            calendarSpotlight = { type: 'adhoc', id: newGroupId };
        }

        const count = group.occurrences.length;
        closeCalEditAdHocModal();
        saveData();
        showQuickToast(`✅ Updated "${title}" on ${count} date(s)`);
    }
}
// --- Action Task -> Today's Quick Check Bridge (preserves nested sub-checklists!) ---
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
        sourceTaskId: task.id,
        subItems: hasSubItems(task) ? cloneChecklistTreePreserveHistory(task.subItems, 'boolean') : []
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

function setHistoryFilterType(type) {
    historyFilterType = (type === 'partial' || type === 'tasks') ? type : 'all';
    renderTasksTable();
}

function updateLogOverlapWarning() {
    const warnEl = document.getElementById('logOverlapWarning');
    if (!warnEl) return;
    const fromVal = document.getElementById('logFromTime')?.value || '';
    const toVal = document.getElementById('logToTime')?.value || '';
    const overlaps = findOverlappingTimedLogs(fromVal, toVal, editingTaskId);

    if (overlaps.length === 0) {
        warnEl.classList.add('hidden');
        warnEl.innerHTML = '';
        return;
    }

    const first = overlaps[0];
    const firstTitle = first.task.title || first.task.note || 'Existing log';
    const extra = overlaps.length > 1 ? ` (+${overlaps.length - 1} more)` : '';
    const firstTime = formatLogTimestampRange(first.task.from, first.task.to);

    warnEl.innerHTML = `
        <span>⚠️ Overlaps with <strong>"${escapeHtml(firstTitle)}"</strong> (${escapeHtml(firstTime)} • ${formatHours(first.overlapHrs)} overlap)${extra}. You can still save if intentional.</span>
    `;
    warnEl.classList.remove('hidden');
}

// --- Edit Existing Logged Task ---
function editLoggedTask(taskId, scheduleContext = null) {
    const task = appData.tasks.find(t => t.id === taskId);
    if (!task || task.from === task.to) return;

    const logTab = getPanelCurrentTab('panel-log-form');
    if (activeTabId !== logTab) {
        switchTab(logTab);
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

    updateLogOverlapWarning();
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
        if ((endTime === '00:00' && startTime !== '00:00') || isOvernightBlock(startTime, endTime)) {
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
    updateLogOverlapWarning();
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
    updateLogOverlapWarning();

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
        showErrorToast('End date must be after start date.');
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
        showErrorToast('Please enter a subcategory name.');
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
        showErrorToast('Invalid hex color format. Please use a valid hex code like #9333ea.');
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
        showErrorToast('You must keep at least one category.');
        return;
    }

    const remainingCategories = appData.categories.filter(c => c.id !== id);
    const fallbackCat = remainingCategories.find(c => c.id === 'cat-unassigned') || remainingCategories[0];
    const fallbackCatId = fallbackCat.id;

    const targetCat = appData.categories.find(c => c.id === id);
    const targetName = targetCat ? targetCat.name : 'Category';
    openConfirmModal({
        title: `Delete Category "${targetName}"?`,
        message: `Any logs, tasks, or schedule blocks using "${targetName}" will safely move to "${fallbackCat.name}".`,
        confirmText: 'Delete Category',
        danger: true,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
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
            showUndoToast(`🗑️ Deleted "${targetName}"`, prevSnapshot);
        }
    });
}

// ==========================================================================
// TASK QUEUE & RECURSIVE SUB-CHECKLIST BUILDER HANDLERS
// ==========================================================================

let currentTaskDraftSubItems = [];
let editingDraftTaskSubId = null;
let targetDraftTaskSubParentId = null;

function updateTaskSubScoreVisibility(isParentItem) {
    const kindWrap = document.getElementById('taskSubKindWrap');
    const hint = document.getElementById('taskSubParentScoreHint');
    const labelEl = document.getElementById('taskSubDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', Boolean(isParentItem));
    if (hint) hint.classList.toggle('hidden', !Boolean(isParentItem));
    if (labelEl) {
        labelEl.innerText = isParentItem
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
}

function clearTaskSubParentTarget() {
    targetDraftTaskSubParentId = null;
    const banner = document.getElementById('taskSubParentBanner');
    if (banner) banner.classList.add('hidden');
}

function openTaskSubItemEntryBoxForParent(parentId) {
    openTaskSubItemEntryBox(null, parentId);
}

function openTaskSubItemEntryBox(editItemId = null, parentId = null) {
    const box = document.getElementById('taskSubItemEntryBox');
    const titleInp = document.getElementById('taskSubItemTitle');
    const descInp = document.getElementById('taskSubItemDesc');
    const kindSel = document.getElementById('taskSubItemKind');
    const weightInp = document.getElementById('taskSubItemWeight');
    const discToggle = document.getElementById('taskSubItemDisciplineToggle');
    const saveBtn = document.getElementById('saveTaskSubItemBtn');
    const parentBanner = document.getElementById('taskSubParentBanner');
    const parentBannerText = document.getElementById('taskSubParentBannerText');
    if (!box || !titleInp) return;

    box.classList.remove('hidden');

    if (editItemId) {
        const found = findItemInTree(currentTaskDraftSubItems, editItemId);
        if (found) {
            const isParent = hasSubItems(found.item);
            editingDraftTaskSubId = editItemId;
            clearTaskSubParentTarget();
            titleInp.value = found.item.title || '';
            descInp.value = found.item.description || '';
            if (kindSel) kindSel.value = getItemKind(found.item);
            if (weightInp) weightInp.value = String(getItemWeight(found.item));
            if (discToggle) {
                discToggle.checked = isParent
                    ? (found.item.parentCountInDiscipline === true)
                    : (found.item.countInDiscipline !== false);
            }
            updateTaskSubScoreVisibility(isParent);
            if (saveBtn) saveBtn.innerText = 'Update Sub-Item ✓';
        }
    } else {
        editingDraftTaskSubId = null;
        targetDraftTaskSubParentId = parentId || null;
        if (targetDraftTaskSubParentId) {
            const pFound = findItemInTree(currentTaskDraftSubItems, targetDraftTaskSubParentId);
            if (pFound && parentBanner && parentBannerText) {
                parentBannerText.innerText = `↳ Adding nested sub-checklist inside "${pFound.item.title}"`;
                parentBanner.classList.remove('hidden');
            } else {
                clearTaskSubParentTarget();
            }
        } else {
            clearTaskSubParentTarget();
        }
        updateTaskSubScoreVisibility(false);
        titleInp.value = '';
        descInp.value = '';
        if (kindSel) kindSel.value = 'do';
        if (weightInp) weightInp.value = '1';
        if (discToggle) discToggle.checked = true;
        if (saveBtn) saveBtn.innerText = targetDraftTaskSubParentId ? 'Add Nested Sub-Item ✓' : 'Add Sub-Item ✓';
    }
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    titleInp.focus();
}

function closeTaskSubItemEntryBox() {
    const box = document.getElementById('taskSubItemEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftTaskSubId = null;
    clearTaskSubParentTarget();
    updateTaskSubScoreVisibility(false);
    const tEl = document.getElementById('taskSubItemTitle');
    const dEl = document.getElementById('taskSubItemDesc');
    const kEl = document.getElementById('taskSubItemKind');
    const wEl = document.getElementById('taskSubItemWeight');
    const cEl = document.getElementById('taskSubItemDisciplineToggle');
    if (tEl) tEl.value = '';
    if (dEl) dEl.value = '';
    if (kEl) kEl.value = 'do';
    if (wEl) wEl.value = '1';
    if (cEl) cEl.checked = true;
}

function saveDraftTaskSubItem() {
    const titleInp = document.getElementById('taskSubItemTitle');
    const descInp = document.getElementById('taskSubItemDesc');
    const kindSel = document.getElementById('taskSubItemKind');
    const weightInp = document.getElementById('taskSubItemWeight');
    const discToggle = document.getElementById('taskSubItemDisciplineToggle');
    if (!titleInp) return;

    const title = titleInp.value.trim();
    const description = descInp ? descInp.value.trim() : '';
    const kind = (kindSel && kindSel.value === 'avoid') ? 'avoid' : 'do';
    const weight = normalizeWeight(weightInp ? weightInp.value : 1);
    const countInDiscipline = discToggle ? discToggle.checked : true;

    if (!title) {
        showErrorToast('Please enter a sub-item title.');
        return;
    }

    if (editingDraftTaskSubId) {
        const found = findItemInTree(currentTaskDraftSubItems, editingDraftTaskSubId);
        if (found) {
            found.item.title = title;
            found.item.description = description;
            found.item.weight = weight;
            if (hasSubItems(found.item)) {
                found.item.parentCountInDiscipline = countInDiscipline;
            } else {
                found.item.kind = kind;
                found.item.countInDiscipline = countInDiscipline;
            }
        }
    } else {
        const newSub = {
            id: 'tsub_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            parentCountInDiscipline: false,
            done: false,
            slipped: false,
            slipNote: '',
            subItems: []
        };
        if (targetDraftTaskSubParentId) {
            const pFound = findItemInTree(currentTaskDraftSubItems, targetDraftTaskSubParentId);
            if (pFound) {
                if (!Array.isArray(pFound.item.subItems)) pFound.item.subItems = [];
                pFound.item.subItems.push(newSub);
            } else {
                currentTaskDraftSubItems.push(newSub);
            }
        } else {
            currentTaskDraftSubItems.push(newSub);
        }
    }

    closeTaskSubItemEntryBox();
    renderTaskDraftSubItems();
}
function toggleDraftTaskSubItemsMute(itemId) {
    const found = findItemInTree(currentTaskDraftSubItems, itemId);
    if (!found || !hasSubItems(found.item)) return;
    const anySubScored = hasAnyScoredDescendantLeaf(found.item);
    if (anySubScored) {
        setAllDescendantLeavesDiscipline(found.item, false);
        found.item.parentCountInDiscipline = true;
        showQuickToast(`🎯 "${found.item.title}" counts as ${formatWeightBadge(getItemWeight(found.item))} (sub-items muted)`);
    } else {
        setAllDescendantLeavesDiscipline(found.item, true);
        found.item.parentCountInDiscipline = false;
        showQuickToast(`✓ Sub-items inside "${found.item.title}" re-enabled`);
    }
    renderTaskDraftSubItems();
}
function toggleDraftTaskSubItemDiscipline(itemId) {
    const found = findItemInTree(currentTaskDraftSubItems, itemId);
    if (!found) return;
    if (hasSubItems(found.item)) {
        found.item.parentCountInDiscipline = !(found.item.parentCountInDiscipline === true);
    } else {
        found.item.countInDiscipline = (found.item.countInDiscipline === false) ? true : false;
    }
    renderTaskDraftSubItems();
}

function deleteDraftTaskSubItem(itemId) {
    const found = findItemInTree(currentTaskDraftSubItems, itemId);
    if (!found) return;
    const title = found.item.title || 'sub-item';
    const backup = JSON.parse(JSON.stringify(currentTaskDraftSubItems));
    removeItemFromTree(currentTaskDraftSubItems, itemId);
    if (editingDraftTaskSubId === itemId || targetDraftTaskSubParentId === itemId) {
        closeTaskSubItemEntryBox();
    }
    renderTaskDraftSubItems();
    showQuickToast(`🗑️ Removed "${title}"`, {
        undoLabel: '↩ Undo',
        duration: 5000,
        onUndo: () => {
            currentTaskDraftSubItems = backup;
            renderTaskDraftSubItems();
        }
    });
}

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
    currentTaskDraftSubItems = [];
    closeTaskSubItemEntryBox();
    document.getElementById('queueTaskTitle').value = '';
    document.getElementById('queueTaskText').value = '';
    document.getElementById('queueTaskCustomDeadline').value = '';
    const wEl = document.getElementById('queueTaskWeight');
    if (wEl) wEl.value = '1';
    const pScoreEl = document.getElementById('queueTaskParentScoreToggle');
    if (pScoreEl) pScoreEl.checked = false;
    handleQueueCategoryChange();
    renderTaskDraftSubItems();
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
    const parentScoreToggle = document.getElementById('queueTaskParentScoreToggle');

    const title = titleInput.value.trim();
    const description = textInput.value.trim();
    if (!title) return;

    const pendingSubTitle = document.getElementById('taskSubItemTitle') ? document.getElementById('taskSubItemTitle').value.trim() : '';
    if (pendingSubTitle) {
        saveDraftTaskSubItem();
    }

    const subcategoryId = subSelect ? subSelect.value : 'sub_general';
    const weight = normalizeWeight(weightInput ? weightInput.value : 1);
    const parentCountInDiscipline = parentScoreToggle ? parentScoreToggle.checked : false;
    const subItemsToSave = cloneChecklistTreePreserveHistory(currentTaskDraftSubItems, 'boolean');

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
            task.parentCountInDiscipline = parentCountInDiscipline;
            task.subItems = subItemsToSave;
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
            parentCountInDiscipline,
            subItems: subItemsToSave,
            createdAt: new Date().toISOString(),
            completed: false,
            completedAt: null
        });
        titleInput.value = '';
        textInput.value = '';
        customDeadlineInput.value = '';
        if (weightInput) weightInput.value = '1';
        if (parentScoreToggle) parentScoreToggle.checked = false;
        currentTaskDraftSubItems = [];
        closeTaskSubItemEntryBox();
        handleQueueCategoryChange();
        renderTaskDraftSubItems();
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
    const parentScoreToggle = document.getElementById('queueTaskParentScoreToggle');
    if (parentScoreToggle) parentScoreToggle.checked = (task.parentCountInDiscipline === true);

    currentTaskDraftSubItems = cloneChecklistTreePreserveHistory(task.subItems || [], 'boolean');
    closeTaskSubItemEntryBox();
    renderTaskDraftSubItems();

    setFormEditMode('taskQueueForm', true, 'Update Task ✓', '+ Add Action Task', cancelQueueTaskEdit);
    document.getElementById('taskQueueForm').scrollIntoView({ behavior: 'smooth', block: 'center' });
    document.getElementById('queueTaskTitle').focus();
}

function completeQueueTaskDirectly(id) {
    const task = (appData.tasksQueue || []).find(t => t.id === id);
    if (!task) return;

    if (editingQueueTaskId === id) cancelQueueTaskEdit();
    if (hasSubItems(task)) {
        toggleTreeNodeDoState(task, true, { mode: 'boolean', dateStr: getLocalDateKey() });
    }
    syncActionTaskCompletionRecord(task, true, getLocalDateKey());
    saveData();
}

function deleteQueueTask(id) {
    const task = (appData.tasksQueue || []).find(t => t.id === id);
    if (!task) return;
    const removedTitle = task.title || task.text || 'task';
    const prevSnapshot = snapshotAppDataForUndo();
    appData.tasksQueue = (appData.tasksQueue || []).filter(t => t.id !== id);
    if (editingQueueTaskId === id) cancelQueueTaskEdit();
    saveData();
    showUndoToast(`🗑️ Deleted "${removedTitle}"`, prevSnapshot);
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
        showErrorToast('Please enter valid start and end times (To Time must be after From Time).');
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
            showErrorToast('Total split percentage cannot exceed 100%. Please adjust your durations or sliders.');
            return;
        }
        if (splits.length === 0) {
            showErrorToast('Please allocate at least some time to one category split (or uncheck the Split option).');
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
    updateLogOverlapWarning();
}

function deleteTask(id) {
    const taskLog = appData.tasks.find(t => t.id === id);
    if (!taskLog) return;

    const prevSnapshot = snapshotAppDataForUndo();
    const logHeader = taskLog.title || taskLog.note || 'log';
    const isActionTaskLog = Boolean(taskLog.sourceTaskId) || logHeader.startsWith('[Completed Task] ');

    if (isActionTaskLog && Array.isArray(appData.tasksQueue)) {
        const originalTitle = logHeader.replace(/^\[Completed Task\]\s*/, '');
        appData.tasksQueue = appData.tasksQueue.filter(tq => {
            if (!tq.completed) return true;
            if (taskLog.sourceTaskId && tq.id === taskLog.sourceTaskId) return false;
            if (!taskLog.sourceTaskId && (tq.title === originalTitle || tq.text === originalTitle)) return false;
            return true;
        });
    }

    appData.tasks = appData.tasks.filter(t => t.id !== id);
    if (editingTaskId === id) cancelLogForm();
    if (activeLogDetailId === id) closeLogDetailModal();

    document.getElementById('logFromTime').value = '';
    saveData();
    const cleanTitle = logHeader.replace(/^\[Completed Task\]\s*/, '');
    showUndoToast(`🗑️ Deleted "${cleanTitle}"`, prevSnapshot);
}

function revertActionTaskLog(id) {
    const taskLog = appData.tasks.find(t => t.id === id);
    if (!taskLog) return;
    const prevSnapshot = snapshotAppDataForUndo();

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
        if (hasSubItems(queuedTask)) {
            toggleTreeNodeDoState(queuedTask, false, { mode: 'boolean' });
        }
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
            subItems: [],
            createdAt: new Date().toISOString(),
            completed: false,
            completedAt: null
        });
    }

    appData.tasks = appData.tasks.filter(t => t.id !== id);
    if (activeLogDetailId === id) closeLogDetailModal();
    document.getElementById('logFromTime').value = '';
    saveData();
    showUndoToast(`↩ Reverted "${originalTitle || 'task'}" to Action Tasks`, prevSnapshot);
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
    if (!appData.tasks || appData.tasks.length === 0) {
        showQuickToast('Logged history is already empty.');
        return;
    }
    openConfirmModal({
        title: `Clear All ${appData.tasks.length} Logs?`,
        message: 'This clears your logged time history. You will still have an Undo toast immediately after clearing.',
        confirmText: 'Clear All Logs',
        danger: true,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
            appData.tasks = [];
            if (editingTaskId) cancelLogForm();
            if (activeLogDetailId) closeLogDetailModal();
            document.getElementById('logFromTime').value = '';
            saveData();
            showUndoToast('🗑️ Cleared all logged history', prevSnapshot);
        }
    });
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
        showErrorToast('Invalid hex color format. Please use a valid hex code like #3b82f6.');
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

    const clonedBlocks = (tpl.blocks || []).map((b, index) => ({
        ...b,
        id: 'b_' + Date.now() + '_' + index + '_' + Math.random().toString(36).substring(2, 5),
        splits: Array.isArray(b.splits) ? b.splits.map(s => ({ ...s })) : undefined,
        checklist: cloneChecklistTreeFresh(b.checklist || [], 'dated', 'chk')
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
    const tpl = appData.templates.find(t => t.id === id);
    if (!tpl) return;
    openConfirmModal({
        title: `Delete Template "${tpl.name}"?`,
        message: 'This deletes the schedule template and unmaps it from any calendar dates. You can Undo right after.',
        confirmText: 'Delete Template',
        danger: true,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
            appData.templates = appData.templates.filter(t => t.id !== id);
            for (let date in appData.dayMappings) {
                if (appData.dayMappings[date] === id) delete appData.dayMappings[date];
            }
            if (editingTemplateId === id) cancelTemplateEdit();
            if (editingBlockState && editingBlockState.tplId === id) cancelBlockEdit();
            if (activeTemplateDetailId === id) closeTemplateDetailModal();
            saveData();
            renderCalendarMatrix();
            showUndoToast(`🗑️ Deleted template "${tpl.name}"`, prevSnapshot);
        }
    });
}

// --- Draft Recursive Checklist State for Template Block Form ---
let currentBlockDraftChecklist = [];
let editingDraftChecklistId = null;
let targetDraftBlockChkParentId = null;

function updateBlockChkScoreVisibility(isParentItem) {
    const kindWrap = document.getElementById('chkItemKindWrap');
    const hint = document.getElementById('chkItemParentScoreHint');
    const labelEl = document.getElementById('chkItemDisciplineLabel');
    if (kindWrap) kindWrap.classList.toggle('hidden', Boolean(isParentItem));
    if (hint) hint.classList.toggle('hidden', !Boolean(isParentItem));
    if (labelEl) {
        labelEl.innerText = isParentItem
            ? '🎯 Count this parent itself in Discipline Score'
            : '🎯 Count in Discipline Score';
    }
}

function clearBlockChecklistParentTarget() {
    targetDraftBlockChkParentId = null;
    const banner = document.getElementById('chkItemParentBanner');
    if (banner) banner.classList.add('hidden');
}

function openChecklistEntryBoxForParent(parentId) {
isBlockDraftChecklistCollapsed = false;
    openChecklistEntryBox(null, parentId);
}
function toggleDraftBlockSubItemsMute(itemId) {
    const found = findItemInTree(currentBlockDraftChecklist, itemId);
    if (!found || !hasSubItems(found.item)) return;
    const anySubScored = hasAnyScoredDescendantLeaf(found.item);
    if (anySubScored) {
        setAllDescendantLeavesDiscipline(found.item, false);
        found.item.parentCountInDiscipline = true;
        showQuickToast(`🎯 "${found.item.title}" counts as ${formatWeightBadge(getItemWeight(found.item))} (sub-items muted)`);
    } else {
        setAllDescendantLeavesDiscipline(found.item, true);
        found.item.parentCountInDiscipline = false;
        showQuickToast(`✓ Sub-items inside "${found.item.title}" re-enabled`);
    }
    renderBlockDraftChecklist();
}
function toggleDraftChecklistDiscipline(itemId) {
    const found = findItemInTree(currentBlockDraftChecklist, itemId);
    if (!found) return;
    if (hasSubItems(found.item)) {
        found.item.parentCountInDiscipline = !(found.item.parentCountInDiscipline === true);
    } else {
        found.item.countInDiscipline = (found.item.countInDiscipline === false) ? true : false;
    }
    renderBlockDraftChecklist();
}

function openChecklistEntryBox(editItemId = null, parentId = null) {
    const box = document.getElementById('blockChecklistEntryBox');
    const titleInp = document.getElementById('chkItemTitle');
    const descInp = document.getElementById('chkItemDesc');
    const kindSel = document.getElementById('chkItemKind');
    const weightInp = document.getElementById('chkItemWeight');
    const discToggle = document.getElementById('chkItemDisciplineToggle');
    const saveBtn = document.getElementById('saveChkItemBtn');
    const parentBanner = document.getElementById('chkItemParentBanner');
    const parentBannerText = document.getElementById('chkItemParentBannerText');
    if (!box) return;

    if (isBlockDraftChecklistCollapsed) {
        isBlockDraftChecklistCollapsed = false;
        renderBlockDraftChecklist();
    }

    box.classList.remove('hidden');

    if (editItemId) {
        const found = findItemInTree(currentBlockDraftChecklist, editItemId);
        if (found) {
            const item = found.item;
            const isParent = hasSubItems(item);
            editingDraftChecklistId = editItemId;
            clearBlockChecklistParentTarget();
            titleInp.value = item.title || '';
            descInp.value = item.description || '';
            if (kindSel) kindSel.value = getItemKind(item);
            if (weightInp) weightInp.value = String(getItemWeight(item));
            if (discToggle) {
                discToggle.checked = isParent
                    ? (item.parentCountInDiscipline === true)
                    : (item.countInDiscipline !== false);
            }
            updateBlockChkScoreVisibility(isParent);
            saveBtn.innerText = 'Update Entry ✓';
        }
    } else {
        editingDraftChecklistId = null;
        targetDraftBlockChkParentId = parentId || null;
        if (targetDraftBlockChkParentId) {
            const pFound = findItemInTree(currentBlockDraftChecklist, targetDraftBlockChkParentId);
            if (pFound && parentBanner && parentBannerText) {
                parentBannerText.innerText = `↳ Adding sub-checklist inside "${pFound.item.title}"`;
                parentBanner.classList.remove('hidden');
            } else {
                clearBlockChecklistParentTarget();
            }
        } else {
            clearBlockChecklistParentTarget();
        }
        updateBlockChkScoreVisibility(false);
        titleInp.value = '';
        descInp.value = '';
        if (kindSel) kindSel.value = 'do';
        if (weightInp) weightInp.value = '1';
        if (discToggle) discToggle.checked = true;
        saveBtn.innerText = targetDraftBlockChkParentId ? 'Add Sub-Entry ✓' : 'Add Entry ✓';
    }
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    titleInp.focus();
}

function closeChecklistEntryBox() {
    const box = document.getElementById('blockChecklistEntryBox');
    if (box) box.classList.add('hidden');
    editingDraftChecklistId = null;
    clearBlockChecklistParentTarget();
    updateBlockChkScoreVisibility(false);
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
        showErrorToast('Please enter a checklist title.');
        return;
    }

    if (editingDraftChecklistId) {
        const found = findItemInTree(currentBlockDraftChecklist, editingDraftChecklistId);
        if (found) {
            found.item.title = title;
            found.item.description = description;
            found.item.weight = weight;
            if (hasSubItems(found.item)) {
                found.item.parentCountInDiscipline = countInDiscipline;
            } else {
                found.item.kind = kind;
                found.item.countInDiscipline = countInDiscipline;
            }
        }
    } else {
        const newNode = {
            id: 'chk_' + Date.now() + '_' + Math.random().toString(36).substring(2, 5),
            title,
            description,
            kind,
            weight,
            countInDiscipline,
            parentCountInDiscipline: false,
            createdAt: getLocalDateKey(),
            completedDates: [],
            slippedDates: [],
            ignoredDates: [],
            slipNotes: {},
            subItems: []
        };
        if (targetDraftBlockChkParentId) {
            const pFound = findItemInTree(currentBlockDraftChecklist, targetDraftBlockChkParentId);
            if (pFound) {
                if (!Array.isArray(pFound.item.subItems)) pFound.item.subItems = [];
                pFound.item.subItems.push(newNode);
            } else {
                currentBlockDraftChecklist.push(newNode);
            }
        } else {
            currentBlockDraftChecklist.push(newNode);
        }
    }

    closeChecklistEntryBox();
    renderBlockDraftChecklist();
}

function deleteDraftChecklistItem(itemId) {
    const found = findItemInTree(currentBlockDraftChecklist, itemId);
    if (!found) return;
    const title = found.item.title || 'item';
    const backup = JSON.parse(JSON.stringify(currentBlockDraftChecklist));
    removeItemFromTree(currentBlockDraftChecklist, itemId);
    if (editingDraftChecklistId === itemId || targetDraftBlockChkParentId === itemId) {
        closeChecklistEntryBox();
    }
    renderBlockDraftChecklist();
    showQuickToast(`🗑️ Removed "${title}"`, {
        undoLabel: '↩ Undo',
        duration: 5000,
        onUndo: () => {
            currentBlockDraftChecklist = backup;
            renderBlockDraftChecklist();
        }
    });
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
    isBlockDraftChecklistCollapsed = false;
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
        showErrorToast('Start time and End time cannot be identical.');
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
            showErrorToast('Total block split percentage cannot exceed 100%. Please adjust your durations or sliders.');
            return;
        }
        if (splits.length === 0) {
            showErrorToast('Please allocate at least some time to one split (or uncheck the Split option).');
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

    const checklistToSave = cloneChecklistTreePreserveHistory(currentBlockDraftChecklist, 'dated');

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

    currentBlockDraftChecklist = cloneChecklistTreePreserveHistory(block.checklist || [], 'dated');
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
    const tpl = appData.templates.find(t => t.id === tplId);
    const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === blockId) : null;
    if (!block) return;
    const prevSnapshot = snapshotAppDataForUndo();
    tpl.blocks = tpl.blocks.filter(b => b.id !== blockId);
    if (editingBlockState && editingBlockState.tplId === tplId && editingBlockState.blockId === blockId) {
        cancelBlockEdit();
    }
    saveData();
    showUndoToast(`🗑️ Removed block "${block.label}"`, prevSnapshot);
}

// --- Checklist Actions (Tree-Aware, Works for Today and Any Past/Selected Date) ---
function toggleChecklistItemToday(tplId, blockId, chkId, dateKey) {
    const tpl = appData.templates.find(t => t.id === tplId);
    const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === blockId) : null;
    if (!block || !block.checklist) return;
    const found = findItemInTree(block.checklist, chkId);
    if (!found) return;
    const ev = evaluateChecklistTreeNode(found.item, { mode: 'dated', dateStr: dateKey });
    const targetChecked = hasSubItems(found.item) ? !ev.allDoDone : !ev.isDone;
    toggleLiveChecklistNode('template', tplId, blockId, chkId, dateKey, `today:tpl:${tplId}:${blockId}:${dateKey}`, targetChecked);
}

function jumpToEditChecklistItem(tplId, blockId, chkId) {
    switchTab(getPanelCurrentTab('panel-schedule-templates'));
    editBlock(tplId, blockId, chkId);
}

function deleteChecklistItemFromToday(tplId, blockId, chkId) {
    const tpl = appData.templates.find(t => t.id === tplId);
    const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === blockId) : null;
    if (!block || !block.checklist) return;
    const found = findItemInTree(block.checklist, chkId);
    if (!found) return;
    const removedTitle = found.item.title || 'item';
    const prevSnapshot = snapshotAppDataForUndo();
    removeItemFromTree(block.checklist, chkId);
    saveData();
    showUndoToast(`🗑️ Removed "${removedTitle}"`, prevSnapshot);
}

// --- Calendar Selection & Template Mapping Handlers ---
function assignSelectedDays(tplId) {
    if (selectedDatesSet.size === 0) {
        showErrorToast('Please click and select at least one day in the calendar grid first.');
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
    closeAllModalsForNav();
    switchTab(getPanelCurrentTab('panel-schedule-templates'));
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
    closeAllModalsForNav();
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
            const existingUserLocal = safeJsonParse(localStorage.getItem(getActiveStorageKey()), null);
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
        openConfirmModal({
            title: `Log Out of "${authSession.username}"?`,
            message: 'Your data remains safely stored in the cloud. You can sign back in on this device anytime.',
            confirmText: 'Log Out',
            danger: true,
            onConfirm: () => {
                authSession = null;
                localStorage.removeItem('timeLedgerSession');
                appData = getDefaultAppData();
                updateAccountHeaderUI();
                setSyncBadgeState('offline', '☁️ Logged Out');
                renderApp();
                document.getElementById('authModal').classList.remove('hidden');
            }
        });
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

function applyNewSortableOrder(containerId, orderedIds, containerEl = null) {
    if (!orderedIds || orderedIds.length === 0) return;

    // 1. Nested Sub-Checklist Reordering (Any Depth across all 4 layers & draft builders)
    if (containerEl && containerEl.dataset && containerEl.dataset.subLayer) {
        const subLayer = containerEl.dataset.subLayer;
        const refA = containerEl.dataset.refA || '';
        const refB = containerEl.dataset.refB || '';
        const parentId = containerEl.dataset.parentId || '';

        if (subLayer === 'draft:block' && parentId) {
            const found = findItemInTree(currentBlockDraftChecklist, parentId);
            if (found && Array.isArray(found.item.subItems)) {
                found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                renderBlockDraftChecklist();
            }
            return;
        }

        if (subLayer === 'draft:pack' && parentId) {
            const found = findItemInTree(currentPackDraftItems, parentId);
            if (found && Array.isArray(found.item.subItems)) {
                found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                renderPackDraftItems();
            }
            return;
        }

        if (subLayer === 'draft:task' && parentId) {
            const found = findItemInTree(currentTaskDraftSubItems, parentId);
            if (found && Array.isArray(found.item.subItems)) {
                found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                renderTaskDraftSubItems();
            }
            return;
        }

        if (subLayer === 'action_task') {
            const task = (appData.tasksQueue || []).find(t => t.id === refA);
            if (!task || !Array.isArray(task.subItems)) return;
            if (!parentId) {
                task.subItems = reorderArrayBySubsetIds(task.subItems, orderedIds);
            } else {
                const found = findItemInTree(task.subItems, parentId);
                if (found && Array.isArray(found.item.subItems)) {
                    found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                }
            }
            saveData();
            return;
        }

        if (subLayer === 'adhoc') {
            ensureChecklistCollections(appData);
            const list = appData.adHocChecklists[refA];
            if (!Array.isArray(list)) return;
            if (!parentId) {
                appData.adHocChecklists[refA] = reorderArrayBySubsetIds(list, orderedIds);
            } else {
                const found = findItemInTree(list, parentId);
                if (found && Array.isArray(found.item.subItems)) {
                    found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                }
            }
            saveData();
            return;
        }

        if (subLayer === 'pack' && parentId) {
            ensureChecklistCollections(appData);
            const pack = appData.checklistPacks.find(p => p.id === refA);
            const found = pack ? findItemInTree(pack.items || [], parentId) : null;
            if (found && Array.isArray(found.item.subItems)) {
                found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                saveData();
            }
            return;
        }

        if (subLayer === 'template' && parentId) {
            const tpl = appData.templates.find(t => t.id === refA);
            const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === refB) : null;
            const found = block ? findItemInTree(block.checklist || [], parentId) : null;
            if (found && Array.isArray(found.item.subItems)) {
                found.item.subItems = reorderArrayBySubsetIds(found.item.subItems, orderedIds);
                saveData();
            }
            return;
        }
    }

    // 2. Top-Level Sortable Containers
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
    } else if (containerId === 'taskDraftSubItemsContainer') {
        currentTaskDraftSubItems = reorderArrayBySubsetIds(currentTaskDraftSubItems, orderedIds);
        renderTaskDraftSubItems();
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
        // Walk up to find the direct sibling .sortable-item inside the same container (safe for expanded sub-trees)
        let targetItem = elemBelow.closest('.sortable-item');
        while (targetItem && targetItem.parentElement !== container) {
            targetItem = targetItem.parentElement ? targetItem.parentElement.closest('.sortable-item') : null;
        }
        if (!targetItem || targetItem === item) return;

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
            applyNewSortableOrder(container.id, newOrderedIds, container);
        }
    }

    document.addEventListener('pointerup', finishDrag);
    document.addEventListener('pointercancel', finishDrag);
})();

// ==========================================================================
// COPY BLOCK, RECURSIVE CHECKLIST CLIPBOARD & PUSH TO MULTIPLE TEMPLATES
// ==========================================================================

let copiedChecklistItems = [];
let pushChecklistMode = 'replace'; // 'replace' | 'append'
let isPushModalOpen = false;

function snapshotAppDataForUndo() {
    return JSON.parse(JSON.stringify(appData));
}

function showQuickToast(message, options = {}) {
    let toast = document.getElementById('quickToastEl');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'quickToastEl';
        toast.className = 'quick-toast';
        document.body.appendChild(toast);
    }

    toast.innerHTML = '';
    const msgSpan = document.createElement('span');
    msgSpan.innerText = message;
    toast.appendChild(msgSpan);

    const hasUndo = typeof options.onUndo === 'function';
    toast.classList.toggle('has-action', hasUndo);
    toast.classList.toggle('is-error', Boolean(options.isError));

    if (hasUndo) {
        const undoBtn = document.createElement('button');
        undoBtn.type = 'button';
        undoBtn.className = 'toast-undo-btn';
        undoBtn.innerText = options.undoLabel || 'Undo';
        undoBtn.onclick = () => {
            clearTimeout(toast._hideTimer);
            toast.classList.remove('show');
            options.onUndo();
        };
        toast.appendChild(undoBtn);
    }

    toast.classList.add('show');
    clearTimeout(toast._hideTimer);
    const duration = options.duration || (hasUndo ? 5500 : 2600);
    toast._hideTimer = setTimeout(() => toast.classList.remove('show'), duration);
}

function showErrorToast(message) {
    showQuickToast(`⚠️ ${message}`, { isError: true, duration: 3600 });
}

function showUndoToast(message, prevSnapshot) {
    showQuickToast(message, {
        undoLabel: '↩ Undo',
        duration: 5500,
        onUndo: () => {
            if (!prevSnapshot) return;
            ensureChecklistCollections(prevSnapshot);
            appData = prevSnapshot;
            saveData();
            showQuickToast('↩ Restored');
        }
    });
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
    return cloneChecklistTreeFresh(items || [], 'dated', 'chk');
}

function updateChecklistClipboardUI() {
    const copyBtn = document.getElementById('copyDraftChecklistBtn');
    const pasteBtn = document.getElementById('pasteDraftChecklistBtn');
    const pushBtn = document.getElementById('pushDraftChecklistBtn');
    const hasDraftItems = Array.isArray(currentBlockDraftChecklist) && currentBlockDraftChecklist.length > 0;
    const copiedLeafCount = countTreeLeaves(copiedChecklistItems);

    if (copyBtn) copyBtn.classList.toggle('hidden', !hasDraftItems);
    if (pushBtn) pushBtn.classList.toggle('hidden', !hasDraftItems);

    if (pasteBtn) {
        pasteBtn.classList.toggle('hidden', copiedChecklistItems.length === 0);
        if (copiedChecklistItems.length > 0) {
            pasteBtn.innerText = `📥 Paste (${copiedLeafCount})`;
        }
    }
}

function copyDraftChecklist() {
    if (!currentBlockDraftChecklist || currentBlockDraftChecklist.length === 0) return;
    copiedChecklistItems = cloneChecklistTreeFresh(currentBlockDraftChecklist, 'dated', 'clip');
    updateChecklistClipboardUI();
    showQuickToast(`📋 Copied ${countTreeLeaves(copiedChecklistItems)} check(s)`);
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
        summary.innerText = `Paste ${countTreeLeaves(copiedChecklistItems)} copied check(s) into this block:`;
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
    const leafCount = countTreeLeaves(freshClones);
    if (mode === 'replace') {
        currentBlockDraftChecklist = freshClones;
    } else {
        currentBlockDraftChecklist = [...(currentBlockDraftChecklist || []), ...freshClones];
    }
    isBlockDraftChecklistCollapsed = false;
    closePasteOptionsBar();
    renderBlockDraftChecklist();
    showQuickToast(mode === 'replace'
        ? `↻ Replaced checklist with ${leafCount} check(s)`
        : `📥 Appended ${leafCount} check(s)`);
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
        copiedChecklistItems = cloneChecklistTreeFresh(currentBlockDraftChecklist, 'dated', 'clip');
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
        subEl.innerText = `Pushing ${countTreeLeaves(currentBlockDraftChecklist)} check(s) (including nested sub-checklists). Matching blocks are pre-selected.`;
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
            const existingChkCount = countTreeLeaves(b.checklist || []);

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
                                ${escapeHtml(cat.name)} • Currently ${existingChkCount} check(s)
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
            block.checklist = mergeChecklistTreeHistoryByTitle(
                existingList,
                makeFreshChecklistClones(currentBlockDraftChecklist)
            );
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
// V13: CUSTOMIZABLE PANEL LAYOUT (DRAG TO REORDER & DROP ONTO NAVBAR TABS)
// ==========================================================================

const TAB_LABELS_MAP = {
    dashboard: 'Today',
    calendar: 'Calendar',
    tasks: 'Tasks',
    templates: 'Setup'
};

function ensurePanelDragBar(panelEl, panelId, currentTabId) {
    if (!panelEl || !PANEL_REGISTRY[panelId]) return;
    let bar = panelEl.querySelector(':scope > .layout-drag-bar');
    if (bar && bar.dataset.tabId === currentTabId) return;

    if (!bar) {
        bar = document.createElement('div');
        bar.className = 'layout-drag-bar';
        panelEl.insertBefore(bar, panelEl.firstChild);
    }

    bar.dataset.tabId = currentTabId;
    const optionsHtml = TAB_ORDER.map(tid =>
        `<option value="${tid}" ${tid === currentTabId ? 'selected' : ''}>Tab: ${TAB_LABELS_MAP[tid]}</option>`
    ).join('');

    bar.innerHTML = `
        <div style="display:flex; align-items:center; gap:0.65rem; min-width:0; flex:1;">
            <span class="layout-panel-handle" title="Drag to reorder or drop onto any Navbar tab">⋮⋮</span>
            <span class="layout-panel-title">${escapeHtml(PANEL_REGISTRY[panelId].label)}</span>
        </div>
        <select class="layout-tab-select" aria-label="Move panel to tab" onchange="movePanelToTab('${panelId}', this.value)">
            ${optionsHtml}
        </select>
    `;
}

function applyPanelLayoutToDom() {
    const layout = getNormalizedPanelLayout();

    TAB_ORDER.forEach(tabId => {
        const sec = document.getElementById(`tab-${tabId}`);
        if (!sec) return;

        const panelIds = layout[tabId] || [];

        const subtabBar = (tabId === 'tasks') ? document.getElementById('tasksSubtabBar') : null;
        if (subtabBar && subtabBar.parentElement === sec && sec.firstElementChild !== subtabBar) {
            sec.insertBefore(subtabBar, sec.firstChild);
        }

        // Only detach/re-append panels when their parent or order actually changed
        const currentIds = Array.from(sec.querySelectorAll(':scope > .layout-panel')).map(el => el.dataset.panelId);
        const needsReorder = currentIds.length !== panelIds.length
            || currentIds.some((id, idx) => id !== panelIds[idx]);

        if (needsReorder) {
            panelIds.forEach(pid => {
                const el = document.querySelector(`[data-panel-id="${pid}"]`);
                if (!el) return;
                ensurePanelDragBar(el, pid, tabId);
                sec.appendChild(el);
            });
        } else if (isLayoutMode) {
            panelIds.forEach(pid => {
                const el = document.querySelector(`[data-panel-id="${pid}"]`);
                if (el) ensurePanelDragBar(el, pid, tabId);
            });
        }

        const oldEmpty = sec.querySelector(':scope > .layout-empty-tab-drop');
        if (isLayoutMode && panelIds.length === 0) {
            if (!oldEmpty) {
                const placeholder = document.createElement('div');
                placeholder.className = 'layout-empty-tab-drop';
                placeholder.innerText = `No panels in ${TAB_LABELS_MAP[tabId]} — drag a panel onto the "${TAB_LABELS_MAP[tabId]}" navbar button or use its Tab dropdown to place one here.`;
                sec.appendChild(placeholder);
            }
        } else if (oldEmpty) {
            oldEmpty.remove();
        }
    });

    // Keep Tasks subtab visibility synced depending on whether both panels remain in tab-tasks
    const bothInTasksTab = layout.tasks.includes('panel-action-tasks') && layout.tasks.includes('panel-checklist-packs');
    const subtabBar = document.getElementById('tasksSubtabBar');
    const actionPanel = document.getElementById('tasksSubtab-action');
    const packsPanel = document.getElementById('tasksSubtab-packs');

    if (bothInTasksTab && !isLayoutMode) {
        if (subtabBar) subtabBar.classList.remove('hidden');
        if (actionPanel) actionPanel.classList.toggle('hidden', activeTasksSubtab !== 'action');
        if (packsPanel) packsPanel.classList.toggle('hidden', activeTasksSubtab !== 'packs');
    } else {
        if (subtabBar) subtabBar.classList.add('hidden');
        if (actionPanel) actionPanel.classList.remove('hidden');
        if (packsPanel) packsPanel.classList.remove('hidden');
    }
}

function toggleLayoutMode(forceState = null) {
    isLayoutMode = (forceState === null) ? !isLayoutMode : Boolean(forceState);
    document.body.classList.toggle('is-layout-mode', isLayoutMode);

    const btn = document.getElementById('layoutModeToggleBtn');
    const banner = document.getElementById('layoutModeBanner');
    if (btn) {
        btn.classList.toggle('is-layout-active', isLayoutMode);
        btn.innerText = isLayoutMode ? '✓ Done Layout' : '🧩 Layout';
    }
    if (banner) {
        banner.classList.toggle('hidden', !isLayoutMode);
    }

    applyPanelLayoutToDom();
    if (!isLayoutMode && typeof renderVisiblePanels === 'function') {
        renderVisiblePanels();
    }
}

function movePanelToTab(panelId, targetTabId) {
    if (!PANEL_REGISTRY[panelId] || !TAB_ORDER.includes(targetTabId)) return;
    const layout = getNormalizedPanelLayout();

    TAB_ORDER.forEach(t => {
        layout[t] = layout[t].filter(id => id !== panelId);
    });
    layout[targetTabId].push(panelId);

    appData.panelLayout = layout;
    saveData();
    showQuickToast(`🧩 Moved "${PANEL_REGISTRY[panelId].label}" to ${TAB_LABELS_MAP[targetTabId]}`);
}

function resetPanelLayout() {
    openConfirmModal({
        title: 'Reset Panel Layout?',
        message: 'Move all panels back to their default tabs and original order?',
        confirmText: 'Reset Layout',
        danger: false,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
            appData.panelLayout = null;
            saveData();
            showUndoToast('↺ Panel layout reset to default', prevSnapshot);
        }
    });
}

(function initPanelLayoutDragEngine() {
    let dragState = null;

    function animatePanelSwap(container, mutateDomFn) {
        const items = Array.from(container.querySelectorAll(':scope > .layout-panel'));
        const firstRects = new Map(items.map(el => [el, el.getBoundingClientRect()]));
        mutateDomFn();
        items.forEach(el => {
            const first = firstRects.get(el);
            const last = el.getBoundingClientRect();
            const dy = first.top - last.top;
            if (Math.abs(dy) > 1) {
                el.style.transition = 'none';
                el.style.transform = `translateY(${dy}px)`;
                void el.offsetHeight;
                el.style.transition = 'transform 200ms cubic-bezier(0.2, 0, 0, 1)';
                el.style.transform = '';
            }
        });
    }

    document.addEventListener('pointerdown', e => {
        if (!isLayoutMode) return;
        const handle = e.target.closest('.layout-panel-handle');
        if (!handle) return;

        const panelEl = handle.closest('.layout-panel');
        const sectionEl = panelEl ? panelEl.closest('.tab-section') : null;
        if (!panelEl || !sectionEl) return;

        const panelId = panelEl.dataset.panelId;
        if (!panelId) return;

        e.preventDefault();
        e.stopPropagation();
        try { handle.setPointerCapture(e.pointerId); } catch (err) {}

        panelEl.classList.add('is-panel-dragging');
        triggerHaptic(18);

        document.querySelectorAll('.nav-btn[data-tab-target]').forEach(b => b.classList.add('is-drop-zone'));

        const ghost = document.createElement('div');
        ghost.className = 'layout-drag-ghost';
        ghost.innerText = PANEL_REGISTRY[panelId] ? PANEL_REGISTRY[panelId].label : panelId;
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;
        document.body.appendChild(ghost);

        dragState = {
            pointerId: e.pointerId,
            panelId,
            panelEl,
            sectionEl,
            ghost,
            hoverTabId: null,
            lastSwapTime: 0,
            initialOrder: Array.from(sectionEl.querySelectorAll(':scope > .layout-panel')).map(el => el.dataset.panelId).join(',')
        };
    });

    document.addEventListener('pointermove', e => {
        if (!dragState || e.pointerId !== dragState.pointerId) return;
        e.preventDefault();

        const { panelId, panelEl, sectionEl, ghost } = dragState;
        ghost.style.left = `${e.clientX}px`;
        ghost.style.top = `${e.clientY}px`;

        // Hit-test Navbar tab buttons for cross-tab drop
        let matchedTab = null;
        document.querySelectorAll('.nav-btn[data-tab-target]').forEach(btn => {
            const rect = btn.getBoundingClientRect();
            const hit = e.clientX >= rect.left - 4 && e.clientX <= rect.right + 4
                && e.clientY >= rect.top - 10 && e.clientY <= rect.bottom + 10;
            btn.classList.toggle('is-drop-target', hit);
            if (hit) matchedTab = btn.dataset.tabTarget;
        });

        dragState.hoverTabId = matchedTab;
        const baseLabel = PANEL_REGISTRY[panelId] ? PANEL_REGISTRY[panelId].label : panelId;

        if (matchedTab && matchedTab !== activeTabId) {
            ghost.innerText = `Drop into ${TAB_LABELS_MAP[matchedTab]} ➔`;
            return;
        }
        ghost.innerText = baseLabel;

        // Auto-scroll viewport near edges
        if (e.clientY < 70) window.scrollBy(0, -10);
        else if (window.innerHeight - e.clientY < 60) window.scrollBy(0, 10);

        const now = Date.now();
        if (now - dragState.lastSwapTime < 110) return;

        // Reorder within active tab by comparing pointer Y against sibling midpoints
        const siblings = Array.from(sectionEl.querySelectorAll(':scope > .layout-panel'));
        const dragIdx = siblings.indexOf(panelEl);
        if (dragIdx === -1) return;

        for (let i = 0; i < siblings.length; i++) {
            if (i === dragIdx) continue;
            const sib = siblings[i];
            const rect = sib.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;

            if (dragIdx < i && e.clientY > midY) {
                animatePanelSwap(sectionEl, () => sectionEl.insertBefore(panelEl, sib.nextSibling));
                dragState.lastSwapTime = now;
                triggerHaptic(10);
                break;
            } else if (dragIdx > i && e.clientY < midY) {
                animatePanelSwap(sectionEl, () => sectionEl.insertBefore(panelEl, sib));
                dragState.lastSwapTime = now;
                triggerHaptic(10);
                break;
            }
        }
    });

    function finishPanelDrag(e) {
        if (!dragState || (e && e.pointerId !== undefined && e.pointerId !== dragState.pointerId)) return;
        const { panelId, panelEl, sectionEl, ghost, hoverTabId, initialOrder } = dragState;
        dragState = null;

        panelEl.classList.remove('is-panel-dragging');
        panelEl.style.transform = '';
        panelEl.style.transition = '';
        if (ghost && ghost.parentElement) ghost.remove();

        document.querySelectorAll('.nav-btn[data-tab-target]').forEach(btn => {
            btn.classList.remove('is-drop-zone', 'is-drop-target');
        });

        if (hoverTabId && hoverTabId !== activeTabId) {
            triggerHaptic([14, 28, 16]);
            movePanelToTab(panelId, hoverTabId);
            return;
        }

        const newOrderIds = Array.from(sectionEl.querySelectorAll(':scope > .layout-panel'))
            .map(el => el.dataset.panelId)
            .filter(Boolean);

        if (newOrderIds.join(',') !== initialOrder) {
            triggerHaptic([12, 30, 16]);
            const layout = getNormalizedPanelLayout();
            layout[activeTabId] = newOrderIds;
            appData.panelLayout = layout;
            saveData();
            showQuickToast('✅ Panel order saved');
        }
    }

    document.addEventListener('pointerup', finishPanelDrag);
    document.addEventListener('pointercancel', finishPanelDrag);
})();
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
    const el = document.getElementById(inputId);
    if (!el) return;
    el.addEventListener('change', function () {
        if (document.getElementById('enableSplitToggle').checked && typeof window.syncSplitInput === 'function') {
            document.querySelectorAll('#dynamicSplitRows .split-pct-input').forEach((inp, idx) => {
                window.syncSplitInput(inp, idx, 'init');
            });
        }
        updateLogOverlapWarning();
    });
    el.addEventListener('input', updateLogOverlapWarning);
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
renderTaskDraftSubItems();
resetChecklistPackForm();
switchTab(initialTab, false, null, true);
renderApp();
pullFromCloud();

// Pressing Enter in inline sub-item / quick-check inputs saves that item instead of submitting the parent form
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    const id = e.target && e.target.id;
    if (!id) return;

    const inlineEnterActions = {
        taskSubItemTitle: saveDraftTaskSubItem,
        packItemTitle: saveDraftPackItem,
        chkItemTitle: saveDraftChecklistItem,
        subCatNameInput: saveDraftSubcategory,
        quickCheckTitle: saveQuickCheckItem,
        quickCheckDesc: saveQuickCheckItem,
        calIndCheckTitle: assignIndividualCheckToSelectedDates,
        calIndCheckDesc: assignIndividualCheckToSelectedDates,
        inspectorQuickCheckTitle: () => activeDayInspectorDateStr && saveInspectorQuickCheckItem(activeDayInspectorDateStr),
        inspectorQuickCheckDesc: () => activeDayInspectorDateStr && saveInspectorQuickCheckItem(activeDayInspectorDateStr)
    };

    if (inlineEnterActions[id]) {
        e.preventDefault();
        e.stopPropagation();
        inlineEnterActions[id]();
    }
});

// Auto-pull latest data on tab focus and auto-sync when connection returns
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
        pullFromCloud();
    }
});

window.addEventListener('online', () => {
    if (authSession && authSession.token) {
        pullFromCloud(false);
    }
});

// Keep "● LIVE NOW" block & checklist highlights fresh every minute without disrupting scroll or open inputs
setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    const activeEl = document.activeElement;
    const isTypingInToday = activeEl && activeEl.closest && activeEl.closest('#todayChecklistPanel, #todayBanner');
    if (isTypingInToday) return;

    if (isPanelCurrentlyVisible('panel-today-schedule')) {
        renderTodayBanner();
    }
    if (isPanelCurrentlyVisible('panel-today-checklists')) {
        renderTodayChecklists();
    }
}, 60000);

// ==========================================================================
// V16: IN-APP CONFIRM MODAL (ZERO NATIVE BROWSER DIALOGS)
// ==========================================================================

let appConfirmModalState = null;

function openConfirmModal({ title = 'Confirm Action', message = '', confirmText = 'Confirm', danger = true, onConfirm = null }) {
    appConfirmModalState = { onConfirm };
    const modal = document.getElementById('appConfirmModal');
    const card = document.getElementById('appConfirmCard');
    const titleEl = document.getElementById('appConfirmTitle');
    const msgEl = document.getElementById('appConfirmMessage');
    const okBtn = document.getElementById('appConfirmOkBtn');

    if (card) card.style.borderTop = `4px solid ${danger ? '#f43f5e' : '#22d3ee'}`;
    if (titleEl) titleEl.innerText = title;
    if (msgEl) msgEl.innerText = message;
    if (okBtn) {
        okBtn.innerText = confirmText;
        okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
    }
    if (modal) modal.classList.remove('hidden');
    pushModalHistory('appConfirm');
}

function closeConfirmModal(fromPopState = false) {
    appConfirmModalState = null;
    const modal = document.getElementById('appConfirmModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'appConfirm') {
        history.back();
    }
}

function handleAppConfirmBackdropClick(event) {
    if (event.target && event.target.id === 'appConfirmModal') {
        closeConfirmModal();
    }
}

function executeConfirmModal() {
    const fn = appConfirmModalState && appConfirmModalState.onConfirm;
    closeConfirmModal();
    if (typeof fn === 'function') fn();
}

// ==========================================================================
// V16: PERSISTENT LIVE STOPWATCH & 1-TAP QUICK TIME CHIPS
// ==========================================================================

let _stopwatchTickInterval = null;

function renderStopwatchUI() {
    const elapsed = getStopwatchElapsedMs();
    const formatted = formatStopwatchHMS(elapsed);

    const displayEl = document.getElementById('stopwatchDisplay');
    const barEl = document.getElementById('stopwatchBar');
    const toggleBtn = document.getElementById('stopwatchToggleBtn');
    const stopFillBtn = document.getElementById('stopwatchStopFillBtn');
    const resetBtn = document.getElementById('stopwatchResetBtn');
    const headerPill = document.getElementById('headerStopwatchPill');

    if (displayEl) displayEl.innerText = formatted;
    if (barEl) barEl.classList.toggle('is-running', Boolean(stopwatchState.running));
    if (toggleBtn) {
        if (stopwatchState.running) {
            toggleBtn.innerText = '⏸ Pause';
            toggleBtn.className = 'btn btn-amber btn-sm';
        } else {
            toggleBtn.innerText = elapsed > 0 ? '▶ Resume' : '▶ Start';
            toggleBtn.className = 'btn btn-success btn-sm';
        }
    }
    if (stopFillBtn) stopFillBtn.classList.toggle('hidden', elapsed < 1000);
    if (resetBtn) resetBtn.classList.toggle('hidden', elapsed < 1000 && !stopwatchState.running);

    if (headerPill) {
        const showPill = stopwatchState.running || elapsed >= 1000;
        headerPill.classList.toggle('hidden', !showPill);
        headerPill.classList.toggle('is-paused', !stopwatchState.running && elapsed >= 1000);
        headerPill.innerText = `${stopwatchState.running ? '🔴' : '⏸️'} ${formatted}`;
    }
}

function ensureStopwatchTicker() {
    if (_stopwatchTickInterval) {
        clearInterval(_stopwatchTickInterval);
        _stopwatchTickInterval = null;
    }
    if (stopwatchState.running) {
        _stopwatchTickInterval = setInterval(renderStopwatchUI, 1000);
    }
}

function toggleStopwatchRun() {
    const now = Date.now();
    if (stopwatchState.running) {
        stopwatchState.elapsedMs = getStopwatchElapsedMs();
        stopwatchState.running = false;
        stopwatchState.startedAtMs = null;
        showQuickToast('⏸️ Timer paused');
    } else {
        if (!stopwatchState.initialStartMs || (stopwatchState.elapsedMs || 0) === 0) {
            stopwatchState.initialStartMs = now;
        }
        stopwatchState.running = true;
        stopwatchState.startedAtMs = now;
        showQuickToast('⏱️ Live timer started');
    }
    saveStopwatchState();
    ensureStopwatchTicker();
    renderStopwatchUI();
}

function stopAndFillStopwatch() {
    const totalMs = getStopwatchElapsedMs();
    const nowMs = Date.now();
    const minDurationMs = Math.max(60000, totalMs); // At least 1 minute so datetime-local validates cleanly
    const fromMs = nowMs - minDurationMs;

    stopwatchState = { running: false, startedAtMs: null, elapsedMs: 0, initialStartMs: null };
    saveStopwatchState();
    ensureStopwatchTicker();
    renderStopwatchUI();

    const targetTab = getPanelCurrentTab('panel-log-form');
    if (activeTabId !== targetTab) switchTab(targetTab);

    const fromInput = document.getElementById('logFromTime');
    const toInput = document.getElementById('logToTime');
    if (fromInput) fromInput.value = toLocalDatetimeString(new Date(fromMs));
    if (toInput) toInput.value = toLocalDatetimeString(new Date(nowMs));

    if (document.getElementById('enableSplitToggle')?.checked && typeof window.syncSplitInput === 'function') {
        document.querySelectorAll('#dynamicSplitRows .split-pct-input').forEach((inp, idx) => {
            window.syncSplitInput(inp, idx, 'init');
        });
    }
    updateLogOverlapWarning();

    const logSec = document.getElementById('logSection');
    if (logSec) logSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
    const titleEl = document.getElementById('logTitle');
    if (titleEl && !titleEl.value.trim()) titleEl.focus();
    showQuickToast(`⏱️ Filled ${formatHours(minDurationMs / 3600000)} from timer`);
}

function resetStopwatch() {
    stopwatchState = { running: false, startedAtMs: null, elapsedMs: 0, initialStartMs: null };
    saveStopwatchState();
    ensureStopwatchTicker();
    renderStopwatchUI();
    showQuickToast('↺ Timer reset');
}

function jumpToStopwatch() {
    const targetTab = getPanelCurrentTab('panel-log-form');
    if (activeTabId !== targetTab) switchTab(targetTab);
    const logSec = document.getElementById('logSection');
    if (logSec) logSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function applyQuickLogTimeChip(action) {
    const fromEl = document.getElementById('logFromTime');
    const toEl = document.getElementById('logToTime');
    if (!fromEl || !toEl) return;

    const now = new Date();
    if (action === 'last') {
        const latest = getLatestTimedLog();
        if (latest) {
            fromEl.value = toLocalDatetimeString(latest.to);
            showQuickToast('⏮ Snapped From Time to last log');
        } else if (appData.tenure && appData.tenure.start) {
            fromEl.value = appData.tenure.start;
            showQuickToast('⏮ Snapped From Time to tenure start');
        } else {
            showErrorToast('No previous timed log found.');
            return;
        }
    } else if (action === 'now') {
        toEl.value = toLocalDatetimeString(now);
        if (!fromEl.value) {
            const latest = getLatestTimedLog();
            fromEl.value = latest
                ? toLocalDatetimeString(latest.to)
                : toLocalDatetimeString(new Date(now.getTime() - 3600000));
        }
    } else {
        const minsMap = { '15m': 15, '30m': 30, '1h': 60, '2h': 120 };
        const addMins = minsMap[action] || 30;
        let baseDate = fromEl.value ? new Date(fromEl.value) : null;
        if (!baseDate || isNaN(baseDate)) {
            baseDate = new Date(now.getTime() - addMins * 60000);
            fromEl.value = toLocalDatetimeString(baseDate);
        }
        const currentTo = toEl.value ? new Date(toEl.value) : null;
        const anchorMs = (currentTo && !isNaN(currentTo) && currentTo > baseDate)
            ? currentTo.getTime()
            : baseDate.getTime();
        toEl.value = toLocalDatetimeString(new Date(anchorMs + addMins * 60000));
    }

    if (document.getElementById('enableSplitToggle')?.checked && typeof window.syncSplitInput === 'function') {
        document.querySelectorAll('#dynamicSplitRows .split-pct-input').forEach((inp, idx) => {
            window.syncSplitInput(inp, idx, 'init');
        });
    }
    updateLogOverlapWarning();
}

// ==========================================================================
// V16: COMPLETED ACTION TASKS ARCHIVE HANDLERS
// ==========================================================================

function setActionTasksViewMode(mode) {
    actionTasksViewMode = (mode === 'completed') ? 'completed' : 'pending';
    renderTaskQueueList();
}

function restoreCompletedQueueTask(taskId) {
    const task = (appData.tasksQueue || []).find(t => t.id === taskId);
    if (!task) return;
    const prevSnapshot = snapshotAppDataForUndo();
    syncActionTaskCompletionRecord(task, false, getLocalDateKey());
    if (hasSubItems(task)) {
        toggleTreeNodeDoState(task, false, { mode: 'boolean' });
    }
    saveData();
    showUndoToast(`↩ Restored "${task.title || task.text}" to Pending`, prevSnapshot);
}

function clearCompletedActionTasks() {
    const completedCount = (appData.tasksQueue || []).filter(t => t.completed).length;
    if (completedCount === 0) return;
    openConfirmModal({
        title: `Clear ${completedCount} Completed Task${completedCount === 1 ? '' : 's'}?`,
        message: 'Removes completed tasks from the archive list. Your past Logged History entries remain untouched.',
        confirmText: 'Clear Completed',
        danger: true,
        onConfirm: () => {
            const prevSnapshot = snapshotAppDataForUndo();
            appData.tasksQueue = (appData.tasksQueue || []).filter(t => !t.completed);
            saveData();
            showUndoToast(`🗑️ Cleared ${completedCount} completed task(s)`, prevSnapshot);
        }
    });
}

// ==========================================================================
// V16: TENURE ANALYSIS REPORT MODAL HANDLERS
// ==========================================================================

let isTenureReportOpen = false;

function openTenureReportModal() {
    isTenureReportOpen = true;
    const modal = document.getElementById('tenureReportModal');
    if (modal) modal.classList.remove('hidden');
    renderTenureReportModalContent();
    pushModalHistory('tenureReport');
}

function closeTenureReportModal(fromPopState = false) {
    isTenureReportOpen = false;
    const modal = document.getElementById('tenureReportModal');
    if (modal) modal.classList.add('hidden');
    if (!fromPopState && history.state && history.state.modal === 'tenureReport') {
        history.back();
    }
}

function handleTenureReportBackdropClick(event) {
    if (event.target && event.target.id === 'tenureReportModal') {
        closeTenureReportModal();
    }
}

function openDayFromReport(dateStr) {
    if (!dateStr) return;
    closeAllModalsForNav();
    openDayInspectorModal(dateStr);
}

// ==========================================================================
// V16: JSON BACKUP EXPORT / IMPORT & CSV LOG EXPORT
// ==========================================================================

function triggerDownloadFile(filename, contentStr, mimeType) {
    const blob = new Blob([contentStr], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportAppDataJson() {
    ensureChecklistCollections(appData);
    const stamp = getLocalDateKey();
    const payload = {
        exportedAt: new Date().toISOString(),
        app: 'Time Ledger',
        version: 'v16',
        data: appData
    };
    triggerDownloadFile(
        `time-ledger-backup-${stamp}.json`,
        JSON.stringify(payload, null, 2),
        'application/json'
    );
    showQuickToast(`💾 Downloaded backup (${stamp})`);
}

function triggerImportAppDataJson() {
    const inp = document.getElementById('importJsonFileInput');
    if (inp) {
        inp.value = '';
        inp.click();
    }
}

function handleImportAppDataJson(event) {
    const file = event && event.target && event.target.files ? event.target.files[0] : null;
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
        const parsed = safeJsonParse(String(reader.result || ''), null);
        const imported = (parsed && parsed.data && typeof parsed.data === 'object') ? parsed.data : parsed;

        if (
            !imported
            || typeof imported !== 'object'
            || !Array.isArray(imported.categories)
            || !Array.isArray(imported.tasks)
            || !Array.isArray(imported.templates)
        ) {
            showErrorToast('Invalid Time Ledger backup file.');
            return;
        }

        openConfirmModal({
            title: 'Restore Backup File?',
            message: `Replace current local & cloud data with "${file.name}" (${imported.tasks.length} logs, ${imported.templates.length} templates, ${imported.categories.length} categories)? You can Undo immediately after.`,
            confirmText: 'Restore Backup',
            danger: false,
            onConfirm: () => {
                const prevSnapshot = snapshotAppDataForUndo();
                ensureChecklistCollections(imported);
                if (!imported.tenure || typeof imported.tenure !== 'object') imported.tenure = { start: '', end: '' };
                if (!imported.dayMappings || typeof imported.dayMappings !== 'object') imported.dayMappings = {};
                if (!Array.isArray(imported.tasksQueue)) imported.tasksQueue = [];

                appData = imported;
                saveData();
                showUndoToast(`✅ Restored backup "${file.name}"`, prevSnapshot);
            }
        });
    };
    reader.onerror = () => showErrorToast('Could not read the selected file.');
    reader.readAsText(file);
}

function escapeCsvCell(val) {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

function exportLogsToCsv() {
    const tasks = [...(appData.tasks || [])].sort((a, b) => new Date(b.from) - new Date(a.from));
    if (tasks.length === 0) {
        showErrorToast('No logs to export yet.');
        return;
    }

    const headers = ['Date', 'From', 'To', 'Total Hours', 'Allocated Hours', 'Unallocated Hours', 'Primary Category', 'Splits Breakdown', 'Title', 'Description'];
    const rows = [headers.map(escapeCsvCell).join(',')];

    tasks.forEach(t => {
        const f = new Date(t.from);
        const to = new Date(t.to);
        const isPoint = (t.from === t.to);
        const totalHrs = isPoint ? 0 : Math.max(0, (to - f) / 3600000);
        const allocPct = isPoint ? 100 : getTaskAllocatedPct(t);
        const allocHrs = totalHrs * (allocPct / 100);
        const unallocHrs = Math.max(0, totalHrs - allocHrs);

        const activeSplits = Array.isArray(t.splits)
            ? t.splits.filter(s => (parseFloat(s.percentage) || 0) > 0)
            : [{ categoryId: t.categoryId, subcategoryId: t.subcategoryId || 'sub_general', percentage: 100 }];

        const primaryCat = appData.categories.find(c => c.id === (activeSplits[0]?.categoryId || t.categoryId))?.name || 'Unknown';
        const splitsSummary = activeSplits.map(s => {
            const c = appData.categories.find(x => x.id === s.categoryId);
            const cName = c ? c.name : 'Unknown';
            const subObj = c ? getCategorySubcategories(c).find(sb => sb.id === (s.subcategoryId || 'sub_general')) : null;
            const sName = subObj && subObj.id !== 'sub_general' ? ` > ${subObj.name}` : '';
            return `${cName}${sName} (${Number((parseFloat(s.percentage) || 0).toFixed(1))}%)`;
        }).join(' | ');

        const dateKey = !isNaN(f) ? getLocalDateKey(f) : '';
        rows.push([
            dateKey,
            t.from || '',
            t.to || '',
            totalHrs.toFixed(2),
            allocHrs.toFixed(2),
            unallocHrs.toFixed(2),
            primaryCat,
            splitsSummary,
            t.title || '',
            t.note || ''
        ].map(escapeCsvCell).join(','));
    });

    const stamp = getLocalDateKey();
    triggerDownloadFile(`time-ledger-logs-${stamp}.csv`, rows.join('\n'), 'text/csv;charset=utf-8;');
    showQuickToast(`📊 Exported ${tasks.length} log(s) to CSV`);
}

// Initialize Persistent Live Stopwatch UI on load
renderStopwatchUI();
ensureStopwatchTicker();
