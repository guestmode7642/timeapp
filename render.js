// ==========================================================================
// UI RENDER ENGINE (V8)
// ==========================================================================

let activeTodayTemplateId = null;
let activeLogDetailId = null;
let activeTemplateDetailId = null;
let activeDayInspectorDateStr = null;

// --- Compact Badge Helpers for Weights, Guardrails & Streaks ---
function renderWeightPillHtml(weight) {
    const w = normalizeWeight(weight);
    if (Math.abs(w - 1) <= 0.001) return '';
    const heavyClass = w >= 10 ? 'is-heavy' : '';
    return `<span class="weight-pill ${heavyClass}" title="Discipline weight: ${formatWeightBadge(w)}">${formatWeightBadge(w)}</span>`;
}

function renderStreakPillHtml(streak, kind = 'do', weight = 1) {
    const s = parseInt(streak, 10) || 0;
    const minShow = (kind === 'avoid' || normalizeWeight(weight) > 1) ? 1 : 2;
    if (s < minShow) return '';
    return `<span class="streak-pill" title="Current streak: ${s} active day(s)">🔥 ${s}d</span>`;
}

function renderApp() {
    ensureChecklistCollections(appData);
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

    renderTodayBanner();
    renderCategorySelectAndList();
    renderTasksTable();
    renderTemplatesList();
    renderTaskQueueList();
    renderChecklistPacksList();
    renderTodayChecklists();

    // Keep Calendar live when Calendar tab is visible
    const calendarTab = document.getElementById('tab-calendar');
    if (calendarTab && !calendarTab.classList.contains('hidden')) {
        renderCalendarMatrix();
    }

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

    // Keep open inspection modals synced after edits
    if (activeLogDetailId) renderLogDetailModalContent();
    if (activeTemplateDetailId) renderTemplateDetailModalContent();
    if (activeDayInspectorDateStr) renderDayInspectorModalContent();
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

    const eyebrowEl = document.getElementById('todayBannerEyebrow');
    if (eyebrowEl) {
        eyebrowEl.innerText = isViewingToday
            ? "📅 Today's Planned Schedule"
            : `📅 Planned Schedule • ${formatDateKeyReadable(viewDateStr)}`;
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

                const [startH, startM] = b.start.split(':').map(Number);
                const [endH, endM] = b.end.split(':').map(Number);
                const blockStartMins = startH * 60 + startM;
                let blockEndMins = endH * 60 + endM;
                if (blockEndMins === 0 && blockStartMins > 0) blockEndMins = 1440;

                const isActive = isViewingToday && currentMinutes >= blockStartMins && currentMinutes < blockEndMins;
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
                        <div class="block-time-row">${escapeHtml(b.start)} ➔ ${escapeHtml(b.end)} (${escapeHtml(cat.name)}${escapeHtml(subLabel)})</div>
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

function renderCategorySelectAndList() {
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

    const catListContainer = document.getElementById('categoryListContainer');
    catListContainer.innerHTML = '';

    const breakdownContainer = document.getElementById('categoryBreakdownList');
    breakdownContainer.innerHTML = '';

    const metrics = calculateMetrics();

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

function renderTasksTable() {
    const tbody = document.getElementById('logsTableBody');
    const mobileList = document.getElementById('logsMobileListBody');
    tbody.innerHTML = '';
    mobileList.innerHTML = '';

    if (appData.tasks.length === 0) {
        const emptyMsg = `<div class="empty-state">No time blocks logged yet.</div>`;
        tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; padding:1.75rem; color:var(--text-muted);">No time blocks logged yet.</td></tr>`;
        mobileList.innerHTML = emptyMsg;
        return;
    }

    const sorted = [...appData.tasks].sort((a, b) => new Date(b.from) - new Date(a.from));

    sorted.forEach(t => {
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

        const taskTitle = t.title || t.note || '-';
        const taskDesc = (t.title && t.note) ? t.note : '';
        const isActionTaskLog = Boolean(t.sourceTaskId) || taskTitle.startsWith('[Completed Task] ');
        const displayTitleHtml = taskTitle.startsWith('[Completed Task] ')
            ? `<span class="split-badge" style="margin-right:0.4rem;">Task</span>${escapeHtml(taskTitle.replace(/^\[Completed Task\]\s*/, ''))}`
            : escapeHtml(taskTitle);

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
                    ${hasUnallocated ? `<button onclick="editLoggedTask('${t.id}')" class="btn btn-amber btn-sm" title="Assign remaining hours">Assign</button>` : ''}
                    ${isActionTaskLog ? `<button onclick="revertActionTaskLog('${t.id}')" class="btn btn-secondary btn-sm" title="Revert back to Action Tasks">↩ Revert</button>` : ''}
                    <button onclick="deleteTask('${t.id}')" class="btn-icon-delete" title="Delete log">✕</button>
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
                    ${hasUnallocated ? `<button onclick="editLoggedTask('${t.id}')" class="btn btn-amber btn-sm">Assign</button>` : ''}
                    ${isActionTaskLog ? `<button onclick="revertActionTaskLog('${t.id}')" class="btn btn-secondary btn-sm">↩ Revert</button>` : ''}
                    <button onclick="deleteTask('${t.id}')" class="btn-icon-delete">✕</button>
                </div>
            </div>
        `;
        mobileList.appendChild(card);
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

                const chkCount = (b.checklist && b.checklist.length) ? b.checklist.length : 0;
                const chkBadge = chkCount > 0
                    ? ` <span class="split-badge">📋 ${chkCount}</span>`
                    : '';
                return `
                    <div class="template-block-row">
                        <span style="color:var(--text-primary);"><strong class="font-mono" style="color:#fff;">${escapeHtml(b.start)}-${escapeHtml(b.end)}</strong>: ${escapeHtml(b.label)} <span style="color:var(--text-muted);">(${escapeHtml(cat.name)}${escapeHtml(subText)})</span>${splitBadge}${chkBadge}</span>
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

function renderTaskQueueList() {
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

    const activeTasks = appData.tasksQueue.filter(t => {
        if (t.completed) return false;
        const tTitle = (t.title || t.text || '').toLowerCase();
        const tDesc = (t.description || '').toLowerCase();
        if (searchText && !tTitle.includes(searchText) && !tDesc.includes(searchText)) return false;
        if (selectedCatFilter !== 'all' && t.categoryId !== selectedCatFilter) return false;

        const taskSubId = t.subcategoryId || 'sub_general';
        if (selectedSubFilter !== 'all' && taskSubId !== selectedSubFilter) return false;

        const effectiveHorizon = getEffectiveHorizon(t.deadline);
        if (selectedTimelineFilter !== 'all' && effectiveHorizon !== selectedTimelineFilter) return false;

        return true;
    });

    const totalPending = appData.tasksQueue.filter(t => !t.completed).length;
    document.getElementById('pendingTaskQueueCount').innerText = `${totalPending} Pending`;

    if (activeTasks.length === 0) {
        container.innerHTML = `<div class="empty-state">No pending tasks match your filter criteria.</div>`;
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
        const weightHtml = renderWeightPillHtml(getItemWeight(task));

        const div = document.createElement('div');
        div.className = `task-queue-card ${urgencyClass}`;
        div.innerHTML = `
            <div style="display:flex; align-items:flex-start; gap:0.75rem; min-width:0;">
                <span class="color-dot" style="background-color: ${cat.color}; margin-top:0.35rem;"></span>
                <div style="min-width:0;">
                    <div class="task-queue-title">
                        <span>${escapeHtml(displayTitle)}</span>
                        ${badgeHtml}
                        ${weightHtml}
                        ${isAutoInToday ? '<span class="pack-rule-badge">✓ In Today\'s Checklist</span>' : ''}
                    </div>
                    ${displayDesc ? `<p class="desc-multiline task-queue-desc">${escapeHtml(displayDesc)}</p>` : ''}
                    <div class="task-queue-meta">
                        Due: <strong class="font-mono" style="color:#fff;">${escapeHtml(formattedDeadline)}</strong> • <span>${escapeHtml(cat.name)} ➔ ${escapeHtml(subObj.name)}</span>
                    </div>
                </div>
            </div>
            <div class="btn-row" style="flex-shrink:0;">
                ${!isAutoInToday ? `<button onclick="sendQueueTaskToTodayCheck('${task.id}')" class="btn btn-view btn-sm" title="Pull early into Today's Quick Checks">→ Today's Check</button>` : ''}
                <button onclick="editQueueTask('${task.id}')" class="btn btn-secondary btn-sm">Edit</button>
                <button onclick="completeQueueTaskDirectly('${task.id}')" class="btn btn-success btn-sm">Done ✓</button>
                <button onclick="deleteQueueTask('${task.id}')" class="btn-icon-delete">✕</button>
            </div>
        `;
        container.appendChild(div);
    });
}

// ==========================================================================
// CHECKLIST PACKS BUILDER & LIST RENDERERS (WITH MIXED ITEM SCHEDULES & WEIGHTS)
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

    items.forEach((item, idx) => {
        const isCounted = item.countInDiscipline !== false;
        const kind = getItemKind(item);
        const weightHtml = renderWeightPillHtml(getItemWeight(item));
        const kindBadge = kind === 'avoid' ? `<span class="avoid-badge">🛡️ Avoid</span>` : '';
        const customSchBadge = (item.schedule && item.schedule.type)
            ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(item.schedule))}</span>`
            : '';

        const div = document.createElement('div');
        div.className = 'template-block-row sortable-item';
        div.dataset.id = item.id;
        div.innerHTML = `
            <div style="display:flex; align-items:center; gap:0.45rem; min-width:0;">
                <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap; font-weight:700; color:#fff; font-size:0.84rem;">
                        <span><span class="sortable-index">${idx + 1}.</span>${escapeHtml(item.title)}</span>
                        ${kindBadge}
                        ${weightHtml}
                        ${customSchBadge}
                    </div>
                    ${item.description ? `<div class="desc-multiline" style="font-size:0.74rem; color:var(--text-secondary);">${escapeHtml(item.description)}</div>` : ''}
                </div>
            </div>
            <div class="btn-row">
                <button type="button" onclick="toggleDraftPackItemDiscipline('${item.id}')" class="discipline-toggle-pill ${isCounted ? '' : 'is-off'}" title="Toggle whether this item counts toward Discipline Score">
                    ${isCounted ? '🎯' : '○ Off'}
                </button>
                <button type="button" onclick="openPackItemEntryBox('${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                <button type="button" onclick="deleteDraftPackItem('${item.id}')" class="btn-icon-delete">✕</button>
            </div>
        `;
        container.appendChild(div);
    });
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
        return (pack.items || []).some(it =>
            (it.title || '').toLowerCase().includes(q) || (it.description || '').toLowerCase().includes(q)
        );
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
            ? items.map((it, i) => {
                const kind = getItemKind(it);
                const weightHtml = renderWeightPillHtml(getItemWeight(it));
                const kindBadge = kind === 'avoid' ? `<span class="avoid-badge">🛡️ Avoid</span>` : '';
                const customSchBadge = (it.schedule && it.schedule.type)
                    ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(it.schedule))}</span>`
                    : '';
                const streak = calculateItemStreak({ source: 'pack', pack, item: it });
                const streakHtml = renderStreakPillHtml(streak, kind, getItemWeight(it));

                return `
                    <div class="template-block-row" style="padding:0.45rem 0.65rem;">
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                <span class="font-mono" style="color:var(--accent-cyan); font-size:0.74rem; font-weight:800;">${i + 1}.</span>
                                <span style="color:#fff; font-weight:700; font-size:0.84rem;">${escapeHtml(it.title)}</span>
                                ${kindBadge}
                                ${weightHtml}
                                ${customSchBadge}
                                ${streakHtml}
                                ${it.countInDiscipline === false ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${it.description ? `<div class="desc-multiline" style="font-size:0.74rem; color:var(--text-secondary); margin-left:1.25rem;">${escapeHtml(it.description)}</div>` : ''}
                        </div>
                    </div>
                `;
            }).join('')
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
    const container = document.getElementById('calendarGridView');
    const modeDiscBtn = document.getElementById('calModeDisciplineBtn');
    const modeMapBtn = document.getElementById('calModeMapBtn');
    const modeChkBtn = document.getElementById('calModeChecklistsBtn');
    const mapControls = document.getElementById('calendarMapControls');
    const chkControls = document.getElementById('calendarChecklistControls');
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
            panelSub.innerText = 'Select dates to pin/unpin any Checklist Pack or drop an individual one-off Do/Avoid check onto those dates.';
        }
    }

    const startStr = appData.tenure.start;
    const endStr = appData.tenure.end;

    if (!startStr || !endStr) {
        container.innerHTML = `<p class="empty-state" style="grid-column: 1 / -1;">Please define your Tenure Start and End dates above first.</p>`;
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
                // 'checklists' mode: multi-select dates to pin/unpin packs or drop individual checks
                const isSelected = selectedDatesSet.has(dateKey);
                const activePacks = getActivePacksForDate(dateKey);
                const adHocCount = getAdHocChecklistsForDate(dateKey).length;
                const totalBadgeCount = activePacks.length + (adHocCount > 0 ? 1 : 0);

                dayBox.className = `calendar-day-tile ${isSelected ? 'is-selected' : ''} ${isToday ? 'is-today' : ''}`;
                dayBox.style.backgroundColor = totalBadgeCount > 0 ? 'rgba(16, 185, 129, 0.14)' : 'var(--bg-input)';

                const summaryParts = [];
                if (activePacks.length > 0) summaryParts.push(`Packs: ${activePacks.map(p => p.name).join(', ')}`);
                if (adHocCount > 0) summaryParts.push(`${adHocCount} individual check(s)`);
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

    updateAssignmentBar();
    renderAssignButtons();
    renderChecklistAssignButtons();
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
        const pinBtn = document.createElement('button');
        pinBtn.type = 'button';
        pinBtn.className = 'btn btn-sm';
        pinBtn.style.backgroundColor = pack.color || '#10b981';
        pinBtn.style.color = '#ffffff';
        pinBtn.innerText = `📌 Pin ${pack.name}`;
        pinBtn.title = 'Pin this Checklist Pack onto all selected dates';
        pinBtn.onclick = () => pinPackToSelectedDates(pack.id, 'pin');
        container.appendChild(pinBtn);
    });

    const unpinBtn = document.createElement('button');
    unpinBtn.type = 'button';
    unpinBtn.className = 'btn btn-secondary btn-sm';
    unpinBtn.innerText = 'Clear Pinned Packs';
    unpinBtn.onclick = () => clearChecksOnSelectedDates('packs');
    container.appendChild(unpinBtn);
}

// ==========================================================================
// DAY DISCIPLINE INSPECTOR & PAST-DAY EDITOR MODAL RENDERER
// ==========================================================================

function renderDayInspectorModalContent() {
    if (!activeDayInspectorDateStr) return;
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

    // 2. Unified Editable Checklists Section (Due Tasks + Quick Checks + Active Packs + Template Blocks)
    const dueActionTasks = getActionTasksForChecklistDate(dateStr);
    const surfacedIds = new Set(dueActionTasks.map(x => x.task.id));
    const adHocItems = getAdHocChecklistsForDate(dateStr).filter(it => !(it.sourceTaskId && surfacedIds.has(it.sourceTaskId)));
    const activePacks = getActivePacksForDate(dateStr);
    const skippedPacks = getSkippedPacksForDate(dateStr);
    const blocks = tpl && Array.isArray(tpl.blocks)
        ? [...tpl.blocks].sort((a, b) => a.start.localeCompare(b.start))
        : [];

    const allDayChecks = getAllChecklistsForDate(dateStr);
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

    // 2.0 Auto-Surfaced Due / Overdue Action Tasks
    dueActionTasks.forEach(entry => {
        const t = entry.task;
        const cat = appData.categories.find(c => c.id === t.categoryId) || { name: 'Task', color: '#f43f5e' };
        const row = document.createElement('div');
        row.className = `checklist-item-row ${entry.isDone ? 'is-done' : ''}`;
        row.innerHTML = `
            <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                    ${entry.isDone ? 'checked' : ''}
                    onchange="toggleActionTaskFromChecklist('${t.id}', '${dateStr}')">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        <span class="color-dot" style="background-color:${cat.color}; width:0.55rem; height:0.55rem;"></span>
                        <span class="checklist-item-title">${escapeHtml(t.title || t.text)}</span>
                        <span class="urgency-pill day">${entry.isDone ? '✓ Completed' : (entry.isOverdue ? '🔥 Overdue' : '🔥 Due Today')}</span>
                        ${renderWeightPillHtml(getItemWeight(t))}
                    </div>
                    ${t.description ? `<div class="checklist-item-desc">${escapeHtml(t.description)}</div>` : ''}
                </div>
            </label>
        `;
        chkSection.appendChild(row);
    });

    // 2a. Quick Checks
    adHocItems.forEach(item => {
        const kind = getItemKind(item);
        const isSlipped = kind === 'avoid' && Boolean(item.slipped);
        const isDone = kind === 'do' && Boolean(item.done);
        const isCounted = item.countInDiscipline !== false;
        const weightHtml = renderWeightPillHtml(getItemWeight(item));

        const row = document.createElement('div');
        row.className = `checklist-item-row ${kind === 'avoid' ? (isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean') : (isDone ? 'is-done' : '')}`;

        if (kind === 'avoid') {
            row.innerHTML = `
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                        <span class="avoid-badge ${isSlipped ? 'is-slipped' : ''}">${isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                        <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                        ${weightHtml}
                        <span class="pack-rule-badge">⚡ Quick</span>
                        ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                    </div>
                    ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                    ${isSlipped && item.slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(item.slipNote)}</div>` : ''}
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="toggleAdHocAvoidSlip('${dateStr}', '${item.id}')" class="avoid-toggle-btn ${isSlipped ? 'is-slipped' : ''}">
                        ${isSlipped ? '⚠️ Slipped (Undo)' : '🛡️ Clean'}
                    </button>
                    <button type="button" onclick="deleteAdHocChecklistItem('${dateStr}', '${item.id}')" class="btn-icon-delete" title="Delete quick check">✕</button>
                </div>
            `;
        } else {
            row.innerHTML = `
                <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                    <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                        ${isDone ? 'checked' : ''}
                        onchange="toggleAdHocChecklistItem('${dateStr}', '${item.id}')">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                            <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                            ${weightHtml}
                            <span class="pack-rule-badge">⚡ Quick Check</span>
                            ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                    </div>
                </label>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="deleteAdHocChecklistItem('${dateStr}', '${item.id}')" class="btn-icon-delete" title="Delete quick check">✕</button>
                </div>
            `;
        }
        chkSection.appendChild(row);
    });

    // 2b. Active Checklist Packs (respecting per-item schedules)
    activePacks.forEach(pack => {
        getActiveItemsForPackOnDate(pack, dateStr).forEach(item => {
            const kind = getItemKind(item);
            const isSlipped = kind === 'avoid' && Array.isArray(item.slippedDates) && item.slippedDates.includes(dateStr);
            const isDone = kind === 'do' && Array.isArray(item.completedDates) && item.completedDates.includes(dateStr);
            const isCounted = isChecklistItemCountedInDiscipline(item);
            const weightHtml = renderWeightPillHtml(getItemWeight(item));
            const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'pack', pack, item }, dateStr), kind, getItemWeight(item));
            const slipNote = (item.slipNotes && item.slipNotes[dateStr]) ? item.slipNotes[dateStr] : '';

            const row = document.createElement('div');
            row.className = `checklist-item-row ${kind === 'avoid' ? (isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean') : (isDone ? 'is-done' : '')}`;

            if (kind === 'avoid') {
                row.innerHTML = `
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                            <span class="color-dot" style="background-color:${pack.color || '#10b981'}; width:0.55rem; height:0.55rem;"></span>
                            <span class="avoid-badge ${isSlipped ? 'is-slipped' : ''}">${isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                            <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                            ${weightHtml}
                            ${streakHtml}
                            <span class="pack-rule-badge">📋 ${escapeHtml(pack.name)}</span>
                            ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                        ${isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                    </div>
                    <button type="button" onclick="togglePackAvoidSlip('${pack.id}', '${item.id}', '${dateStr}')" class="avoid-toggle-btn ${isSlipped ? 'is-slipped' : ''}">
                        ${isSlipped ? '⚠️ Slipped (Undo)' : '🛡️ Clean'}
                    </button>
                `;
            } else {
                row.innerHTML = `
                    <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                        <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                            ${isDone ? 'checked' : ''}
                            onchange="togglePackChecklistItem('${pack.id}', '${item.id}', '${dateStr}')">
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="color-dot" style="background-color:${pack.color || '#10b981'}; width:0.55rem; height:0.55rem;"></span>
                                <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                                ${weightHtml}
                                ${streakHtml}
                                <span class="pack-rule-badge">📋 ${escapeHtml(pack.name)}</span>
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                        </div>
                    </label>
                `;
            }
            chkSection.appendChild(row);
        });
    });

    // 2c. Template Block Checklists
    blocks.forEach(b => {
        const cat = appData.categories.find(c => c.id === b.categoryId) || { name: 'Category', color: '#6366f1' };
        (b.checklist || []).forEach(chk => {
            const kind = getItemKind(chk);
            const isSlipped = kind === 'avoid' && Array.isArray(chk.slippedDates) && chk.slippedDates.includes(dateStr);
            const isDone = kind === 'do' && Array.isArray(chk.completedDates) && chk.completedDates.includes(dateStr);
            const isCounted = isChecklistItemCountedInDiscipline(chk);
            const weightHtml = renderWeightPillHtml(getItemWeight(chk));
            const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'template', tplId: tpl.id, item: chk }, dateStr), kind, getItemWeight(chk));
            const slipNote = (chk.slipNotes && chk.slipNotes[dateStr]) ? chk.slipNotes[dateStr] : '';

            const row = document.createElement('div');
            row.className = `checklist-item-row ${kind === 'avoid' ? (isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean') : (isDone ? 'is-done' : '')}`;

            if (kind === 'avoid') {
                row.innerHTML = `
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                            <span class="avoid-badge ${isSlipped ? 'is-slipped' : ''}">${isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                            <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                            ${weightHtml}
                            ${streakHtml}
                            ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        <div style="font-size:0.74rem; color:var(--text-muted); margin-top:0.1rem;">
                            <span class="font-mono">${escapeHtml(b.start)}-${escapeHtml(b.end)}</span> • ${escapeHtml(b.label)} (${escapeHtml(cat.name)})
                        </div>
                        ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                        ${isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                    </div>
                    <button type="button" onclick="toggleBlockAvoidSlip('${tpl.id}', '${b.id}', '${chk.id}', '${dateStr}')" class="avoid-toggle-btn ${isSlipped ? 'is-slipped' : ''}">
                        ${isSlipped ? '⚠️ Slipped (Undo)' : '🛡️ Clean'}
                    </button>
                `;
            } else {
                row.innerHTML = `
                    <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                        <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                            ${isDone ? 'checked' : ''}
                            onchange="toggleChecklistItemToday('${tpl.id}', '${b.id}', '${chk.id}', '${dateStr}')">
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                ${weightHtml}
                                ${streakHtml}
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            <div style="font-size:0.74rem; color:var(--text-muted); margin-top:0.1rem;">
                                <span class="font-mono">${escapeHtml(b.start)}-${escapeHtml(b.end)}</span> • ${escapeHtml(b.label)} (${escapeHtml(cat.name)})
                            </div>
                            ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                        </div>
                    </label>
                `;
            }
            chkSection.appendChild(row);
        });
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

            let actionBtnHtml = `<button type="button" onclick="prefillLogFromDayInspector('${dateStr}', '${b.start}', '${b.end}', '${b.categoryId}', '${escapeHtml(b.label).replace(/'/g, '&#39;')}', '${b.id}')" class="btn btn-secondary btn-sm">Log ➔</button>`;
            if (isDone) {
                actionBtnHtml = `<span class="done-chip">Done ✓</span>`;
            } else if (isPartial) {
                actionBtnHtml = `<button type="button" onclick="prefillLogFromDayInspector('${dateStr}', '${b.start}', '${b.end}', '${b.categoryId}', '${escapeHtml(b.label).replace(/'/g, '&#39;')}', '${b.id}')" class="btn btn-amber btn-sm">Log ${formatHours(prog.remainingHrs)} ➔</button>`;
            }

            row.innerHTML = `
                <div style="min-width:0; flex:1;">
                    <div style="display:flex; align-items:center; gap:0.45rem; flex-wrap:wrap;">
                        <span class="color-dot" style="background-color:${cat.color}; width:0.7rem; height:0.7rem;"></span>
                        <span class="font-mono" style="font-size:0.78rem; color:var(--accent-cyan); font-weight:800;">${escapeHtml(b.start)} ➔ ${escapeHtml(b.end)}</span>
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
// UNIFIED 4-LAYER CHECKLIST RENDERERS (DUE TASKS + QUICK + PACKS + TEMPLATES)
// ==========================================================================

function renderBlockDraftChecklist() {
    const container = document.getElementById('blockDraftChecklistContainer');
    if (!container) return;
    container.innerHTML = '';

    if (currentBlockDraftChecklist && currentBlockDraftChecklist.length > 0) {
        currentBlockDraftChecklist.forEach((item, idx) => {
            const isCounted = item.countInDiscipline !== false;
            const kind = getItemKind(item);
            const kindBadge = kind === 'avoid' ? `<span class="avoid-badge">🛡️ Avoid</span>` : '';
            const weightHtml = renderWeightPillHtml(getItemWeight(item));

            const div = document.createElement('div');
            div.className = 'template-block-row sortable-item';
            div.dataset.id = item.id;
            div.innerHTML = `
                <div style="display:flex; align-items:center; gap:0.45rem; min-width:0;">
                    <span class="drag-handle" title="Drag to reorder">⋮⋮</span>
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap; font-weight:700; color:#fff; font-size:0.8rem;">
                            <span><span class="sortable-index">${idx + 1}.</span>${escapeHtml(item.title)}</span>
                            ${kindBadge}
                            ${weightHtml}
                        </div>
                        ${item.description ? `<div class="desc-multiline" style="font-size:0.72rem; color:var(--text-secondary);">${escapeHtml(item.description)}</div>` : ''}
                    </div>
                </div>
                <div class="btn-row">
                    <button type="button" onclick="toggleDraftChecklistDiscipline('${item.id}')" class="discipline-toggle-pill ${isCounted ? '' : 'is-off'}" title="Toggle whether this checklist item counts toward Discipline Score">
                        ${isCounted ? '🎯' : '○ Off'}
                    </button>
                    <button type="button" onclick="openChecklistEntryBox('${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button type="button" onclick="deleteDraftChecklistItem('${item.id}')" class="btn-icon-delete">✕</button>
                </div>
            `;
            container.appendChild(div);
        });
    }

    if (typeof updateChecklistClipboardUI === 'function') {
        updateChecklistClipboardUI();
    }
}

function renderTodayChecklists() {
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

    // Aggregate totals across all 4 layers
    const allChecks = getAllChecklistsForDate(viewDateStr);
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

    const MAX_CARD_VISIBLE = 4;
    let cardsRendered = 0;

    // ------------------------------------------------------------------
    // LAYER 0: AUTO-SURFACED DUE & OVERDUE ACTION TASKS
    // ------------------------------------------------------------------
    if (dueActionTasks.length > 0) {
        cardsRendered++;
        const doneDue = dueActionTasks.filter(x => x.isDone).length;

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', '#f43f5e');
        box.style.borderColor = 'rgba(244, 63, 94, 0.58)';
        box.style.backgroundColor = 'rgba(244, 63, 94, 0.08)';

        const itemsHtml = dueActionTasks.map(entry => {
            const t = entry.task;
            const cat = appData.categories.find(c => c.id === t.categoryId) || { name: 'Task', color: '#f43f5e' };
            const weightHtml = renderWeightPillHtml(getItemWeight(t));
            const statusPill = entry.isDone
                ? `<span class="avoid-badge">✓ Done</span>`
                : (entry.isOverdue
                    ? `<span class="urgency-pill day">Overdue (${escapeHtml(entry.deadlineKey)})</span>`
                    : `<span class="urgency-pill day">Due Today</span>`);

            return `
                <div class="checklist-item-row ${entry.isDone ? 'is-done' : ''}">
                    <label style="display:flex; align-items:flex-start; gap:0.6rem; cursor:pointer; min-width:0; flex:1;">
                        <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                            ${entry.isDone ? 'checked' : ''}
                            onchange="toggleActionTaskFromChecklist('${t.id}', '${viewDateStr}')">
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="color-dot" style="background-color:${cat.color}; width:0.55rem; height:0.55rem;"></span>
                                <span class="checklist-item-title">${escapeHtml(t.title || t.text)}</span>
                                ${statusPill}
                                ${weightHtml}
                            </div>
                            ${t.description ? `<div class="checklist-item-desc">${escapeHtml(t.description)}</div>` : ''}
                        </div>
                    </label>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="jumpToEditActionTask('${t.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    </div>
                </div>
            `;
        }).join('');

        box.innerHTML = `
            <div class="checklist-cat-header">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                        <span class="color-dot" style="background-color: #f43f5e"></span>
                        <span>🔥 Due &amp; Overdue Action Tasks</span>
                        <span class="pack-rule-badge">🎯 Auto-Scored</span>
                    </div>
                    <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">Synced with Tasks tab • Deadlines ≤ ${escapeHtml(viewDateStr)}</div>
                </div>
                <span class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; flex-shrink:0;">
                    ${doneDue}/${dueActionTasks.length}
                </span>
            </div>
            <div class="stack-sm">
                ${itemsHtml}
            </div>
        `;
        container.appendChild(box);
    }

    // ------------------------------------------------------------------
    // LAYER 1: ON-THE-GO QUICK CHECKS CARD (pinned to viewDateStr)
    // ------------------------------------------------------------------
    if (adHocItems.length > 0) {
        cardsRendered++;
        const doneAdHoc = adHocItems.filter(it => (getItemKind(it) === 'avoid' ? !it.slipped : it.done)).length;

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', '#22d3ee');
        box.style.borderColor = 'rgba(34, 211, 238, 0.55)';
        box.style.backgroundColor = 'rgba(34, 211, 238, 0.08)';

        const itemsHtml = adHocItems.map(item => {
            const kind = getItemKind(item);
            const isSlipped = kind === 'avoid' && Boolean(item.slipped);
            const isDone = kind === 'do' && Boolean(item.done);
            const isCounted = item.countInDiscipline !== false;
            const weightHtml = renderWeightPillHtml(getItemWeight(item));

            if (kind === 'avoid') {
                return `
                    <div class="checklist-item-row ${isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean'}">
                        <div style="min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="avoid-badge ${isSlipped ? 'is-slipped' : ''}">${isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                                <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                                ${weightHtml}
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                            ${isSlipped && item.slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(item.slipNote)}</div>` : ''}
                        </div>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button type="button" onclick="toggleAdHocAvoidSlip('${viewDateStr}', '${item.id}')" class="avoid-toggle-btn ${isSlipped ? 'is-slipped' : ''}">
                                ${isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                            </button>
                            <button type="button" onclick="editAdHocChecklistItem('${viewDateStr}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                            <button type="button" onclick="deleteAdHocChecklistItem('${viewDateStr}', '${item.id}')" class="btn-icon-delete">✕</button>
                        </div>
                    </div>
                `;
            }

            return `
                <div class="checklist-item-row ${isDone ? 'is-done' : ''}">
                    <label style="display:flex; align-items:flex-start; gap:0.6rem; cursor:pointer; min-width:0; flex:1;">
                        <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                            ${isDone ? 'checked' : ''}
                            onchange="toggleAdHocChecklistItem('${viewDateStr}', '${item.id}')">
                        <div style="min-width:0;">
                            <div style="display:flex; align-items:center; gap:0.4rem; flex-wrap:wrap;">
                                <span class="checklist-item-title">${escapeHtml(item.title)}</span>
                                ${weightHtml}
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${item.description ? `<div class="checklist-item-desc">${escapeHtml(item.description)}</div>` : ''}
                        </div>
                    </label>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="toggleAdHocItemDiscipline('${viewDateStr}', '${item.id}')" class="discipline-toggle-pill ${isCounted ? '' : 'is-off'}" title="Toggle Discipline scoring">
                            ${isCounted ? '🎯' : '○'}
                        </button>
                        <button type="button" onclick="editAdHocChecklistItem('${viewDateStr}', '${item.id}')" class="btn btn-secondary btn-sm">Edit</button>
                        <button type="button" onclick="deleteAdHocChecklistItem('${viewDateStr}', '${item.id}')" class="btn-icon-delete">✕</button>
                    </div>
                </div>
            `;
        }).join('');

        box.innerHTML = `
            <div class="checklist-cat-header">
                <div style="min-width:0;">
                    <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                        <span class="color-dot" style="background-color: #22d3ee"></span>
                        <span>⚡ Quick Checks</span>
                        <span class="pack-rule-badge">On-the-Go</span>
                    </div>
                    <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">Pinned to ${escapeHtml(viewDateStr)}</div>
                </div>
                <span class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; flex-shrink:0;">
                    ${doneAdHoc}/${adHocItems.length}
                </span>
            </div>
            <div class="stack-sm">
                ${itemsHtml}
            </div>
        `;
        container.appendChild(box);
    }

    // ------------------------------------------------------------------
    // LAYER 2: INDEPENDENT CHECKLIST PACKS ACTIVE ON viewDateStr
    // ------------------------------------------------------------------
    activePacks.forEach(pack => {
        const activeItems = getActiveItemsForPackOnDate(pack, viewDateStr);
        if (activeItems.length === 0) return;
        cardsRendered++;

        const entries = activeItems.map(chk => {
            const kind = getItemKind(chk);
            const isSlipped = kind === 'avoid' && Array.isArray(chk.slippedDates) && chk.slippedDates.includes(viewDateStr);
            const isDone = kind === 'avoid'
                ? !isSlipped
                : (Array.isArray(chk.completedDates) && chk.completedDates.includes(viewDateStr));
            return { chk, kind, isDone, isSlipped };
        });

        // Show pending Do items + all Avoid guardrails (slipped first) so guardrails stay actionable
        const actionableEntries = [
            ...entries.filter(e => e.kind === 'avoid' && e.isSlipped),
            ...entries.filter(e => e.kind === 'do' && !e.isDone),
            ...entries.filter(e => e.kind === 'avoid' && !e.isSlipped)
        ];

        const doneCount = entries.filter(e => e.isDone).length;
        const completedDoCount = entries.filter(e => e.kind === 'do' && e.isDone).length;
        const visibleEntries = actionableEntries.slice(0, MAX_CARD_VISIBLE);
        const hiddenActionableCount = Math.max(0, actionableEntries.length - visibleEntries.length);

        const packColor = pack.color || '#10b981';
        const isPinned = isPackPinnedOnDate(pack, viewDateStr);
        const ruleBadge = isPinned ? '📌 Pinned' : formatPackScheduleSummary(pack);

        const box = document.createElement('div');
        box.className = 'checklist-cat-box';
        box.style.setProperty('--item-accent', packColor);
        box.style.borderColor = `${packColor}88`;
        box.style.backgroundColor = `${packColor}16`;

        let bodyHtml = '';
        if (actionableEntries.length === 0) {
            bodyHtml = `<div class="checklist-done-banner">✅ All ${entries.length} checks done!</div>`;
        } else {
            bodyHtml = visibleEntries.map(entry => {
                const chk = entry.chk;
                const isCounted = isChecklistItemCountedInDiscipline(chk);
                const weightHtml = renderWeightPillHtml(getItemWeight(chk));
                const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'pack', pack, item: chk }, viewDateStr), entry.kind, getItemWeight(chk));
                const customSchBadge = (chk.schedule && chk.schedule.type)
                    ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(chk.schedule))}</span>`
                    : '';

                if (entry.kind === 'avoid') {
                    const slipNote = (chk.slipNotes && chk.slipNotes[viewDateStr]) ? chk.slipNotes[viewDateStr] : '';
                    return `
                        <div class="checklist-item-row ${entry.isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean'}">
                            <div style="min-width:0; flex:1;">
                                <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    <span class="avoid-badge ${entry.isSlipped ? 'is-slipped' : ''}">${entry.isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                                    <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                    ${weightHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                                </div>
                                ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                                ${entry.isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                            </div>
                            <div class="btn-row" style="flex-shrink:0;">
                                <button type="button" onclick="togglePackAvoidSlip('${pack.id}', '${chk.id}', '${viewDateStr}')" class="avoid-toggle-btn ${entry.isSlipped ? 'is-slipped' : ''}" title="Tap to record a slip or undo">
                                    ${entry.isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                                </button>
                                <button onclick="jumpToEditPackItem('${pack.id}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                            </div>
                        </div>
                    `;
                }

                return `
                    <div class="checklist-item-row">
                        <label style="display:flex; align-items:flex-start; gap:0.6rem; cursor:pointer; min-width:0; flex:1;">
                            <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                                onchange="togglePackChecklistItem('${pack.id}', '${chk.id}', '${viewDateStr}')">
                            <div style="min-width:0;">
                                <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                    ${weightHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${!isCounted ? '<span class="discipline-excluded-badge" title="Excluded from Discipline Score">○ Not Scored</span>' : ''}
                                </div>
                                ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                            </div>
                        </label>
                        <div class="btn-row" style="flex-shrink:0;">
                            <button onclick="jumpToEditPackItem('${pack.id}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                            <button onclick="deletePackItemFromToday('${pack.id}', '${chk.id}')" class="btn-icon-delete">✕</button>
                        </div>
                    </div>
                `;
            }).join('');
        }

        let footerText = `View all & reorder (${entries.length})`;
        if (hiddenActionableCount > 0 && completedDoCount > 0) {
            footerText = `View all ${entries.length} items (+${hiddenActionableCount} more, ${completedDoCount} done)`;
        } else if (hiddenActionableCount > 0) {
            footerText = `View all ${entries.length} items (+${hiddenActionableCount} more)`;
        } else if (completedDoCount > 0) {
            footerText = `View all ${entries.length} items (${completedDoCount} completed)`;
        }

        const showFooterBtn = hiddenActionableCount > 0 || completedDoCount > 0 || entries.length > 1;
        const totalInPack = (pack.items || []).length;
        const activeSubNote = totalInPack > entries.length
            ? `${entries.length} of ${totalInPack} items active today`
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
                    ${doneCount}/${entries.length}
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
    // LAYER 3: TEMPLATE BLOCK CHECKLISTS
    // ------------------------------------------------------------------
    if (tpl) {
        const currentMinutes = now.getHours() * 60 + now.getMinutes();
        const sortedBlocks = [...(tpl.blocks || [])].sort((a, b) => a.start.localeCompare(b.start));

        sortedBlocks.forEach(block => {
            if (!block.checklist || block.checklist.length === 0) return;
            cardsRendered++;

            const [startH, startM] = block.start.split(':').map(Number);
            const [endH, endM] = block.end.split(':').map(Number);
            const blockStartMins = startH * 60 + startM;
            let blockEndMins = endH * 60 + endM;
            if (blockEndMins === 0 && blockStartMins > 0) blockEndMins = 1440;
            const isActive = isViewingToday && currentMinutes >= blockStartMins && currentMinutes < blockEndMins;

            const cat = appData.categories.find(c => c.id === block.categoryId) || {
                id: block.categoryId,
                name: 'Category',
                color: '#6366f1'
            };

            const entries = block.checklist.map(chk => {
                const kind = getItemKind(chk);
                const isSlipped = kind === 'avoid' && Array.isArray(chk.slippedDates) && chk.slippedDates.includes(viewDateStr);
                const isDone = kind === 'avoid'
                    ? !isSlipped
                    : (Array.isArray(chk.completedDates) && chk.completedDates.includes(viewDateStr));
                return { tplId: tpl.id, blockId: block.id, chk, kind, isDone, isSlipped };
            });

            const actionableEntries = [
                ...entries.filter(e => e.kind === 'avoid' && e.isSlipped),
                ...entries.filter(e => e.kind === 'do' && !e.isDone),
                ...entries.filter(e => e.kind === 'avoid' && !e.isSlipped)
            ];

            const doneCount = entries.filter(e => e.isDone).length;
            const completedDoCount = entries.filter(e => e.kind === 'do' && e.isDone).length;
            const visibleEntries = actionableEntries.slice(0, MAX_CARD_VISIBLE);
            const hiddenActionableCount = Math.max(0, actionableEntries.length - visibleEntries.length);

            const box = document.createElement('div');
            box.className = `checklist-cat-box ${isActive ? 'live' : ''}`;
            box.style.setProperty('--item-accent', cat.color);
            if (!isActive) {
                box.style.borderColor = `${cat.color}88`;
                box.style.backgroundColor = `${cat.color}16`;
            }

            let bodyHtml = '';
            if (actionableEntries.length === 0) {
                bodyHtml = `<div class="checklist-done-banner">✅ All ${entries.length} checks done!</div>`;
            } else {
                bodyHtml = visibleEntries.map(entry => {
                    const chk = entry.chk;
                    const isCounted = isChecklistItemCountedInDiscipline(chk);
                    const weightHtml = renderWeightPillHtml(getItemWeight(chk));
                    const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'template', tplId: tpl.id, item: chk }, viewDateStr), entry.kind, getItemWeight(chk));

                    if (entry.kind === 'avoid') {
                        const slipNote = (chk.slipNotes && chk.slipNotes[viewDateStr]) ? chk.slipNotes[viewDateStr] : '';
                        return `
                            <div class="checklist-item-row ${entry.isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean'}">
                                <div style="min-width:0; flex:1;">
                                    <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                        <span class="avoid-badge ${entry.isSlipped ? 'is-slipped' : ''}">${entry.isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                                        <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                        ${weightHtml}
                                        ${streakHtml}
                                        ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                                    </div>
                                    ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                                    ${entry.isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                                </div>
                                <div class="btn-row" style="flex-shrink:0;">
                                    <button type="button" onclick="toggleBlockAvoidSlip('${entry.tplId}', '${entry.blockId}', '${chk.id}', '${viewDateStr}')" class="avoid-toggle-btn ${entry.isSlipped ? 'is-slipped' : ''}">
                                        ${entry.isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                                    </button>
                                    <button onclick="jumpToEditChecklistItem('${entry.tplId}', '${entry.blockId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                                </div>
                            </div>
                        `;
                    }

                    return `
                        <div class="checklist-item-row">
                            <label style="display:flex; align-items:flex-start; gap:0.6rem; cursor:pointer; min-width:0; flex:1;">
                                <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                                    onchange="toggleChecklistItemToday('${entry.tplId}', '${entry.blockId}', '${chk.id}', '${viewDateStr}')">
                                <div style="min-width:0;">
                                    <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                        <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                        ${weightHtml}
                                        ${streakHtml}
                                        ${!isCounted ? '<span class="discipline-excluded-badge" title="Excluded from Discipline Score">○ Not Scored</span>' : ''}
                                    </div>
                                    ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                                </div>
                            </label>
                            <div class="btn-row" style="flex-shrink:0;">
                                <button onclick="jumpToEditChecklistItem('${entry.tplId}', '${entry.blockId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                                <button onclick="deleteChecklistItemFromToday('${entry.tplId}', '${entry.blockId}', '${chk.id}')" class="btn-icon-delete">✕</button>
                            </div>
                        </div>
                    `;
                }).join('');
            }

            let footerText = `View all & reorder (${entries.length})`;
            if (hiddenActionableCount > 0 && completedDoCount > 0) {
                footerText = `View all ${entries.length} items (+${hiddenActionableCount} more, ${completedDoCount} done)`;
            } else if (hiddenActionableCount > 0) {
                footerText = `View all ${entries.length} items (+${hiddenActionableCount} more)`;
            } else if (completedDoCount > 0) {
                footerText = `View all ${entries.length} items (${completedDoCount} completed)`;
            }

            const showFooterBtn = hiddenActionableCount > 0 || completedDoCount > 0 || entries.length > 1;

            box.innerHTML = `
                <div class="checklist-cat-header">
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.5rem; flex-wrap:wrap; font-weight:800; color:#fff; font-size:0.9rem;">
                            <span class="color-dot" style="background-color: ${cat.color}"></span>
                            <span>${escapeHtml(cat.name)}</span>
                            <span class="checklist-cat-block" style="font-weight:500; color:var(--text-secondary);">• ${escapeHtml(block.label)}</span>
                            ${isActive ? '<span class="live-pill">● LIVE NOW</span>' : ''}
                        </div>
                        <div class="font-mono" style="font-size:0.72rem; color:var(--text-secondary); margin-top:0.2rem;">⏰ ${escapeHtml(block.start)} ➔ ${escapeHtml(block.end)}</div>
                    </div>
                    <button type="button" onclick="openBlockChecklistModal('${tpl.id}', '${block.id}')"
                        title="Open full checklist"
                        class="font-mono" style="font-size:0.75rem; font-weight:700; color:#fff; background:rgba(0,0,0,0.4); border:1px solid rgba(255,255,255,0.14); padding:0.2rem 0.6rem; border-radius:999px; cursor:pointer; flex-shrink:0;">
                        ${doneCount}/${entries.length}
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

    if (typeof activeChecklistModalState !== 'undefined' && activeChecklistModalState) {
        renderBlockChecklistModalContent();
    }
}

function renderBlockChecklistModalContent() {
    if (!activeChecklistModalState) return;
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

        const checklist = getActiveItemsForPackOnDate(pack, viewDateStr);
        const allWithStatus = checklist.map((chk, idx) => {
            const kind = getItemKind(chk);
            const isSlipped = kind === 'avoid' && Array.isArray(chk.slippedDates) && chk.slippedDates.includes(viewDateStr);
            const isDone = kind === 'avoid'
                ? !isSlipped
                : (Array.isArray(chk.completedDates) && chk.completedDates.includes(viewDateStr));
            return { chk, originalIdx: idx, kind, isDone, isSlipped };
        });

        const pendingCount = allWithStatus.filter(x => !x.isDone).length;
        const doneCount = allWithStatus.length - pendingCount;

        document.getElementById('chkModalDot').style.backgroundColor = pack.color || '#10b981';
        document.getElementById('chkModalTitle').innerText = `📋 ${pack.name}`;
        document.getElementById('chkModalSub').innerText = `${formatPackScheduleSummary(pack)} • ${viewDateStr} • Drag ⋮⋮ to reorder`;
        document.getElementById('chkModalProgressBadge').innerText = `${doneCount} / ${allWithStatus.length} Done`;

        const livePill = document.getElementById('chkModalLivePill');
        if (livePill) livePill.classList.add('hidden');

        const allBtn = document.getElementById('chkFilterAllBtn');
        const pendingBtn = document.getElementById('chkFilterPendingBtn');
        const doneBtn = document.getElementById('chkFilterDoneBtn');

        allBtn.innerText = `All (${allWithStatus.length})`;
        pendingBtn.innerText = `Pending (${pendingCount})`;
        doneBtn.innerText = `Done (${doneCount})`;

        allBtn.classList.toggle('active', filter === 'all');
        pendingBtn.classList.toggle('active', filter === 'pending');
        doneBtn.classList.toggle('active', filter === 'done');

        const filtered = allWithStatus.filter(item => {
            if (filter === 'pending') return !item.isDone;
            if (filter === 'done') return item.isDone;
            return true;
        });

        const listEl = document.getElementById('modalChecklistItemsList');
        listEl.innerHTML = '';

        if (filtered.length === 0) {
            const emptyMsg = filter === 'pending'
                ? '🎉 No pending or slipped items in this pack!'
                : filter === 'done'
                    ? 'No items completed yet.'
                    : 'No active checklist items for this date.';
            listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
            return;
        }

        filtered.forEach((item, displayIdx) => {
            const chk = item.chk;
            const isCounted = isChecklistItemCountedInDiscipline(chk);
            const weightHtml = renderWeightPillHtml(getItemWeight(chk));
            const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'pack', pack, item: chk }, viewDateStr), item.kind, getItemWeight(chk));
            const customSchBadge = (chk.schedule && chk.schedule.type)
                ? `<span class="item-schedule-pill">📆 ${escapeHtml(formatScheduleRuleSummary(chk.schedule))}</span>`
                : '';

            const row = document.createElement('div');
            row.className = `checklist-item-row sortable-item ${item.kind === 'avoid' ? (item.isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean') : (item.isDone ? 'is-done' : '')}`;
            row.dataset.id = chk.id;

            if (item.kind === 'avoid') {
                const slipNote = (chk.slipNotes && chk.slipNotes[viewDateStr]) ? chk.slipNotes[viewDateStr] : '';
                row.innerHTML = `
                    <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                        <span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>
                        <div style="min-width:0; flex:1;">
                            <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                <span class="sortable-index">${displayIdx + 1}.</span>
                                <span class="avoid-badge ${item.isSlipped ? 'is-slipped' : ''}">${item.isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                                <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                                ${weightHtml}
                                ${streakHtml}
                                ${customSchBadge}
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                            ${item.isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                        </div>
                    </div>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="togglePackAvoidSlip('${packId}', '${chk.id}', '${viewDateStr}')" class="avoid-toggle-btn ${item.isSlipped ? 'is-slipped' : ''}">
                            ${item.isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                        </button>
                        <button type="button" onclick="editPackItemFromModal('${packId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                        <button type="button" onclick="deletePackItemFromToday('${packId}', '${chk.id}')" class="btn-icon-delete">✕</button>
                    </div>
                `;
            } else {
                row.innerHTML = `
                    <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                        <span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>
                        <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                            <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                                ${item.isDone ? 'checked' : ''}
                                onchange="togglePackChecklistItem('${packId}', '${chk.id}', '${viewDateStr}')">
                            <div style="min-width:0;">
                                <div class="checklist-item-title" style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                    <span><span class="sortable-index">${displayIdx + 1}.</span>${escapeHtml(chk.title)}</span>
                                    ${weightHtml}
                                    ${streakHtml}
                                    ${customSchBadge}
                                    ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                                </div>
                                ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                            </div>
                        </label>
                    </div>
                    <div class="btn-row" style="flex-shrink:0;">
                        <button type="button" onclick="editPackItemFromModal('${packId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                        <button type="button" onclick="deletePackItemFromToday('${packId}', '${chk.id}')" class="btn-icon-delete">✕</button>
                    </div>
                `;
            }
            listEl.appendChild(row);
        });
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

    const [startH, startM] = block.start.split(':').map(Number);
    const [endH, endM] = block.end.split(':').map(Number);
    const blockStartMins = startH * 60 + startM;
    let blockEndMins = endH * 60 + endM;
    if (blockEndMins === 0 && blockStartMins > 0) blockEndMins = 1440;
    const isActive = isViewingToday && currentMinutes >= blockStartMins && currentMinutes < blockEndMins;

    const cat = appData.categories.find(c => c.id === block.categoryId) || { name: 'Category', color: '#6366f1' };
    const checklist = block.checklist || [];

    const allWithStatus = checklist.map((chk, idx) => {
        const kind = getItemKind(chk);
        const isSlipped = kind === 'avoid' && Array.isArray(chk.slippedDates) && chk.slippedDates.includes(viewDateStr);
        const isDone = kind === 'avoid'
            ? !isSlipped
            : (Array.isArray(chk.completedDates) && chk.completedDates.includes(viewDateStr));
        return { chk, originalIdx: idx, kind, isDone, isSlipped };
    });

    const pendingCount = allWithStatus.filter(x => !x.isDone).length;
    const doneCount = allWithStatus.length - pendingCount;

    document.getElementById('chkModalDot').style.backgroundColor = cat.color;
    document.getElementById('chkModalTitle').innerText = `${cat.name} • ${block.label}`;
    document.getElementById('chkModalSub').innerText = `⏰ ${block.start} ➔ ${block.end} • ${viewDateStr} • Drag ⋮⋮ to reorder`;
    document.getElementById('chkModalProgressBadge').innerText = `${doneCount} / ${allWithStatus.length} Done`;

    const livePill = document.getElementById('chkModalLivePill');
    if (livePill) livePill.classList.toggle('hidden', !isActive);

    const allBtn = document.getElementById('chkFilterAllBtn');
    const pendingBtn = document.getElementById('chkFilterPendingBtn');
    const doneBtn = document.getElementById('chkFilterDoneBtn');

    allBtn.innerText = `All (${allWithStatus.length})`;
    pendingBtn.innerText = `Pending (${pendingCount})`;
    doneBtn.innerText = `Done (${doneCount})`;

    allBtn.classList.toggle('active', filter === 'all');
    pendingBtn.classList.toggle('active', filter === 'pending');
    doneBtn.classList.toggle('active', filter === 'done');

    const filtered = allWithStatus.filter(item => {
        if (filter === 'pending') return !item.isDone;
        if (filter === 'done') return item.isDone;
        return true;
    });

    const listEl = document.getElementById('modalChecklistItemsList');
    listEl.innerHTML = '';

    if (filtered.length === 0) {
        const emptyMsg = filter === 'pending'
            ? '🎉 No pending or slipped items left in this block!'
            : filter === 'done'
                ? 'No items checked off yet.'
                : 'No checklist items in this block.';
        listEl.innerHTML = `<div class="empty-state">${emptyMsg}</div>`;
        return;
    }

    filtered.forEach((item, displayIdx) => {
        const chk = item.chk;
        const isCounted = isChecklistItemCountedInDiscipline(chk);
        const weightHtml = renderWeightPillHtml(getItemWeight(chk));
        const streakHtml = renderStreakPillHtml(calculateItemStreak({ source: 'template', tplId, item: chk }, viewDateStr), item.kind, getItemWeight(chk));

        const row = document.createElement('div');
        row.className = `checklist-item-row sortable-item ${item.kind === 'avoid' ? (item.isSlipped ? 'is-avoid-slipped' : 'is-avoid-clean') : (item.isDone ? 'is-done' : '')}`;
        row.dataset.id = chk.id;

        if (item.kind === 'avoid') {
            const slipNote = (chk.slipNotes && chk.slipNotes[viewDateStr]) ? chk.slipNotes[viewDateStr] : '';
            row.innerHTML = `
                <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                    <span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>
                    <div style="min-width:0; flex:1;">
                        <div style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                            <span class="sortable-index">${displayIdx + 1}.</span>
                            <span class="avoid-badge ${item.isSlipped ? 'is-slipped' : ''}">${item.isSlipped ? '⚠️ Slipped' : '🛡️ Avoid'}</span>
                            <span class="checklist-item-title">${escapeHtml(chk.title)}</span>
                            ${weightHtml}
                            ${streakHtml}
                            ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                        ${item.isSlipped && slipNote ? `<div class="checklist-item-desc" style="color:#fecdd3;">Note: ${escapeHtml(slipNote)}</div>` : ''}
                    </div>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="toggleBlockAvoidSlip('${tplId}', '${blockId}', '${chk.id}', '${viewDateStr}')" class="avoid-toggle-btn ${item.isSlipped ? 'is-slipped' : ''}">
                        ${item.isSlipped ? '⚠️ Slipped' : '🛡️ Clean'}
                    </button>
                    <button type="button" onclick="editChecklistItemFromModal('${tplId}', '${blockId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button type="button" onclick="deleteChecklistItemFromToday('${tplId}', '${blockId}', '${chk.id}')" class="btn-icon-delete">✕</button>
                </div>
            `;
        } else {
            row.innerHTML = `
                <div style="display:flex; align-items:flex-start; gap:0.45rem; min-width:0; flex:1;">
                    <span class="drag-handle" title="Drag to reorder" style="margin-top:0.05rem;">⋮⋮</span>
                    <label style="display:flex; align-items:flex-start; gap:0.55rem; cursor:pointer; min-width:0; flex:1;">
                        <input type="checkbox" class="form-checkbox" style="margin-top:0.2rem;"
                            ${item.isDone ? 'checked' : ''}
                            onchange="toggleChecklistItemToday('${tplId}', '${blockId}', '${chk.id}', '${viewDateStr}')">
                        <div style="min-width:0;">
                            <div class="checklist-item-title" style="display:flex; align-items:center; gap:0.38rem; flex-wrap:wrap;">
                                <span><span class="sortable-index">${displayIdx + 1}.</span>${escapeHtml(chk.title)}</span>
                                ${weightHtml}
                                ${streakHtml}
                                ${!isCounted ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                            </div>
                            ${chk.description ? `<div class="checklist-item-desc">${escapeHtml(chk.description)}</div>` : ''}
                        </div>
                    </label>
                </div>
                <div class="btn-row" style="flex-shrink:0;">
                    <button type="button" onclick="editChecklistItemFromModal('${tplId}', '${blockId}', '${chk.id}')" class="btn btn-secondary btn-sm">Edit</button>
                    <button type="button" onclick="deleteChecklistItemFromToday('${tplId}', '${blockId}', '${chk.id}')" class="btn-icon-delete">✕</button>
                </div>
            `;
        }
        listEl.appendChild(row);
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

    // Visual Stacked Split Bar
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

    // Splits List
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
                closeLogDetailModal();
                if (activeDayInspectorDateStr) closeDayInspectorModal();
                editLoggedTask(targetId);
            };
        }
    }
}

// ==========================================================================
// FULL TEMPLATE INSPECTOR MODAL RENDERER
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

    // Category Summary Pills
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

    // Blocks Timeline List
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
            const chkItemsHtml = checklist.map((c, cIdx) => `
                <div class="tpl-detail-chk-item">
                    <span class="font-mono" style="color:var(--accent-cyan); font-weight:800;">${cIdx + 1}.</span>
                    <div style="min-width:0;">
                        <div style="display:flex; align-items:center; gap:0.35rem; flex-wrap:wrap; font-weight:700; color:#fff;">
                            <span>${escapeHtml(c.title)}</span>
                            ${getItemKind(c) === 'avoid' ? '<span class="avoid-badge">🛡️ Avoid</span>' : ''}
                            ${renderWeightPillHtml(getItemWeight(c))}
                            ${c.countInDiscipline === false ? '<span class="discipline-excluded-badge">○ Not Scored</span>' : ''}
                        </div>
                        ${c.description ? `<div class="desc-multiline" style="font-size:0.78rem; color:var(--text-secondary);">${escapeHtml(c.description)}</div>` : ''}
                    </div>
                </div>
            `).join('');

            checklistSectionHtml = `
                <div class="tpl-detail-subbox">
                    <span class="tpl-detail-subbox-label">📋 Checklist (${checklist.length})</span>
                    ${chkItemsHtml}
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
                        <span class="time-pill">${escapeHtml(b.start)} ➔ ${escapeHtml(b.end)}</span>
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
