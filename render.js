// ==========================================================================
// UI RENDER ENGINE (V16 — FINAL PRODUCTION)
// ==========================================================================

let activeTodayTemplateId = null;
let activeLogDetailId = null;
let activeTemplateDetailId = null;
let activeDayInspectorDateStr = null;
let _scrollPreserveDepth = 0;

const _dirtyPanels = {
    todaySchedule: true,
    todayChecklists: true,
    history: true,
    categories: true,
    templates: true,
    tasksQueue: true,
    packs: true,
    calendar: true
};

function markAllPanelsDirty() {
    Object.keys(_dirtyPanels).forEach(k => { _dirtyPanels[k] = true; });
}

function escapeJsAttr(str) {
    return escapeHtml(
        String(str ?? '')
            .replace(/\\/g, '\\\\')
            .replace(/'/g, "\\'")
            .replace(/\r?\n/g, ' ')
    );
}

function syncIndeterminateCheckboxes(rootEl = document) {
    if (!rootEl) return;
    rootEl.querySelectorAll('input.form-checkbox.is-indeterminate').forEach(cb => {
        cb.indeterminate = true;
    });
}

function isBlockLiveNow(startTime, endTime, currentMinutes) {
    if (!startTime || !endTime) return false;
    const [sH, sM] = startTime.split(':').map(Number);
    const [eH, eM] = endTime.split(':').map(Number);
    if ([sH, sM, eH, eM].some(isNaN)) return false;
    const startMins = sH * 60 + sM;
    const endMins = eH * 60 + eM;
    if (startMins === endMins) return false;
    if (endMins === 0 && startMins > 0) {
        return currentMinutes >= startMins && currentMinutes < 1440;
    }
    if (endMins < startMins) {
        // Overnight block (e.g. 23:00 -> 07:00)
        return currentMinutes >= startMins || currentMinutes < endMins;
    }
    return currentMinutes >= startMins && currentMinutes < endMins;
}

function formatBlockTimeLabel(startTime, endTime) {
    const suffix = isOvernightBlock(startTime, endTime) ? ' (+1d)' : '';
    return `${startTime} ➔ ${endTime}${suffix}`;
}

function preserveScrollPosition(renderFn) {
    if (_scrollPreserveDepth > 0) {
        return renderFn();
    }
    _scrollPreserveDepth++;

    const winX = window.scrollX;
    const winY = window.scrollY;
    const scrollSelectors = [
        '#todayChecklistContainer',
        '.history-scroll-box',
        '#calendarGridView',
        '#calChecklistDirectoryList',
        '#taskQueueList',
        '#templateListContainer',
        '#dayInspectorBody',
        '#modalChecklistItemsList',
        '#logDetailSplitsList',
        '#tplDetailBlocksList',
        '#modalSubcategoryBarsList',
        '#pushTargetBlocksList'
    ];
    const savedScrolls = [];
    scrollSelectors.forEach(sel => {
        const el = document.querySelector(sel);
        if (el && (el.scrollTop > 0 || el.scrollLeft > 0)) {
            savedScrolls.push({ el, top: el.scrollTop, left: el.scrollLeft });
        }
    });

    try {
        return renderFn();
    } finally {
        savedScrolls.forEach(({ el, top, left }) => {
            if (el.isConnected) {
                el.scrollTop = top;
                el.scrollLeft = left;
            }
        });
        if (window.scrollX !== winX || window.scrollY !== winY) {
            window.scrollTo({ left: winX, top: winY, behavior: 'instant' });
        }
        _scrollPreserveDepth--;
    }
}

// --- Compact Badge Helpers for Weights, Guardrails, Streaks & Tree Rollups ---
function renderWeightPillHtml(weight) {
    const w = normalizeWeight(weight);
    if (Math.abs(w - 1) <= 0.001) return '';
    const heavyClass = w >= 10 ? 'is-heavy' : '';
    return `<span class="weight-pill ${heavyClass}" title="Discipline weight: ${formatWeightBadge(w)}">${formatWeightBadge(w)}</span>`;
}

function renderStreakPillHtml(streak, kind = 'do', weight = 1) {
    const s = parseInt(streak, 10) || 0;
    const minShow = (kind === 'avoid' || kind === 'parent' || normalizeWeight(weight) > 1) ? 1 : 2;
    if (s < minShow) return '';
    return `<span class="streak-pill" title="Current streak: ${s} active day(s)">🔥 ${s}d</span>`;
}

function renderTreeRollupPillHtml(evalNode) {
    if (!evalNode || evalNode.isLeaf) return '';
    const statusClass = evalNode.isDone && !evalNode.isSlipped
        ? 'is-done'
        : (evalNode.isPartial ? 'is-partial' : '');

    let wtText = '';
    if (evalNode.displayWeight > 0) {
        const earned = Number(evalNode.earnedDisplayWeight.toFixed(1));
        const total = Number(evalNode.displayWeight.toFixed(1));
        wtText = ` · ${earned}/${total}x`;
    } else if (evalNode.avoidLeavesCount > 0) {
        const totalW = Number(evalNode.totalLeafWeightAll.toFixed(1));
        wtText = ` · 🛡️ ${totalW}x`;
    }

    const donePrefix = (evalNode.isDone && !evalNode.isSlipped) ? '✓ ' : '';
    return `<span class="tree-rollup-pill ${statusClass}" title="Sub-checklists completed & active discipline weight">${donePrefix}${evalNode.doneLeaves}/${evalNode.totalLeaves}${wtText}</span>`;
}

// ==========================================================================
// V9 UNIVERSAL RECURSIVE TREE RENDERERS (LIVE, DRAFT BUILDERS & PREVIEW)
// ==========================================================================

function getSubTreeDepthClass(depth) {
    if (depth >= 3) return 'depth-capped';
    if (depth === 2) return 'depth-3';
    if (depth === 1) return 'depth-2';
    return '';
}

function renderIgnoredItemsStripHtml(ignoredEntries, layer, refA, refB, dateStr) {
    if (!Array.isArray(ignoredEntries) || ignoredEntries.length === 0) return '';
    const chips = ignoredEntries.map(entry => `
        <span class="ignored-item-chip" title="Ignored for ${escapeHtml(dateStr)} only — click ↩ to restore">
            <span>⊘ ${escapeHtml(entry.label)}</span>
            <button type="button" onclick="toggleIgnoreChecklistItem('${layer}', '${refA}', '${refB}', '${entry.item.id}', '${dateStr}')" title="Restore for ${escapeHtml(dateStr)}">↩</button>
        </span>
    `).join('');
    return `
        <div class="ignored-items-strip">
            <span class="ignored-strip-label">Ignored (${ignoredEntries.length}):</span>
            ${chips}
        </div>
    `;
}

function renderLiveChecklistTreeHtml(evalNodes, opts = {}, depth = 0) {
    if (!Array.isArray(evalNodes) || evalNodes.length === 0) return '';
    const visibleNodes = evalNodes.filter(ev => !ev.isIgnored);
    if (visibleNodes.length === 0) return '';

    const {
        layer = 'adhoc',      // 'action_task' | 'adhoc' | 'pack' | 'template'
        refA = '',            // taskId | dateStr | packId | tplId
        refB = '',            // '' | '' | '' | blockId
        dateStr = getEffectiveViewDateStr(),
        scopeKey = 'default',
        pack = null,
        tplId = null,
        showAddSub = true,
        showEdit = false,
        showDelete = false,
        showAdHocDiscToggle = false,
        showIgnoreDay = (layer === 'pack' || layer === 'template'),
        sortableRoots = false,
        sortableChildren = true,
        modalEditMode = false,
        inheritedSchedule = null
    } = opts;

    const baseSchedule = inheritedSchedule || (pack ? pack.schedule : null);

    return visibleNodes.map((ev, idx) => {
        const item = ev.item;
        const isRootSortable = sortableRoots && depth === 0;
        const isNodeSortable = isRootSortable || (sortableChildren && depth > 0);
        const depthTagHtml = depth >= 3
            ? `<span class="tree-depth-tag" title="Nesting depth level ${depth + 1}">L${depth + 1}</span>`
            : '';
        const customSchBadge = (layer === 'pack' && item.schedule && item.schedule.type)
            ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(item.schedule))}</span>`
            : '';
        const notScoredBadge = (!ev.counted && !(layer === 'adhoc' && showAdHocDiscToggle))
            ? `<span class="discipline-excluded-badge" title="Excluded from Discipline Score">○ Not Scored</span>`
            : '';

        let streakHtml = '';
        if (layer === 'pack' && pack) {
            const st = calculateItemStreak({ source: 'pack', pack, item, inheritedSchedule: baseSchedule }, dateStr);
            streakHtml = renderStreakPillHtml(st, ev.isLeaf ? ev.kind : 'parent', ev.weight);
        } else if (layer === 'template' && tplId) {
            const st = calculateItemStreak({ source: 'template', tplId, item }, dateStr);
            streakHtml = renderStreakPillHtml(st, ev.isLeaf ? ev.kind : 'parent', ev.weight);
        }

        const dragHandleHtml = isNodeSortable
            ? `<span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>`
            : '';
        const indexHtml = isRootSortable
            ? `<span class="sortable-index">${idx + 1}.</span>`
            : '';

        const ignoreBtnHtml = (showIgnoreDay && (layer === 'pack' || layer === 'template'))
            ? `<button type="button" onclick="toggleIgnoreChecklistItem('${layer}', '${refA}', '${refB}', '${item.id}', '${dateStr}')" class="btn-ignore-day" title="Ignore for ${escapeHtml(dateStr)} only (no Discipline penalty & keeps streak)">⊘</button>`
            : '';

        const addSubBtnHtml = showAddSub
            ? `<button type="button" onclick="openQuickSubItemModal('${layer}', '${refA}', '${refB}', '${item.id}', '${dateStr}')" class="btn-sub-add" title="Add sub-checklist inside this item">+ Sub</button>`
            : '';

        let editBtnHtml = '';
        if (showEdit) {
            if (layer === 'adhoc') {
                editBtnHtml = `<button type="button" onclick="editAdHocChecklistItem('${refA}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>`;
            } else if (layer === 'pack') {
                const fn = modalEditMode ? 'editPackItemFromModal' : 'jumpToEditPackItem';
                editBtnHtml = `<button type="button" onclick="${fn}('${refA}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>`;
            } else if (layer === 'template') {
                const fn = modalEditMode ? 'editChecklistItemFromModal' : 'jumpToEditChecklistItem';
                editBtnHtml = `<button type="button" onclick="${fn}('${refA}', '${refB}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>`;
            }
        }

        let deleteBtnHtml = '';
        if (showDelete) {
            if (layer === 'action_task') {
                deleteBtnHtml = `<button type="button" onclick="deleteActionTaskSubItem('${refA}', '${item.id}')" class="btn-icon-delete" title="Remove sub-item">✕</button>`;
            } else if (layer === 'adhoc') {
                deleteBtnHtml = `<button type="button" onclick="deleteAdHocChecklistItem('${refA}', '${item.id}')" class="btn-icon-delete" title="Delete quick check">✕</button>`;
            } else if (layer === 'pack') {
                deleteBtnHtml = `<button type="button" onclick="deletePackItemFromToday('${refA}', '${item.id}')" class="btn-icon-delete" title="Delete item">✕</button>`;
            } else if (layer === 'template') {
                deleteBtnHtml = `<button type="button" onclick="deleteChecklistItemFromToday('${refA}', '${refB}', '${item.id}')" class="btn-icon-delete" title="Delete item">✕</button>`;
            }
        }

        // Quick Check inline multiplier toggle (toggles parentCountInDiscipline on parents, countInDiscipline on leaves)
        let adHocDiscBtnHtml = '';
        let adHocMuteSubsBtnHtml = '';
        if (layer === 'adhoc' && showAdHocDiscToggle) {
            const isCountedNow = ev.isLeaf ? (item.countInDiscipline !== false) : (item.parentCountInDiscipline === true);
            const wtVal = getItemWeight(item);
            const multLabel = formatWeightBadge(wtVal);
            const heavyClass = wtVal >= 10 ? 'is-heavy' : '';
            const tip = ev.isLeaf
                ? (isCountedNow ? `Counted in Discipline (${multLabel}) — tap to exclude` : `Excluded from Discipline (${multLabel}) — tap to include`)
                : (isCountedNow ? `Parent itself counted (${multLabel}) — tap to turn OFF` : `Parent not counted (${multLabel}) — tap to also count parent`);
            adHocDiscBtnHtml = `<button type="button" onclick="toggleAdHocItemDiscipline('${refA}', '${item.id}')" class="discipline-toggle-pill ${isCountedNow ? '' : 'is-off'} ${heavyClass}" title="${tip}">${isCountedNow ? multLabel : `○ ${multLabel}`}</button>`;

            if (!ev.isLeaf) {
                const anySubScored = hasAnyScoredDescendantLeaf(item);
                adHocMuteSubsBtnHtml = `<button type="button" onclick="toggleAdHocSubItemsScore('${refA}', '${item.id}')" class="btn-sub-mute" title="${anySubScored ? 'Count only this parent (parent ON, mute all sub-items)' : 'Restore sub-item scoring (sub-items ON, parent OFF)'}">${anySubScored ? '⊘ Subs' : '✓ Subs'}</button>`;
            }
        }

        // --- BRANCH A: PARENT NODE (HAS ACTIVE SUB-CHECKLISTS) ---
        if (!ev.isLeaf) {
            const isExpanded = isTreeNodeExpanded(scopeKey, item.id, ev);
            const rowClasses = [
                'checklist-item-row',
                'is-parent-node',
                ev.isSlipped ? 'is-avoid-slipped' : (ev.isDone ? 'is-done' : (ev.isPartial ? 'is-partial-parent' : ''))
            ].filter(Boolean).join(' ');

            const parentControlHtml = ev.hasDoLeaves
                ? `<input type="checkbox" class="form-checkbox ${ev.someDoDone ? 'is-indeterminate' : ''}" style="margin-top:0.18rem;"
                        ${ev.allDoDone ? 'checked' : ''}
                        title="${ev.allDoDone ? 'Uncheck all sub-checklists inside' : 'Check all Do sub-checklists inside'}"
                        onchange="toggleLiveChecklistNode('${layer}', '${refA}', '${refB}', '${item.id}', '${dateStr}', '${scopeKey}', this.checked)">`
                : `<span class="avoid-badge ${ev.isSlipped ? 'is-slipped' : ''}" style="margin-top:0.15rem;">${ev.isSlipped ? '⚠️' : '🛡️'}</span>`;

            const slipPillHtml = ev.avoidSlippedCount > 0
                ? `<span class="avoid-badge is-slipped">⚠️ ${ev.avoidSlippedCount} slip</span>`
                : '';

            const parentBonusHtml = (ev.parentSelfCounted && !(layer === 'adhoc' && showAdHocDiscToggle))
                ? `<span class="parent-bonus-pill" title="Parent itself adds ${formatWeightBadge(ev.parentSelfWeight)} when all sub-items complete">+${formatWeightBadge(ev.parentSelfWeight)}</span>`
                : '';

            const nextEffSchedule = (layer === 'pack') ? getEffectiveItemSchedule(item, baseSchedule) : null;
            const childrenHtml = isExpanded
                ? `<div class="sub-tree-children ${getSubTreeDepthClass(depth)}"
                        data-sub-layer="${layer}" data-ref-a="${refA}" data-ref-b="${refB}" data-parent-id="${item.id}">
                        ${renderLiveChecklistTreeHtml(ev.children, {
                            ...opts,
                            sortableRoots: false,
                            inheritedSchedule: nextEffSchedule
                        }, depth + 1)}
                   </div>`
                : '';

            return `
                <div class="checklist-tree-node ${isNodeSortable ? 'sortable-item' : ''}" ${isNodeSortable ? `data-id="${item.id}"` : ''}>
                    <div class="${rowClasses}">
                        <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                            ${dragHandleHtml}
                            <button type="button" class="tree-chevron-btn"
                                onclick="toggleChecklistTreeExpand('${scopeKey}', '${item.id}', ${ev.isDone && !ev.isSlipped ? 'true' : 'false'})"
                                title="${isExpanded ? 'Collapse sub-checklists' : 'Expand sub-checklists'}"
                                aria-label="${isExpanded ? 'Collapse' : 'Expand'}">${isExpanded ? '▾' : '▸'}</button>
                            ${parentControlHtml}
                            <div style="min-width:0; flex:1; cursor:pointer;"
                                onclick="toggleChecklistTreeExpand('${scopeKey}', '${item.id}', ${ev.isDone && !ev.isSlipped ? 'true' : 'false'})">
                                <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    ${depthTagHtml}
                                    <span class="checklist-item-title">${indexHtml}${escapeHtml(item.title)}</span>
                                    ${renderTreeRollupPillHtml(ev)}
                                    ${parentBonusHtml}
                                    ${slipPillHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${notScoredBadge}
                                </div>
                                ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                            </div>
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            ${ignoreBtnHtml}
                            ${addSubBtnHtml}
                            ${adHocMuteSubsBtnHtml}
                            ${adHocDiscBtnHtml}
                            ${editBtnHtml}
                            ${deleteBtnHtml}
                        </div>
                    </div>
                    ${childrenHtml}
                </div>
            `;
        }

        // --- BRANCH B: LEAF NODE ---
        const weightHtml = (layer === 'adhoc' && showAdHocDiscToggle) ? '' : renderWeightPillHtml(ev.weight);

        if (ev.kind === 'avoid') {
            const slipNote = (layer === 'adhoc' || layer === 'action_task')
                ? (item.slipNote || '')
                : ((item.slipNotes && item.slipNotes[dateStr]) ? item.slipNotes[dateStr] : '');

            return `
                <div class="checklist-tree-node ${isNodeSortable ? 'sortable-item' : ''}" ${isNodeSortable ? `data-id="${item.id}"` : ''}>
                    <div class="checklist-item-row ${ev.isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean'}">
                        <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                            ${dragHandleHtml}
                            <div style="min-width:0; flex:1;">
                                <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    ${depthTagHtml}
                                    ${indexHtml}
                                    <span class="avoid-badge ${ev.isSlipped ? 'is-slipped' : ''}">${ev.isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                                    <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                                    ${weightHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${notScoredBadge}
                                </div>
                                ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                                ${ev.isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                            </div>
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button type="button" onclick="toggleLiveAvoidSlip('${layer}', '${refA}', '${refB}', '${item.id}', '${dateStr}')" class="avoid-toggle-btn ${ev.isSlipped ? 'is-slipped' : ''}" title="Tap to record a slip or restore Clean">
                                ${ev.isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                            </button>
                            ${ignoreBtnHtml}
                            ${addSubBtnHtml}
                            ${adHocDiscBtnHtml}
                            ${editBtnHtml}
                            ${deleteBtnHtml}
                        </div>
                    </div>
                </div>
            `;
        }

        // Standard ✅ Do Leaf Node
        return `
            <div class="checklist-tree-node ${isNodeSortable ? 'sortable-item' : ''}" ${isNodeSortable ? `data-id="${item.id}"` : ''}>
                <div class="checklist-item-row ${ev.isDone ? 'is-done' : ''}">
                    <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                        ${dragHandleHtml}
                        <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                            <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                                ${ev.isDone ? 'checked' : ''}
                                onchange="toggleLiveChecklistNode('${layer}', '${refA}', '${refB}', '${item.id}', '${dateStr}', '${scopeKey}', this.checked)">
                            <div style="min-width:0;">
                                <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    ${depthTagHtml}
                                    <span class="checklist-item-title">${indexHtml}${escapeHtml(item.title)}</span>
                                    ${weightHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${notScoredBadge}
                                </div>
                                ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                            </div>
                        </label>
                    </div>
                    <div class="btn-row" style="flex-shrink:0;">
                        ${ignoreBtnHtml}
                        ${addSubBtnHtml}
                        ${adHocDiscBtnHtml}
                        ${editBtnHtml}
                        ${deleteBtnHtml}
                    </div>
                </div>
            </div>
        `;
    }).join('');
}
// Draft Tree Renderer for Action Tasks, Checklist Packs & Template Block Builders
// Draft Tree Renderer for Action Tasks, Checklist Packs & Template Block Builders
function renderDraftChecklistTreeHtml(items, config, depth = 0) {
    if (!Array.isArray(items) || items.length === 0) return '';
    const {
        onAddSub,
        onToggleDisc,
        onMuteSubs,
        onEdit,
        onDelete,
        showSchedule = false,
        scopeKey = 'draft',
        draftLayer = scopeKey
    } = config;

    return items.map((item, idx) => {
        const isParent = hasSubItems(item);
        const isRoot = depth === 0;
        const depthTagHtml = depth >= 3 ? `<span class="tree-depth-tag">L${depth + 1}</span>` : '';

        const selfWeight = getItemWeight(item);
        const multLabel = formatWeightBadge(selfWeight);
        const heavyClass = selfWeight >= 10 ? 'is-heavy' : '';
        const isScored = isParent ? (item.parentCountInDiscipline === true) : (item.countInDiscipline !== false);

        let scoreBadgesHtml = '';
        let muteSubsBtnHtml = '';

        if (isParent) {
            const ev = evaluateChecklistTreeNode(item, { mode: 'boolean' });
            const wtText = ev.doTotalWeight > 0 ? ` · ${Number(ev.doTotalWeight.toFixed(1))}x` : '';
            scoreBadgesHtml = `<span class="tree-rollup-pill" title="Sub-items count & total active discipline weight">↳ ${ev.totalLeaves} sub${wtText}</span>`;

            if (onMuteSubs) {
                const anySubScored = hasAnyScoredDescendantLeaf(item);
                muteSubsBtnHtml = `<button type="button" onclick="${onMuteSubs}('${item.id}')" class="btn-sub-mute" title="${anySubScored ? 'Count only this parent (turn parent ON & mute all sub-items)' : 'Restore sub-item scoring (turn sub-items ON & parent OFF)'}">${anySubScored ? '⊘ Subs' : '✓ Subs'}</button>`;
            }
        } else {
            const kind = getItemKind(item);
            scoreBadgesHtml = kind === 'avoid' ? `<span class="avoid-badge">🛡️ Avoid</span>` : '';
        }

        const customSchBadge = (showSchedule && item.schedule && item.schedule.type)
            ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(item.schedule))}</span>`
            : '';

        const isExpanded = isParent ? isDraftTreeNodeExpanded(scopeKey, item.id) : false;
        const chevronHtml = isParent
            ? `<button type="button" class="tree-chevron-btn" onclick="toggleDraftTreeExpand('${scopeKey}', '${item.id}')" title="${isExpanded ? 'Collapse sub-checklists' : 'Expand sub-checklists'}">${isExpanded ? '▾' : '▸'}</button>`
            : '';

        const childrenHtml = (isParent && isExpanded)
            ? `<div class="sub-tree-children ${getSubTreeDepthClass(depth)}" data-sub-layer="${draftLayer}" data-parent-id="${item.id}">
                    ${renderDraftChecklistTreeHtml(item.subItems, config, depth + 1)}
               </div>`
            : '';

        const discTip = isParent
            ? (isScored ? `Parent itself counted (${multLabel}) — click to turn OFF` : `Parent OFF by default (${multLabel}) — click to also count parent`)
            : (isScored ? `Counted in Discipline (${multLabel}) — click to exclude` : `Excluded from Discipline (${multLabel}) — click to include`);

        return `
            <div class="checklist-tree-node sortable-item" data-id="${item.id}">
                <div class="template-block-row ${isParent ? 'is-parent-node' : ''}">
                    <div style="display:flex; align-items:center; gap:0.45rem; min-width:0; flex:1;">
                        <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                        ${!isRoot ? '<span style="color:var(--accent-cyan); font-size:0.78rem; font-weight:800;">↳</span>' : ''}
                        ${chevronHtml}
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap; font-weight:700; color:#fff; font-size:0.82rem;">
                                ${depthTagHtml}
                                <span>${isRoot ? `<span class="sortable-index">${idx + 1}.</span>` : ''}${escapeHtml(item.title)}</span>
                                ${scoreBadgesHtml}
                                ${customSchBadge}
                            </div>
                            ${item.description ? `<div class="desc-multiline" style="font-size:0.73rem; color:var(--text-secondary);">${escapeHtml(item.description)}</div>` : ''}
                        </div>
                    </div>
                    <div class="btn-row">
                        <button type="button" onclick="${onAddSub}('${item.id}')" class="btn-sub-add" title="Add sub-checklist inside this item">+ Sub</button>
                        ${muteSubsBtnHtml}
                        <button type="button" onclick="${onToggleDisc}('${item.id}')" class="discipline-toggle-pill ${isScored ? '' : 'is-off'} ${heavyClass}" title="${discTip}">
                            ${isScored ? multLabel : `○ ${multLabel}`}
                        </button>
                        <button type="button" onclick="${onEdit}('${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                        <button type="button" onclick="${onDelete}('${item.id}')" class="btn-icon-delete">✕</button>
                    </div>
                </div>
                ${childrenHtml}
            </div>
        `;
    }).join('');
}

// Read-Only Preview Tree Renderer (Saved Checklist Packs & Template Inspector Modal)
function renderReadonlyChecklistTreeHtml(items, opts = {}, depth = 0) {
    if (!Array.isArray(items) || items.length === 0) return '';
    const { pack = null, showSchedule = false, showStreaks = false, inheritedSchedule = null } = opts;
    const baseSch = inheritedSchedule || (pack ? pack.schedule : null);

    return items.map((it, i) => {
        const isParent = hasSubItems(it);
        const depthTagHtml = depth >= 3 ? `<span class="tree-depth-tag">L${depth + 1}</span>` : '';
        const customSchBadge = (showSchedule && it.schedule && it.schedule.type)
            ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(it.schedule))}</span>`
            : '';

        let badgesHtml = '';
        let showNotScored = false;
        if (isParent) {
            const ev = evaluateChecklistTreeNode(it, { mode: 'boolean' });
            const wtText = ev.doTotalWeight > 0 ? ` · ${Number(ev.doTotalWeight.toFixed(1))}x` : '';
            const parentBonus = it.parentCountInDiscipline === true
                ? `<span class="parent-bonus-pill" title="Parent itself adds ${formatWeightBadge(getItemWeight(it))}">+${formatWeightBadge(getItemWeight(it))}</span>`
                : '';
            badgesHtml = `<span class="tree-rollup-pill">↳ ${ev.totalLeaves} sub${wtText}</span>${parentBonus}`;
            showNotScored = !ev.counted;
        } else {
            const kind = getItemKind(it);
            badgesHtml = `${kind === 'avoid' ? '<span class="avoid-badge">🛡️ Avoid</span>' : ''}${renderWeightPillHtml(getItemWeight(it))}`;
            showNotScored = it.countInDiscipline === false;
        }

        let streakHtml = '';
        if (showStreaks && pack) {
            const st = calculateItemStreak({ source: 'pack', pack, item: it, inheritedSchedule: baseSch });
            streakHtml = renderStreakPillHtml(st, isParent ? 'parent' : getItemKind(it), getItemWeight(it));
        }

        const nextSch = pack ? getEffectiveItemSchedule(it, baseSch) : null;
        const childrenHtml = isParent
            ? `<div class="sub-tree-children ${getSubTreeDepthClass(depth)}">
                    ${renderReadonlyChecklistTreeHtml(it.subItems, { ...opts, inheritedSchedule: nextSch }, depth + 1)}
               </div>`
            : '';

        return `
            <div class="checklist-tree-node">
                <div class="template-block-row" style="padding:0.45rem 0.65rem;">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                            ${depthTagHtml}
                            <span class="font-mono" style="color:var(--accent-cyan); font-size:0.74rem; font-weight:800;">${depth === 0 ? `${i + 1}.` : '↳'}</span>
                            <span style="color:#fff; font-weight:700; font-size:0.84rem;">${escapeHtml(it.title)}</span>
                            ${badgesHtml}
                            ${customSchBadge}
                            ${streakHtml}
                            ${showNotScored ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        ${it.description ? `<div class="desc-multiline" style="font-size:0.74rem; color:var(--text-secondary); margin-left:1.25rem;">${escapeHtml(it.description)}</div>` : ''}
                    </div>
                </div>
                ${childrenHtml}
            </div>
        `;
    }).join('');
}

// ==========================================================================
// MAIN RENDER ORCHESTRATOR
// ==========================================================================

function renderVisiblePanels(metricsOverride = null, forceAll = false) {
    return preserveScrollPosition(() => {
        const needsMetrics = Boolean(
            forceAll
            || (_dirtyPanels.categories && (
                isPanelCurrentlyVisible('panel-category-breakdown')
                || isPanelCurrentlyVisible('panel-configured-categories')
                || isPanelCurrentlyVisible('panel-log-form')
                || isPanelCurrentlyVisible('panel-logged-history')
                || isPanelCurrentlyVisible('panel-schedule-templates')
                || isPanelCurrentlyVisible('panel-checklist-packs')
                || activeBreakdownModalCatId
            ))
        );
        const metrics = metricsOverride || (needsMetrics ? calculateMetrics() : null);

        if (_dirtyPanels.todaySchedule && (forceAll || isPanelCurrentlyVisible('panel-today-schedule'))) {
            renderTodayBanner();
            _dirtyPanels.todaySchedule = false;
        }

        if (_dirtyPanels.categories && (
            forceAll
            || isPanelCurrentlyVisible('panel-category-breakdown')
            || isPanelCurrentlyVisible('panel-configured-categories')
            || isPanelCurrentlyVisible('panel-log-form')
            || isPanelCurrentlyVisible('panel-logged-history')
            || isPanelCurrentlyVisible('panel-schedule-templates')
            || isPanelCurrentlyVisible('panel-checklist-packs')
            || activeBreakdownModalCatId
        )) {
            renderCategorySelectAndList(metrics);
            _dirtyPanels.categories = false;
        }

        if (_dirtyPanels.history && (forceAll || isPanelCurrentlyVisible('panel-logged-history'))) {
            renderTasksTable();
            _dirtyPanels.history = false;
        }

        if (_dirtyPanels.templates && (forceAll || isPanelCurrentlyVisible('panel-schedule-templates'))) {
            renderTemplatesList();
            _dirtyPanels.templates = false;
        }

        if (_dirtyPanels.tasksQueue && (forceAll || isPanelCurrentlyVisible('panel-action-tasks'))) {
            renderTaskQueueList();
            renderTaskDraftSubItems();
            _dirtyPanels.tasksQueue = false;
        }

        if (_dirtyPanels.packs && (forceAll || isPanelCurrentlyVisible('panel-checklist-packs'))) {
            renderChecklistPacksList();
            _dirtyPanels.packs = false;
        }

        if (_dirtyPanels.todayChecklists && (forceAll || isPanelCurrentlyVisible('panel-today-checklists') || activeChecklistModalState)) {
            renderTodayChecklists();
            _dirtyPanels.todayChecklists = false;
        }

        if (_dirtyPanels.calendar && (forceAll || isPanelCurrentlyVisible('panel-calendar'))) {
            renderCalendarMatrix();
            _dirtyPanels.calendar = false;
        }

        syncIndeterminateCheckboxes(document);
    });
}

function renderApp() {
    return preserveScrollPosition(() => {
        ensureChecklistCollections(appData);
        if (typeof applyPanelLayoutToDom === 'function') {
            applyPanelLayoutToDom();
        }

        markAllPanelsDirty();

        const metrics = calculateMetrics();

        if (appData.tenure.start && appData.tenure.end) {
            const startObj = new Date(appData.tenure.start);
            const endObj = new Date(appData.tenure.end);
            const displayEndObj = (endObj.getHours() === 0 && endObj.getMinutes() === 0 && endObj > startObj)
                ? new Date(endObj.getTime() - 1)
                : endObj;
            document.getElementById('headerTenureSub').innerText = `Tenure: ${startObj.toLocaleDateString()} to ${displayEndObj.toLocaleDateString()}`;
            document.getElementById('startDate').value = appData.tenure.start;
            document.getElementById('endDate').value = appData.tenure.end;
        } else {
            document.getElementById('headerTenureSub').innerText = 'Configure tenure to track hours.';
        }

        document.getElementById('statTotalHours').innerText = formatHours(metrics.totalHours);
        document.getElementById('statBurnedHours').innerText = formatHours(metrics.burnedHours);
        const burnedPct = metrics.totalHours > 0 ? ((metrics.burnedHours / metrics.totalHours) * 100).toFixed(1) : 0;
        document.getElementById('statBurnedPercent').innerText = `${burnedPct}% of tenure`;
        document.getElementById('statAvailableBalance').innerText = formatHours(metrics.availableBalance);

        const bufferEl = document.getElementById('statBufferHours');
        bufferEl.innerText = formatHours(metrics.bufferHours);
        if (metrics.bufferHours < 0) {
            bufferEl.classList.add('danger');
        } else {
            bufferEl.classList.remove('danger');
        }

        if (appData.tenure.start && appData.tenure.end) {
            document.getElementById('statTenureDates').innerText = `${metrics.daysCount.toFixed(1)} total days`;
        } else {
            document.getElementById('statTenureDates').innerText = 'Not set';
        }

        renderVisiblePanels(metrics, false);

        // Auto-fill From Time only when empty (ignores 0-duration Action Task completion logs)
        const fromInput = document.getElementById('logFromTime');
        if (fromInput && !fromInput.value) {
            const latestTimed = getLatestTimedLog();
            if (latestTimed) {
                fromInput.value = toLocalDatetimeString(latestTimed.to);
            } else if (appData.tenure.start) {
                fromInput.value = appData.tenure.start;
            }
        }
        if (typeof updateLogOverlapWarning === 'function') {
            updateLogOverlapWarning();
        }

        // Keep open inspection modals synced after edits
        if (activeLogDetailId) renderLogDetailModalContent();
        if (activeTemplateDetailId) renderTemplateDetailModalContent();
        if (activeDayInspectorDateStr) renderDayInspectorModalContent();
        if (typeof isTenureReportOpen !== 'undefined' && isTenureReportOpen) renderTenureReportModalContent();

        syncIndeterminateCheckboxes(document);
    });
}

function renderTodayBanner() {
    const now = new Date();
    const todayStr = getLocalDateKey(now);
    const viewDateStr = getEffectiveViewDateStr();
    const isViewingToday = (viewDateStr === todayStr);

    const [vy, vm, vd] = viewDateStr.split('-').map(Number);
    const viewDateObj = new Date(vy, vm - 1, vd);
    const readableLong = viewDateObj.toLocaleDateString('en-US', {
        weekday: 'long',
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });

    const dateChipEl = document.getElementById('todayDateStr');
    if (dateChipEl) dateChipEl.innerText = readableLong;

    const dateInputEl = document.getElementById('activeViewDateInput');
    if (dateInputEl && dateInputEl.value !== viewDateStr) {
        dateInputEl.value = viewDateStr;
    }

    const shortHeaderDate = viewDateObj.toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric'
    });
    const eyebrowEl = document.getElementById('todayBannerEyebrow');
    if (eyebrowEl) {
        eyebrowEl.innerText = isViewingToday
            ? `📅 Today • ${shortHeaderDate}`
            : `📅 Schedule • ${formatDateKeyReadable(viewDateStr)}`;
    }

    const pastBanner = document.getElementById('pastDayBanner');
    const pastBannerText = document.getElementById('pastDayBannerText');
    if (pastBanner && pastBannerText) {
        if (isViewingToday) {
            pastBanner.classList.add('hidden');
        } else {
            pastBanner.classList.remove('hidden');
            const prefix = viewDateStr < todayStr ? '🕰️ Viewing past day:' : '🔮 Viewing upcoming day:';
            pastBannerText.innerText = `${prefix} ${formatDateKeyReadable(viewDateStr)} — checklists and block logs apply to this date.`;
        }
    }

    // Live / Historical Discipline Pill
    const discPill = document.getElementById('todayDisciplinePill');
    const dayDisc = calculateDayDiscipline(viewDateStr);
    if (discPill) {
        if (dayDisc.hasScore && !dayDisc.isFuture) {
            const col = getDisciplineColor(dayDisc.score);
            discPill.classList.remove('hidden');
            const slipNote = dayDisc.avoidSlippedCount > 0 ? ` • ⚠️ ${dayDisc.avoidSlippedCount} slip` : '';
            discPill.innerText = isViewingToday
                ? `🎯 ${dayDisc.score}% Live${slipNote}`
                : `🎯 ${dayDisc.score}% Discipline${slipNote}`;
            discPill.style.color = col.text;
            discPill.style.borderColor = col.border;
            discPill.style.backgroundColor = col.badgeBg;
            discPill.style.boxShadow = `0 0 12px ${col.glow}`;
            discPill.style.cursor = 'pointer';
            discPill.title = 'Click to view full discipline breakdown for this date';
            discPill.onclick = () => openDayInspectorModal(viewDateStr);
        } else {
            discPill.classList.add('hidden');
            discPill.onclick = null;
        }
    }

    const timetableContainer = document.getElementById('todayTimetableList');
    const viewTplBtn = document.getElementById('todayViewTemplateBtn');
    timetableContainer.innerHTML = '';

    const tplId = appData.dayMappings[viewDateStr];
    if (tplId) {
        const tpl = appData.templates.find(t => t.id === tplId);
        if (tpl) {
            activeTodayTemplateId = tpl.id;
            if (viewTplBtn) viewTplBtn.classList.remove('hidden');

            document.getElementById('todayTemplateName').innerHTML =
                `<span class="color-dot" style="background-color: ${tpl.color}"></span> ${escapeHtml(tpl.name)}`;

            if (!tpl.blocks || tpl.blocks.length === 0) {
                timetableContainer.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">No hourly schedule blocks added to this template yet.</div>`;
                return;
            }

            const currentMinutes = now.getHours() * 60 + now.getMinutes();
            const sortedBlocks = [...tpl.blocks].sort((a, b) => a.start.localeCompare(b.start));

            sortedBlocks.forEach(b => {
                const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Task', color: '#8b5cf6' };
                const subs = getCategorySubcategories(cat);
                const subObj = subs.find(s => s.id === b.subcategoryId);
                const subLabel = (subObj && subObj.id !== 'sub_general') ? ` ➔ ${subObj.name}` : '';

                const userSplits = Array.isArray(b.splits) ? b.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0) : [];
                const hasCustomSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);
                const splitTagHtml = hasCustomSplits
                    ? ` <span class="split-badge">Split (${userSplits.length})</span>`
                    : '';

                const isActive = isViewingToday && isBlockLiveNow(b.start, b.end, currentMinutes);
                const progress = getScheduleBlockProgress(viewDateStr, b.start, b.end);
                const isCompleted = progress.isCompleted;
                const isPartial = !isCompleted && progress.coveredHrs > 0.001;

                const div = document.createElement('div');
                div.className = `schedule-block-card ${isActive ? 'live' : ''} ${isPartial ? 'is-partial' : ''} ${isCompleted ? 'is-completed' : ''}`;
                div.style.setProperty('--item-accent', cat.color);

                if (!isCompleted) {
                    div.onclick = () => prefillLogFromBlock(viewDateStr, b.start, b.end, b.categoryId, b.label, b.id);
                } else {
                    div.style.cursor = 'default';
                }

                const remainingNoteHtml = isPartial
                    ? `<div class="block-remaining-note">⏳ ${formatHours(progress.remainingHrs)} left (${formatHours(progress.coveredHrs)} / ${formatHours(progress.totalHrs)} logged)</div>`
                    : '';

                let chipHtml = '<span class="log-chip">Log ➔</span>';
                if (isCompleted) {
                    chipHtml = '<span class="done-chip">Done ✓</span>';
                } else if (isPartial) {
                    chipHtml = `<span class="partial-chip">Log ${formatHours(progress.remainingHrs)} ➔</span>`;
                }

                div.innerHTML = `
                    <div style="min-width: 0;">
                        <div class="block-title-row">
                            <span class="color-dot" style="background-color: ${cat.color}"></span>
                            <span>${escapeHtml(b.label)}</span>
                            ${splitTagHtml}
                            ${isActive ? '<span class="live-pill">● LIVE NOW</span>' : ''}
                        </div>
                        <div class="block-time-row">${escapeHtml(formatBlockTimeLabel(b.start, b.end))} (${escapeHtml(cat.name)}${escapeHtml(subLabel)})</div>
                        ${remainingNoteHtml}
                    </div>
                    ${chipHtml}
                `;
                timetableContainer.appendChild(div);
            });
            return;
        }
    }

    activeTodayTemplateId = null;
    if (viewTplBtn) viewTplBtn.classList.add('hidden');
    document.getElementById('todayTemplateName').innerText = isViewingToday
        ? 'No schedule template mapped for today'
        : `No template mapped for ${formatDateKeyReadable(viewDateStr)}`;
    timetableContainer.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;">Map a schedule template to this date in the <strong>Calendar</strong> tab (<strong>🗓️ Templates</strong> mode).</div>`;
}

function populateSubcategorySelect(selectEl, categoryId, selectedSubId = 'sub_general') {
    if (!selectEl) return;
    const cat = appData.categories.find(c => c.id === categoryId);
    const subs = getCategorySubcategories(cat);
    selectEl.innerHTML = '';
    subs.forEach(sub => {
        const opt = document.createElement('option');
        opt.value = sub.id;
        opt.innerText = sub.name;
        selectEl.appendChild(opt);
    });
    if (subs.some(s => s.id === selectedSubId)) {
        selectEl.value = selectedSubId;
    } else {
        selectEl.value = 'sub_general';
    }
}

function renderCategoryDraftSubcategories() {
    const container = document.getElementById('catDraftSubcategoriesList');
    if (!container) return;
    container.innerHTML = '';

    const generalCounted = (typeof currentCategoryGeneralDiscipline === 'undefined')
        ? true
        : (currentCategoryGeneralDiscipline !== false);

    const genRow = document.createElement('div');
    genRow.className = 'template-block-row';
    genRow.innerHTML = `
        <div style="display:flex; align-items:center; gap:0.45rem; min-width:0;">
            <span style="font-weight:700; color:var(--text-secondary);">Default: General</span>
            <span class="discipline-excluded-badge">Auto-included</span>
        </div>
        <div class="btn-row">
            <button type="button" onclick="toggleGeneralSubcategoryDiscipline()" class="discipline-toggle-pill ${generalCounted ? '' : 'is-off'}" title="Toggle whether General counts toward Discipline Score">
                ${generalCounted ? '🎯 Counted' : '○ Excluded'}
            </button>
        </div>
    `;
    container.appendChild(genRow);

    if (!currentCategoryDraftSubcategories || currentCategoryDraftSubcategories.length === 0) {
        return;
    }

    currentCategoryDraftSubcategories.forEach((sub, idx) => {
        const isCounted = sub.countInDiscipline !== false;
        const div = document.createElement('div');
        div.className = 'template-block-row sortable-item';
        div.dataset.id = sub.id;
        div.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.45rem; min-width:0;">
                <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                <span style="font-weight:700; color:#fff;"><span class="sortable-index">${idx + 1}.</span>${escapeHtml(sub.name)}</span>
            </div>
            <div class="btn-row">
                <button type="button" onclick="toggleDraftSubcategoryDiscipline('${sub.id}')" class="discipline-toggle-pill ${isCounted ? '' : 'is-off'}" title="Toggle whether this subcategory counts toward Discipline Score">
                    ${isCounted ? '🎯 Counted' : '○ Excluded'}
                </button>
                <button type="button" onclick="openSubcategoryEntryBox('${sub.id}')" class="btn btn-secondary btn-sm">Edit</button>
                <button type="button" onclick="deleteDraftSubcategory('${sub.id}')" class="btn-icon-delete">✕</button>
            </div>
        `;
        container.appendChild(div);
    });
}

function renderCategorySelectAndList(metricsOverride = null) {
    const select = document.getElementById('logCategory');
    const prevLogCat = select.value;
    select.innerHTML = '';

    const blockCatSelect = document.getElementById('blockCategorySelect');
    const prevBlockCat = blockCatSelect.value;
    blockCatSelect.innerHTML = '';

    const packCatSelect = document.getElementById('packCategorySelect');
    const prevPackCat = packCatSelect ? packCatSelect.value : '';
    if (packCatSelect) {
        packCatSelect.innerHTML = '<option value="">None (Independent)</option>';
    }

    const histCatSelect = document.getElementById('historyFilterCategory');
    const prevHistCat = histCatSelect ? histCatSelect.value : 'all';
    if (histCatSelect) {
        histCatSelect.innerHTML = '<option value="all">📂 All Categories</option>';
    }

    const catListContainer = document.getElementById('categoryListContainer');
    catListContainer.innerHTML = '';

    const breakdownContainer = document.getElementById('categoryBreakdownList');
    breakdownContainer.innerHTML = '';

    const metrics = metricsOverride || calculateMetrics();

    appData.categories.forEach(cat => {
        const subs = getCategorySubcategories(cat);

        const opt1 = document.createElement('option');
        opt1.value = cat.id;
        opt1.innerText = cat.name;
        select.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = cat.id;
        opt2.innerText = cat.name;
        blockCatSelect.appendChild(opt2);

        if (packCatSelect) {
            const opt3 = document.createElement('option');
            opt3.value = cat.id;
            opt3.innerText = cat.name;
            packCatSelect.appendChild(opt3);
        }

        if (histCatSelect) {
            const opt4 = document.createElement('option');
            opt4.value = cat.id;
            opt4.innerText = cat.name;
            histCatSelect.appendChild(opt4);
        }

        const totalBudget = metrics.categoryBudgets[cat.id] || 0;
        const customSubs = subs.filter(s => s.id !== 'sub_general');
        const subPillsHtml = customSubs.length > 0
            ? `<div class="sub-pills-row">
                ${customSubs.map(s => `<span class="split-badge" ${s.countInDiscipline === false ? 'style="opacity:0.65;" title="Excluded from Discipline Score"' : ''}>${escapeHtml(s.name)}${s.countInDiscipline === false ? ' ○' : ''}</span>`).join('')}
               </div>`
            : '';

        const catExcludedBadge = cat.countInDiscipline === false
            ? ` <span class="discipline-excluded-badge" title="Excluded from Discipline Score">○ Not Scored</span>`
            : '';

        const card = document.createElement('div');
        card.className = 'item-card sortable-item';
        card.dataset.id = cat.id;
        card.style.setProperty('--item-accent', cat.color);
        card.innerHTML = `
            <div style="display:flex; align-items:flex-start; gap:0.55rem; min-width:0;">
                <span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>
                <span class="color-dot" style="background-color: ${cat.color}; margin-top:0.35rem;"></span>
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        <h4 class="item-card-title">${escapeHtml(cat.name)}</h4>
                        ${catExcludedBadge}
                    </div>
                    ${cat.description ? `<p class="desc-multiline item-card-desc">${escapeHtml(cat.description)}</p>` : ''}
                    ${subPillsHtml}
                </div>
            </div>
            <div class="btn-row" style="flex-shrink:0;">
                <button onclick="editCategory('${cat.id}')" class="btn btn-secondary btn-sm">Edit</button>
                <button onclick="deleteCategory('${cat.id}')" class="btn-icon-delete">✕</button>
            </div>
        `;
        catListContainer.appendChild(card);

        let catLoggedHours = 0;
        const tStart = appData.tenure.start ? new Date(appData.tenure.start).getTime() : null;
        const tEnd = appData.tenure.end ? new Date(appData.tenure.end).getTime() : null;

        appData.tasks.forEach(t => {
            const f = new Date(t.from);
            const to = new Date(t.to);
            if (!isNaN(f) && !isNaN(to) && to > f) {
                const overlapStart = tStart ? Math.max(f.getTime(), tStart) : f.getTime();
                const overlapEnd = tEnd ? Math.min(to.getTime(), tEnd) : to.getTime();
                if (overlapEnd <= overlapStart) return;
                const totalTaskHours = (overlapEnd - overlapStart) / (1000 * 60 * 60);
                if (Array.isArray(t.splits)) {
                    t.splits.forEach(s => {
                        if (s.categoryId === cat.id) {
                            catLoggedHours += totalTaskHours * ((parseFloat(s.percentage) || 0) / 100);
                        }
                    });
                } else if (t.categoryId === cat.id) {
                    catLoggedHours += totalTaskHours;
                }
            }
        });

        const hasLogged = Math.round(catLoggedHours * 60) > 0;
        const hasBudget = Math.round(Math.abs(totalBudget) * 60) > 0;
        if (!hasLogged && !hasBudget) return;

        let pct = 0;
        if (totalBudget > 0) {
            pct = Math.min(100, (catLoggedHours / totalBudget) * 100);
        } else if (catLoggedHours > 0) {
            pct = 100;
        }

        const bar = document.createElement('div');
        bar.className = 'breakdown-card clickable sortable-item';
        bar.dataset.id = cat.id;
        bar.style.setProperty('--item-accent', cat.color);
        bar.onclick = () => openCategoryBreakdownModal(cat.id);
        bar.innerHTML = `
            <div class="breakdown-top">
                <span class="breakdown-name-group">
                    <span class="drag-handle" title="Drag to reorder" onclick="event.stopPropagation()">⋮⋮</span>
                    <span class="color-dot" style="background-color: ${cat.color}"></span>
                    <span>${escapeHtml(cat.name)}</span>
                    <span class="breakdown-chart-hint">(Chart ↗)</span>
                </span>
                <span class="font-mono breakdown-hours">${formatHours(catLoggedHours)} / ${formatHours(totalBudget)}</span>
            </div>
            ${cat.description ? `<p class="desc-multiline item-card-desc" style="margin-top:0;">${escapeHtml(cat.description)}</p>` : ''}
            <div class="progress-track">
                <div class="progress-fill" style="width: ${pct}%; background-color: ${cat.color}"></div>
            </div>
        `;
        breakdownContainer.appendChild(bar);
    });

    if (prevLogCat && appData.categories.some(c => c.id === prevLogCat)) {
        select.value = prevLogCat;
    }
    if (prevBlockCat && appData.categories.some(c => c.id === prevBlockCat)) {
        blockCatSelect.value = prevBlockCat;
    }
    if (packCatSelect && prevPackCat && appData.categories.some(c => c.id === prevPackCat)) {
        packCatSelect.value = prevPackCat;
    }
    if (histCatSelect && prevHistCat && (prevHistCat === 'all' || appData.categories.some(c => c.id === prevHistCat))) {
        histCatSelect.value = prevHistCat;
    }

    const logSubSelect = document.getElementById('logSubcategory');
    if (logSubSelect) {
        const prevSub = logSubSelect.value;
        populateSubcategorySelect(logSubSelect, select.value, prevSub);
    }
    const blockSubSelect = document.getElementById('blockSubcategorySelect');
    if (blockSubSelect) {
        const prevBlockSub = blockSubSelect.value;
        populateSubcategorySelect(blockSubSelect, blockCatSelect.value, prevBlockSub);
    }

    if (breakdownContainer.children.length === 0) {
        breakdownContainer.innerHTML = `<div class="empty-state">No planned or logged hours for any category yet.</div>`;
    }

    if (activeBreakdownModalCatId) {
        renderCategoryBreakdownModalContent();
    }
}

function formatLogTimestampRange(fromStr, toStr) {
    const f = new Date(fromStr);
    const to = new Date(toStr);
    if (isNaN(f) || isNaN(to)) return '-';

    const now = new Date();
    const toDateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    const todayKey = toDateKey(now);
    const yesterdayObj = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    const yesterdayKey = toDateKey(yesterdayObj);

    const getDayLabel = (d) => {
        const key = toDateKey(d);
        if (key === todayKey) return 'Today';
        if (key === yesterdayKey) return 'Yesterday';
        return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
    };

    const getTimeLabel = (d) => d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    if (fromStr === toStr) {
        return `${getDayLabel(f)}, ${getTimeLabel(f)}`;
    }

    if (toDateKey(f) === toDateKey(to)) {
        return `${getDayLabel(f)}, ${getTimeLabel(f)} ➔ ${getTimeLabel(to)}`;
    }

    return `${getDayLabel(f)}, ${getTimeLabel(f)} ➔ ${getDayLabel(to)}, ${getTimeLabel(to)}`;
}

function formatHistoryDateGroupLabel(dateKey) {
    if (!dateKey) return 'Other';
    const todayKey = getLocalDateKey();
    const yestKey = shiftDateKey(todayKey, -1);
    if (dateKey === todayKey) return 'Today';
    if (dateKey === yestKey) return 'Yesterday';
    const [y, m, d] = dateKey.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (isNaN(dt)) return dateKey;
    const sameYear = dt.getFullYear() === new Date().getFullYear();
    return dt.toLocaleDateString('en-US', sameYear
        ? { weekday: 'short', month: 'short', day: 'numeric' }
        : { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
}

function renderTasksTable() {
    return preserveScrollPosition(() => {
        const tbody = document.getElementById('logsTableBody');
        const mobileList = document.getElementById('logsMobileListBody');
        const countBadge = document.getElementById('historyFilterCount');
        if (!tbody || !mobileList) return;
        tbody.innerHTML = '';
        mobileList.innerHTML = '';

        // Sync active type filter pill states
        const allBtn = document.getElementById('histFilterAllBtn');
        const partBtn = document.getElementById('histFilterPartialBtn');
        const tasksBtn = document.getElementById('histFilterTasksBtn');
        if (allBtn) allBtn.classList.toggle('active', historyFilterType === 'all');
        if (partBtn) partBtn.classList.toggle('active', historyFilterType === 'partial');
        if (tasksBtn) tasksBtn.classList.toggle('active', historyFilterType === 'tasks');

        const totalAll = appData.tasks.length;
        if (totalAll === 0) {
            if (countBadge) countBadge.innerText = '0 Logs';
            const emptyMsg = `<div class="empty-state">No time blocks logged yet.</div>`;
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:1.75rem; color:var(--text-muted);">No time blocks logged yet.</td></tr>`;
            mobileList.innerHTML = emptyMsg;
            return;
        }

        const searchQ = (document.getElementById('historySearchInput')?.value || '').trim().toLowerCase();
        const catFilter = document.getElementById('historyFilterCategory')?.value || 'all';

        const enriched = appData.tasks.map(t => {
            const activeSplits = Array.isArray(t.splits)
                ? t.splits.filter(s => (parseFloat(s.percentage) || 0) > 0)
                : [];
            const primaryCatId = activeSplits.length > 0 ? activeSplits[0].categoryId : t.categoryId;
            const cat = appData.categories.find(c => c.id === primaryCatId) || { name: 'Unknown', color: '#71717a' };
            const f = new Date(t.from);
            const to = new Date(t.to);
            const isPointInTime = (t.from === t.to);
            const totalHrs = isPointInTime ? 0 : Math.max(0, (to - f) / 3600000);
            const allocatedPct = isPointInTime ? 100 : getTaskAllocatedPct(t);
            const allocatedHrs = totalHrs * (allocatedPct / 100);
            const unallocatedHrs = Math.max(0, totalHrs - allocatedHrs);
            const hasUnallocated = !isPointInTime && (100 - allocatedPct) > 0.05 && Math.round(unallocatedHrs * 60) > 0;
            const taskTitle = t.title || t.note || '-';
            const taskDesc = (t.title && t.note) ? t.note : '';
            const isActionTaskLog = Boolean(t.sourceTaskId) || taskTitle.startsWith('[Completed Task] ');
            const dateKey = !isNaN(f) ? getLocalDateKey(f) : '';
            return {
                t, activeSplits, primaryCatId, cat, f, to,
                isPointInTime, totalHrs, allocatedPct, allocatedHrs, unallocatedHrs,
                hasUnallocated, taskTitle, taskDesc, isActionTaskLog, dateKey
            };
        });

        const filtered = enriched
            .filter(item => {
                if (historyFilterType === 'partial' && !item.hasUnallocated) return false;
                if (historyFilterType === 'tasks' && !item.isActionTaskLog) return false;

                if (catFilter !== 'all') {
                    const matchesSplit = item.activeSplits.length > 0
                        ? item.activeSplits.some(s => s.categoryId === catFilter)
                        : item.t.categoryId === catFilter;
                    if (!matchesSplit) return false;
                }

                if (searchQ) {
                    const splitCatNames = item.activeSplits
                        .map(s => (appData.categories.find(c => c.id === s.categoryId)?.name || '').toLowerCase())
                        .join(' ');
                    const hay = `${item.taskTitle} ${item.taskDesc} ${item.cat.name} ${splitCatNames} ${item.dateKey}`.toLowerCase();
                    if (!hay.includes(searchQ)) return false;
                }

                return true;
            })
            .sort((a, b) => new Date(b.t.from) - new Date(a.t.from));

        if (countBadge) {
            countBadge.innerText = filtered.length === totalAll
                ? `${totalAll} Log${totalAll === 1 ? '' : 's'}`
                : `${filtered.length} / ${totalAll}`;
        }

        if (filtered.length === 0) {
            const emptyMsg = `<div class="empty-state">No logs match your filter criteria.</div>`;
            tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:1.75rem; color:var(--text-muted);">No logs match your filter criteria.</td></tr>`;
            mobileList.innerHTML = emptyMsg;
            return;
        }

        // Group filtered logs by dateKey (preserving newest-first order)
        const groups = [];
        const groupByKey = new Map();
        filtered.forEach(item => {
            const k = item.dateKey || 'other';
            if (!groupByKey.has(k)) {
                const g = { dateKey: k, items: [], totalAllocatedHrs: 0, completedTasksCount: 0 };
                groupByKey.set(k, g);
                groups.push(g);
            }
            const g = groupByKey.get(k);
            g.items.push(item);
            if (item.isPointInTime) g.completedTasksCount++;
            else g.totalAllocatedHrs += item.allocatedHrs;
        });

        groups.forEach(group => {
            const label = formatHistoryDateGroupLabel(group.dateKey);
            const summaryParts = [];
            if (group.totalAllocatedHrs > 0.001) summaryParts.push(`${formatHours(group.totalAllocatedHrs)} logged`);
            if (group.completedTasksCount > 0) summaryParts.push(`${group.completedTasksCount} task${group.completedTasksCount === 1 ? '' : 's'} done`);
            const summaryText = summaryParts.join(' • ') || `${group.items.length} entry`;

            // Desktop Date Group Header Row
            const grpTr = document.createElement('tr');
            grpTr.className = 'history-date-group-row';
            grpTr.innerHTML = `
                <td colspan="5">
                    <div class="history-date-group-inner">
                        <span>📅 ${escapeHtml(label)}${group.dateKey && label !== group.dateKey ? ` <span class="font-mono" style="opacity:0.65; font-size:0.74rem;">(${escapeHtml(group.dateKey)})</span>` : ''}</span>
                        <span class="font-mono history-date-group-total">${escapeHtml(summaryText)}</span>
                    </div>
                </td>
            `;
            tbody.appendChild(grpTr);

            // Mobile Date Group Header
            const grpDiv = document.createElement('div');
            grpDiv.className = 'mobile-history-date-header';
            grpDiv.innerHTML = `
                <span>📅 ${escapeHtml(label)}</span>
                <span class="font-mono">${escapeHtml(summaryText)}</span>
            `;
            mobileList.appendChild(grpDiv);

            group.items.forEach(item => {
                const {
                    t, activeSplits, cat, isPointInTime, totalHrs,
                    allocatedHrs, unallocatedHrs, hasUnallocated,
                    taskTitle, taskDesc, isActionTaskLog
                } = item;

                const splitBadgeText = activeSplits.length > 1
                    ? ` <span class="split-badge">Split (${activeSplits.length})</span>`
                    : '';
                const unallocatedBadgeText = hasUnallocated
                    ? ` <span class="unallocated-pill">⏳ ${formatHours(unallocatedHrs)} left</span>`
                    : '';

                let durationDisplay;
                if (isPointInTime) {
                    durationDisplay = `<span class="log-completed-label">Completed ✓</span>`;
                } else if (hasUnallocated) {
                    durationDisplay = `<span>${formatHours(allocatedHrs)} / ${formatHours(totalHrs)}</span>`;
                } else {
                    durationDisplay = formatHours(totalHrs);
                }

                const timeDisplay = `<span class="time-pill">${escapeHtml(formatLogTimestampRange(t.from, t.to))}</span>`;
                const displayTitleHtml = taskTitle.startsWith('[Completed Task] ')
                    ? `<span class="split-badge" style="margin-right:0.4rem;">Task</span>${escapeHtml(taskTitle.replace(/^\[Completed Task\]\s*/, ''))}`
                    : escapeHtml(taskTitle);

                const editOrAssignBtn = !isPointInTime
                    ? (hasUnallocated
                        ? `<button onclick="editLoggedTask('${t.id}')" class="btn btn-amber btn-sm" title="Assign remaining hours or edit">Assign</button>`
                        : `<button onclick="editLoggedTask('${t.id}')" class="btn btn-secondary btn-sm" title="Edit this time log">Edit</button>`)
                    : '';

                // Desktop Row
                const tr = document.createElement('tr');
                tr.innerHTML = `
                    <td>
                        <div class="log-cat-cell">
                            <span class="color-dot" style="background-color: ${cat.color}"></span>
                            <span>${escapeHtml(cat.name)}</span>
                            ${splitBadgeText}
                            ${unallocatedBadgeText}
                        </div>
                    </td>
                    <td class="font-mono log-duration">${durationDisplay}</td>
                    <td>${timeDisplay}</td>
                    <td>
                        <div class="log-title-text">${displayTitleHtml}</div>
                        ${taskDesc ? `<div class="desc-multiline log-desc-text">${escapeHtml(taskDesc)}</div>` : ''}
                    </td>
                    <td class="text-right">
                        <div class="btn-row" style="justify-content:flex-end; flex-wrap:nowrap;">
                            <button onclick="openLogDetailModal('${t.id}')" class="btn btn-view btn-sm" title="View full details & splits">View</button>
                            ${editOrAssignBtn}
                            ${isActionTaskLog ? `<button onclick="revertActionTaskLog('${t.id}')" class="btn btn-secondary btn-sm" title="Revert back to Action Tasks">↩ Revert</button>` : ''}
                            <button onclick="deleteTask('${t.id}')" class="btn-icon-delete" title="Delete log (with Undo)">✕</button>
                        </div>
                    </td>
                `;
                tbody.appendChild(tr);

                // Mobile Card
                const card = document.createElement('div');
                card.className = `mobile-log-card ${hasUnallocated ? 'has-unallocated' : ''}`;
                card.innerHTML = `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
                        <div class="log-cat-cell">
                            <span class="color-dot" style="background-color: ${cat.color}"></span>
                            <span>${escapeHtml(cat.name)}</span>
                            ${splitBadgeText}
                            ${unallocatedBadgeText}
                        </div>
                        <span class="font-mono log-duration">${durationDisplay}</span>
                    </div>
                    <div>${timeDisplay}</div>
                    <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.75rem; padding-top:0.55rem; border-top:1px solid var(--border-subtle); flex-wrap:wrap;">
                        <div style="min-width:0; flex:1;">
                            <div class="log-title-text">📝 ${displayTitleHtml}</div>
                            ${taskDesc ? `<div class="desc-multiline log-desc-text">${escapeHtml(taskDesc)}</div>` : ''}
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button onclick="openLogDetailModal('${t.id}')" class="btn btn-view btn-sm">View</button>
                            ${editOrAssignBtn}
                            ${isActionTaskLog ? `<button onclick="revertActionTaskLog('${t.id}')" class="btn btn-secondary btn-sm">↩ Revert</button>` : ''}
                            <button onclick="deleteTask('${t.id}')" class="btn-icon-delete">✕</button>
                        </div>
                    </div>
                `;
                mobileList.appendChild(card);
            });
        });
    });
}

function renderTemplatesList() {
    const container = document.getElementById('templateListContainer');
    container.innerHTML = '';

    const tplSelect = document.getElementById('blockTemplateSelect');
    const currentSelectedTpl = tplSelect.value;
    tplSelect.innerHTML = '';

    appData.templates.forEach(tpl => {
        const opt = document.createElement('option');
        opt.value = tpl.id;
        opt.innerText = tpl.name;
        tplSelect.appendChild(opt);
    });
    if (currentSelectedTpl && appData.templates.some(t => t.id === currentSelectedTpl)) {
        tplSelect.value = currentSelectedTpl;
    }

    const searchInput = document.getElementById('templateSearchInput');
    const searchQuery = searchInput ? searchInput.value.trim().toLowerCase() : '';

    const filteredTemplates = appData.templates.filter(tpl => {
        if (!searchQuery) return true;
        if (tpl.name.toLowerCase().includes(searchQuery)) return true;
        return (tpl.blocks || []).some(b => {
            const cat = appData.categories.find(c => c.id === b.categoryId);
            const catName = cat ? cat.name.toLowerCase() : '';
            return (b.label && b.label.toLowerCase().includes(searchQuery)) || catName.includes(searchQuery);
        });
    });

    if (filteredTemplates.length === 0) {
        container.innerHTML = `<div class="empty-state">No templates match your search.</div>`;
        return;
    }

    filteredTemplates.forEach(tpl => {
        const div = document.createElement('div');
        div.className = 'template-card sortable-item';
        div.dataset.id = tpl.id;
        div.style.setProperty('--item-accent', tpl.color);

        let blocksHtml = '';
        if (tpl.blocks && tpl.blocks.length > 0) {
            const sortedBlocks = [...tpl.blocks].sort((a, b) => a.start.localeCompare(b.start));
            blocksHtml = sortedBlocks.map(b => {
                const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Cat' };
                const subs = getCategorySubcategories(cat);
                const subObj = subs.find(s => s.id === b.subcategoryId);
                const subText = (subObj && subObj.id !== 'sub_general') ? ` ➔ ${subObj.name}` : '';

                const userSplits = Array.isArray(b.splits)
                    ? b.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
                    : [];
                const hasSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);
                const splitBadge = hasSplits
                    ? ` <span class="split-badge">⚡ Split (${userSplits.length})</span>`
                    : '';

                const chkLeafCount = countTreeLeaves(b.checklist || []);
                const chkBadge = chkLeafCount > 0
                    ? ` <span class="split-badge">📋 ${chkLeafCount}</span>`
                    : '';
                return `
                    <div class="template-block-row">
                        <span style="color:var(--text-primary);"><strong class="font-mono" style="color:#fff;">${escapeHtml(b.start)}-${escapeHtml(b.end)}${isOvernightBlock(b.start, b.end) ? ' (+1d)' : ''}</strong>: ${escapeHtml(b.label)} <span style="color:var(--text-muted);">(${escapeHtml(cat.name)}${escapeHtml(subText)})</span>${splitBadge}${chkBadge}</span>
                        <div class="btn-row">
                            <button onclick="copyBlockToForm('${tpl.id}', '${b.id}')" class="btn btn-copy btn-sm" title="Clone this block into the builder for another template">Copy</button>
                            <button onclick="editBlock('${tpl.id}', '${b.id}')" class="btn btn-secondary btn-sm">Edit</button>
                            <button onclick="deleteBlock('${tpl.id}', '${b.id}')" class="btn-icon-delete">✕</button>
                        </div>
                    </div>
                `;
            }).join('');
        } else {
            blocksHtml = `<p class="empty-state">No hourly schedule blocks added yet.</p>`;
        }

        div.innerHTML = `
            <div class="template-card-header">
                <div style="display:flex; align-items:center; gap:0.5rem;">
                    <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                    <span class="color-dot" style="background-color: ${tpl.color}"></span>
                    <span class="template-card-name">${escapeHtml(tpl.name)}</span>
                </div>
                <div class="btn-row">
                    <button onclick="openTemplateDetailModal('${tpl.id}')" class="btn btn-view btn-sm" title="Inspect timeline, splits & checklists">View</button>
                    <button onclick="duplicateTemplate('${tpl.id}')" class="btn btn-copy btn-sm">Copy</button>
                    <button onclick="editTemplate('${tpl.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button onclick="deleteTemplate('${tpl.id}')" class="btn-icon-delete">✕</button>
                </div>
            </div>
            <div class="stack-sm">
                ${blocksHtml}
            </div>
        `;
        container.appendChild(div);
    });
}

// ==========================================================================
// ACTION TASKS DRAFT SUB-CHECKLISTS & QUEUE LIST RENDERERS
// ==========================================================================

function renderTaskDraftSubItems() {
    const container = document.getElementById('taskDraftSubItemsContainer');
    const weightWrap = document.getElementById('queueTaskWeightWrap');
    const hintEl = document.getElementById('queueTaskSubScoreHint');
    if (!container) return;

    const items = (typeof currentTaskDraftSubItems !== 'undefined' && Array.isArray(currentTaskDraftSubItems))
        ? currentTaskDraftSubItems
        : [];

    const hasDraftSubs = items.length > 0;
    if (weightWrap) weightWrap.style.opacity = '1';
    if (hintEl) hintEl.classList.toggle('hidden', !hasDraftSubs);

    if (!hasDraftSubs) {
        container.innerHTML = `<div class="empty-state" style="padding:0.7rem; font-size:0.8rem;">Optional — click <strong>+ Add Sub-Item</strong> to break this task into nested sub-checklists.</div>`;
        return;
    }

    container.innerHTML = renderDraftChecklistTreeHtml(items, {
        onAddSub: 'openTaskSubItemEntryBoxForParent',
        onToggleDisc: 'toggleDraftTaskSubItemDiscipline',
        onMuteSubs: 'toggleDraftTaskSubItemsMute',
        onEdit: 'openTaskSubItemEntryBox',
        onDelete: 'deleteDraftTaskSubItem',
        showSchedule: false,
        scopeKey: 'draft:task',
        draftLayer: 'draft:task'
    }, 0);
}

function searchMatchesSubItems(items, query) {
    if (!Array.isArray(items) || !query) return false;
    return items.some(it =>
        (it.title || '').toLowerCase().includes(query)
        || (it.description || '').toLowerCase().includes(query)
        || searchMatchesSubItems(it.subItems, query)
    );
}

function renderTaskQueueList() {
    return preserveScrollPosition(() => {
    const container = document.getElementById('taskQueueList');
    const catSelect = document.getElementById('queueTaskCategory');
    const subSelect = document.getElementById('queueTaskSubcategory');
    const filterCatSelect = document.getElementById('taskFilterCategory');
    const filterSubSelect = document.getElementById('taskFilterSubcategory');
    const searchInput = document.getElementById('taskSearchInput');
    const timelineSelect = document.getElementById('taskFilterTimeline');

    if (!container || !catSelect) return;

    const currentCatSelection = catSelect.value;
    const currentSubSelection = subSelect ? subSelect.value : 'sub_general';
    const currentFilterCat = filterCatSelect ? filterCatSelect.value : 'all';
    const currentFilterSub = filterSubSelect ? filterSubSelect.value : 'all';

    catSelect.innerHTML = '';
    filterCatSelect.innerHTML = '<option value="all">📂 All Categories</option>';

    appData.categories.forEach(cat => {
        const opt1 = document.createElement('option');
        opt1.value = cat.id;
        opt1.innerText = cat.name;
        catSelect.appendChild(opt1);

        const opt2 = document.createElement('option');
        opt2.value = cat.id;
        opt2.innerText = cat.name;
        filterCatSelect.appendChild(opt2);
    });

    if (currentCatSelection && appData.categories.some(c => c.id === currentCatSelection)) {
        catSelect.value = currentCatSelection;
    }
    if (subSelect) {
        populateSubcategorySelect(subSelect, catSelect.value, currentSubSelection);
    }

    if (currentFilterCat && (currentFilterCat === 'all' || appData.categories.some(c => c.id === currentFilterCat))) {
        filterCatSelect.value = currentFilterCat;
    }

    const selectedCatFilter = filterCatSelect ? filterCatSelect.value : 'all';

    if (filterSubSelect) {
        filterSubSelect.innerHTML = '<option value="all">🗂️ All Subcategories</option>';
        if (selectedCatFilter !== 'all') {
            const targetCat = appData.categories.find(c => c.id === selectedCatFilter);
            const subs = getCategorySubcategories(targetCat);
            subs.forEach(sub => {
                const opt = document.createElement('option');
                opt.value = sub.id;
                opt.innerText = sub.name;
                filterSubSelect.appendChild(opt);
            });
        } else {
            const genOpt = document.createElement('option');
            genOpt.value = 'sub_general';
            genOpt.innerText = 'General (All Categories)';
            filterSubSelect.appendChild(genOpt);

            appData.categories.forEach(cat => {
                const subs = getCategorySubcategories(cat);
                subs.forEach(sub => {
                    if (sub.id === 'sub_general') return;
                    const opt = document.createElement('option');
                    opt.value = sub.id;
                    opt.innerText = `${sub.name} (${cat.name})`;
                    filterSubSelect.appendChild(opt);
                });
            });
        }

        const hasSubOpt = Array.from(filterSubSelect.options).some(o => o.value === currentFilterSub);
        filterSubSelect.value = hasSubOpt ? currentFilterSub : 'all';
    }

    const selectedSubFilter = filterSubSelect ? filterSubSelect.value : 'all';

    container.innerHTML = '';
    if (!appData.tasksQueue) appData.tasksQueue = [];

    const searchText = searchInput ? searchInput.value.toLowerCase() : '';
    const selectedTimelineFilter = timelineSelect ? timelineSelect.value : 'all';

    const isCompletedMode = (typeof actionTasksViewMode !== 'undefined' && actionTasksViewMode === 'completed');
    const totalPending = appData.tasksQueue.filter(t => !t.completed).length;
    const totalCompleted = appData.tasksQueue.filter(t => t.completed).length;

    const pendingTabBtn = document.getElementById('taskViewPendingBtn');
    const completedTabBtn = document.getElementById('taskViewCompletedBtn');
    const clearCompBtn = document.getElementById('clearCompletedTasksBtn');
    if (pendingTabBtn) {
        pendingTabBtn.innerText = `📌 Pending (${totalPending})`;
        pendingTabBtn.classList.toggle('active', !isCompletedMode);
    }
    if (completedTabBtn) {
        completedTabBtn.innerText = `✅ Completed (${totalCompleted})`;
        completedTabBtn.classList.toggle('active', isCompletedMode);
    }
    if (clearCompBtn) {
        clearCompBtn.classList.toggle('hidden', !isCompletedMode || totalCompleted === 0);
    }

    const activeTasks = appData.tasksQueue.filter(t => {
        if (isCompletedMode ? !t.completed : t.completed) return false;
        const tTitle = (t.title || t.text || '').toLowerCase();
        const tDesc = (t.description || '').toLowerCase();
        if (searchText && !tTitle.includes(searchText) && !tDesc.includes(searchText) && !searchMatchesSubItems(t.subItems, searchText)) {
            return false;
        }
        if (selectedCatFilter !== 'all' && t.categoryId !== selectedCatFilter) return false;

        const taskSubId = t.subcategoryId || 'sub_general';
        if (selectedSubFilter !== 'all' && taskSubId !== selectedSubFilter) return false;

        if (!isCompletedMode) {
            const effectiveHorizon = getEffectiveHorizon(t.deadline);
            if (selectedTimelineFilter !== 'all' && effectiveHorizon !== selectedTimelineFilter) return false;
        }

        return true;
    });

    document.getElementById('pendingTaskQueueCount').innerText = isCompletedMode
        ? `${totalCompleted} Completed`
        : `${totalPending} Pending`;

    if (activeTasks.length === 0) {
        container.innerHTML = `<div class="empty-state">${isCompletedMode ? 'No completed action tasks in your archive yet.' : 'No pending tasks match your filter criteria.'}</div>`;
        return;
    }

    if (isCompletedMode) {
        const sortedCompleted = [...activeTasks].sort((a, b) => new Date(b.completedAt || b.deadline || 0) - new Date(a.completedAt || a.deadline || 0));
        sortedCompleted.forEach(task => {
            const cat = appData.categories.find(c => c.id === task.categoryId) || { name: 'General', color: '#71717a' };
            const subs = getCategorySubcategories(cat);
            const subObj = subs.find(s => s.id === (task.subcategoryId || 'sub_general')) || { id: 'sub_general', name: 'General' };
            const completedWhen = task.completedAt
                ? formatLogTimestampRange(task.completedAt, task.completedAt)
                : 'Completed';
            const displayTitle = task.title || task.text;
            const displayDesc = task.description || '';
            const subLeafCount = hasSubItems(task) ? countTreeLeaves(task.subItems) : 0;

            const div = document.createElement('div');
            div.className = 'task-queue-card is-archived-task';
            div.innerHTML = `
                <div class="task-queue-card-top">
                    <div style="display:flex; align-items:flex-start; gap:0.65rem; min-width:0; flex:1;">
                        <span class="color-dot" style="background-color: ${cat.color}; margin-top:0.35rem;"></span>
                        <div style="min-width:0;">
                            <div class="task-queue-title">
                                <span style="text-decoration:line-through; color:var(--text-secondary);">${escapeHtml(displayTitle)}</span>
                                <span class="avoid-badge">✓ Done</span>
                                ${subLeafCount > 0 ? `<span class="tree-rollup-pill is-done">${subLeafCount}/${subLeafCount} sub</span>` : ''}
                            </div>
                            ${displayDesc ? `<p class="desc-multiline task-queue-desc">${escapeHtml(displayDesc)}</p>` : ''}
                            <div class="task-queue-meta">
                                Completed: <strong class="font-mono" style="color:#a7f3d0;">${escapeHtml(completedWhen)}</strong> • <span>${escapeHtml(cat.name)} ➔ ${escapeHtml(subObj.name)}</span>
                            </div>
                        </div>
                    </div>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="restoreCompletedQueueTask('${task.id}')" class="btn btn-secondary btn-sm">↩ Restore</button>
                        <button type="button" onclick="deleteQueueTask('${task.id}')" class="btn-icon-delete" title="Delete archived task">✕</button>
                    </div>
                </div>
            `;
            container.appendChild(div);
        });
        return;
    }

    const sortedTasks = [...activeTasks].sort((a, b) => new Date(a.deadline) - new Date(b.deadline));
    const todayKey = getLocalDateKey();

    sortedTasks.forEach(task => {
        const cat = appData.categories.find(c => c.id === task.categoryId) || { name: 'General', color: '#71717a' };
        const subs = getCategorySubcategories(cat);
        const subObj = subs.find(s => s.id === (task.subcategoryId || 'sub_general')) || { id: 'sub_general', name: 'General' };

        const deadlineDate = new Date(task.deadline);
        const deadlineKey = getLocalDateKey(deadlineDate);
        const isAutoInToday = Boolean(deadlineKey && deadlineKey <= todayKey);
        const formattedDeadline = deadlineDate.toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

        const effectiveHorizon = getEffectiveHorizon(task.deadline);
        let badgeHtml = '';
        let urgencyClass = '';

        if (deadlineKey && deadlineKey < todayKey) {
            badgeHtml = `<span class="urgency-pill day">🔥 Overdue</span>`;
            urgencyClass = 'urgency-day';
        } else if (deadlineKey === todayKey) {
            badgeHtml = `<span class="urgency-pill day">🔥 Due Today</span>`;
            urgencyClass = 'urgency-day';
        } else if (effectiveHorizon === 'day') {
            badgeHtml = `<span class="urgency-pill day">🔥 Within a Day</span>`;
            urgencyClass = 'urgency-day';
        } else if (effectiveHorizon === 'week') {
            badgeHtml = `<span class="urgency-pill week">📌 Within a Week</span>`;
            urgencyClass = 'urgency-week';
        } else if (effectiveHorizon === 'month') {
            badgeHtml = `<span class="urgency-pill month">⏳ Within a Month</span>`;
        } else {
            badgeHtml = `<span class="urgency-pill year">📅 Within a Year</span>`;
        }

        const displayTitle = task.title || task.text;
        const displayDesc = task.description || '';
        const taskHasSubs = hasSubItems(task);
        const taskEval = taskHasSubs
            ? evaluateChecklistTreeNode(task, { mode: 'boolean', dateStr: todayKey, parentCounted: task.countInDiscipline !== false })
            : null;
            const parentBonusHtml = (taskHasSubs && taskEval && taskEval.parentSelfCounted)
            ? `<span class="parent-bonus-pill" title="Parent task itself adds ${formatWeightBadge(taskEval.parentSelfWeight)} when completed">+${formatWeightBadge(taskEval.parentSelfWeight)}</span>`
            : '';
        const weightOrRollupHtml = taskHasSubs
            ? `${renderTreeRollupPillHtml(taskEval)}${parentBonusHtml}`
            : renderWeightPillHtml(getItemWeight(task));

        const scopeKey = `queue:task:${task.id}`;
        const isTaskExpanded = taskHasSubs ? isTreeNodeExpanded(scopeKey, task.id, taskEval) : false;

        let subTreeHtml = '';
        if (taskHasSubs && isTaskExpanded) {
            subTreeHtml = `
                <div class="task-sublist-wrap" data-sub-layer="action_task" data-ref-a="${task.id}" data-ref-b="" data-parent-id="">
                    ${renderLiveChecklistTreeHtml(taskEval.children, {
                        layer: 'action_task',
                        refA: task.id,
                        refB: '',
                        dateStr: todayKey,
                        scopeKey,
                        showAddSub: true,
                        showEdit: false,
                        showDelete: true,
                        sortableChildren: true
                    }, 1)}
                </div>
            `;
        }

        const div = document.createElement('div');
        div.className = `task-queue-card ${urgencyClass} ${taskHasSubs ? 'has-subitems' : ''}`;
        div.innerHTML = `
            <div class="task-queue-card-top">
                <div style="display:flex; align-items:flex-start; gap:0.65rem; min-width:0; flex:1;">
                    ${taskHasSubs ? `<button type="button" class="tree-chevron-btn" onclick="toggleChecklistTreeExpand('${scopeKey}', '${task.id}', ${taskEval.isDone && !taskEval.isSlipped ? 'true' : 'false'})" title="${isTaskExpanded ? 'Collapse' : 'Expand'}">${isTaskExpanded ? '▾' : '▸'}</button>` : ''}
                    <span class="color-dot" style="background-color: ${cat.color}; margin-top:0.35rem;"></span>
                    <div style="min-width:0;">
                        <div class="task-queue-title">
                            <span>${escapeHtml(displayTitle)}</span>
                            ${badgeHtml}
                            ${weightOrRollupHtml}
                            ${isAutoInToday ? '<span class="pack-rule-badge">✓ In Today\'s Checklist</span>' : ''}
                        </div>
                        ${displayDesc ? `<p class="desc-multiline task-queue-desc">${escapeHtml(displayDesc)}</p>` : ''}
                        <div class="task-queue-meta">
                            Due: <strong class="font-mono" style="color:#fff;">${escapeHtml(formattedDeadline)}</strong> • <span>${escapeHtml(cat.name)} ➔ ${escapeHtml(subObj.name)}</span>
                        </div>
                    </div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="openQuickSubItemModal('action_task', '${task.id}', '', '', '${todayKey}')" class="btn-sub-add" title="Add sub-checklist to this task">+ Sub</button>
                    ${!isAutoInToday ? `<button onclick="sendQueueTaskToTodayCheck('${task.id}')" class="btn btn-view btn-sm" title="Pull early into Today's Quick Checks">→ Today's Check</button>` : ''}
                    <button onclick="editQueueTask('${task.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button onclick="completeQueueTaskDirectly('${task.id}')" class="btn btn-success btn-sm">Done ✓</button>
                    <button onclick="deleteQueueTask('${task.id}')" class="btn-icon-delete">✕</button>
                </div>
            </div>
            ${subTreeHtml}
        `;
        container.appendChild(div);
    });
    syncIndeterminateCheckboxes(container);
    });
}

// ==========================================================================
// CHECKLIST PACKS BUILDER & LIST RENDERERS (WITH NESTED SUB-CHECKLISTS)
// ==========================================================================

function renderPackDraftItems() {
    const container = document.getElementById('packDraftItemsContainer');
    if (!container) return;
    container.innerHTML = '';

    const items = (typeof currentPackDraftItems !== 'undefined' && Array.isArray(currentPackDraftItems))
        ? currentPackDraftItems
        : [];

    if (items.length === 0) {
        container.innerHTML = `<div class="empty-state" style="padding:0.85rem; font-size:0.82rem;">No checklist items added to this pack yet. Click <strong>+ Add Item</strong> above.</div>`;
        return;
    }

    container.innerHTML = renderDraftChecklistTreeHtml(items, {
        onAddSub: 'openPackItemEntryBoxForParent',
        onToggleDisc: 'toggleDraftPackItemDiscipline',
        onMuteSubs: 'toggleDraftPackSubItemsMute',
        onEdit: 'openPackItemEntryBox',
        onDelete: 'deleteDraftPackItem',
        showSchedule: true,
        scopeKey: 'draft:pack',
        draftLayer: 'draft:pack'
    }, 0);
}

function renderChecklistPacksList() {
    const container = document.getElementById('checklistPacksListContainer');
    const countEl = document.getElementById('savedPacksCount');
    if (!container) return;

    ensureChecklistCollections(appData);
    const allPacks = appData.checklistPacks;
    if (countEl) countEl.innerText = `${allPacks.length} Pack${allPacks.length === 1 ? '' : 's'}`;

    const searchInput = document.getElementById('packSearchInput');
    const q = searchInput ? searchInput.value.trim().toLowerCase() : '';

    const filtered = allPacks.filter(pack => {
        if (!q) return true;
        if ((pack.name || '').toLowerCase().includes(q)) return true;
        if (formatPackScheduleSummary(pack).toLowerCase().includes(q)) return true;
        return searchMatchesSubItems(pack.items || [], q);
    });

    container.innerHTML = '';

    if (allPacks.length === 0) {
        container.innerHTML = `<div class="empty-state">No checklist packs yet. Create one above (e.g. <strong>Every Wednesday</strong>, <strong>Daily Guardrails</strong>, or <strong>Calendar-Mapped</strong>).</div>`;
        return;
    }

    if (filtered.length === 0) {
        container.innerHTML = `<div class="empty-state">No checklist packs match your search.</div>`;
        return;
    }

    const tenureEndKey = getTenureEndDateKey();

    filtered.forEach(pack => {
        const cat = pack.categoryId ? appData.categories.find(c => c.id === pack.categoryId) : null;
        const ruleSummary = formatPackScheduleSummary(pack);
        const items = pack.items || [];
        const sch = pack.schedule || {};
        const boundNote = sch.type !== 'manual' && sch.startDate
            ? `Active ${sch.startDate} ➔ ${tenureEndKey || 'Tenure End'}`
            : 'Pin dates in Calendar ➔ ✅ Checklists';

        const itemsPreviewHtml = items.length > 0
            ? renderReadonlyChecklistTreeHtml(items, {
                pack,
                showSchedule: true,
                showStreaks: true,
                inheritedSchedule: pack.schedule
            }, 0)
            : `<div class="empty-state" style="padding:0.65rem; font-size:0.8rem;">No items in this pack yet.</div>`;

        const card = document.createElement('div');
        card.className = 'pack-card sortable-item';
        card.dataset.id = pack.id;
        card.style.setProperty('--pack-accent', pack.color || '#10b981');
        card.innerHTML = `
            <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:0.65rem; flex-wrap:wrap;">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                        <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                        <span class="color-dot" style="background-color:${pack.color || '#10b981'};"></span>
                        <span class="template-card-name">${escapeHtml(pack.name)}</span>
                        <span class="pack-rule-badge">${escapeHtml(ruleSummary)}</span>
                        ${cat ? `<span class="split-badge">${escapeHtml(cat.name)}</span>` : ''}
                    </div>
                    <div class="font-mono" style="font-size:0.72rem; color:var(--text-muted); margin-top:0.25rem; margin-left:1.8rem;">${escapeHtml(boundNote)}</div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="duplicateChecklistPack('${pack.id}')" class="btn btn-copy btn-sm">Copy</button>
                    <button type="button" onclick="editChecklistPack('${pack.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button type="button" onclick="deleteChecklistPack('${pack.id}')" class="btn-icon-delete">✕</button>
                </div>
            </div>
            <div class="stack-sm">
                ${itemsPreviewHtml}
            </div>
        `;
        container.appendChild(card);
    });
}

// ==========================================================================
// 3-MODE DISCIPLINE CALENDAR & MAPPER (OVERVIEW | TEMPLATES | CHECKLISTS)
// ==========================================================================

function renderCalendarMatrix() {
    return preserveScrollPosition(() => {
    const container = document.getElementById('calendarGridView');
    const modeDiscBtn = document.getElementById('calModeDisciplineBtn');
    const modeMapBtn = document.getElementById('calModeMapBtn');
    const modeChkBtn = document.getElementById('calModeChecklistsBtn');
    const mapControls = document.getElementById('calendarMapControls');
    const chkControls = document.getElementById('calendarChecklistControls');
    const dirPanel = document.getElementById('calendarChecklistDirectory');
    const spotlightBanner = document.getElementById('calSpotlightBanner');
    const panelTitle = document.getElementById('calendarPanelTitle');
    const panelSub = document.getElementById('calendarPanelSub');

    const mode = (calendarViewMode === 'map' || calendarViewMode === 'checklists')
        ? calendarViewMode
        : 'discipline';

    if (modeDiscBtn) modeDiscBtn.classList.toggle('active', mode === 'discipline');
    if (modeMapBtn) modeMapBtn.classList.toggle('active', mode === 'map');
    if (modeChkBtn) modeChkBtn.classList.toggle('active', mode === 'checklists');
    if (mapControls) mapControls.classList.toggle('hidden', mode !== 'map');
    if (chkControls) chkControls.classList.toggle('hidden', mode !== 'checklists');
    if (dirPanel) dirPanel.classList.toggle('hidden', mode !== 'checklists');

    if (panelTitle) {
        if (mode === 'discipline') panelTitle.innerText = '🗓️ Discipline Calendar & History';
        else if (mode === 'map') panelTitle.innerText = '🗓️ Map Schedule Templates';
        else panelTitle.innerText = '✅ Map Checklists to Specific Dates';
    }
    if (panelSub) {
        if (mode === 'discipline') {
            panelSub.innerText = 'Liquid fill swings from Red (0%) to Green (100%). Click any date to inspect score, tick checklists, log guardrail slips, or edit logs.';
        } else if (mode === 'map') {
            panelSub.innerText = 'Click dates to select, then assign a schedule template below.';
        } else {
            panelSub.innerText = 'Select dates to inspect, pin/detach packs, or add individual checks. Use the Directory below to search or spotlight dates.';
        }
    }

    const spotlightInfo = (mode === 'checklists') ? resolveActiveSpotlightInfo() : null;

    const startStr = appData.tenure.start;
    const endStr = appData.tenure.end;

    if (!startStr || !endStr) {
        container.innerHTML = `<p class="empty-state" style="grid-column: 1 / -1;">Please define your Tenure Start and End dates above first.</p>`;
        if (spotlightBanner) spotlightBanner.classList.add('hidden');
        if (mode === 'checklists') {
            renderCalendarSelectedChecklistStrip();
            renderCalendarChecklistDirectory();
        }
        return;
    }

    const startDate = new Date(startStr);
    const endDate = new Date(endStr);

    if (endDate <= startDate) {
        container.innerHTML = `<p class="empty-state" style="grid-column: 1 / -1;">Invalid tenure range.</p>`;
        return;
    }

    let monthsMap = {};
    let curr = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());
    const endDateObj = new Date(endStr);

    while (curr < endDateObj) {
        const yearMonthKey = `${curr.getFullYear()}-${String(curr.getMonth() + 1).padStart(2, '0')}`;
        if (!monthsMap[yearMonthKey]) monthsMap[yearMonthKey] = [];
        monthsMap[yearMonthKey].push(new Date(curr));
        curr.setDate(curr.getDate() + 1);
    }

    container.innerHTML = '';
    const todayKey = getLocalDateKey();
    let spotlightPinnedCount = 0;
    let spotlightRecurringCount = 0;

    for (let ym in monthsMap) {
        const [y, m] = ym.split('-');
        const yearNum = Number(y);
        const monthIdx = Number(m) - 1;
        const monthName = new Date(yearNum, monthIdx, 1).toLocaleString('default', { month: 'long', year: 'numeric' });
        const monthStats = calculateMonthDiscipline(yearNum, monthIdx);

        const monthDiv = document.createElement('div');
        monthDiv.className = 'calendar-month-card';

        let monthBadgeHtml = `<span class="month-score-pill">No scored days</span>`;
        let monthChipsHtml = '';

        if (monthStats.hasData) {
            const mCol = getDisciplineColor(monthStats.avgScore);
            monthBadgeHtml = `
                <span class="month-score-pill" style="color:${mCol.text}; border-color:${mCol.border}; background:${mCol.badgeBg}; box-shadow:0 0 12px ${mCol.glow};">
                    🎯 ${monthStats.avgScore}%${monthStats.usingLiveTodayOnly ? ' Live' : ''}
                </span>
            `;

            const chips = [];
            if (monthStats.avgPlanPct !== null) {
                chips.push(`<span class="month-stat-chip">Plan: ${monthStats.avgPlanPct}%</span>`);
            }
            if (monthStats.avgChecklistPct !== null) {
                chips.push(`<span class="month-stat-chip">Checks: ${monthStats.avgChecklistPct}%</span>`);
            }
            chips.push(`<span class="month-stat-chip">≥70%: ${monthStats.consistentDays}/${monthStats.evaluatedDaysCount}d</span>`);
            if (monthStats.totalSlips > 0) {
                chips.push(`<span class="month-stat-chip" style="color:#fecdd3; border-color:rgba(244,63,94,0.45);">⚠️ ${monthStats.totalSlips} slip${monthStats.totalSlips === 1 ? '' : 's'}</span>`);
            }
            monthChipsHtml = `<div class="month-stat-chips">${chips.join('')}</div>`;
        }

        monthDiv.innerHTML = `
            <div class="month-discipline-head">
                <h4 class="calendar-month-title" style="margin:0;">${escapeHtml(monthName)}</h4>
                ${monthBadgeHtml}
            </div>
            ${monthChipsHtml}
        `;

        const grid = document.createElement('div');
        grid.className = 'calendar-grid';

        ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach(d => {
            const dh = document.createElement('div');
            dh.className = 'calendar-dow';
            dh.innerText = d;
            grid.appendChild(dh);
        });

        const firstDayIndex = monthsMap[ym][0].getDay();
        for (let i = 0; i < firstDayIndex; i++) {
            grid.appendChild(document.createElement('div'));
        }

        monthsMap[ym].forEach(dateObj => {
            const year = dateObj.getFullYear();
            const month = String(dateObj.getMonth() + 1).padStart(2, '0');
            const day = String(dateObj.getDate()).padStart(2, '0');
            const dateKey = `${year}-${month}-${day}`;

            const isToday = (dateKey === todayKey);
            const isPast = (dateKey < todayKey);
            const dayNum = dateObj.getDate();

            const assignedTplId = appData.dayMappings[dateKey];
            let tplColor = '#334155';
            let tplName = '';

            if (assignedTplId) {
                const tpl = appData.templates.find(t => t.id === assignedTplId);
                if (tpl) {
                    tplColor = tpl.color;
                    tplName = tpl.name;
                }
            }

            const dotColors = getDayChecklistDotColors(dateKey);
            const dotsHtml = dotColors.length > 0
                ? `<div class="day-pack-dots">${dotColors.map(c => `<span class="day-pack-dot" style="background-color:${c}; color:${c};"></span>`).join('')}</div>`
                : '';

            const dayBox = document.createElement('div');

            if (mode === 'discipline') {
                const disc = calculateDayDiscipline(dateKey);
                dayBox.className = `calendar-day-tile is-discipline-tile ${isToday ? 'is-today' : ''}`;

                if (disc.hasScore && !disc.isFuture) {
                    const col = getDisciplineColor(disc.score);
                    dayBox.style.backgroundColor = 'var(--bg-input)';
                    dayBox.style.borderColor = isToday ? '#fbbf24' : col.border;
                    if (!isToday && disc.score >= 85) {
                        dayBox.style.boxShadow = `0 0 12px ${col.glow}`;
                    }

                    const fillBorderTop = disc.score > 0 ? `border-top: 2px solid ${col.waterline};` : '';
                    dayBox.innerHTML = `
                        <div class="day-liquid-fill" style="height:${disc.score}%; background: linear-gradient(to top, ${col.fillBottom}, ${col.fillTop}); ${fillBorderTop}"></div>
                        <div class="day-tile-content">
                            <div class="day-tile-top-row">
                                <span class="day-num">${dayNum}</span>
                                ${isToday ? '<span class="day-live-dot" title="Today (Live Score)"></span>' : ''}
                            </div>
                            <span class="day-score-pct" style="color:${col.text};">${disc.score}%</span>
                            ${dotsHtml || `<span class="tpl-indicator-bar" style="background-color: ${tplColor}; opacity:0.85;"></span>`}
                        </div>
                    `;

                    const tooltipParts = [`${formatDateKeyReadable(dateKey)} • ${disc.score}% Discipline`];
                    if (disc.planPct !== null) tooltipParts.push(`Plan ${disc.planPct}%`);
                    if (disc.checklistPct !== null) tooltipParts.push(`Checks ${disc.checklistPct}%`);
                    if (disc.avoidSlippedCount > 0) tooltipParts.push(`${disc.avoidSlippedCount} slip(s)`);
                    dayBox.title = `${tooltipParts.join(' • ')} (Click to inspect & edit)`;
                } else {
                    dayBox.style.backgroundColor = assignedTplId ? `${tplColor}1f` : 'var(--bg-input)';
                    const hasScheduledChecks = dotColors.length > 0;
                    const subMarker = disc.isFuture
                        ? (assignedTplId ? 'Plan' : (hasScheduledChecks ? 'Chk' : '—'))
                        : '—';
                    dayBox.innerHTML = `
                        <div class="day-tile-content">
                            <div class="day-tile-top-row">
                                <span class="day-num" style="color:${disc.isFuture ? 'var(--text-secondary)' : 'var(--text-muted)'};">${dayNum}</span>
                                ${isToday ? '<span class="day-live-dot" title="Today"></span>' : ''}
                            </div>
                            <span class="day-score-neutral">${subMarker}</span>
                            ${dotsHtml || `<span class="tpl-indicator-bar" style="background-color: ${tplColor};"></span>`}
                        </div>
                    `;
                    dayBox.title = `${formatDateKeyReadable(dateKey)}${tplName ? ` • ${tplName}` : ' • No template'} (Click to inspect & edit)`;
                }

                dayBox.onclick = () => openDayInspectorModal(dateKey);
            } else if (mode === 'map') {
                const isSelected = selectedDatesSet.has(dateKey);
                dayBox.className = `calendar-day-tile ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''} ${(isPast && !isSelected && !isToday) ? 'is-past' : ''}`;
                dayBox.style.backgroundColor = assignedTplId ? `${tplColor}26` : 'var(--bg-input)';

                dayBox.innerHTML = `
                    <span class="day-num">${dayNum}</span>
                    <span class="tpl-indicator-bar" style="background-color: ${tplColor}"></span>
                `;

                dayBox.onclick = () => {
                    if (selectedDatesSet.has(dateKey)) {
                        selectedDatesSet.delete(dateKey);
                    } else {
                        selectedDatesSet.add(dateKey);
                    }
                    renderCalendarMatrix();
                    updateAssignmentBar();
                };
            } else {
                const isSelected = selectedDatesSet.has(dateKey);
                const activePacks = getActivePacksForDate(dateKey);
                const adHocList = getAdHocChecklistsForDate(dateKey);
                const totalBadgeCount = activePacks.length + (adHocList.length > 0 ? 1 : 0);

                let spotlightClass = '';
                if (spotlightInfo) {
                    const match = getSpotlightMatchForDate(dateKey, spotlightInfo);
                    if (match === 'pinned') {
                        spotlightClass = 'is-spotlight-pinned';
                        spotlightPinnedCount++;
                    } else if (match === 'recurring') {
                        spotlightClass = 'is-spotlight-recurring';
                        spotlightRecurringCount++;
                    } else {
                        spotlightClass = 'is-spotlight-dimmed';
                    }
                }

                dayBox.className = `calendar-day-tile ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''} ${spotlightClass}`;
                if (spotlightInfo && (spotlightClass === 'is-spotlight-pinned' || spotlightClass === 'is-spotlight-recurring')) {
                    dayBox.style.setProperty('--spotlight-color', spotlightInfo.color);
                    dayBox.style.backgroundColor = `${spotlightInfo.color}33`;
                } else {
                    dayBox.style.backgroundColor = totalBadgeCount > 0 ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-input)';
                }

                const summaryParts = [];
                if (activePacks.length > 0) summaryParts.push(`Packs: ${activePacks.map(p => p.name).join(', ')}`);
                if (adHocList.length > 0) summaryParts.push(`Checks: ${adHocList.map(i => i.title).join(', ')}`);
                dayBox.title = summaryParts.length > 0
                    ? `${formatDateKeyReadable(dateKey)} • ${summaryParts.join(' | ')}`
                    : `${formatDateKeyReadable(dateKey)} • Click to select`;

                dayBox.innerHTML = `
                    <span class="day-num">${dayNum}</span>
                    ${dotsHtml || `<span style="font-size:0.62rem; color:var(--text-muted); opacity:0.5;">—</span>`}
                `;

                dayBox.onclick = () => {
                    if (selectedDatesSet.has(dateKey)) {
                        selectedDatesSet.delete(dateKey);
                    } else {
                        selectedDatesSet.add(dateKey);
                    }
                    renderCalendarMatrix();
                    updateAssignmentBar();
                };
            }

            grid.appendChild(dayBox);
        });

        monthDiv.appendChild(grid);
        container.appendChild(monthDiv);
    }

    // Update Spotlight Banner readout
    if (spotlightBanner) {
        if (spotlightInfo) {
            const totalMatched = spotlightPinnedCount + spotlightRecurringCount;
            const detailParts = [];
            if (spotlightPinnedCount > 0) detailParts.push(`${spotlightPinnedCount} pinned (solid)`);
            if (spotlightRecurringCount > 0) detailParts.push(`${spotlightRecurringCount} recurring (dashed)`);
            const detailText = detailParts.length > 0 ? detailParts.join(' • ') : '0 dates in current tenure';

            spotlightBanner.classList.remove('hidden');
            spotlightBanner.innerHTML = `
                <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                    <span class="color-dot" style="background-color:${spotlightInfo.color};"></span>
                    <span>👁️ Spotlighting <strong>${escapeHtml(spotlightInfo.label)}</strong> — ${escapeHtml(detailText)}</span>
                </div>
                <div class="btn-row">
                    ${totalMatched > 0 ? `<button type="button" onclick="selectSpotlightedDates()" class="btn btn-view btn-sm">Select ${totalMatched} Date${totalMatched === 1 ? '' : 's'}</button>` : ''}
                    <button type="button" onclick="clearCalendarSpotlight()" class="btn btn-secondary btn-sm">Clear ✕</button>
                </div>
            `;
        } else {
            spotlightBanner.classList.add('hidden');
            spotlightBanner.innerHTML = '';
        }
    }

    updateAssignmentBar();
    renderAssignButtons();
    renderChecklistAssignButtons();
    if (mode === 'checklists') {
        renderCalendarSelectedChecklistStrip();
        renderCalendarChecklistDirectory();
    }
    });
}

function updateAssignmentBar() {
    const label = `${selectedDatesSet.size} day${selectedDatesSet.size === 1 ? '' : 's'} selected`;
    const el = document.getElementById('selectedCountText');
    if (el) el.innerText = label;
    const chkEl = document.getElementById('selectedChecklistCountText');
    if (chkEl) chkEl.innerText = label;
}

function renderAssignButtons() {
    const container = document.getElementById('assignButtonsContainer');
    if (!container) return;
    container.innerHTML = '';

    if (appData.templates.length === 0) {
        container.innerHTML = `<span style="font-size:0.86rem; color:var(--text-muted);">Create a template in Setup first</span>`;
        return;
    }

    appData.templates.forEach(tpl => {
        const btn = document.createElement('button');
        btn.className = 'btn btn-sm';
        btn.style.backgroundColor = tpl.color;
        btn.style.color = '#ffffff';
        btn.innerText = `Map to ${tpl.name}`;
        btn.onclick = () => assignSelectedDays(tpl.id);
        container.appendChild(btn);
    });

    const clearBtn = document.createElement('button');
    clearBtn.className = 'btn btn-secondary btn-sm';
    clearBtn.innerText = 'Clear Mappings';
    clearBtn.onclick = () => assignSelectedDays(null);
    container.appendChild(clearBtn);
}

function renderChecklistAssignButtons() {
    const container = document.getElementById('assignChecklistPacksContainer');
    if (!container) return;
    container.innerHTML = '';

    ensureChecklistCollections(appData);
    if (appData.checklistPacks.length === 0) {
        container.innerHTML = `<span style="font-size:0.82rem; color:var(--text-muted);">Create a Checklist Pack in <strong>Tasks ➔ 📋 Checklist Packs</strong>, or add an individual check below.</span>`;
        return;
    }

    appData.checklistPacks.forEach(pack => {
        const isSpot = Boolean(calendarSpotlight && calendarSpotlight.type === 'pack' && calendarSpotlight.id === pack.id);
        const group = document.createElement('div');
        group.className = 'cal-pack-btn-group';
        group.innerHTML = `
            <button type="button" class="btn btn-sm"
                style="background-color:${pack.color || '#10b981'}; color:#ffffff;"
                title="Pin this Checklist Pack onto all selected dates"
                onclick="pinPackToSelectedDates('${pack.id}', 'pin')">📌 Pin ${escapeHtml(pack.name)}</button>
            <button type="button" class="cal-spotlight-eye-btn ${isSpot ? 'is-active' : ''}"
                title="${isSpot ? 'Clear spotlight' : `Spotlight all dates for ${escapeHtml(pack.name)}`}"
                onclick="toggleCalendarSpotlight('pack', '${pack.id}')">👁️</button>
        `;
        container.appendChild(group);
    });

    const unpinBtn = document.createElement('button');
    unpinBtn.type = 'button';
    unpinBtn.className = 'btn btn-secondary btn-sm';
    unpinBtn.innerText = 'Clear Pinned Packs';
    unpinBtn.onclick = () => clearChecksOnSelectedDates('packs');
    container.appendChild(unpinBtn);
}
function renderCalendarSelectedChecklistStrip() {
    const box = document.getElementById('calSelectedDateSummaryBox');
    if (!box) return;

    if (calendarViewMode !== 'checklists' || selectedDatesSet.size === 0) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }

    ensureChecklistCollections(appData);
    const dates = Array.from(selectedDatesSet).sort();
    const singleDate = dates.length === 1 ? dates[0] : null;
    const headerDatesText = dates.length <= 4
        ? dates.map(formatShortDateChip).join(', ')
        : `${dates.slice(0, 3).map(formatShortDateChip).join(', ')} +${dates.length - 3} more`;

    // 1. Pinned Packs touching any selected date
    const pinnedPackEntries = [];
    const recurringPackEntries = [];
    const skippedPackEntries = [];

    appData.checklistPacks.forEach(pack => {
        const pinnedCount = dates.filter(d => isPackPinnedOnDate(pack, d)).length;
        const skippedCount = dates.filter(d => isPackSkippedOnDate(pack, d)).length;
        const recurringCount = dates.filter(d => !isPackPinnedOnDate(pack, d) && isPackActiveOnDate(pack, d)).length;

        if (pinnedCount > 0) pinnedPackEntries.push({ pack, count: pinnedCount });
        if (recurringCount > 0) recurringPackEntries.push({ pack, count: recurringCount });
        if (skippedCount > 0 && singleDate) skippedPackEntries.push({ pack });
    });

    // 2. Individual Checks on the selected date(s)
    const indEntries = [];
    dates.forEach(d => {
        getAdHocChecklistsForDate(d).forEach(item => {
            indEntries.push({ dateStr: d, item });
        });
    });

    let packsHtml = '';
    if (pinnedPackEntries.length > 0 || recurringPackEntries.length > 0 || skippedPackEntries.length > 0) {
        const chips = [];

        pinnedPackEntries.forEach(({ pack, count }) => {
            const suffix = dates.length > 1 ? ` (${count}/${dates.length}d)` : '';
            chips.push(`
                <span class="cal-date-chip-interactive" style="border-color:${pack.color || '#10b981'}; background:${pack.color || '#10b981'}26; color:#ffffff;">
                    <span class="color-dot" style="background-color:${pack.color || '#10b981'}; width:0.55rem; height:0.55rem;"></span>
                    <span class="cal-date-chip-label" onclick="toggleCalendarSpotlight('pack', '${pack.id}')" title="Spotlight this pack on calendar">📌 ${escapeHtml(pack.name)}${suffix}</span>
                    <button type="button" class="cal-date-chip-remove" onclick="unpinPackFromSelectedDates('${pack.id}')" title="Detach ${escapeHtml(pack.name)} from selected date(s)">✕</button>
                </span>
            `);
        });

        recurringPackEntries.forEach(({ pack, count }) => {
            const suffix = dates.length > 1 ? ` (${count}d)` : '';
            const skipBtn = singleDate
                ? `<button type="button" class="cal-date-chip-remove" style="color:#fde68a;" onclick="skipPackOnDate('${pack.id}', '${singleDate}')" title="Skip ${escapeHtml(pack.name)} on ${singleDate}">⊘</button>`
                : '';
            chips.push(`
                <span class="cal-date-chip-interactive" style="border-style:dashed; border-color:${pack.color || '#10b981'}; background:rgba(15,23,42,0.75); color:var(--text-secondary);">
                    <span class="color-dot" style="background-color:${pack.color || '#10b981'}; width:0.55rem; height:0.55rem;"></span>
                    <span class="cal-date-chip-label" onclick="toggleCalendarSpotlight('pack', '${pack.id}')" title="Recurring pack — tap to spotlight">🔁 ${escapeHtml(pack.name)}${suffix}</span>
                    ${skipBtn}
                </span>
            `);
        });

        skippedPackEntries.forEach(({ pack }) => {
            chips.push(`
                <span class="ignored-item-chip">
                    <span>Skipped: ${escapeHtml(pack.name)}</span>
                    <button type="button" onclick="unskipPackOnDate('${pack.id}', '${singleDate}')" title="Restore pack on ${singleDate}">↩</button>
                </span>
            `);
        });

        packsHtml = `
            <div>
                <div class="cal-selected-sublabel">Checklist Packs on Selection</div>
                <div class="date-chip-list">${chips.join('')}</div>
            </div>
        `;
    }

    let indHtml = '';
    if (indEntries.length > 0) {
        const rows = indEntries.map(({ dateStr, item }) => {
            const isParent = hasSubItems(item);
            const ev = evaluateChecklistTreeNode(item, { mode: 'boolean', dateStr });
            const kindBadge = (!isParent && getItemKind(item) === 'avoid')
                ? `<span class="avoid-badge">🛡️ Avoid</span>`
                : '';
            const wtBadge = isParent
                ? renderTreeRollupPillHtml(ev)
                : renderWeightPillHtml(getItemWeight(item));
            const datePill = dates.length > 1
                ? `<span class="pack-rule-badge">${escapeHtml(formatShortDateChip(dateStr))}</span>`
                : '';
            const offBadge = item.countInDiscipline === false
                ? `<span class="discipline-excluded-badge">○ Off</span>`
                : '';

            return `
                <div class="cal-strip-check-row">
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                            ${datePill}
                            ${kindBadge}
                            <strong style="color:#fff; font-size:0.84rem;">${escapeHtml(item.title)}</strong>
                            ${wtBadge}
                            ${offBadge}
                        </div>
                        ${item.description ? `<div class="desc-multiline" style="font-size:0.74rem; color:var(--text-secondary); margin-top:0.12rem;">${escapeHtml(item.description)}</div>` : ''}
                    </div>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="openQuickSubItemModal('adhoc', '${dateStr}', '', '${item.id}', '${dateStr}')" class="btn-sub-add" title="Add sub-checklist">+ Sub</button>
                        <button type="button" onclick="openCalEditSingleAdHoc('${dateStr}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                        <button type="button" onclick="detachAdHocCheckFromDate('${dateStr}', '${item.id}')" class="btn-icon-delete" title="Detach from ${dateStr}">✕</button>
                    </div>
                </div>
            `;
        }).join('');

        indHtml = `
            <div>
                <div class="cal-selected-sublabel">Individual Checks on Selection (${indEntries.length})</div>
                <div class="stack-sm">${rows}</div>
            </div>
        `;
    }

    const emptyHtml = (!packsHtml && !indHtml)
        ? `<div style="font-size:0.8rem; color:var(--text-muted);">No packs or individual checks attached to ${escapeHtml(headerDatesText)} yet. Pin a pack or add one above.</div>`
        : '';

    box.classList.remove('hidden');
    box.innerHTML = `
        <div class="cal-selected-strip-head">
            <span class="cal-selected-strip-title">🔍 Attached to ${escapeHtml(headerDatesText)}</span>
            <div class="btn-row">
                ${singleDate ? `<button type="button" onclick="openDayInspectorModal('${singleDate}')" class="btn btn-view btn-sm">👁️ Inspect Day</button>` : ''}
                <button type="button" onclick="clearDaySelection()" class="btn btn-secondary btn-sm">Done</button>
            </div>
        </div>
        ${packsHtml}
        ${indHtml}
        ${emptyHtml}
    `;
}

function renderCalendarChecklistDirectory() {
    const listEl = document.getElementById('calChecklistDirectoryList');
    if (!listEl) return;

    ensureChecklistCollections(appData);
    const allPacks = appData.checklistPacks || [];
    const allAdHocGroups = getGroupedAdHocChecklists();

    const allBtn = document.getElementById('calDirFilterAllBtn');
    const packsBtn = document.getElementById('calDirFilterPacksBtn');
    const indBtn = document.getElementById('calDirFilterIndBtn');

    if (allBtn) {
        allBtn.innerText = `All (${allPacks.length + allAdHocGroups.length})`;
        allBtn.classList.toggle('active', calendarDirFilter === 'all');
    }
    if (packsBtn) {
        packsBtn.innerText = `📌 Packs (${allPacks.length})`;
        packsBtn.classList.toggle('active', calendarDirFilter === 'packs');
    }
    if (indBtn) {
        indBtn.innerText = `⚡ Individual (${allAdHocGroups.length})`;
        indBtn.classList.toggle('active', calendarDirFilter === 'individual');
    }

    const q = (document.getElementById('calDirSearchInput')?.value || '').trim().toLowerCase();
    const hasSelectedDates = selectedDatesSet.size > 0;

    const matchingPacks = (calendarDirFilter === 'individual') ? [] : allPacks.filter(pack => {
        if (!q) return true;
        if ((pack.name || '').toLowerCase().includes(q)) return true;
        if (formatPackScheduleSummary(pack).toLowerCase().includes(q)) return true;
        if (searchMatchesSubItems(pack.items || [], q)) return true;
        const pinned = (pack.schedule && Array.isArray(pack.schedule.specificDates)) ? pack.schedule.specificDates : [];
        return pinned.some(d => d.toLowerCase().includes(q) || formatShortDateChip(d).toLowerCase().includes(q));
    });

    const matchingInd = (calendarDirFilter === 'packs') ? [] : allAdHocGroups.filter(g => {
        if (!q) return true;
        if (g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)) return true;
        return g.occurrences.some(o =>
            o.dateStr.toLowerCase().includes(q)
            || formatShortDateChip(o.dateStr).toLowerCase().includes(q)
            || searchMatchesSubItems(o.item.subItems || [], q)
        );
    });

    const blocks = [];

    // Section A: Checklist Packs
    if (matchingPacks.length > 0) {
        blocks.push(`<div class="cal-dir-section-label">📌 Checklist Packs (${matchingPacks.length})</div>`);
        matchingPacks.forEach(pack => {
            const color = pack.color || '#10b981';
            const isSpot = Boolean(calendarSpotlight && calendarSpotlight.type === 'pack' && calendarSpotlight.id === pack.id);
            const pinnedDates = (pack.schedule && Array.isArray(pack.schedule.specificDates))
                ? [...pack.schedule.specificDates].sort()
                : [];
            const skippedDates = (pack.schedule && Array.isArray(pack.schedule.excludedDates))
                ? [...pack.schedule.excludedDates].sort()
                : [];
            const leafCount = countTreeLeaves(pack.items || []);

            const pinnedChipsHtml = pinnedDates.length > 0
                ? `<div class="date-chip-list">
                    ${pinnedDates.map(d => {
                        const isSel = selectedDatesSet.has(d);
                        return `
                            <span class="cal-date-chip-interactive ${isSel ? 'is-selected-date' : ''}">
                                <span class="cal-date-chip-label" onclick="toggleCalendarDateSelection('${d}')" title="Click to select ${d} on calendar">📌 ${escapeHtml(formatShortDateChip(d))}</span>
                                <button type="button" class="cal-date-chip-remove" onclick="unpinPackFromDate('${pack.id}', '${d}')" title="Detach from ${d}">✕</button>
                            </span>
                        `;
                    }).join('')}
                   </div>`
                : `<div style="font-size:0.75rem; color:var(--text-muted);">${pack.schedule && pack.schedule.type !== 'manual' ? 'Runs automatically on its recurring schedule (no extra manual pins).' : 'Not pinned to any dates yet — select dates above and click Pin.'}</div>`;

            const skippedChipsHtml = skippedDates.length > 0
                ? `<div class="date-chip-list">
                    ${skippedDates.map(d => `
                        <span class="ignored-item-chip">
                            <span>Skipped: ${escapeHtml(formatShortDateChip(d))}</span>
                            <button type="button" onclick="unskipPackOnDate('${pack.id}', '${d}')" title="Restore pack on ${d}">↩</button>
                        </span>
                    `).join('')}
                   </div>`
                : '';

            blocks.push(`
                <div class="cal-dir-card ${isSpot ? 'is-spotlighted' : ''}" style="--dir-accent:${color};">
                    <div class="cal-dir-card-top">
                        <div style="min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                                <span class="color-dot" style="background-color:${color}; width:0.72rem; height:0.72rem;"></span>
                                <strong style="color:#fff; font-size:0.9rem;">${escapeHtml(pack.name)}</strong>
                                <span class="pack-rule-badge">${escapeHtml(formatPackScheduleSummary(pack))}</span>
                                <span class="split-badge">${leafCount} check${leafCount === 1 ? '' : 's'}</span>
                            </div>
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button type="button" onclick="toggleCalendarSpotlight('pack', '${pack.id}')" class="btn ${isSpot ? 'btn-primary' : 'btn-view'} btn-sm" title="Highlight all dates for this pack on the calendar">
                                ${isSpot ? '👁️ Lit' : '👁️ Find'}
                            </button>
                            ${hasSelectedDates ? `<button type="button" onclick="pinPackToSelectedDates('${pack.id}', 'pin')" class="btn btn-success btn-sm">+ Pin Selected</button>` : ''}
                            <button type="button" onclick="jumpToEditChecklistPack('${pack.id}')" class="btn btn-secondary btn-sm">Edit Pack</button>
                        </div>
                    </div>
                    ${pinnedChipsHtml}
                    ${skippedChipsHtml}
                </div>
            `);
        });
    }

    // Section B: Individual Date Checks (grouped by title/rule with removable date chips)
    if (matchingInd.length > 0) {
        blocks.push(`<div class="cal-dir-section-label">⚡ Individual Date Checks (${matchingInd.length})</div>`);
        matchingInd.forEach(g => {
            const isSpot = Boolean(calendarSpotlight && calendarSpotlight.type === 'adhoc' && calendarSpotlight.id === g.groupId);
            const kindBadge = (!g.hasSubItems && g.kind === 'avoid') ? `<span class="avoid-badge">🛡️ Avoid</span>` : '';
            const wtBadge = g.hasSubItems
                ? `<span class="tree-rollup-pill">↳ ${g.totalSubLeaves} sub</span>`
                : renderWeightPillHtml(g.weight);
            const offBadge = !g.countInDiscipline ? `<span class="discipline-excluded-badge">○ Not Scored</span>` : '';
            const isSingle = g.occurrences.length === 1;
            const firstOcc = g.occurrences[0];

            const editOnclick = isSingle
                ? `openCalEditSingleAdHoc('${firstOcc.dateStr}', '${firstOcc.item.id}')`
                : `openCalEditGroupAdHoc('${g.groupId}')`;

            const dateChipsHtml = g.occurrences.map(({ dateStr, item }) => {
                const isSel = selectedDatesSet.has(dateStr);
                const statusIcon = getItemKind(item) === 'avoid'
                    ? (item.slipped ? '⚠️ ' : '')
                    : (item.done ? '✓ ' : '');
                return `
                    <span class="cal-date-chip-interactive ${isSel ? 'is-selected-date' : ''}">
                        <span class="cal-date-chip-label" onclick="toggleCalendarDateSelection('${dateStr}')" title="Click to select ${dateStr} on calendar">${statusIcon}${escapeHtml(formatShortDateChip(dateStr))}</span>
                        <button type="button" class="cal-date-chip-remove" onclick="detachAdHocCheckFromDate('${dateStr}', '${item.id}')" title="Detach from ${dateStr}">✕</button>
                    </span>
                `;
            }).join('');

            blocks.push(`
                <div class="cal-dir-card ${isSpot ? 'is-spotlighted' : ''}" style="--dir-accent:#22d3ee;">
                    <div class="cal-dir-card-top">
                        <div style="min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="color-dot" style="background-color:#22d3ee; width:0.65rem; height:0.65rem;"></span>
                                <strong style="color:#fff; font-size:0.88rem;">${escapeHtml(g.title)}</strong>
                                ${kindBadge}
                                ${wtBadge}
                                ${offBadge}
                            </div>
                            ${g.description ? `<div class="desc-multiline" style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.15rem;">${escapeHtml(g.description)}</div>` : ''}
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button type="button" onclick="toggleCalendarSpotlight('adhoc', '${g.groupId}')" class="btn ${isSpot ? 'btn-primary' : 'btn-view'} btn-sm" title="Spotlight attached date(s) on the calendar">
                                ${isSpot ? '👁️ Lit' : '👁️ Find'}
                            </button>
                            ${hasSelectedDates ? `<button type="button" onclick="copyGroupedAdHocToSelectedDates('${g.groupId}')" class="btn btn-success btn-sm" title="Attach to currently selected calendar dates">+ Add to Selected</button>` : ''}
                            <button type="button" onclick="${editOnclick}" class="btn btn-secondary btn-sm">${isSingle ? 'Edit / Move' : `Edit (${g.occurrences.length})`}</button>
                            <button type="button" onclick="deleteGroupedAdHocCheck('${g.groupId}')" class="btn-icon-delete" title="${isSingle ? 'Delete check' : `Detach from all ${g.occurrences.length} dates`}">✕</button>
                        </div>
                    </div>
                    <div class="date-chip-list">
                        ${dateChipsHtml}
                    </div>
                </div>
            `);
        });
    }

    if (blocks.length === 0) {
        listEl.innerHTML = `<div class="empty-state" style="padding:1rem; font-size:0.84rem;">${q ? 'No packs or date checks match your search.' : 'No checklist packs or date-specific checks mapped yet.'}</div>`;
        return;
    }

    listEl.innerHTML = blocks.join('');
}
// ==========================================================================
// DAY DISCIPLINE INSPECTOR & PAST-DAY EDITOR MODAL RENDERER (TREE-AWARE)
// ==========================================================================

function renderActionTaskTreeRowHtml(entry, dateStr, scopePrefix, showEditBtn = false) {
    const t = entry.task;
    const cat = appData.categories.find(c => c.id === t.categoryId) || { name: 'Task', color: '#f43f5e' };
    const taskHasSubs = hasSubItems(t);
    const statusPill = entry.isDone
        ? `<span class="avoid-badge">✓ Done</span>`
        : (entry.isOverdue
            ? `<span class="urgency-pill day">Overdue (${escapeHtml(entry.deadlineKey)})</span>`
            : `<span class="urgency-pill day">Due Today</span>`);

    if (!taskHasSubs) {
        return `
            <div class="checklist-item-row ${entry.isDone ? 'is-done' : ''}">
                <label style="display:flex; align-items:flex-start; gap:0.6rem; cursor:pointer; min-width:0; flex:1;">
                    <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                        ${entry.isDone ? 'checked' : ''}
                        onchange="toggleActionTaskFromChecklist('${t.id}', '${dateStr}')">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                            <span class="color-dot" style="background-color:${cat.color}; width:0.55rem; height:0.55rem;"></span>
                            <span class="checklist-item-title">${escapeHtml(t.title || t.text)}</span>
                            ${statusPill}
                            ${renderWeightPillHtml(getItemWeight(t))}
                        </div>
                        ${t.description ? `<div class="checklist-item-desc">${escapeHtml(t.description)}</div>` : ''}
                    </div>
                </label>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="openQuickSubItemModal('action_task', '${t.id}', '', '', '${dateStr}')" class="btn-sub-add" title="Add sub-checklist">+ Sub</button>
                    ${showEditBtn ? `<button type="button" onclick="jumpToEditActionTask('${t.id}')" class="btn btn-secondary btn-sm">Edit</button>` : ''}
                </div>
            </div>
        `;
    }

    const ev = entry.evalNode || evaluateChecklistTreeNode(t, { mode: 'boolean', dateStr });
    const scopeKey = `${scopePrefix}:task:${t.id}`;
    const isExpanded = isTreeNodeExpanded(scopeKey, t.id, ev);
    const rowClasses = [
        'checklist-item-row',
        'is-parent-node',
        ev.isSlipped ? 'is-avoid-slipped' : (ev.isDone ? 'is-done' : (ev.isPartial ? 'is-partial-parent' : ''))
    ].filter(Boolean).join(' ');

    const parentControlHtml = ev.hasDoLeaves
        ? `<input type="checkbox" class="form-checkbox ${ev.someDoDone ? 'is-indeterminate' : ''}" style="margin-top:0.18rem;"
                ${ev.allDoDone ? 'checked' : ''}
                title="${ev.allDoDone ? 'Uncheck all sub-checklists & reopen task' : 'Check all Do sub-checklists'}"
                onchange="toggleActionTaskFromChecklist('${t.id}', '${dateStr}')">`
        : `<span class="avoid-badge ${ev.isSlipped ? 'is-slipped' : ''}" style="margin-top:0.15rem;">${ev.isSlipped ? '⚠️' : '🛡️'}</span>`;

    const parentBonusHtml = ev.parentSelfCounted
        ? `<span class="parent-bonus-pill" title="Parent task itself adds ${formatWeightBadge(ev.parentSelfWeight)} when completed">+${formatWeightBadge(ev.parentSelfWeight)}</span>`
        : '';

    const childrenHtml = isExpanded
        ? `<div class="sub-tree-children" data-sub-layer="action_task" data-ref-a="${t.id}" data-ref-b="" data-parent-id="">
                ${renderLiveChecklistTreeHtml(ev.children, {
                    layer: 'action_task',
                    refA: t.id,
                    refB: '',
                    dateStr,
                    scopeKey,
                    showAddSub: true,
                    showEdit: false,
                    showDelete: true,
                    sortableChildren: true
                }, 1)}
           </div>`
        : '';

    return `
        <div class="checklist-tree-node">
            <div class="${rowClasses}">
                <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                    <button type="button" class="tree-chevron-btn"
                        onclick="toggleChecklistTreeExpand('${scopeKey}', '${t.id}', ${ev.isDone && !ev.isSlipped ? 'true' : 'false'})"
                        title="${isExpanded ? 'Collapse sub-checklists' : 'Expand sub-checklists'}">${isExpanded ? '▾' : '▸'}</button>
                    ${parentControlHtml}
                    <div style="min-width:0; flex:1; cursor:pointer;"
                        onclick="toggleChecklistTreeExpand('${scopeKey}', '${t.id}', ${ev.isDone && !ev.isSlipped ? 'true' : 'false'})">
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                            <span class="color-dot" style="background-color:${cat.color}; width:0.55rem; height:0.55rem;"></span>
                            <span class="checklist-item-title">${escapeHtml(t.title || t.text)}</span>
                            ${statusPill}
                            ${renderTreeRollupPillHtml(ev)}
                            ${parentBonusHtml}
                            ${ev.avoidSlippedCount > 0 ? `<span class="avoid-badge is-slipped">⚠️ ${ev.avoidSlippedCount} slip</span>` : ''}
                        </div>
                        ${t.description ? `<div class="checklist-item-desc">${escapeHtml(t.description)}</div>` : ''}
                    </div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="openQuickSubItemModal('action_task', '${t.id}', '', '', '${dateStr}')" class="btn-sub-add" title="Add sub-checklist">+ Sub</button>
                    ${showEditBtn ? `<button type="button" onclick="jumpToEditActionTask('${t.id}')" class="btn btn-secondary btn-sm">Edit</button>` : ''}
                </div>
            </div>
            ${childrenHtml}
        </div>
    `;
}

function renderDayInspectorModalContent() {
    if (!activeDayInspectorDateStr) return;
    return preserveScrollPosition(() => {
    const dateStr = activeDayInspectorDateStr;
    const disc = calculateDayDiscipline(dateStr);
    const tpl = disc.template;

    const card = document.getElementById('dayInspectorCard');
    const dot = document.getElementById('dayInspectorTplDot');
    const titleEl = document.getElementById('dayInspectorTitle');
    const tplBadge = document.getElementById('dayInspectorTplBadge');
    const subEl = document.getElementById('dayInspectorSub');
    const bodyEl = document.getElementById('dayInspectorBody');

    const scoreCol = (disc.hasScore && !disc.isFuture) ? getDisciplineColor(disc.score) : null;

    if (card) {
        card.style.borderTop = `4px solid ${scoreCol ? scoreCol.solid : (tpl ? tpl.color : '#6366f1')}`;
    }
    if (dot) dot.style.backgroundColor = tpl ? tpl.color : '#475569';
    if (titleEl) {
        titleEl.innerText = `${formatDateKeyReadable(dateStr)}${disc.isToday ? ' (Today)' : ''}`;
    }
    if (tplBadge) tplBadge.innerText = tpl ? tpl.name : 'No Template Mapped';
    if (subEl) {
        if (disc.isToday) subEl.innerText = `${dateStr} • Live climbing score — edits update immediately.`;
        else if (disc.isPast) subEl.innerText = `${dateStr} • Past day — tick checklists, mark slips, add quick checks, or edit logs below.`;
        else subEl.innerText = `${dateStr} • Upcoming day — add quick checks or inspect planned routines.`;
    }

    if (!bodyEl) return;
    bodyEl.innerHTML = '';

    // 1. Hero Score Summary Card
    const heroDiv = document.createElement('div');
    heroDiv.className = 'day-inspector-hero';

    const badgeStyle = scoreCol
        ? `border-color:${scoreCol.border}; background:${scoreCol.badgeBg}; box-shadow:0 0 18px ${scoreCol.glow};`
        : '';
    const scoreDisplay = (disc.hasScore && !disc.isFuture) ? `${disc.score}%` : '—';
    const scoreTextColor = scoreCol ? scoreCol.text : 'var(--text-muted)';
    const scoreSubLabel = disc.isFuture
        ? 'Upcoming'
        : (disc.hasScore ? (disc.isToday ? 'Live Score' : 'Discipline') : 'Exempt');

    const planPctVal = disc.planPct !== null ? disc.planPct : 0;
    const planCol = disc.planPct !== null ? getDisciplineColor(disc.planPct) : null;
    const chkPctVal = disc.checklistPct !== null ? disc.checklistPct : 0;
    const chkCol = disc.checklistPct !== null ? getDisciplineColor(disc.checklistPct) : null;

    const planWeightNote = (disc.planPct !== null && disc.doTotalWeight > 0) ? ' (65% wt)' : (disc.planPct !== null ? ' (100% wt)' : '');
    const chkWeightNote = (disc.planPct !== null && disc.doTotalWeight > 0) ? ' (35% wt)' : (disc.checklistPct !== null ? ' (100% wt)' : '');

    const chkSubLines = [];
    if (disc.totalChecklist > 0) {
        const wStr = (Math.abs(disc.doTotalWeight - disc.totalChecklist) > 0.01)
            ? ` (${Number(disc.doEarnedWeight.toFixed(1))}/${Number(disc.doTotalWeight.toFixed(1))} pts)`
            : '';
        chkSubLines.push(`${disc.doneChecklist}/${disc.totalChecklist} Do${wStr}`);
    }
    if (disc.avoidTotalCount > 0) {
        if (disc.avoidSlippedCount > 0) {
            chkSubLines.push(`⚠️ ${disc.avoidSlippedCount}/${disc.avoidTotalCount} Avoid slipped (-${Number(disc.slippedAvoidWeight.toFixed(1))} wt)`);
        } else {
            chkSubLines.push(`🛡️ ${disc.avoidTotalCount}/${disc.avoidTotalCount} Avoid intact`);
        }
    }

    heroDiv.innerHTML = `
        <div class="day-score-badge-lg" style="${badgeStyle}">
            <span class="day-score-badge-num" style="color:${scoreTextColor};">${scoreDisplay}</span>
            <span class="day-score-badge-sub">${scoreSubLabel}</span>
        </div>
        <div class="day-pillar-grid">
            <div class="day-pillar-card">
                <div class="day-pillar-top">
                    <span>⏱️ Flexible Plan${planWeightNote}</span>
                    <strong class="font-mono" style="color:${planCol ? planCol.text : 'var(--text-muted)'};">${disc.planPct !== null ? `${disc.planPct}%` : '—'}</strong>
                </div>
                <div class="progress-track">
                    <div class="progress-fill" style="width:${planPctVal}%; background:${planCol ? planCol.solid : '#334155'};"></div>
                </div>
                <div style="font-size:0.75rem; color:var(--text-secondary);">
                    ${disc.plannedHrs > 0.001
                        ? `${formatHours(disc.matchedHrs)} matched / ${formatHours(disc.plannedHrs)} planned`
                        : 'No scored planned hours for this day.'}
                </div>
            </div>
            <div class="day-pillar-card">
                <div class="day-pillar-top">
                    <span>✅ Checklists &amp; Guardrails${chkWeightNote}</span>
                    <strong class="font-mono" style="color:${chkCol ? chkCol.text : 'var(--text-muted)'};">${disc.checklistPct !== null ? `${disc.checklistPct}%` : '—'}</strong>
                </div>
                <div class="progress-track">
                    <div class="progress-fill" style="width:${chkPctVal}%; background:${chkCol ? chkCol.solid : '#334155'};"></div>
                </div>
                <div style="font-size:0.75rem; color:var(--text-secondary);">
                    ${chkSubLines.length > 0 ? chkSubLines.join(' • ') : 'No scored checklists for this day.'}
                </div>
            </div>
        </div>
    `;
    bodyEl.appendChild(heroDiv);

    // 2. Unified Editable Recursive Checklists Section
    const dueActionTasks = getActionTasksForChecklistDate(dateStr);
    const surfacedIds = new Set(dueActionTasks.map(x => x.task.id));
    const adHocItems = getAdHocChecklistsForDate(dateStr).filter(it => !(it.sourceTaskId && surfacedIds.has(it.sourceTaskId)));
    const activePacks = getActivePacksForDate(dateStr);
    const skippedPacks = getSkippedPacksForDate(dateStr);
    const blocks = tpl && Array.isArray(tpl.blocks)
        ? [...tpl.blocks].sort((a, b) => a.start.localeCompare(b.start))
        : [];

    const allDayChecks = getAllChecklistsForDate(dateStr).filter(x => !x.isParentScore);
    const doneAll = allDayChecks.filter(x => x.isDone).length;

    const chkSection = document.createElement('div');
    chkSection.className = 'stack-sm';
    chkSection.innerHTML = `
        <div class="inspector-section-title">
            <span>✅ Checklists &amp; Guardrails for ${escapeHtml(dateStr)}</span>
            <div class="btn-row">
                <span class="counter-pill">${doneAll} / ${allDayChecks.length} Done</span>
                <button type="button" onclick="toggleInspectorQuickCheckForm()" class="btn btn-primary btn-sm">+ Quick Check</button>
            </div>
        </div>
        <div id="inspectorQuickCheckBox" class="quick-check-box stack-sm hidden">
            <div class="form-grid-2">
                <input type="text" id="inspectorQuickCheckTitle" placeholder="Quick check title..." class="form-input">
                <input type="text" id="inspectorQuickCheckDesc" placeholder="Optional note..." class="form-input">
            </div>
            <div class="weight-polarity-row">
                <select id="inspectorQuickCheckKind" class="form-select" aria-label="Rule Type">
                    <option value="do">✅ Do (Check off to earn)</option>
                    <option value="avoid">🛡️ Avoid (Guardrail)</option>
                </select>
                <div class="weight-input-wrap" title="Custom discipline weight">
                    <input type="number" id="inspectorQuickCheckWeight" step="any" min="0.1" value="1">
                    <span>x</span>
                </div>
            </div>
            <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                <label class="checkbox-label" style="font-size:0.8rem;">
                    <input type="checkbox" id="inspectorQuickCheckDiscipline" checked class="form-checkbox">
                    <span>🎯 Count in Discipline Score</span>
                </label>
                <div class="btn-row">
                    <button type="button" onclick="toggleInspectorQuickCheckForm(false)" class="btn btn-secondary btn-sm">Cancel</button>
                    <button type="button" onclick="saveInspectorQuickCheckItem('${dateStr}')" class="btn btn-success btn-sm">Add ✓</button>
                </div>
            </div>
        </div>
    `;

    // 2.0 Auto-Surfaced Action Tasks (Recursive)
    if (dueActionTasks.length > 0) {
        const grp = document.createElement('div');
        grp.className = 'stack-sm';
        grp.innerHTML = `
            <div style="font-size:0.75rem; font-weight:800; color:#fda4af; text-transform:uppercase; letter-spacing:0.04em;">🔥 Due &amp; Overdue Action Tasks</div>
            ${dueActionTasks.map(entry => renderActionTaskTreeRowHtml(entry, dateStr, `insp:${dateStr}`, false)).join('')}
        `;
        chkSection.appendChild(grp);
    }

    // 2a. Quick Checks (Recursive)
    if (adHocItems.length > 0) {
        const adHocEvals = adHocItems.map(it => evaluateChecklistTreeNode(it, { mode: 'boolean', dateStr, parentCounted: true }));
        const grp = document.createElement('div');
        grp.className = 'stack-sm';
        grp.innerHTML = `
            <div style="font-size:0.75rem; font-weight:800; color:#67e8f9; text-transform:uppercase; letter-spacing:0.04em;">⚡ Quick Checks</div>
            ${renderLiveChecklistTreeHtml(adHocEvals, {
                layer: 'adhoc',
                refA: dateStr,
                refB: '',
                dateStr,
                scopeKey: `insp:adhoc:${dateStr}`,
                showAddSub: true,
                showEdit: false,
                showDelete: true
            }, 0)}
        `;
        chkSection.appendChild(grp);
    }

    // 2b. Active Checklist Packs (Recursive + Ignore-for-Day Strip)
    activePacks.forEach(pack => {
        const activeRoots = getActiveItemsForPackOnDate(pack, dateStr);
        if (activeRoots.length === 0) return;
        const packEvals = activeRoots
            .map(it => evaluateChecklistTreeNode(it, {
                mode: 'dated',
                dateStr,
                pack,
                parentCounted: true,
                inheritedSchedule: pack.schedule
            }))
            .filter(ev => !ev.isIgnored);
        const ignoredEntries = collectIgnoredItemsInTree(activeRoots, dateStr);
        const grp = document.createElement('div');
        grp.className = 'stack-sm';
        grp.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.4rem; font-size:0.75rem; font-weight:800; color:#e2e8f0; text-transform:uppercase; letter-spacing:0.04em;">
                <span class="color-dot" style="background-color:${pack.color || '#10b981'}; width:0.55rem; height:0.55rem;"></span>
                <span>📋 ${escapeHtml(pack.name)}</span>
            </div>
            ${packEvals.length > 0
                ? renderLiveChecklistTreeHtml(packEvals, {
                    layer: 'pack',
                    refA: pack.id,
                    refB: '',
                    dateStr,
                    scopeKey: `insp:pack:${pack.id}:${dateStr}`,
                    pack,
                    inheritedSchedule: pack.schedule,
                    showAddSub: true,
                    showEdit: false,
                    showDelete: false
                }, 0)
                : `<div class="checklist-ignored-banner">⊘ All items ignored on ${escapeHtml(dateStr)}</div>`}
            ${renderIgnoredItemsStripHtml(ignoredEntries, 'pack', pack.id, '', dateStr)}
        `;
        chkSection.appendChild(grp);
    });

    // 2c. Template Block Checklists (Recursive + Ignore-for-Day Strip)
    blocks.forEach(b => {
        if (!b.checklist || b.checklist.length === 0) return;
        const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Category', color: '#6366f1' };
        const blockEvals = b.checklist
            .map(chk => evaluateChecklistTreeNode(chk, {
                mode: 'dated',
                dateStr,
                parentCounted: true
            }))
            .filter(ev => !ev.isIgnored);
        const ignoredEntries = collectIgnoredItemsInTree(b.checklist, dateStr);
        const grp = document.createElement('div');
        grp.className = 'stack-sm';
        grp.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.4rem; font-size:0.75rem; font-weight:800; color:#e2e8f0;">
                <span class="color-dot" style="background-color:${cat.color}; width:0.55rem; height:0.55rem;"></span>
                <span class="font-mono" style="color:var(--accent-cyan);">${escapeHtml(b.start)}-${escapeHtml(b.end)}</span>
                <span>${escapeHtml(b.label)} (${escapeHtml(cat.name)})</span>
            </div>
            ${blockEvals.length > 0
                ? renderLiveChecklistTreeHtml(blockEvals, {
                    layer: 'template',
                    refA: tpl.id,
                    refB: b.id,
                    dateStr,
                    scopeKey: `insp:tpl:${tpl.id}:${b.id}:${dateStr}`,
                    tplId: tpl.id,
                    showAddSub: true,
                    showEdit: false,
                    showDelete: false
                }, 0)
                : `<div class="checklist-ignored-banner">⊘ All items ignored on ${escapeHtml(dateStr)}</div>`}
            ${renderIgnoredItemsStripHtml(ignoredEntries, 'template', tpl.id, b.id, dateStr)}
        `;
        chkSection.appendChild(grp);
    });

    if (allDayChecks.length === 0) {
        const emptyRow = document.createElement('div');
        emptyRow.className = 'empty-state';
        emptyRow.style.padding = '0.9rem';
        emptyRow.innerText = 'No checklists scheduled on this date. Click + Quick Check above to add one.';
        chkSection.appendChild(emptyRow);
    }

    if (skippedPacks.length > 0) {
        const skippedRow = document.createElement('div');
        skippedRow.className = 'date-chip-list';
        skippedPacks.forEach(p => {
            const chip = document.createElement('span');
            chip.className = 'specific-date-chip';
            chip.innerHTML = `<span>Skipped: ${escapeHtml(p.name)}</span><button type="button" onclick="unskipPackOnDate('${p.id}', '${dateStr}')" title="Restore pack on this date">↩</button>`;
            skippedRow.appendChild(chip);
        });
        chkSection.appendChild(skippedRow);
    }

    bodyEl.appendChild(chkSection);

    // 3. Planned Schedule Blocks Section
    if (blocks.length > 0) {
        const blocksSection = document.createElement('div');
        blocksSection.className = 'stack-sm';
        blocksSection.innerHTML = `
            <div class="inspector-section-title">
                <span>📅 Planned Blocks (${blocks.length})</span>
                <span style="font-size:0.74rem; color:var(--text-muted); font-weight:600;">Click Log to record for this date</span>
            </div>
        `;

        blocks.forEach(b => {
            const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Category', color: '#6366f1' };
            const prog = getScheduleBlockProgress(dateStr, b.start, b.end);
            const isDone = prog.isCompleted;
            const isPartial = !isDone && prog.coveredHrs > 0.001;

            const row = document.createElement('div');
            row.className = 'inspector-log-row';
            row.style.setProperty('--item-accent', cat.color);

            const safeLabelArg = escapeJsAttr(b.label);
            let actionBtnHtml = `<button type="button" onclick="prefillLogFromDayInspector('${dateStr}', '${b.start}', '${b.end}', '${b.categoryId}', '${safeLabelArg}', '${b.id}')" class="btn btn-secondary btn-sm">Log ➔</button>`;
            if (isDone) {
                actionBtnHtml = `<span class="done-chip">Done ✓</span>`;
            } else if (isPartial) {
                actionBtnHtml = `<button type="button" onclick="prefillLogFromDayInspector('${dateStr}', '${b.start}', '${b.end}', '${b.categoryId}', '${safeLabelArg}', '${b.id}')" class="btn btn-amber btn-sm">Log ${formatHours(prog.remainingHrs)} ➔</button>`;
            }

            row.innerHTML = `
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                        <span class="color-dot" style="background-color:${cat.color}; width:0.7rem; height:0.7rem;"></span>
                        <span class="font-mono" style="font-size:0.78rem; color:var(--accent-cyan); font-weight:800;">${escapeHtml(formatBlockTimeLabel(b.start, b.end))}</span>
                        <strong style="color:#fff; font-size:0.88rem;">${escapeHtml(b.label)}</strong>
                    </div>
                    <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.15rem;">
                        ${escapeHtml(cat.name)} • ${formatHours(prog.coveredHrs)} / ${formatHours(prog.totalHrs)} logged
                    </div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    ${actionBtnHtml}
                </div>
            `;
            blocksSection.appendChild(row);
        });
        bodyEl.appendChild(blocksSection);
    }

    // 4. Time Logs Recorded on This Date
    const dayLogs = getTasksForDate(dateStr);
    const logsSection = document.createElement('div');
    logsSection.className = 'stack-sm';
    logsSection.innerHTML = `
        <div class="inspector-section-title">
            <span>📜 Time Logs on ${escapeHtml(dateStr)} (${dayLogs.length})</span>
            <button type="button" onclick="prefillBlankLogForDate('${dateStr}')" class="btn btn-secondary btn-sm">+ Log Time</button>
        </div>
    `;

    if (dayLogs.length === 0) {
        logsSection.innerHTML += `<div class="empty-state">No time blocks logged for this date yet.</div>`;
    } else {
        dayLogs.forEach(t => {
            const activeSplits = Array.isArray(t.splits)
                ? t.splits.filter(s => (parseFloat(s.percentage) || 0) > 0)
                : [];
            const primaryCatId = activeSplits.length > 0 ? activeSplits[0].categoryId : t.categoryId;
            const cat = appData.categories.find(c => c.id === primaryCatId) || { name: 'Category', color: '#71717a' };
            const isPoint = (t.from === t.to);
            const totalHrs = isPoint ? 0 : Math.max(0, (new Date(t.to) - new Date(t.from)) / 3600000);
            const allocPct = isPoint ? 100 : getTaskAllocatedPct(t);
            const allocHrs = totalHrs * (allocPct / 100);
            const unallocHrs = Math.max(0, totalHrs - allocHrs);
            const hasUnalloc = !isPoint && (100 - allocPct) > 0.05 && Math.round(unallocHrs * 60) > 0;

            const row = document.createElement('div');
            row.className = 'inspector-log-row';
            row.style.setProperty('--item-accent', cat.color);
            row.innerHTML = `
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                        <span class="color-dot" style="background-color:${cat.color}; width:0.7rem; height:0.7rem;"></span>
                        <strong style="color:#fff; font-size:0.88rem;">${escapeHtml(t.title || t.note || 'Logged Block')}</strong>
                        <span class="font-mono" style="font-size:0.78rem; color:#d8b4fe; font-weight:800;">
                            ${isPoint ? 'Completed ✓' : (hasUnalloc ? `${formatHours(allocHrs)} / ${formatHours(totalHrs)}` : formatHours(totalHrs))}
                        </span>
                        ${hasUnalloc ? `<span class="unallocated-pill">⏳ ${formatHours(unallocHrs)} left</span>` : ''}
                    </div>
                    <div style="font-size:0.75rem; color:var(--text-secondary); margin-top:0.18rem;">
                        ${escapeHtml(cat.name)} • <span class="font-mono">${escapeHtml(formatLogTimestampRange(t.from, t.to))}</span>
                    </div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="openLogDetailModal('${t.id}')" class="btn btn-view btn-sm">View</button>
                    ${!isPoint ? `<button type="button" onclick="editLogFromDayInspector('${t.id}')" class="btn btn-secondary btn-sm">Edit</button>` : ''}
                    <button type="button" onclick="deleteTask('${t.id}')" class="btn-icon-delete" title="Delete log">✕</button>
                </div>
            `;
            logsSection.appendChild(row);
        });
    }
    bodyEl.appendChild(logsSection);
    syncIndeterminateCheckboxes(bodyEl);
    });
}

// ==========================================================================
// UNLIMITED (N) SPLIT ENGINE — LOGGER
// ==========================================================================

function getLogBlockDurationMins() {
    const from = document.getElementById('logFromTime').value;
    const to = document.getElementById('logToTime').value;
    if (!from || !to) return 0;
    const f = new Date(from);
    const t = new Date(to);
    if (isNaN(f) || isNaN(t) || t <= f) return 0;
    return Math.round((t - f) / (1000 * 60));
}

function readLogSplitRowsState() {
    const rows = Array.from(document.querySelectorAll('#dynamicSplitRows .split-row-card'));
    return rows.map((row, idx) => {
        const catSel = idx === 0
            ? document.getElementById('splitPrimaryCatSelect')
            : row.querySelector('.split-cat-select');
        const subSel = idx === 0
            ? document.getElementById('splitPrimarySubSelect')
            : row.querySelector('.split-subcat-select');
        const pctInp = row.querySelector('.split-pct-input');
        return {
            categoryId: catSel ? catSel.value : (appData.categories[0] ? appData.categories[0].id : ''),
            subcategoryId: subSel ? subSel.value : 'sub_general',
            percentage: parseFloat(pctInp ? (pctInp.dataset.exactPct ?? pctInp.value) : 0) || 0
        };
    });
}

function rebuildSplitRows(presetSplits = null) {
    const container = document.getElementById('dynamicSplitRows');
    if (!container) return;
    container.innerHTML = '';

    const primaryCatId = document.getElementById('logCategory').value;
    const primarySubId = document.getElementById('logSubcategory')
        ? document.getElementById('logSubcategory').value
        : 'sub_general';
    const fallbackCatId = appData.categories[0] ? appData.categories[0].id : primaryCatId;

    let rowsData;
    if (Array.isArray(presetSplits) && presetSplits.length > 0) {
        rowsData = presetSplits.map(s => ({
            categoryId: appData.categories.some(c => c.id === s.categoryId) ? s.categoryId : fallbackCatId,
            subcategoryId: s.subcategoryId || 'sub_general',
            percentage: parseFloat(s.percentage) || 0
        }));
    } else {
        rowsData = [
            { categoryId: primaryCatId, subcategoryId: primarySubId, percentage: 50 },
            { categoryId: fallbackCatId, subcategoryId: 'sub_general', percentage: 50 }
        ];
    }

    const countBadge = document.getElementById('logSplitCountBadge');
    if (countBadge) countBadge.innerText = String(rowsData.length);

    let categoryOptionsHtml = '';
    appData.categories.forEach(cat => {
        categoryOptionsHtml += `<option value="${cat.id}">${escapeHtml(cat.name)}</option>`;
    });

    window.onSplitCategoryChange = function(selectEl, index) {
        const row = selectEl.closest('.split-row-card');
        const subSelect = row ? row.querySelector('.split-sub-dropdown') : null;
        if (subSelect) {
            populateSubcategorySelect(subSelect, selectEl.value);
        }
        if (index === 0) {
            syncPrimaryCategoryDropdown();
        }
    };

    window.syncSplitInput = function(sourceElement, index, mode = 'pct') {
        const sliders = document.querySelectorAll('#dynamicSplitRows .split-slider');
        const pctInputs = document.querySelectorAll('#dynamicSplitRows .split-pct-input');
        const hrsInputs = document.querySelectorAll('#dynamicSplitRows .split-hrs-input');
        const minsInputs = document.querySelectorAll('#dynamicSplitRows .split-mins-input');
        const timeLabels = document.querySelectorAll('#dynamicSplitRows .split-time-label');
        if (!pctInputs[index]) return;

        const totalMins = getLogBlockDurationMins();
        let exactPct = 0;
        let allocatedMins = 0;

        if (mode === 'duration') {
            const h = Math.max(0, parseInt(hrsInputs[index].value, 10) || 0);
            const m = Math.max(0, parseInt(minsInputs[index].value, 10) || 0);
            allocatedMins = h * 60 + m;
            if (totalMins > 0) {
                if (allocatedMins > totalMins) allocatedMins = totalMins;
                exactPct = (allocatedMins / totalMins) * 100;
            } else {
                exactPct = 0;
            }
            sliders[index].value = exactPct.toFixed(2);
            pctInputs[index].value = Number(exactPct.toFixed(1));
            pctInputs[index].dataset.exactPct = exactPct;
            hrsInputs[index].value = Math.floor(allocatedMins / 60);
            minsInputs[index].value = allocatedMins % 60;
        } else {
            let val = parseFloat(sourceElement ? (sourceElement.dataset.exactPct ?? sourceElement.value) : pctInputs[index].value) || 0;
            if (sourceElement && mode !== 'init') {
                val = parseFloat(sourceElement.value) || 0;
            }
            if (val < 0) val = 0;
            if (val > 100) val = 100;
            exactPct = val;

            sliders[index].value = exactPct;
            pctInputs[index].value = Number(exactPct.toFixed(1));
            pctInputs[index].dataset.exactPct = exactPct;

            allocatedMins = Math.round(totalMins * (exactPct / 100));
            if (hrsInputs[index] && minsInputs[index]) {
                hrsInputs[index].value = Math.floor(allocatedMins / 60);
                minsInputs[index].value = allocatedMins % 60;
            }
        }

        timeLabels[index].innerText = `≈ ${formatHours(allocatedMins / 60)}`;
        updateSplitMath();
    };

    const canRemove = rowsData.length > 1;

    rowsData.forEach((item, index) => {
        const isPrimary = index === 0;
        const row = document.createElement('div');
        row.className = `split-row-card ${isPrimary ? 'primary' : ''}`;
        row.innerHTML = `
            <div class="split-row-top">
                <span>${isPrimary ? 'Category #1 (Primary)' : `Split #${index + 1}`}</span>
                <div class="split-row-top-right">
                    <span class="split-time-label font-mono">≈ 0 hrs</span>
                    ${canRemove ? `<button type="button" onclick="removeLogSplitRow(${index})" class="btn-split-remove" title="Remove split">✕</button>` : ''}
                </div>
            </div>
            <div class="split-row-selects">
                <select ${isPrimary ? 'id="splitPrimaryCatSelect"' : ''} class="${isPrimary ? '' : 'split-cat-select'} form-select" onchange="onSplitCategoryChange(this, ${index})">
                    ${categoryOptionsHtml}
                </select>
                <select ${isPrimary ? 'id="splitPrimarySubSelect"' : ''} class="${isPrimary ? '' : 'split-subcat-select'} split-sub-dropdown form-select" ${isPrimary ? 'onchange="syncPrimaryCategoryDropdown()"' : ''}>
                </select>
            </div>
            <div class="split-duration-bar">
                <div class="split-unit-box" title="Exact Hours">
                    <input type="number" min="0" max="999" value="0" oninput="syncSplitInput(this, ${index}, 'duration')" class="split-hrs-input">
                    <span class="split-unit-label">hrs</span>
                </div>
                <div class="split-unit-box" title="Exact Minutes">
                    <input type="number" min="0" max="59" value="0" oninput="syncSplitInput(this, ${index}, 'duration')" class="split-mins-input">
                    <span class="split-unit-label">mins</span>
                </div>
                <div class="split-unit-box" title="Percentage">
                    <input type="number" min="0" max="100" step="0.1" value="${Number(item.percentage.toFixed(1))}" data-exact-pct="${item.percentage}" oninput="syncSplitInput(this, ${index}, 'pct')" class="split-pct-input">
                    <span class="split-unit-label">%</span>
                </div>
            </div>
            <input type="range" min="0" max="100" step="0.1" value="${item.percentage}" oninput="syncSplitInput(this, ${index}, 'slider')" class="split-slider">
        `;
        container.appendChild(row);

        const catSel = isPrimary ? document.getElementById('splitPrimaryCatSelect') : row.querySelector('.split-cat-select');
        const subSel = isPrimary ? document.getElementById('splitPrimarySubSelect') : row.querySelector('.split-subcat-select');
        catSel.value = item.categoryId;
        populateSubcategorySelect(subSel, item.categoryId, item.subcategoryId);
    });

    document.querySelectorAll('#dynamicSplitRows .split-pct-input').forEach((inp, idx) => {
        window.syncSplitInput(inp, idx, 'init');
    });

    updateSplitMath();
}

function addLogSplitRow() {
    const current = readLogSplitRowsState();
    const fallbackCat = appData.categories[0] ? appData.categories[0].id : '';
    current.push({ categoryId: fallbackCat, subcategoryId: 'sub_general', percentage: 0 });
    rebuildSplitRows(current);
}

function removeLogSplitRow(index) {
    const current = readLogSplitRowsState();
    if (current.length <= 1) return;
    current.splice(index, 1);
    rebuildSplitRows(current);
    if (index === 0) syncPrimaryCategoryDropdown();
}

function updateSplitMath() {
    const pctInputs = document.querySelectorAll('#dynamicSplitRows .split-pct-input');
    let totalAssigned = 0;
    pctInputs.forEach(input => {
        totalAssigned += parseFloat(input.dataset.exactPct ?? input.value) || 0;
    });

    const isSplitEnabled = document.getElementById('enableSplitToggle').checked;
    if (!isSplitEnabled) {
        totalAssigned = 100;
    }

    const remainder = 100 - totalAssigned;
    const roundedRemainder = Math.abs(remainder) < 0.05 ? 0 : Number(remainder.toFixed(1));
    const totalMins = getLogBlockDurationMins();
    const remHrs = (totalMins * Math.max(0, remainder) / 100) / 60;

    const label = document.getElementById('bufferRemainderLabel');
    if (!label) return;

    label.classList.remove('danger', 'warning', 'ok');
    if (roundedRemainder < 0) {
        label.innerText = `${roundedRemainder}% (Over 100%!)`;
        label.classList.add('danger');
    } else if (roundedRemainder === 0) {
        label.innerText = `0 hrs (0%) ✓`;
        label.classList.add('ok');
    } else {
        label.innerText = totalMins > 0
            ? `${formatHours(remHrs)} (${roundedRemainder}%)`
            : `${roundedRemainder}%`;
        label.classList.add('warning');
    }
}

// ==========================================================================
// UNLIMITED (N) SPLIT ENGINE — TEMPLATE BLOCK BUILDER
// ==========================================================================

function getTemplateBlockDurationMins() {
    const start = document.getElementById('blockStartTime').value;
    const end = document.getElementById('blockEndTime').value;
    return getBlockDurationMins(start, end);
}

function readBlockSplitRowsState() {
    const rows = Array.from(document.querySelectorAll('#dynamicBlockSplitRows .split-row-card'));
    return rows.map((row, idx) => {
        const catSel = idx === 0
            ? document.getElementById('blockSplitPrimaryCatSelect')
            : row.querySelector('.block-split-cat-select');
        const subSel = idx === 0
            ? document.getElementById('blockSplitPrimarySubSelect')
            : row.querySelector('.block-split-subcat-select');
        const pctInp = row.querySelector('.block-split-pct-input');
        return {
            categoryId: catSel ? catSel.value : (appData.categories[0] ? appData.categories[0].id : ''),
            subcategoryId: subSel ? subSel.value : 'sub_general',
            percentage: parseFloat(pctInp ? (pctInp.dataset.exactPct ?? pctInp.value) : 0) || 0
        };
    });
}

function rebuildBlockSplitRows(presetSplits = null) {
    const container = document.getElementById('dynamicBlockSplitRows');
    if (!container) return;
    container.innerHTML = '';

    const primaryCatId = document.getElementById('blockCategorySelect').value;
    const primarySubId = document.getElementById('blockSubcategorySelect')
        ? document.getElementById('blockSubcategorySelect').value
        : 'sub_general';
    const fallbackCatId = appData.categories[0] ? appData.categories[0].id : primaryCatId;

    let rowsData;
    if (Array.isArray(presetSplits) && presetSplits.length > 0) {
        rowsData = presetSplits.map(s => ({
            categoryId: appData.categories.some(c => c.id === s.categoryId) ? s.categoryId : fallbackCatId,
            subcategoryId: s.subcategoryId || 'sub_general',
            percentage: parseFloat(s.percentage) || 0
        }));
    } else {
        rowsData = [
            { categoryId: primaryCatId, subcategoryId: primarySubId, percentage: 50 },
            { categoryId: fallbackCatId, subcategoryId: 'sub_general', percentage: 50 }
        ];
    }

    const countBadge = document.getElementById('blockSplitCountBadge');
    if (countBadge) countBadge.innerText = String(rowsData.length);

    let categoryOptionsHtml = '';
    appData.categories.forEach(cat => {
        categoryOptionsHtml += `<option value="${cat.id}">${escapeHtml(cat.name)}</option>`;
    });

    window.onBlockSplitCategoryChange = function(selectEl, index) {
        const row = selectEl.closest('.split-row-card');
        const subSelect = row ? row.querySelector('.block-split-sub-dropdown') : null;
        if (subSelect) {
            populateSubcategorySelect(subSelect, selectEl.value);
        }
        if (index === 0) {
            syncBlockPrimaryCategoryDropdown();
        }
    };

    window.syncBlockSplitInput = function(sourceElement, index, mode = 'pct') {
        const sliders = document.querySelectorAll('#dynamicBlockSplitRows .block-split-slider');
        const pctInputs = document.querySelectorAll('#dynamicBlockSplitRows .block-split-pct-input');
        const hrsInputs = document.querySelectorAll('#dynamicBlockSplitRows .block-split-hrs-input');
        const minsInputs = document.querySelectorAll('#dynamicBlockSplitRows .block-split-mins-input');
        const timeLabels = document.querySelectorAll('#dynamicBlockSplitRows .block-split-time-label');
        if (!pctInputs[index]) return;

        const totalMins = getTemplateBlockDurationMins();
        let exactPct = 0;
        let allocatedMins = 0;

        if (mode === 'duration') {
            const h = Math.max(0, parseInt(hrsInputs[index].value, 10) || 0);
            const m = Math.max(0, parseInt(minsInputs[index].value, 10) || 0);
            allocatedMins = h * 60 + m;
            if (totalMins > 0) {
                if (allocatedMins > totalMins) allocatedMins = totalMins;
                exactPct = (allocatedMins / totalMins) * 100;
            } else {
                exactPct = 0;
            }
            sliders[index].value = exactPct.toFixed(2);
            pctInputs[index].value = Number(exactPct.toFixed(1));
            pctInputs[index].dataset.exactPct = exactPct;
            hrsInputs[index].value = Math.floor(allocatedMins / 60);
            minsInputs[index].value = allocatedMins % 60;
        } else {
            let val = parseFloat(sourceElement ? (sourceElement.dataset.exactPct ?? sourceElement.value) : pctInputs[index].value) || 0;
            if (sourceElement && mode !== 'init') {
                val = parseFloat(sourceElement.value) || 0;
            }
            if (val < 0) val = 0;
            if (val > 100) val = 100;
            exactPct = val;

            sliders[index].value = exactPct;
            pctInputs[index].value = Number(exactPct.toFixed(1));
            pctInputs[index].dataset.exactPct = exactPct;

            allocatedMins = Math.round(totalMins * (exactPct / 100));
            if (hrsInputs[index] && minsInputs[index]) {
                hrsInputs[index].value = Math.floor(allocatedMins / 60);
                minsInputs[index].value = allocatedMins % 60;
            }
        }

        timeLabels[index].innerText = `≈ ${formatHours(allocatedMins / 60)}`;
        updateBlockSplitMath();
    };

    const canRemove = rowsData.length > 1;

    rowsData.forEach((item, index) => {
        const isPrimary = index === 0;
        const row = document.createElement('div');
        row.className = `split-row-card ${isPrimary ? 'primary' : ''}`;
        row.innerHTML = `
            <div class="split-row-top">
                <span>${isPrimary ? 'Category #1 (Primary)' : `Split #${index + 1}`}</span>
                <div class="split-row-top-right">
                    <span class="block-split-time-label font-mono">≈ 0 hrs</span>
                    ${canRemove ? `<button type="button" onclick="removeBlockSplitRow(${index})" class="btn-split-remove" title="Remove split">✕</button>` : ''}
                </div>
            </div>
            <div class="split-row-selects">
                <select ${isPrimary ? 'id="blockSplitPrimaryCatSelect"' : ''} class="${isPrimary ? '' : 'block-split-cat-select'} form-select" onchange="onBlockSplitCategoryChange(this, ${index})">
                    ${categoryOptionsHtml}
                </select>
                <select ${isPrimary ? 'id="blockSplitPrimarySubSelect"' : ''} class="${isPrimary ? '' : 'block-split-subcat-select'} block-split-sub-dropdown form-select" ${isPrimary ? 'onchange="syncBlockPrimaryCategoryDropdown()"' : ''}>
                </select>
            </div>
            <div class="split-duration-bar">
                <div class="split-unit-box" title="Exact Hours">
                    <input type="number" min="0" max="999" value="0" oninput="syncBlockSplitInput(this, ${index}, 'duration')" class="block-split-hrs-input">
                    <span class="split-unit-label">hrs</span>
                </div>
                <div class="split-unit-box" title="Exact Minutes">
                    <input type="number" min="0" max="59" value="0" oninput="syncBlockSplitInput(this, ${index}, 'duration')" class="block-split-mins-input">
                    <span class="split-unit-label">mins</span>
                </div>
                <div class="split-unit-box" title="Percentage">
                    <input type="number" min="0" max="100" step="0.1" value="${Number(item.percentage.toFixed(1))}" data-exact-pct="${item.percentage}" oninput="syncBlockSplitInput(this, ${index}, 'pct')" class="block-split-pct-input">
                    <span class="split-unit-label">%</span>
                </div>
            </div>
            <input type="range" min="0" max="100" step="0.1" value="${item.percentage}" oninput="syncBlockSplitInput(this, ${index}, 'slider')" class="block-split-slider split-slider">
        `;
        container.appendChild(row);

        const catSel = isPrimary ? document.getElementById('blockSplitPrimaryCatSelect') : row.querySelector('.block-split-cat-select');
        const subSel = isPrimary ? document.getElementById('blockSplitPrimarySubSelect') : row.querySelector('.block-split-subcat-select');
        catSel.value = item.categoryId;
        populateSubcategorySelect(subSel, item.categoryId, item.subcategoryId);
    });

    document.querySelectorAll('#dynamicBlockSplitRows .block-split-pct-input').forEach((inp, idx) => {
        window.syncBlockSplitInput(inp, idx, 'init');
    });

    updateBlockSplitMath();
}

function addBlockSplitRow() {
    const current = readBlockSplitRowsState();
    const fallbackCat = appData.categories[0] ? appData.categories[0].id : '';
    current.push({ categoryId: fallbackCat, subcategoryId: 'sub_general', percentage: 0 });
    rebuildBlockSplitRows(current);
}

function removeBlockSplitRow(index) {
    const current = readBlockSplitRowsState();
    if (current.length <= 1) return;
    current.splice(index, 1);
    rebuildBlockSplitRows(current);
    if (index === 0) syncBlockPrimaryCategoryDropdown();
}

function updateBlockSplitMath() {
    const pctInputs = document.querySelectorAll('#dynamicBlockSplitRows .block-split-pct-input');
    let totalAssigned = 0;
    pctInputs.forEach(input => {
        totalAssigned += parseFloat(input.dataset.exactPct ?? input.value) || 0;
    });

    const toggle = document.getElementById('enableBlockSplitToggle');
    if (!toggle || !toggle.checked) {
        totalAssigned = 100;
    }

    const remainder = 100 - totalAssigned;
    const roundedRemainder = Math.abs(remainder) < 0.05 ? 0 : Number(remainder.toFixed(1));
    const totalMins = getTemplateBlockDurationMins();
    const remHrs = (totalMins * Math.max(0, remainder) / 100) / 60;

    const label = document.getElementById('blockBufferRemainderLabel');
    if (!label) return;

    label.classList.remove('danger', 'warning', 'ok');
    if (roundedRemainder < 0) {
        label.innerText = `${roundedRemainder}% (Over 100%!)`;
        label.classList.add('danger');
    } else if (roundedRemainder === 0) {
        label.innerText = `0 hrs (0%) ✓`;
        label.classList.add('ok');
    } else {
        label.innerText = totalMins > 0
            ? `${formatHours(remHrs)} (${roundedRemainder}%)`
            : `${roundedRemainder}%`;
        label.classList.add('warning');
    }
}

// ==========================================================================
// UNIFIED 4-LAYER RECURSIVE CHECKLIST RENDERERS (TODAY & FULL MODAL)
// ==========================================================================

function renderBlockDraftChecklist() {
    const container = document.getElementById('blockDraftChecklistContainer');
    const collapseBtn = document.getElementById('toggleBlockChecklistCollapseBtn');
    const countBadge = document.getElementById('blockDraftChecklistCount');
    if (!container) return;
    container.innerHTML = '';

    const hasItems = Array.isArray(currentBlockDraftChecklist) && currentBlockDraftChecklist.length > 0;
    const leafCount = hasItems ? countTreeLeaves(currentBlockDraftChecklist) : 0;

    if (countBadge) {
        countBadge.innerText = hasItems ? `(${leafCount})` : '(Optional — supports + Sub)';
    }
    if (collapseBtn) {
        collapseBtn.classList.toggle('hidden', !hasItems);
        if (hasItems) {
            collapseBtn.innerText = isBlockDraftChecklistCollapsed
                ? `▸ Expand (${leafCount})`
                : '▾ Collapse';
        }
    }

    if (hasItems) {
        container.classList.toggle('hidden', Boolean(isBlockDraftChecklistCollapsed));
        container.innerHTML = renderDraftChecklistTreeHtml(currentBlockDraftChecklist, {
            onAddSub: 'openChecklistEntryBoxForParent',
            onToggleDisc: 'toggleDraftChecklistDiscipline',
            onMuteSubs: 'toggleDraftBlockSubItemsMute',
            onEdit: 'openChecklistEntryBox',
            onDelete: 'deleteDraftChecklistItem',
            showSchedule: false,
            scopeKey: 'draft:block',
            draftLayer: 'draft:block'
        }, 0);
    } else {
        isBlockDraftChecklistCollapsed = false;
        container.classList.remove('hidden');
    }

    if (typeof updateChecklistClipboardUI === 'function') {
        updateChecklistClipboardUI();
    }
}

// Keeps items in natural order & prevents checked items from vanishing under your finger
function selectVisibleCardRootNodes(rootEvals, maxVisible = 5, touchedKeyFn = null) {
    const isTouched = (ev) => Boolean(touchedKeyFn && sessionTouchedChecklistKeys.has(touchedKeyFn(ev)));

    const slipped = rootEvals.filter(ev => ev.isSlipped);
    const incomplete = rootEvals.filter(ev => !ev.isSlipped && !ev.isDone);
    const cleanAvoidLeaves = rootEvals.filter(ev => !ev.isSlipped && ev.isLeaf && ev.kind === 'avoid');
    const doneFlatDo = rootEvals.filter(ev => ev.isLeaf && ev.kind === 'do' && ev.isDone);
    const doneFlatDoCount = doneFlatDo.length;

    const actionable = [...slipped, ...incomplete, ...cleanAvoidLeaves];
    const allCardComplete = actionable.length === 0;
    const anyTouched = rootEvals.some(isTouched);

    // If everything was already done before this session, show compact completion banner
    if (allCardComplete && !anyTouched) {
        return {
            visibleRoots: [],
            hiddenCount: 0,
            doneFlatDoCount,
            allCardComplete: true,
            showBannerWithItems: false
        };
    }

    // Small cards (<= maxVisible): keep every item in its exact original order (zero jumping)
    if (rootEvals.length <= maxVisible) {
        return {
            visibleRoots: rootEvals,
            hiddenCount: 0,
            doneFlatDoCount,
            allCardComplete,
            showBannerWithItems: allCardComplete && anyTouched
        };
    }

    // Larger cards: prioritize slipped -> incomplete -> clean avoid -> recently touched -> done parents -> other done,
    // then restore original order so rows never teleport when ticked
    const indexed = rootEvals.map((ev, idx) => ({ ev, idx }));
    const priorityScore = (ev) => {
        if (ev.isSlipped) return 0;
        if (!ev.isDone) return 1;
        if (ev.isLeaf && ev.kind === 'avoid') return 2;
        if (isTouched(ev)) return 3;
        if (!ev.isLeaf && ev.isDone) return 4;
        return 5;
    };

    const picked = [...indexed]
        .sort((a, b) => (priorityScore(a.ev) - priorityScore(b.ev)) || (a.idx - b.idx))
        .slice(0, maxVisible)
        .sort((a, b) => a.idx - b.idx)
        .map(x => x.ev);

    const hiddenCount = Math.max(0, rootEvals.length - picked.length);

    return {
        visibleRoots: picked,
        hiddenCount,
        doneFlatDoCount,
        allCardComplete,
        showBannerWithItems: allCardComplete && anyTouched
    };
}

function renderTodayChecklists() {
    return preserveScrollPosition(() => {
    const container = document.getElementById('todayChecklistContainer');
    const titleEl = document.getElementById('todayChecklistTitle');
    const subEl = document.getElementById('checklistTemplateSub');
    const countEl = document.getElementById('checklistProgressCount');
    if (!container) return;

    ensureChecklistCollections(appData);
    container.innerHTML = '';

    const now = new Date();
    const todayStr = getLocalDateKey(now);
    const viewDateStr = getEffectiveViewDateStr();
    const isViewingToday = (viewDateStr === todayStr);

    if (titleEl) {
        titleEl.innerText = isViewingToday
            ? "✅ Today's Checklists"
            : `✅ Checklists • ${formatDateKeyReadable(viewDateStr)}`;
    }

    const tplId = appData.dayMappings[viewDateStr];
    const tpl = tplId ? appData.templates.find(t => t.id === tplId) : null;
    const dueActionTasks = getActionTasksForChecklistDate(viewDateStr);
    const surfacedTaskIds = new Set(dueActionTasks.map(x => x.task.id));
    const adHocItems = getAdHocChecklistsForDate(viewDateStr).filter(
        it => !(it.sourceTaskId && surfacedTaskIds.has(it.sourceTaskId))
    );
    const activePacks = getActivePacksForDate(viewDateStr);
    const skippedPacks = getSkippedPacksForDate(viewDateStr);

    // Aggregate leaf checkbox totals across all 4 layers (parent bonus entries score in Discipline without inflating checkbox count)
    const allChecks = getAllChecklistsForDate(viewDateStr).filter(x => !x.isParentScore);
    const totalItems = allChecks.length;
    const completedItems = allChecks.filter(x => x.isDone).length;
    const slippedCount = allChecks.filter(x => x.isSlipped).length;

    if (countEl) {
        countEl.innerText = slippedCount > 0
            ? `${completedItems} / ${totalItems} • ⚠️ ${slippedCount} Slip`
            : `${completedItems} / ${totalItems} Done`;
    }

    if (subEl) {
        const subParts = [];
        if (dueActionTasks.length > 0) subParts.push(`${dueActionTasks.length} due task${dueActionTasks.length === 1 ? '' : 's'}`);
        if (tpl) subParts.push(`Template: <strong style="color:#fff;">${escapeHtml(tpl.name)}</strong>`);
        if (activePacks.length > 0) subParts.push(`${activePacks.length} active pack${activePacks.length === 1 ? '' : 's'}`);
        if (adHocItems.length > 0) subParts.push(`${adHocItems.length} quick check${adHocItems.length === 1 ? '' : 's'}`);
        subEl.innerHTML = subParts.length > 0
            ? `${subParts.join(' • ')} (${viewDateStr})`
            : `No checklists scheduled for ${viewDateStr}. Click <strong>+ Quick Check</strong> to add one on the go.`;
    }

    const MAX_CARD_VISIBLE = 5;
    let cardsRendered = 0;

    // ------------------------------------------------------------------
    // LAYER 0: AUTO-SURFACED DUE & OVERDUE ACTION TASKS (RECURSIVE)
    // ------------------------------------------------------------------
    if (dueActionTasks.length > 0) {
        cardsRendered++;
        let totalTaskLeaves = 0;
        let doneTaskLeaves = 0;
        dueActionTasks.forEach(entry => {
            if (entry.evalNode) {
                totalTaskLeaves += entry.evalNode.totalLeaves;
                doneTaskLeaves += entry.evalNode.doneLeaves;
            } else {
                totalTaskLeaves += 1;
                if (entry.isDone) doneTaskLeaves += 1;
            }
        });

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', '#f43f5e');
        box.style.borderColor = 'rgba(244, 63, 94, 0.58)';
        box.style.backgroundColor = 'rgba(244, 63, 94, 0.08)';

        const itemsHtml = dueActionTasks
            .map(entry => renderActionTaskTreeRowHtml(entry, viewDateStr, `today:${viewDateStr}`, true))
            .join('');

        box.innerHTML = `
            <div class="checklist-cat-header">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                        <span class="color-dot" style="background-color: #f43f5e"></span>
                        <span>🔥 Due &amp; Overdue Action Tasks</span>
                        <span class="pack-rule-badge">Auto-Surfaced</span>
                    </div>
                    <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">Synced with Tasks tab • Counts in Discipline</div>
                </div>
                <span class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; flex-shrink:0;">
                    ${doneTaskLeaves}/${totalTaskLeaves}
                </span>
            </div>
            <div class="stack-sm">
                ${itemsHtml}
            </div>
        `;
        container.appendChild(box);
    }

    // ------------------------------------------------------------------
    // LAYER 1: ON-THE-GO QUICK CHECKS CARD (RECURSIVE + DRAGGABLE)
    // ------------------------------------------------------------------
    if (adHocItems.length > 0) {
        cardsRendered++;
        const adHocEvals = adHocItems.map(it => evaluateChecklistTreeNode(it, {
            mode: 'boolean',
            dateStr: viewDateStr,
            parentCounted: true
        }));
        const totalAdHocLeaves = adHocEvals.reduce((s, e) => s + e.totalLeaves, 0);
        const doneAdHocLeaves = adHocEvals.reduce((s, e) => s + e.doneLeaves, 0);

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', '#22d3ee');
        box.style.borderColor = 'rgba(34, 211, 238, 0.55)';
        box.style.backgroundColor = 'rgba(34, 211, 238, 0.08)';

        const itemsHtml = renderLiveChecklistTreeHtml(adHocEvals, {
            layer: 'adhoc',
            refA: viewDateStr,
            refB: '',
            dateStr: viewDateStr,
            scopeKey: `today:adhoc:${viewDateStr}`,
            showAddSub: true,
            showEdit: true,
            showDelete: true,
            showAdHocDiscToggle: true,
            sortableRoots: true,
            sortableChildren: true
        }, 0);

        box.innerHTML = `
            <div class="checklist-cat-header">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                        <span class="color-dot" style="background-color: #22d3ee"></span>
                        <span>⚡ Quick Checks</span>
                        <span class="pack-rule-badge">On-the-Go</span>
                    </div>
                    <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">Pinned to ${escapeHtml(viewDateStr)} • Drag ⋮⋮ to reorder</div>
                </div>
                <span class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; flex-shrink:0;">
                    ${doneAdHocLeaves}/${totalAdHocLeaves}
                </span>
            </div>
            <div class="stack-sm" data-sub-layer="adhoc" data-ref-a="${viewDateStr}" data-ref-b="" data-parent-id="">
                ${itemsHtml}
            </div>
        `;
        container.appendChild(box);
    }

    // ------------------------------------------------------------------
    // LAYER 2: INDEPENDENT CHECKLIST PACKS ACTIVE ON viewDateStr (RECURSIVE)
    // ------------------------------------------------------------------
    activePacks.forEach(pack => {
        const activeRoots = getActiveItemsForPackOnDate(pack, viewDateStr);
        if (activeRoots.length === 0) return;
        cardsRendered++;

        const rootEvals = activeRoots
            .map(chk => evaluateChecklistTreeNode(chk, {
                mode: 'dated',
                dateStr: viewDateStr,
                pack,
                parentCounted: true,
                inheritedSchedule: pack.schedule
            }))
            .filter(ev => !ev.isIgnored);
        const ignoredEntries = collectIgnoredItemsInTree(activeRoots, viewDateStr);

        const totalLeafCount = rootEvals.reduce((s, e) => s + e.totalLeaves, 0);
        const doneLeafCount = rootEvals.reduce((s, e) => s + e.doneLeaves, 0);
        const { visibleRoots, hiddenCount, doneFlatDoCount, allCardComplete, showBannerWithItems } = selectVisibleCardRootNodes(
            rootEvals,
            MAX_CARD_VISIBLE,
            (ev) => `pack:${pack.id}::${ev.item.id}:${viewDateStr}`
        );

        const packColor = pack.color || '#10b981';
        const isPinned = isPackPinnedOnDate(pack, viewDateStr);
        const ruleBadge = isPinned ? '📌 Pinned' : formatPackScheduleSummary(pack);

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', packColor);
        box.style.borderColor = `${packColor}88`;
        box.style.backgroundColor = `${packColor}16`;

        let bodyHtml = '';
        if (rootEvals.length === 0 && ignoredEntries.length > 0) {
            bodyHtml = `<div class="checklist-ignored-banner">⊘ All items ignored for ${escapeHtml(viewDateStr)}</div>`;
        } else if (allCardComplete && !showBannerWithItems) {
            bodyHtml = `<div class="checklist-done-banner">✅ All ${totalLeafCount} checks done!</div>`;
        } else {
            if (showBannerWithItems) {
                bodyHtml += `<div class="checklist-done-banner">✅ All ${totalLeafCount} checks done!</div>`;
            }
            bodyHtml += renderLiveChecklistTreeHtml(visibleRoots, {
                layer: 'pack',
                refA: pack.id,
                refB: '',
                dateStr: viewDateStr,
                scopeKey: `today:pack:${pack.id}:${viewDateStr}`,
                pack,
                inheritedSchedule: pack.schedule,
                showAddSub: true,
                showEdit: true,
                showDelete: true
            }, 0);
        }
        bodyHtml += renderIgnoredItemsStripHtml(ignoredEntries, 'pack', pack.id, '', viewDateStr);

        let footerText = `View all & reorder (${totalLeafCount})`;
        if (hiddenCount > 0 && doneFlatDoCount > 0) {
            footerText = `View all ${totalLeafCount} checks (+${hiddenCount} more, ${doneFlatDoCount} done)`;
        } else if (hiddenCount > 0) {
            footerText = `View all ${totalLeafCount} checks (+${hiddenCount} more)`;
        } else if (doneFlatDoCount > 0) {
            footerText = `View all ${totalLeafCount} checks (${doneFlatDoCount} completed)`;
        }

        const showFooterBtn = hiddenCount > 0 || doneFlatDoCount > 0 || rootEvals.length > 1 || allCardComplete;
        const totalInPack = countTreeLeaves(pack.items || []);
        const activeSubNote = totalInPack > totalLeafCount
            ? `${totalLeafCount} of ${totalInPack} checks active today`
            : 'Independent Pack';

        box.innerHTML = `
            <div class="checklist-cat-header">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                        <span class="color-dot" style="background-color: ${packColor}"></span>
                        <span>📋 ${escapeHtml(pack.name)}</span>
                        <span class="pack-rule-badge">${escapeHtml(ruleBadge)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.5rem; margin-top:0.25rem; flex-wrap:wrap;">
                        <span class="font-mono" style="font-size:0.72rem; color:var(--text-secondary);">${escapeHtml(activeSubNote)}</span>
                        <button type="button" onclick="skipPackOnDate('${pack.id}', '${viewDateStr}')" class="btn btn-secondary btn-sm" style="padding:0.12rem 0.45rem; font-size:0.7rem;" title="Skip this pack on ${viewDateStr} without deleting the schedule">Skip day</button>
                    </div>
                </div>
                <button type="button" onclick="openPackChecklistModal('${pack.id}')"
                    title="Open full checklist"
                    class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; cursor:pointer; flex-shrink:0;">
                    ${doneLeafCount}/${totalLeafCount}
                </button>
            </div>
            <div class="stack-sm">
                ${bodyHtml}
            </div>
            ${showFooterBtn ? `
                <button type="button" onclick="openPackChecklistModal('${pack.id}')" class="checklist-more-btn">
                    <span>${escapeHtml(footerText)}</span>
                    <span>↗</span>
                </button>
            ` : ''}
        `;
        container.appendChild(box);
    });

    // ------------------------------------------------------------------
    // LAYER 3: TEMPLATE BLOCK CHECKLISTS (RECURSIVE)
    // ------------------------------------------------------------------
    if (tpl) {
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        const sortedBlocks = [...(tpl.blocks || [])].sort((a, b) => a.start.localeCompare(b.start));

        sortedBlocks.forEach(block => {
            if (!block.checklist || block.checklist.length === 0) return;
            cardsRendered++;

            const isActive = isViewingToday && isBlockLiveNow(block.start, block.end, currentMinutes);

            const cat = appData.categories.find(c => c.id === block.categoryId) || {
                id: block.categoryId,
                name: 'Category',
                color: '#6366f1'
            };

            const rootEvals = block.checklist
                .map(chk => evaluateChecklistTreeNode(chk, {
                    mode: 'dated',
                    dateStr: viewDateStr,
                    parentCounted: true
                }))
                .filter(ev => !ev.isIgnored);
            const ignoredEntries = collectIgnoredItemsInTree(block.checklist, viewDateStr);

            const totalLeafCount = rootEvals.reduce((s, e) => s + e.totalLeaves, 0);
            const doneLeafCount = rootEvals.reduce((s, e) => s + e.doneLeaves, 0);
            const { visibleRoots, hiddenCount, doneFlatDoCount, allCardComplete, showBannerWithItems } = selectVisibleCardRootNodes(
                rootEvals,
                MAX_CARD_VISIBLE,
                (ev) => `template:${tpl.id}:${block.id}:${ev.item.id}:${viewDateStr}`
            );

            const box = document.createElement('div');
            box.className = `checklist-cat-box ${isActive ? 'live' : ''}`;
            box.style.setProperty('--item-accent', cat.color);
            if (!isActive) {
                box.style.borderColor = `${cat.color}88`;
                box.style.backgroundColor = `${cat.color}16`;
            }

            let bodyHtml = '';
            if (rootEvals.length === 0 && ignoredEntries.length > 0) {
                bodyHtml = `<div class="checklist-ignored-banner">⊘ All items ignored for ${escapeHtml(viewDateStr)}</div>`;
            } else if (allCardComplete && !showBannerWithItems) {
                bodyHtml = `<div class="checklist-done-banner">✅ All ${totalLeafCount} checks done!</div>`;
            } else {
                if (showBannerWithItems) {
                    bodyHtml += `<div class="checklist-done-banner">✅ All ${totalLeafCount} checks done!</div>`;
                }
                bodyHtml += renderLiveChecklistTreeHtml(visibleRoots, {
                    layer: 'template',
                    refA: tpl.id,
                    refB: block.id,
                    dateStr: viewDateStr,
                    scopeKey: `today:tpl:${tpl.id}:${block.id}:${viewDateStr}`,
                    tplId: tpl.id,
                    showAddSub: true,
                    showEdit: true,
                    showDelete: true
                }, 0);
            }
            bodyHtml += renderIgnoredItemsStripHtml(ignoredEntries, 'template', tpl.id, block.id, viewDateStr);

            let footerText = `View all & reorder (${totalLeafCount})`;
            if (hiddenCount > 0 && doneFlatDoCount > 0) {
                footerText = `View all ${totalLeafCount} checks (+${hiddenCount} more, ${doneFlatDoCount} done)`;
            } else if (hiddenCount > 0) {
                footerText = `View all ${totalLeafCount} checks (+${hiddenCount} more)`;
            } else if (doneFlatDoCount > 0) {
                footerText = `View all ${totalLeafCount} checks (${doneFlatDoCount} completed)`;
            }

            const showFooterBtn = hiddenCount > 0 || doneFlatDoCount > 0 || rootEvals.length > 1 || allCardComplete;

            box.innerHTML = `
                <div class="checklist-cat-header">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                            <span class="color-dot" style="background-color: ${cat.color}"></span>
                            <span>${escapeHtml(cat.name)}</span>
                            <span class="checklist-cat-block" style="font-weight:500; color:var(--text-secondary);">• ${escapeHtml(block.label)}</span>
                            ${isActive ? '<span class="live-pill">● LIVE NOW</span>' : ''}
                        </div>
                        <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">⏰ ${escapeHtml(formatBlockTimeLabel(block.start, block.end))}</div>
                    </div>
                    <button type="button" onclick="openBlockChecklistModal('${tpl.id}', '${block.id}')"
                        title="Open full checklist"
                        class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; cursor:pointer; flex-shrink:0;">
                        ${doneLeafCount}/${totalLeafCount}
                    </button>
                </div>
                <div class="stack-sm">
                    ${bodyHtml}
                </div>
                ${showFooterBtn ? `
                    <button type="button" onclick="openBlockChecklistModal('${tpl.id}', '${block.id}')" class="checklist-more-btn">
                        <span>${escapeHtml(footerText)}</span>
                        <span>↗</span>
                    </button>
                ` : ''}
            `;
            container.appendChild(box);
        });
    }

    // Skipped packs restoration strip
    if (skippedPacks.length > 0) {
        const skipBar = document.createElement('div');
        skipBar.className = 'date-chip-list';
        skipBar.style.gridColumn = '1 / -1';
        skippedPacks.forEach(p => {
            const chip = document.createElement('span');
            chip.className = 'specific-date-chip';
            chip.innerHTML = `<span>Skipped today: ${escapeHtml(p.name)}</span><button type="button" onclick="unskipPackOnDate('${p.id}', '${viewDateStr}')" title="Undo skip">↩ Undo</button>`;
            skipBar.appendChild(chip);
        });
        container.appendChild(skipBar);
    }

    if (cardsRendered === 0) {
        container.innerHTML += `<div class="empty-state" style="grid-column: 1 / -1;">No checklists for this date yet. Click <strong>+ Quick Check</strong> above, create a pack in <strong>Tasks ➔ 📋 Checklist Packs</strong>, or map a template in <strong>Calendar</strong>.</div>`;
    }

    syncIndeterminateCheckboxes(container);

    if (typeof activeChecklistModalState !== 'undefined' && activeChecklistModalState) {
        renderBlockChecklistModalContent();
    }
    });
}

function renderBlockChecklistModalContent() {
    if (!activeChecklistModalState) return;
    return preserveScrollPosition(() => {
    const viewDateStr = getEffectiveViewDateStr();
    const filter = activeChecklistModalState.filter || 'all';

    // Mode A: Independent Checklist Pack Modal
    if (activeChecklistModalState.mode === 'pack') {
        const packId = activeChecklistModalState.packId;
        const pack = (appData.checklistPacks || []).find(p => p.id === packId);
        if (!pack) {
            closeBlockChecklistModal();
            return;
        }

        const activeRoots = getActiveItemsForPackOnDate(pack, viewDateStr);
        const rootEvals = activeRoots
            .map(chk => evaluateChecklistTreeNode(chk, {
                mode: 'dated',
                dateStr: viewDateStr,
                pack,
                parentCounted: true,
                inheritedSchedule: pack.schedule
            }))
            .filter(ev => !ev.isIgnored);
        const ignoredEntries = collectIgnoredItemsInTree(activeRoots, viewDateStr);
        const ignoredStripHtml = renderIgnoredItemsStripHtml(ignoredEntries, 'pack', packId, '', viewDateStr);

        const totalLeaves = rootEvals.reduce((s, e) => s + e.totalLeaves, 0);
        const doneLeaves = rootEvals.reduce((s, e) => s + e.doneLeaves, 0);
        const pendingRootsCount = rootEvals.filter(e => !e.isDone || e.isSlipped).length;
        const doneRootsCount = rootEvals.length - pendingRootsCount;

        document.getElementById('chkModalDot').style.backgroundColor = pack.color || '#10b981';
        document.getElementById('chkModalTitle').innerText = `📋 ${pack.name}`;
        document.getElementById('chkModalSub').innerText = `${formatPackScheduleSummary(pack)} • ${viewDateStr} • Drag ⋮⋮ to reorder`;
        document.getElementById('chkModalProgressBadge').innerText = `${doneLeaves} / ${totalLeaves} Done`;

        const livePill = document.getElementById('chkModalLivePill');
        if (livePill) livePill.classList.add('hidden');

        const allBtn = document.getElementById('chkFilterAllBtn');
        const pendingBtn = document.getElementById('chkFilterPendingBtn');
        const doneBtn = document.getElementById('chkFilterDoneBtn');

        allBtn.innerText = `All (${rootEvals.length})`;
        pendingBtn.innerText = `Pending (${pendingRootsCount})`;
        doneBtn.innerText = `Done (${doneRootsCount})`;

        allBtn.classList.toggle('active', filter === 'all');
        pendingBtn.classList.toggle('active', filter === 'pending');
        doneBtn.classList.toggle('active', filter === 'done');

        const filtered = rootEvals.filter(ev => {
            if (filter === 'pending') return !ev.isDone || ev.isSlipped;
            if (filter === 'done') return ev.isDone && !ev.isSlipped;
            return true;
        });

        const listEl = document.getElementById('modalChecklistItemsList');
        if (filtered.length === 0) {
            const emptyMsg = (rootEvals.length === 0 && ignoredEntries.length > 0)
                ? `⊘ All items ignored for ${escapeHtml(viewDateStr)}.`
                : filter === 'pending'
                    ? '🎉 No pending or slipped items in this pack!'
                    : filter === 'done'
                        ? 'No items completed yet.'
                        : 'No active checklist items for this date.';
            listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>${ignoredStripHtml}`;
            return;
        }

        listEl.innerHTML = renderLiveChecklistTreeHtml(filtered, {
            layer: 'pack',
            refA: packId,
            refB: '',
            dateStr: viewDateStr,
            scopeKey: `modal:pack:${packId}:${viewDateStr}`,
            pack,
            inheritedSchedule: pack.schedule,
            showAddSub: true,
            showEdit: true,
            showDelete: true,
            sortableRoots: true,
            modalEditMode: true
        }, 0) + ignoredStripHtml;
        syncIndeterminateCheckboxes(listEl);
        return;
    }

    // Mode B: Template Block Checklist Modal
    const { tplId, blockId } = activeChecklistModalState;
    const tpl = appData.templates.find(t => t.id === tplId);
    const block = tpl && tpl.blocks ? tpl.blocks.find(b => b.id === blockId) : null;
    if (!block) {
        closeBlockChecklistModal();
        return;
    }

    const now = new Date();
    const todayStr = getLocalDateKey(now);
    const isViewingToday = (viewDateStr === todayStr);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const isActive = isViewingToday && isBlockLiveNow(block.start, block.end, currentMinutes);

    const cat = appData.categories.find(c => c.id === block.categoryId) || { name: 'Category', color: '#6366f1' };
    const checklist = block.checklist || [];

    const rootEvals = checklist
        .map(chk => evaluateChecklistTreeNode(chk, {
            mode: 'dated',
            dateStr: viewDateStr,
            parentCounted: true
        }))
        .filter(ev => !ev.isIgnored);
    const ignoredEntries = collectIgnoredItemsInTree(checklist, viewDateStr);
    const ignoredStripHtml = renderIgnoredItemsStripHtml(ignoredEntries, 'template', tplId, blockId, viewDateStr);

    const totalLeaves = rootEvals.reduce((s, e) => s + e.totalLeaves, 0);
    const doneLeaves = rootEvals.reduce((s, e) => s + e.doneLeaves, 0);
    const pendingRootsCount = rootEvals.filter(e => !e.isDone || e.isSlipped).length;
    const doneRootsCount = rootEvals.length - pendingRootsCount;

    document.getElementById('chkModalDot').style.backgroundColor = cat.color;
    document.getElementById('chkModalTitle').innerText = `${cat.name} • ${block.label}`;
    document.getElementById('chkModalSub').innerText = `⏰ ${formatBlockTimeLabel(block.start, block.end)} • ${viewDateStr} • Drag ⋮⋮ to reorder`;
    document.getElementById('chkModalProgressBadge').innerText = `${doneLeaves} / ${totalLeaves} Done`;

    const livePill = document.getElementById('chkModalLivePill');
    if (livePill) livePill.classList.toggle('hidden', !isActive);

    const allBtn = document.getElementById('chkFilterAllBtn');
    const pendingBtn = document.getElementById('chkFilterPendingBtn');
    const doneBtn = document.getElementById('chkFilterDoneBtn');

    allBtn.innerText = `All (${rootEvals.length})`;
    pendingBtn.innerText = `Pending (${pendingRootsCount})`;
    doneBtn.innerText = `Done (${doneRootsCount})`;

    allBtn.classList.toggle('active', filter === 'all');
    pendingBtn.classList.toggle('active', filter === 'pending');
    doneBtn.classList.toggle('active', filter === 'done');

    const filtered = rootEvals.filter(ev => {
        if (filter === 'pending') return !ev.isDone || ev.isSlipped;
        if (filter === 'done') return ev.isDone && !ev.isSlipped;
        return true;
    });

    const listEl = document.getElementById('modalChecklistItemsList');
    if (filtered.length === 0) {
        const emptyMsg = (rootEvals.length === 0 && ignoredEntries.length > 0)
            ? `⊘ All items ignored for ${escapeHtml(viewDateStr)}.`
            : filter === 'pending'
                ? '🎉 No pending or slipped items left in this block!'
                : filter === 'done'
                    ? 'No items checked off yet.'
                    : 'No checklist items in this block.';
        listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>${ignoredStripHtml}`;
        return;
    }

    listEl.innerHTML = renderLiveChecklistTreeHtml(filtered, {
        layer: 'template',
        refA: tplId,
        refB: blockId,
        dateStr: viewDateStr,
        scopeKey: `modal:tpl:${tplId}:${blockId}:${viewDateStr}`,
        tplId,
        showAddSub: true,
        showEdit: true,
        showDelete: true,
        sortableRoots: true,
        modalEditMode: true
    }, 0) + ignoredStripHtml;
    syncIndeterminateCheckboxes(listEl);
    });
}

// ==========================================================================
// LOG DETAILS INSPECTOR MODAL RENDERER
// ==========================================================================

function renderLogDetailModalContent() {
    if (!activeLogDetailId) return;
    const t = appData.tasks.find(x => x.id === activeLogDetailId);
    if (!t) {
        closeLogDetailModal();
        return;
    }

    const isPointInTime = (t.from === t.to);
    const f = new Date(t.from);
    const to = new Date(t.to);
    const totalHrs = isPointInTime ? 0 : Math.max(0, (to - f) / 3600000);

    const splits = Array.isArray(t.splits) && t.splits.length > 0
        ? t.splits.filter(s => (parseFloat(s.percentage) || 0) > 0)
        : [{ categoryId: t.categoryId, subcategoryId: t.subcategoryId || 'sub_general', percentage: 100 }];

    const primaryCat = appData.categories.find(c => c.id === (splits[0] ? splits[0].categoryId : t.categoryId))
        || { name: 'Unknown', color: '#71717a' };

    const allocatedPct = isPointInTime ? 100 : getTaskAllocatedPct(t);
    const allocatedHrs = totalHrs * (allocatedPct / 100);
    const unallocatedPct = Math.max(0, 100 - allocatedPct);
    const unallocatedHrs = Math.max(0, totalHrs - allocatedHrs);
    const hasUnallocated = !isPointInTime && unallocatedPct > 0.05 && Math.round(unallocatedHrs * 60) > 0;

    const card = document.getElementById('logDetailCard');
    if (card) card.style.borderTop = `4px solid ${primaryCat.color}`;

    document.getElementById('logDetailDot').style.backgroundColor = primaryCat.color;
    document.getElementById('logDetailTitle').innerText = t.title || t.note || 'Logged Entry';
    document.getElementById('logDetailTimeSub').innerText = isPointInTime
        ? `✓ Completed at ${formatLogTimestampRange(t.from, t.to)}`
        : `🕒 ${formatLogTimestampRange(t.from, t.to)} • Total Window: ${formatHours(totalHrs)}`;

    const statusBadge = document.getElementById('logDetailStatusBadge');
    if (isPointInTime) {
        statusBadge.innerText = 'Completed Task ✓';
    } else if (hasUnallocated) {
        statusBadge.innerText = `⏳ ${formatHours(unallocatedHrs)} Unallocated`;
    } else {
        statusBadge.innerText = `${formatHours(allocatedHrs)} Logged (100%)`;
    }

    const descEl = document.getElementById('logDetailDesc');
    const descText = (t.title && t.note) ? t.note : '';
    if (descText) {
        descEl.innerText = descText;
        descEl.classList.remove('hidden');
    } else {
        descEl.classList.add('hidden');
    }

    const barEl = document.getElementById('logDetailProgressBar');
    if (isPointInTime) {
        barEl.classList.add('hidden');
    } else {
        barEl.classList.remove('hidden');
        const segsHtml = splits.map(s => {
            const c = appData.categories.find(cat => cat.id === s.categoryId) || { color: '#6366f1' };
            return `<div class="stacked-split-seg" style="width:${Math.max(0, parseFloat(s.percentage) || 0)}%; background-color:${c.color};"></div>`;
        }).join('');
        const unallocSeg = hasUnallocated
            ? `<div class="stacked-split-seg is-unallocated" style="width:${unallocatedPct}%;"></div>`
            : '';
        barEl.innerHTML = segsHtml + unallocSeg;
    }

    const listEl = document.getElementById('logDetailSplitsList');
    listEl.innerHTML = '';

    splits.forEach((s, idx) => {
        const c = appData.categories.find(cat => cat.id === s.categoryId) || { name: 'Unknown', color: '#71717a' };
        const subs = getCategorySubcategories(c);
        const subObj = subs.find(sub => sub.id === (s.subcategoryId || 'sub_general')) || { name: 'General' };
        const pctVal = parseFloat(s.percentage) || 0;
        const hrsVal = totalHrs * (pctVal / 100);

        const row = document.createElement('div');
        row.className = 'detail-split-row';
        row.style.setProperty('--item-accent', c.color);
        row.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.55rem; min-width:0;">
                <span class="font-mono" style="font-size:0.76rem; color:var(--text-muted);">${idx + 1}.</span>
                <span class="color-dot" style="background-color:${c.color};"></span>
                <div style="min-width:0;">
                    <div style="font-weight:800; color:#fff; font-size:0.92rem;">${escapeHtml(c.name)} <span style="color:var(--text-muted); font-weight:600;">➔ ${escapeHtml(subObj.name)}</span></div>
                </div>
            </div>
            <div class="font-mono" style="font-size:0.88rem; font-weight:800; color:#fff; white-space:nowrap;">
                ${isPointInTime ? '100%' : `${formatHours(hrsVal)} <span style="color:var(--text-muted);">(${Number(pctVal.toFixed(1))}%)</span>`}
            </div>
        `;
        listEl.appendChild(row);
    });

    if (hasUnallocated) {
        const remCard = document.createElement('div');
        remCard.className = 'detail-unallocated-card';
        remCard.innerHTML = `
            <div>
                <div style="font-weight:800; font-size:0.9rem;">⏳ Unallocated Time (Still Free)</div>
                <div style="font-size:0.78rem; color:#fde68a; margin-top:0.15rem;">Not credited to Burned or Unassigned yet. Assign anytime below.</div>
            </div>
            <div class="font-mono" style="font-weight:800; font-size:0.95rem;">
                ${formatHours(unallocatedHrs)} (${Number(unallocatedPct.toFixed(1))}%)
            </div>
        `;
        listEl.appendChild(remCard);
    }

    const editBtn = document.getElementById('logDetailEditBtn');
    if (editBtn) {
        if (isPointInTime) {
            editBtn.classList.add('hidden');
        } else {
            editBtn.classList.remove('hidden');
            editBtn.innerText = hasUnallocated ? `✏️ Assign Remaining (${formatHours(unallocatedHrs)})` : '✏️ Edit Log & Splits';
            editBtn.onclick = () => {
                const targetId = t.id;
                closeAllModalsForNav();
                editLoggedTask(targetId);
            };
        }
    }
}

// ==========================================================================
// FULL TEMPLATE INSPECTOR MODAL RENDERER (TREE-AWARE)
// ==========================================================================

function renderTemplateDetailModalContent() {
    if (!activeTemplateDetailId) return;
    const tpl = appData.templates.find(t => t.id === activeTemplateDetailId);
    if (!tpl) {
        closeTemplateDetailModal();
        return;
    }

    const card = document.getElementById('tplDetailCard');
    if (card) card.style.borderTop = `4px solid ${tpl.color}`;

    document.getElementById('tplDetailDot').style.backgroundColor = tpl.color;
    document.getElementById('tplDetailTitle').innerText = tpl.name;

    const blocks = [...(tpl.blocks || [])].sort((a, b) => a.start.localeCompare(b.start));
    let totalScheduledMins = 0;
    const catTotalsMap = {};

    blocks.forEach(b => {
        const durMins = getBlockDurationMins(b.start, b.end);
        const durHrs = durMins / 60;
        const userSplits = Array.isArray(b.splits)
            ? b.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
            : [];

        if (userSplits.length > 0) {
            let blockAllocatedPct = 0;
            userSplits.forEach(s => {
                const pct = parseFloat(s.percentage) || 0;
                blockAllocatedPct += pct;
                catTotalsMap[s.categoryId] = (catTotalsMap[s.categoryId] || 0) + (durHrs * pct / 100);
            });
            totalScheduledMins += durMins * Math.min(1, blockAllocatedPct / 100);
        } else {
            totalScheduledMins += durMins;
            catTotalsMap[b.categoryId] = (catTotalsMap[b.categoryId] || 0) + durHrs;
        }
    });

    const totalScheduledHrs = totalScheduledMins / 60;
    const freeHrs = Math.max(0, 24 - totalScheduledHrs);
    document.getElementById('tplDetailSummaryBadge').innerText =
        `${formatHours(totalScheduledHrs)} planned • ${formatHours(freeHrs)} free / 24h`;

    const summaryEl = document.getElementById('tplDetailCatSummary');
    summaryEl.innerHTML = '';
    const catEntries = Object.entries(catTotalsMap).filter(([, hrs]) => Math.round(hrs * 60) > 0);
    if (catEntries.length > 0) {
        catEntries.forEach(([catId, hrs]) => {
            const c = appData.categories.find(x => x.id === catId) || { name: 'Category', color: '#6366f1' };
            const pill = document.createElement('span');
            pill.className = 'tpl-summary-pill';
            pill.innerHTML = `<span class="color-dot" style="background-color:${c.color}; width:0.7rem; height:0.7rem;"></span><span>${escapeHtml(c.name)}</span><span class="font-mono" style="color:var(--accent-cyan);">${formatHours(hrs)}</span>`;
            summaryEl.appendChild(pill);
        });
    }

    const listEl = document.getElementById('tplDetailBlocksList');
    listEl.innerHTML = '';

    if (blocks.length === 0) {
        listEl.innerHTML = `<div class="empty-state">No hourly schedule blocks added to this template yet.</div>`;
        return;
    }

    blocks.forEach(b => {
        const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Category', color: '#6366f1' };
        const subs = getCategorySubcategories(cat);
        const subObj = subs.find(s => s.id === (b.subcategoryId || 'sub_general')) || { name: 'General' };
        const durHrs = getBlockDurationMins(b.start, b.end) / 60;

        const userSplits = Array.isArray(b.splits)
            ? b.splits.filter(s => !s.isRemainder && (parseFloat(s.percentage) || 0) > 0)
            : [];
        const hasCustomSplits = userSplits.length > 1 || (userSplits.length === 1 && userSplits[0].percentage < 99.9);

        let splitsSectionHtml = '';
        if (hasCustomSplits) {
            const totalSplitPct = userSplits.reduce((sum, s) => sum + (parseFloat(s.percentage) || 0), 0);
            const remPct = Math.max(0, 100 - totalSplitPct);
            const remHrs = durHrs * (remPct / 100);

            const barSegs = userSplits.map(s => {
                const sc = appData.categories.find(x => x.id === s.categoryId) || { color: '#6366f1' };
                return `<div class="stacked-split-seg" style="width:${parseFloat(s.percentage) || 0}%; background-color:${sc.color};"></div>`;
            }).join('') + (remPct > 0.05 ? `<div class="stacked-split-seg is-unallocated" style="width:${remPct}%;"></div>` : '');

            const splitRowsHtml = userSplits.map(s => {
                const sc = appData.categories.find(x => x.id === s.categoryId) || { name: 'Category', color: '#6366f1' };
                const sSubs = getCategorySubcategories(sc);
                const sSub = sSubs.find(x => x.id === (s.subcategoryId || 'sub_general')) || { name: 'General' };
                const sPct = parseFloat(s.percentage) || 0;
                const sHrs = durHrs * (sPct / 100);
                return `
                    <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; font-size:0.84rem;">
                        <span style="display:flex; align-items:center; gap:0.45rem; color:#fff; font-weight:700;">
                            <span class="color-dot" style="background-color:${sc.color}; width:0.65rem; height:0.65rem;"></span>
                            ${escapeHtml(sc.name)} <span style="color:var(--text-muted); font-weight:600;">➔ ${escapeHtml(sSub.name)}</span>
                        </span>
                        <span class="font-mono" style="color:var(--text-secondary); font-weight:700;">${formatHours(sHrs)} (${Number(sPct.toFixed(1))}%)</span>
                    </div>
                `;
            }).join('');

            const remLine = remPct > 0.05
                ? `<div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; font-size:0.82rem; color:#fde68a; font-weight:700;">
                    <span>⏳ Unallocated Block Time</span>
                    <span class="font-mono">${formatHours(remHrs)} (${Number(remPct.toFixed(1))}%)</span>
                   </div>`
                : '';

            splitsSectionHtml = `
                <div class="tpl-detail-subbox">
                    <span class="tpl-detail-subbox-label">⚡ Category Splits (${userSplits.length})</span>
                    <div class="stacked-split-bar" style="height:0.55rem;">${barSegs}</div>
                    ${splitRowsHtml}
                    ${remLine}
                </div>
            `;
        }

        const checklist = Array.isArray(b.checklist) ? b.checklist : [];
        let checklistSectionHtml = '';
        if (checklist.length > 0) {
            const totalLeaves = countTreeLeaves(checklist);
            checklistSectionHtml = `
                <div class="tpl-detail-subbox">
                    <span class="tpl-detail-subbox-label">📋 Checklist (${totalLeaves} checks)</span>
                    ${renderReadonlyChecklistTreeHtml(checklist, { showSchedule: false, showStreaks: false }, 0)}
                </div>
            `;
        }

        const blockCard = document.createElement('div');
        blockCard.className = 'tpl-detail-block-card';
        blockCard.style.setProperty('--item-accent', cat.color);
        blockCard.innerHTML = `
            <div class="tpl-detail-block-head">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap;">
                        <span class="time-pill">${escapeHtml(formatBlockTimeLabel(b.start, b.end))}</span>
                        <span class="font-mono" style="font-size:0.82rem; font-weight:800; color:#d8b4fe;">${formatHours(durHrs)}</span>
                        <span style="font-size:0.98rem; font-weight:800; color:#fff;">${escapeHtml(b.label)}</span>
                    </div>
                    <div style="display:flex; align-items:center; gap:0.45rem; margin-top:0.35rem; font-size:0.84rem; color:var(--text-secondary);">
                        <span class="color-dot" style="background-color:${cat.color}; width:0.7rem; height:0.7rem;"></span>
                        <span>${escapeHtml(cat.name)} ➔ ${escapeHtml(subObj.name)}</span>
                    </div>
                </div>
                <button type="button" onclick="editBlockFromTemplateModal('${tpl.id}', '${b.id}')" class="btn btn-secondary btn-sm">Edit Block</button>
            </div>
            ${splitsSectionHtml}
            ${checklistSectionHtml}
        `;
        listEl.appendChild(blockCard);
    });
}

// ==========================================================================
// CATEGORY SUBCATEGORY BREAKDOWN MODAL (INTERACTIVE SVG DONUT + DETAIL BOX)
// ==========================================================================

let activeBreakdownModalCatId = null;
let activeModalPieMode = 'logged'; // 'logged' | 'planned'
let hoveredPieSubId = null;
let pinnedPieSubId = null;
let activePieModalState = null;

const SUB_PIE_PALETTE = [
    '#22d3ee', '#a855f7', '#10b981', '#f59e0b',
    '#f43f5e', '#3b82f6', '#ec4899', '#84cc16',
    '#14b8a6', '#f97316', '#8b5cf6', '#eab308',
    '#06b6d4', '#fb7185'
];

function polarToCartesian(cx, cy, radius, angleInDegrees) {
    const angleInRadians = (angleInDegrees - 90) * Math.PI / 180.0;
    return {
        x: cx + (radius * Math.cos(angleInRadians)),
        y: cy + (radius * Math.sin(angleInRadians))
    };
}

function describeSvgArc(cx, cy, radius, startAngle, endAngle) {
    const sweep = endAngle - startAngle;
    if (sweep >= 359.99) {
        return `M ${cx} ${(cy - radius).toFixed(2)} A ${radius} ${radius} 0 1 1 ${cx} ${(cy + radius).toFixed(2)} A ${radius} ${radius} 0 1 1 ${cx} ${(cy - radius).toFixed(2)}`;
    }
    const start = polarToCartesian(cx, cy, radius, startAngle);
    const end = polarToCartesian(cx, cy, radius, endAngle);
    const largeArcFlag = sweep > 180 ? 1 : 0;
    return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${radius} ${radius} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

function getCategoryLoggedHoursForTenure(catId) {
    let total = 0;
    const tStart = appData.tenure.start ? new Date(appData.tenure.start).getTime() : null;
    const tEnd = appData.tenure.end ? new Date(appData.tenure.end).getTime() : null;
    appData.tasks.forEach(t => {
        const f = new Date(t.from);
        const to = new Date(t.to);
        if (!isNaN(f) && !isNaN(to) && to > f) {
            const os = tStart ? Math.max(f.getTime(), tStart) : f.getTime();
            const oe = tEnd ? Math.min(to.getTime(), tEnd) : to.getTime();
            if (oe <= os) return;
            const hrs = (oe - os) / 3600000;
            if (Array.isArray(t.splits)) {
                t.splits.forEach(s => {
                    if (s.categoryId === catId) total += hrs * ((parseFloat(s.percentage) || 0) / 100);
                });
            } else if (t.categoryId === catId) {
                total += hrs;
            }
        }
    });
    return total;
}

function openCategoryBreakdownModal(catId) {
    activeBreakdownModalCatId = catId;
    hoveredPieSubId = null;
    pinnedPieSubId = null;

    const metrics = calculateMetrics();
    const loggedHrs = getCategoryLoggedHoursForTenure(catId);
    const plannedHrs = metrics.categoryBudgets[catId] || 0;
    activeModalPieMode = (loggedHrs <= 0.001 && plannedHrs > 0) ? 'planned' : 'logged';

    const modal = document.getElementById('categoryBreakdownModal');
    if (!modal) return;
    modal.classList.remove('hidden');
    renderCategoryBreakdownModalContent();

    if (typeof pushModalHistory === 'function') {
        pushModalHistory('categoryBreakdown');
    }
}

function closeCategoryBreakdownModal(fromPopState = false) {
    activeBreakdownModalCatId = null;
    hoveredPieSubId = null;
    pinnedPieSubId = null;
    activePieModalState = null;
    const modal = document.getElementById('categoryBreakdownModal');
    if (modal) modal.classList.add('hidden');

    if (!fromPopState && history.state && history.state.modal === 'categoryBreakdown') {
        history.back();
    }
}

function handleModalBackdropClick(e) {
    if (e.target && e.target.id === 'categoryBreakdownModal') {
        closeCategoryBreakdownModal();
    }
}

function switchModalPieMode(mode) {
    activeModalPieMode = mode;
    hoveredPieSubId = null;
    pinnedPieSubId = null;
    renderCategoryBreakdownModalContent();
}

function clearPieSliceSelection() {
    hoveredPieSubId = null;
    pinnedPieSubId = null;
    updatePieSelectionUI();
}

function updatePieSelectionUI(scrollToBar = false) {
    if (!activePieModalState) return;
    const { cat, subItems, chartTotal, mode } = activePieModalState;
    const activeId = hoveredPieSubId || pinnedPieSubId;
    const activeItem = activeId ? subItems.find(i => i.id === activeId) : null;

    document.querySelectorAll('#modalPieChartContainer .pie-slice-arc').forEach(pathEl => {
        const subId = pathEl.dataset.subId;
        const isMatch = activeItem && subId === activeItem.id;
        pathEl.classList.toggle('is-active', Boolean(isMatch));
        pathEl.classList.toggle('is-dimmed', Boolean(activeItem && !isMatch));
        pathEl.style.filter = isMatch ? `drop-shadow(0 0 7px ${activeItem.color})` : 'none';
    });

    const centerLabel = document.getElementById('modalPieCenterLabel');
    if (centerLabel) {
        if (activeItem) {
            const activeVal = Math.max(0, mode === 'logged' ? activeItem.logged : activeItem.planned);
            const sharePct = chartTotal > 0 ? ((activeVal / chartTotal) * 100).toFixed(1) : '0.0';
            centerLabel.innerHTML = `
                <span class="pie-center-sub" style="color:${activeItem.color};" title="${escapeHtml(activeItem.name)}">${escapeHtml(activeItem.name)}</span>
                <span class="font-mono pie-center-val">${formatHours(activeVal)}</span>
                <span class="font-mono pie-center-pct">${sharePct}% ${mode}</span>
            `;
        } else {
            centerLabel.innerHTML = `
                <span class="pie-center-sub">${mode === 'logged' ? 'Total Logged' : 'Total Planned'}</span>
                <span class="font-mono pie-center-val">${formatHours(chartTotal)}</span>
            `;
        }
    }

    const detailBox = document.getElementById('modalPieDetailBox');
    if (detailBox) {
        if (activeItem) {
            const activeVal = Math.max(0, mode === 'logged' ? activeItem.logged : activeItem.planned);
            const sharePct = chartTotal > 0 ? ((activeVal / chartTotal) * 100).toFixed(1) : '0.0';
            const diffHours = activeItem.planned - activeItem.logged;
            const diffMins = Math.round(diffHours * 60);

            let statusText = 'No hours allotted or logged yet.';
            if (activeItem.planned <= 0 && activeItem.logged > 0) {
                statusText = `Unplanned time: ${formatHours(activeItem.logged)} logged outside schedule.`;
            } else if (diffMins > 0) {
                statusText = `${formatHours(diffHours)} remaining out of ${formatHours(activeItem.planned)} allotted.`;
            } else if (diffMins < 0) {
                statusText = `Over allotted budget by ${formatHours(Math.abs(diffHours))}.`;
            } else if (activeItem.planned > 0) {
                statusText = 'Allotted budget fully logged ✓';
            }

            detailBox.classList.add('has-selection');
            detailBox.style.setProperty('--slice-accent', activeItem.color);
            detailBox.innerHTML = `
                <div class="pie-detail-header">
                    <div class="pie-detail-title">
                        <span class="color-dot" style="background-color:${activeItem.color}; flex-shrink:0;"></span>
                        <span>
                            <span class="pie-detail-cat-prefix">${escapeHtml(cat.name)} ➔ </span>${escapeHtml(activeItem.name)}
                        </span>
                    </div>
                    ${pinnedPieSubId ? `<button type="button" onclick="clearPieSliceSelection()" class="btn btn-secondary btn-sm" style="padding:0.15rem 0.45rem; font-size:0.7rem;">Reset</button>` : ''}
                </div>
                <div class="pie-detail-stats">
                    <div class="pie-detail-stat">
                        <span class="pie-detail-stat-label">Logged</span>
                        <span class="font-mono pie-detail-stat-value">${formatHours(activeItem.logged)}</span>
                    </div>
                    <div class="pie-detail-stat">
                        <span class="pie-detail-stat-label">Allotted</span>
                        <span class="font-mono pie-detail-stat-value">${formatHours(activeItem.planned)}</span>
                    </div>
                    <div class="pie-detail-stat">
                        <span class="pie-detail-stat-label">${mode === 'logged' ? 'Logged Share' : 'Planned Share'}</span>
                        <span class="font-mono pie-detail-stat-value" style="color:${activeItem.color};">${sharePct}%</span>
                    </div>
                </div>
                <div class="pie-detail-status">${statusText}</div>
            `;
        } else {
            detailBox.classList.remove('has-selection');
            detailBox.style.setProperty('--slice-accent', cat.color);
            detailBox.innerHTML = `
                <div class="pie-detail-hint">
                    Hover or tap any coloured slice (or legend item) to see its <strong>Category ➔ Subcategory</strong>, <strong>Allotted</strong>, and <strong>Logged</strong> time.
                </div>
            `;
        }
    }

    document.querySelectorAll('#modalPieLegend .pie-legend-item').forEach(legEl => {
        const subId = legEl.dataset.subId;
        const isMatch = activeItem && subId === activeItem.id;
        legEl.classList.toggle('is-active', Boolean(isMatch));
        legEl.classList.toggle('is-dimmed', Boolean(activeItem && !isMatch));
    });

    let activeBarEl = null;
    document.querySelectorAll('#modalSubcategoryBarsList .breakdown-card').forEach(barEl => {
        const subId = barEl.dataset.subId;
        const isMatch = activeItem && subId === activeItem.id;
        barEl.classList.toggle('is-active', Boolean(isMatch));
        barEl.classList.toggle('is-dimmed', Boolean(activeItem && !isMatch));
        if (isMatch) activeBarEl = barEl;
    });

    if (scrollToBar && activeBarEl) {
        activeBarEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function bindPieInteractiveHandlers(el, subId, scrollBarOnClick = false) {
    el.addEventListener('mouseenter', () => {
        hoveredPieSubId = subId;
        updatePieSelectionUI(false);
    });
    el.addEventListener('mouseleave', () => {
        if (hoveredPieSubId === subId) {
            hoveredPieSubId = null;
            updatePieSelectionUI(false);
        }
    });
    el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (pinnedPieSubId === subId) {
            pinnedPieSubId = null;
            hoveredPieSubId = null;
            updatePieSelectionUI(false);
        } else {
            pinnedPieSubId = subId;
            hoveredPieSubId = null;
            updatePieSelectionUI(scrollBarOnClick);
        }
    });
}

function renderCategoryBreakdownModalContent() {
    if (!activeBreakdownModalCatId) return;
    const cat = appData.categories.find(c => c.id === activeBreakdownModalCatId);
    if (!cat) return;

    const metrics = calculateMetrics();
    const subs = getCategorySubcategories(cat);
    const subBudgetsMap = (metrics.subcategoryBudgets && metrics.subcategoryBudgets[cat.id]) || {};

    const subLoggedMap = {};
    subs.forEach(s => { subLoggedMap[s.id] = 0; });

    const tStart = appData.tenure.start ? new Date(appData.tenure.start).getTime() : null;
    const tEnd = appData.tenure.end ? new Date(appData.tenure.end).getTime() : null;

    appData.tasks.forEach(t => {
        const f = new Date(t.from);
        const to = new Date(t.to);
        if (!isNaN(f) && !isNaN(to) && to > f) {
            const overlapStart = tStart ? Math.max(f.getTime(), tStart) : f.getTime();
            const overlapEnd = tEnd ? Math.min(to.getTime(), tEnd) : to.getTime();
            if (overlapEnd <= overlapStart) return;
            const totalTaskHours = (overlapEnd - overlapStart) / (1000 * 60 * 60);

            if (Array.isArray(t.splits)) {
                t.splits.forEach(s => {
                    if (s.categoryId === cat.id) {
                        const sId = (s.subcategoryId && subLoggedMap[s.subcategoryId] !== undefined)
                            ? s.subcategoryId
                            : 'sub_general';
                        subLoggedMap[sId] = (subLoggedMap[sId] || 0) + totalTaskHours * ((parseFloat(s.percentage) || 0) / 100);
                    }
                });
            } else if (t.categoryId === cat.id) {
                const sId = (t.subcategoryId && subLoggedMap[t.subcategoryId] !== undefined)
                    ? t.subcategoryId
                    : 'sub_general';
                subLoggedMap[sId] = (subLoggedMap[sId] || 0) + totalTaskHours;
            }
        }
    });

    const totalCatLogged = Object.values(subLoggedMap).reduce((a, b) => a + b, 0);
    const totalCatBudget = metrics.categoryBudgets[cat.id] || 0;

    const modalCard = document.getElementById('categoryModalCard');
    if (modalCard) {
        modalCard.style.borderTop = `4px solid ${cat.color}`;
    }

    document.getElementById('modalCatDot').style.backgroundColor = cat.color;
    document.getElementById('modalCatTitle').innerText = `${cat.name} — Subcategory Breakdown`;
    document.getElementById('modalCatTotalBadge').innerText = `${formatHours(totalCatLogged)} / ${formatHours(totalCatBudget)}`;
    document.getElementById('modalCatDesc').innerText = cat.description || 'Switch between Logged Share and Planned Budget to inspect distribution.';

    const loggedBtn = document.getElementById('pieModeLoggedBtn');
    const plannedBtn = document.getElementById('pieModePlannedBtn');
    if (loggedBtn && plannedBtn) {
        loggedBtn.className = activeModalPieMode === 'logged' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
        plannedBtn.className = activeModalPieMode === 'planned' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm';
    }

    const pieContainer = document.getElementById('modalPieChartContainer');
    const legendContainer = document.getElementById('modalPieLegend');
    const barsContainer = document.getElementById('modalSubcategoryBarsList');
    pieContainer.innerHTML = '';
    legendContainer.innerHTML = '';
    barsContainer.innerHTML = '';

    const subItems = subs.map((sub, idx) => {
        const logged = subLoggedMap[sub.id] || 0;
        const planned = subBudgetsMap[sub.id] || 0;
        const color = idx === 0 ? cat.color : SUB_PIE_PALETTE[idx % SUB_PIE_PALETTE.length];
        return { ...sub, logged, planned, color };
    });

    const chartTotal = activeModalPieMode === 'logged' ? totalCatLogged : Math.max(0, totalCatBudget);
    const cx = 105;
    const cy = 105;
    const radius = 76;

    activePieModalState = { cat, subItems, chartTotal, mode: activeModalPieMode };

    if (chartTotal <= 0.001) {
        pieContainer.innerHTML = `
            <svg width="210" height="210" viewBox="0 0 210 210">
                <circle cx="${cx}" cy="${cy}" r="${radius}" fill="transparent" stroke="#1e293b" stroke-width="24"></circle>
            </svg>
            <div id="modalPieCenterLabel" class="pie-center-label">
                <span class="pie-center-sub">${activeModalPieMode}</span>
                <span class="font-mono pie-center-val">0 hrs</span>
            </div>
        `;
    } else {
        const visibleSlices = subItems.filter(item => {
            const val = Math.max(0, activeModalPieMode === 'logged' ? item.logged : item.planned);
            return val > 0.0001;
        });

        let cumulativeAngle = 0;
        const pathsHtml = visibleSlices.map(item => {
            const val = Math.max(0, activeModalPieMode === 'logged' ? item.logged : item.planned);
            const sweepAngle = (val / chartTotal) * 360;
            const startAngle = cumulativeAngle;
            const endAngle = cumulativeAngle + sweepAngle;
            cumulativeAngle = endAngle;

            const hasGap = visibleSlices.length > 1 && sweepAngle > 2.2;
            const drawStart = hasGap ? startAngle + 0.4 : startAngle;
            const drawEnd = hasGap ? endAngle - 0.4 : endAngle;
            const d = describeSvgArc(cx, cy, radius, drawStart, drawEnd);

            return `<path class="pie-slice-arc" data-sub-id="${item.id}" d="${d}"
                        fill="none" stroke="${item.color}" stroke-width="24"
                        pointer-events="stroke" />`;
        }).join('');

        pieContainer.innerHTML = `
            <svg id="modalPieSvg" width="210" height="210" viewBox="0 0 210 210">
                <circle cx="${cx}" cy="${cy}" r="${radius}" fill="transparent" stroke="#161d31" stroke-width="24"></circle>
                ${pathsHtml}
            </svg>
            <div id="modalPieCenterLabel" class="pie-center-label"></div>
        `;

        const svgEl = document.getElementById('modalPieSvg');
        if (svgEl) {
            svgEl.addEventListener('click', () => {
                if (pinnedPieSubId) clearPieSliceSelection();
            });
        }

        pieContainer.querySelectorAll('.pie-slice-arc').forEach(pathEl => {
            bindPieInteractiveHandlers(pathEl, pathEl.dataset.subId, true);
        });
    }

    subItems.forEach(item => {
        const activeVal = Math.max(0, activeModalPieMode === 'logged' ? item.logged : item.planned);
        const sharePct = chartTotal > 0 ? ((activeVal / chartTotal) * 100).toFixed(1) : '0.0';

        const leg = document.createElement('div');
        leg.className = 'pie-legend-item';
        leg.dataset.subId = item.id;
        leg.style.setProperty('--item-accent', item.color);
        leg.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.45rem; min-width:0;">
                <span class="color-dot" style="background-color:${item.color}; width:0.7rem; height:0.7rem;"></span>
                <span style="color:#fff; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHtml(item.name)}</span>
            </div>
            <span class="font-mono" style="color:var(--text-secondary); font-weight:700;">${sharePct}%</span>
        `;
        bindPieInteractiveHandlers(leg, item.id, true);
        legendContainer.appendChild(leg);

        let barPct = 0;
        if (item.planned > 0) {
            barPct = Math.min(100, (item.logged / item.planned) * 100);
        } else if (item.logged > 0) {
            barPct = 100;
        }

        const barCard = document.createElement('div');
        barCard.className = 'breakdown-card sortable-item';
        barCard.dataset.id = item.id;
        barCard.dataset.subId = item.id;
        barCard.style.setProperty('--item-accent', item.color);
        barCard.innerHTML = `
            <div class="breakdown-top">
                <span class="breakdown-name-group">
                    <span class="drag-handle" title="Drag to reorder" onclick="event.stopPropagation()">⋮⋮</span>
                    <span class="color-dot" style="background-color: ${item.color}"></span>
                    <span>${escapeHtml(item.name)}</span>
                </span>
                <span class="font-mono breakdown-hours">
                    ${formatHours(item.logged)} / ${formatHours(item.planned)}
                </span>
            </div>
            <div class="progress-track">
                <div class="progress-fill" style="width: ${barPct}%; background-color: ${item.color}"></div>
            </div>
        `;
        bindPieInteractiveHandlers(barCard, item.id, false);
        barsContainer.appendChild(barCard);
    });

    updatePieSelectionUI(false);
}

// ==========================================================================
// V16: TENURE ANALYSIS REPORT MODAL RENDERER (SVG TREND, STREAKS & SLIPS)
// ==========================================================================

function renderTenureTrendChartSvg(trendDays) {
    if (!Array.isArray(trendDays) || trendDays.length === 0) {
        return `<div class="empty-state" style="padding:1rem;">No scored days in this tenure yet. Log time or tick checklists to build your trend chart.</div>`;
    }

    const visibleDays = trendDays.slice(-45); // Show up to last 45 scored days cleanly
    const count = visibleDays.length;
    const svgW = 720;
    const svgH = 176;
    const padL = 34;
    const padR = 12;
    const padT = 16;
    const padB = 28;
    const plotW = svgW - padL - padR;
    const plotH = svgH - padT - padB;

    const slotW = plotW / count;
    const barW = Math.max(5, Math.min(24, slotW * 0.68));

    const yGridLines = [0, 50, 70, 100].map(val => {
        const y = padT + plotH - (val / 100) * plotH;
        const stroke = val === 70 ? 'rgba(52, 211, 153, 0.35)' : 'rgba(148, 163, 184, 0.16)';
        const dash = val === 70 ? 'stroke-dasharray="4 4"' : '';
        return `
            <line x1="${padL}" y1="${y.toFixed(1)}" x2="${svgW - padR}" y2="${y.toFixed(1)}" stroke="${stroke}" stroke-width="1" ${dash} />
            <text x="${padL - 6}" y="${(y + 3).toFixed(1)}" text-anchor="end" fill="#94a3b8" font-size="9.5" font-family="monospace">${val}%</text>
        `;
    }).join('');

    const barsHtml = visibleDays.map((d, idx) => {
        const col = getDisciplineColor(d.score);
        const h = Math.max(3, (d.score / 100) * plotH);
        const cx = padL + idx * slotW + slotW / 2;
        const x = cx - barW / 2;
        const y = padT + plotH - h;
        const label = formatShortDateChip(d.dateStr);
        const showTick = count <= 10 || idx === 0 || idx === count - 1 || idx % Math.ceil(count / 7) === 0;
        const slipMark = d.slips > 0
            ? `<circle cx="${cx.toFixed(1)}" cy="${Math.max(7, y - 6).toFixed(1)}" r="3.2" fill="#f43f5e" />`
            : '';

        return `
            <g class="report-trend-bar" onclick="openDayFromReport('${d.dateStr}')" style="cursor:pointer;">
                <title>${escapeHtml(formatDateKeyReadable(d.dateStr))}: ${d.score}% Discipline${d.slips > 0 ? ` (${d.slips} slip${d.slips === 1 ? '' : 's'})` : ''} — Click to inspect</title>
                <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="3"
                    fill="${col.solid}" fill-opacity="0.88" stroke="${d.isToday ? '#fbbf24' : col.waterline}" stroke-width="${d.isToday ? 1.8 : 0.8}" />
                ${slipMark}
                ${showTick ? `<text x="${cx.toFixed(1)}" y="${svgH - 8}" text-anchor="middle" fill="#cbd5e1" font-size="9.5" font-family="monospace">${escapeHtml(label)}</text>` : ''}
            </g>
        `;
    }).join('');

    const noteSuffix = trendDays.length > visibleDays.length
        ? `Showing most recent ${visibleDays.length} of ${trendDays.length} scored days`
        : `${trendDays.length} scored day${trendDays.length === 1 ? '' : 's'} • Tap any bar to inspect`;

    return `
        <div class="report-chart-wrap">
            <svg viewBox="0 0 ${svgW} ${svgH}" width="100%" height="auto" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Daily Discipline Trend Chart">
                ${yGridLines}
                ${barsHtml}
            </svg>
            <div class="report-chart-caption">
                <span>${escapeHtml(noteSuffix)}</span>
                <span><span style="color:#34d399;">---</span> 70% Consistency Target • <span style="color:#f43f5e;">●</span> Guardrail Slip</span>
            </div>
        </div>
    `;
}

function renderTenureReportModalContent() {
    const bodyEl = document.getElementById('tenureReportBody');
    const subEl = document.getElementById('reportModalSub');
    if (!bodyEl) return;

    const rep = calculateTenureReport();

    if (subEl) {
        if (rep.hasTenure) {
            const sStr = getLocalDateKey(appData.tenure.start);
            const eStr = getTenureEndDateKey() || getLocalDateKey(appData.tenure.end);
            subEl.innerText = `Tenure ${sStr} ➔ ${eStr} (${rep.metrics.daysCount.toFixed(1)} days) • ${rep.evaluatedDays} scored day(s) analyzed.`;
        } else {
            subEl.innerText = 'Define your Tenure Start & End in the Calendar tab for full trend analytics.';
        }
    }

    const overallCol = rep.overallScore !== null ? getDisciplineColor(rep.overallScore) : null;
    const burnedPct = rep.metrics.totalHours > 0
        ? Math.round((rep.metrics.burnedHours / rep.metrics.totalHours) * 100)
        : 0;
    const consistencyRate = rep.evaluatedDays > 0
        ? Math.round((rep.consistentDays / rep.evaluatedDays) * 100)
        : 0;

    // 1. Top KPI Row
    const kpiHtml = `
        <div class="report-kpi-grid">
            <div class="report-kpi-card" style="${overallCol ? `border-color:${overallCol.border}; background:${overallCol.badgeBg};` : ''}">
                <span class="report-kpi-label">Overall Discipline</span>
                <span class="font-mono report-kpi-val" style="color:${overallCol ? overallCol.text : 'var(--text-muted)'};">${rep.overallScore !== null ? `${rep.overallScore}%` : '—'}</span>
                <span class="report-kpi-sub">Plan ${rep.avgPlanPct !== null ? `${rep.avgPlanPct}%` : '—'} • Checks ${rep.avgChecklistPct !== null ? `${rep.avgChecklistPct}%` : '—'}</span>
            </div>
            <div class="report-kpi-card">
                <span class="report-kpi-label">Consistency (≥70%)</span>
                <span class="font-mono report-kpi-val" style="color:#34d399;">${rep.consistentDays} / ${rep.evaluatedDays}d</span>
                <span class="report-kpi-sub">${consistencyRate}% consistent days</span>
            </div>
            <div class="report-kpi-card">
                <span class="report-kpi-label">Tenure Utilization</span>
                <span class="font-mono report-kpi-val" style="color:#22d3ee;">${formatHours(rep.metrics.burnedHours)}</span>
                <span class="report-kpi-sub">${burnedPct}% of ${formatHours(rep.metrics.totalHours)}</span>
            </div>
            <div class="report-kpi-card">
                <span class="report-kpi-label">Best / Worst Day</span>
                <span class="font-mono report-kpi-val" style="font-size:1.15rem; color:#fde68a;">
                    ${rep.bestDay ? `${rep.bestDay.score}%` : '—'} / ${rep.worstDay ? `${rep.worstDay.score}%` : '—'}
                </span>
                <span class="report-kpi-sub">
                    ${rep.bestDay ? `Best ${formatShortDateChip(rep.bestDay.dateStr)}` : 'No scored days'}${rep.totalSlips > 0 ? ` • ⚠️ ${rep.totalSlips} slip${rep.totalSlips === 1 ? '' : 's'}` : ' • 🛡️ 0 slips'}
                </span>
            </div>
        </div>
    `;

    // 2. Daily Discipline Trend Chart
    const trendHtml = `
        <div class="sub-panel stack-sm">
            <div class="inspector-section-title">
                <span>📊 Daily Discipline Trend</span>
                ${rep.bestDay ? `<button type="button" onclick="openDayFromReport('${rep.bestDay.dateStr}')" class="btn btn-secondary btn-sm">Inspect Best Day</button>` : ''}
            </div>
            ${renderTenureTrendChartSvg(rep.trendDays)}
        </div>
    `;

    // 3. Planned vs Actual by Category
    const catRowsHtml = rep.categoryComparison.length > 0
        ? rep.categoryComparison.map(row => {
            const pct = Math.min(100, row.adherencePct);
            const deltaLabel = Math.abs(row.deltaHrs) < 0.02
                ? 'On target'
                : (row.deltaHrs > 0 ? `+${formatHours(row.deltaHrs)} over` : `${formatHours(Math.abs(row.deltaHrs))} left`);
            return `
                <div class="report-list-row" style="border-left: 3.5px solid ${row.cat.color};">
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem; flex-wrap:wrap;">
                            <span style="display:flex; align-items:center; gap:0.45rem; font-weight:800; color:#fff; font-size:0.88rem;">
                                <span class="color-dot" style="background-color:${row.cat.color}; width:0.65rem; height:0.65rem;"></span>
                                ${escapeHtml(row.cat.name)}
                            </span>
                            <span class="font-mono" style="font-size:0.8rem; color:var(--text-secondary);">
                                <strong style="color:#fff;">${formatHours(row.loggedHrs)}</strong> / ${formatHours(row.plannedHrs)} (${row.adherencePct}% • ${escapeHtml(deltaLabel)})
                            </span>
                        </div>
                        <div class="progress-track" style="margin-top:0.4rem; height:0.5rem;">
                            <div class="progress-fill" style="width:${pct}%; background-color:${row.cat.color};"></div>
                        </div>
                    </div>
                </div>
            `;
        }).join('')
        : `<div class="empty-state" style="padding:0.9rem;">No category hours planned or logged yet.</div>`;

    // 4. Top Active Streaks Leaderboard
    const streaksHtml = rep.topStreaks.length > 0
        ? rep.topStreaks.map((st, idx) => `
            <div class="report-list-row" style="border-left: 3.5px solid ${st.color};">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.42rem; flex-wrap:wrap;">
                        <span class="font-mono" style="color:var(--accent-cyan); font-size:0.76rem; font-weight:800;">#${idx + 1}</span>
                        <strong style="color:#fff; font-size:0.86rem;">${escapeHtml(st.title)}</strong>
                        ${st.kind === 'avoid' ? '<span class="avoid-badge">🛡️ Avoid</span>' : ''}
                        ${renderWeightPillHtml(st.weight)}
                    </div>
                    <div style="font-size:0.74rem; color:var(--text-muted); margin-top:0.15rem;">${escapeHtml(st.sourceLabel)}</div>
                </div>
                <span class="streak-pill" style="font-size:0.76rem; padding:0.2rem 0.6rem;">🔥 ${st.streak}d</span>
            </div>
        `).join('')
        : `<div class="empty-state" style="padding:0.9rem;">Complete recurring pack or template routines to build your streak leaderboard.</div>`;

    // 5. Guardrail Slip Trigger Analysis
    const triggersHtml = rep.topTriggers.length > 0
        ? `<div class="date-chip-list">
            ${rep.topTriggers.map(tr => `<span class="avoid-badge is-slipped" style="font-size:0.75rem; padding:0.22rem 0.62rem;">⚠️ ${escapeHtml(tr.label)} ×${tr.count}</span>`).join('')}
           </div>`
        : '';

    const slipsListHtml = rep.recentSlips.length > 0
        ? rep.recentSlips.map(sl => `
            <div class="report-list-row" style="border-left: 3.5px solid #f43f5e;">
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.42rem; flex-wrap:wrap;">
                        <span class="pack-rule-badge">${escapeHtml(formatShortDateChip(sl.dateStr))}</span>
                        <strong style="color:#fff; font-size:0.85rem;">${escapeHtml(sl.title)}</strong>
                        ${renderWeightPillHtml(sl.weight)}
                    </div>
                    <div style="font-size:0.74rem; color:var(--text-muted); margin-top:0.12rem;">${escapeHtml(sl.sourceLabel)}${sl.note ? ` • <span style="color:#fecdd3;">"${escapeHtml(sl.note)}"</span>` : ''}</div>
                </div>
                <button type="button" onclick="openDayFromReport('${sl.dateStr}')" class="btn btn-secondary btn-sm">Inspect</button>
            </div>
        `).join('')
        : `<div class="checklist-done-banner">🛡️ Zero guardrail slips recorded — clean streak!</div>`;

    bodyEl.innerHTML = `
        ${kpiHtml}
        ${trendHtml}
        <div class="sub-panel stack-sm">
            <div class="inspector-section-title"><span>⏱️ Planned vs. Actual Hours by Category</span></div>
            ${catRowsHtml}
        </div>
        <div class="report-two-col">
            <div class="sub-panel stack-sm">
                <div class="inspector-section-title"><span>🔥 Top Active Streaks</span></div>
                ${streaksHtml}
            </div>
            <div class="sub-panel stack-sm">
                <div class="inspector-section-title"><span>🛡️ Guardrail Slip Insights (${rep.totalSlips})</span></div>
                ${triggersHtml}
                ${slipsListHtml}
            </div>
        </div>
    `;
}
