/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
let adminCsrfToken = sessionStorage.getItem('emrs.csrfToken');
let allAccounts = [];
let pendingVerifications = [];
let reviewedVerifications = [];
let pendingRequests = [];
let decidedRequests = [];
let responseUnits = [];
let personnelAccounts = [];

/* ============================== SHARED HELPERS ============================== */

function makeElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function showToast(message) {
    const toast = document.getElementById('toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(showToast.timer);
    showToast.timer = setTimeout(() => toast.classList.remove('show'), 3200);
}

async function adminRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    if (options.method && options.method !== 'GET') headers['X-CSRF-Token'] = adminCsrfToken;
    const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers, credentials: 'include' });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
        window.location.href = '../Authentication/Staff/staff-login.html';
    }
    if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
    return data;
}

function appendEmpty(container, message) {
    container.replaceChildren(makeElement('div', 'empty-state', message));
}

function makeBadge(label) {
    const normalized = String(label || 'Unknown').toLowerCase().replace(/\s+/g, '-');
    return makeElement('span', `badge badge-${normalized}`, label || 'Unknown');
}

function addRecordDetails(container, label, value) {
    const detail = makeElement('div', 'record-detail');
    detail.append(makeElement('span', '', label), makeElement('strong', '', value || '—'));
    container.appendChild(detail);
}

function createRecordCard(title, subtitle, details, status) {
    const card = makeElement('article', 'record-row');
    const avatar = makeElement('div', 'record-avatar', (title || 'EM').split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase());
    const main = makeElement('div', 'record-main');
    main.append(makeElement('strong', '', title), makeElement('small', '', subtitle));
    const detailWrap = makeElement('div', 'record-badges');
    (details || []).forEach(item => detailWrap.appendChild(makeBadge(item)));
    if (status) detailWrap.appendChild(makeBadge(status));
    card.append(avatar, main, detailWrap);
    return card;
}

function createActionButton(label, style, callback) {
    const button = makeElement('button', `small-button ${style || ''}`, label);
    button.type = 'button';
    button.addEventListener('click', callback);
    return button;
}

function addActions(card, actions) {
    const wrapper = makeElement('div', 'record-actions');
    actions.forEach(action => wrapper.appendChild(createActionButton(action.label, action.style, action.callback)));
    card.appendChild(wrapper);
}

/* ============================== NAVIGATION ============================== */

const adminTabs = document.querySelectorAll('.admin-tab');
const adminViews = document.querySelectorAll('.admin-view');

function showView(viewName) {
    adminTabs.forEach(tab => tab.classList.toggle('active', tab.dataset.view === viewName));
    adminViews.forEach(view => view.classList.toggle('active', view.id === `view-${viewName}`));
    window.scrollTo(0, 0);
}

adminTabs.forEach(tab => tab.addEventListener('click', () => showView(tab.dataset.view)));
document.querySelectorAll('[data-goto]').forEach(link => link.addEventListener('click', () => showView(link.dataset.goto)));

/* ============================== MODAL ============================== */

const modalOverlay = document.getElementById('modalOverlay');

function openModal(title, content) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').replaceChildren(content);
    document.getElementById('modalFooter').replaceChildren();
    modalOverlay.hidden = false;
}

function closeModal() { modalOverlay.hidden = true; }
document.getElementById('modalClose').addEventListener('click', closeModal);
modalOverlay.addEventListener('click', event => { if (event.target === modalOverlay) closeModal(); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') closeModal(); });

/* ============================== LOAD ADMIN OVERVIEW ============================== */

async function loadOverview() {
    const data = await adminRequest('/api/administrator/overview');
    const overview = data.overview;
    const counts = { 1: 0, 2: 0, 3: 0, 4: 0 };
    let suspended = 0;
    overview.accounts.forEach(row => {
        counts[row.role_id] = (counts[row.role_id] || 0) + row.total;
        if (row.account_status === 'Suspended') suspended += row.total;
    });
    const statCards = document.getElementById('accountStats');
    statCards.replaceChildren();
    [
        ['Residents', counts[1], 'stat-navy'],
        ['Personnel', counts[2], 'stat-red'],
        ['Dispatchers', counts[3], 'stat-orange'],
        ['Suspended Accounts', suspended, 'stat-navy']
    ].forEach(([label, value, color]) => {
        const card = makeElement('article', `stat-card ${color}`);
        card.append(makeElement('strong', '', String(value)), makeElement('span', '', label));
        statCards.appendChild(card);
    });

    const pendingIdentity = overview.identityVerifications.find(item => item.verification_status === 'Pending')?.total || 0;
    const pendingRequestsCount = overview.registrationRequests.find(item => item.request_status === 'Pending')?.total || 0;
    document.getElementById('verificationTabCount').textContent = pendingIdentity;
    document.getElementById('requestsTabCount').textContent = pendingRequestsCount;
    const attention = document.getElementById('attentionList');
    attention.replaceChildren();
    [
        ['Identity verifications awaiting review', pendingIdentity, 'verification'],
        ['Personnel / Dispatcher requests awaiting review', pendingRequestsCount, 'requests']
    ].forEach(([label, total, view]) => {
        const row = makeElement('div', 'attention-item');
        const info = makeElement('div', 'attention-text');
        info.append(makeElement('strong', '', label), makeElement('small', '', `${total} pending`));
        row.append(info, createActionButton('Review', 'small-button-primary', () => showView(view)));
        attention.appendChild(row);
    });

    const snapshot = document.getElementById('snapshotNumbers');
    snapshot.replaceChildren();
    [
        ['Total reports', overview.reportTotals.total_reports],
        ['Active reports', overview.reportTotals.active_reports],
        ['Resolved reports', overview.reportTotals.resolved_reports]
    ].forEach(([label, value]) => {
        const box = makeElement('div', 'snapshot-number');
        box.append(makeElement('strong', '', String(value)), makeElement('span', '', label));
        snapshot.appendChild(box);
    });
    const categoryBars = document.getElementById('categoryBars');
    categoryBars.replaceChildren();
    const largest = Math.max(1, ...overview.reportsByCategory.map(row => row.total));
    overview.reportsByCategory.forEach(row => {
        const line = makeElement('div', 'category-row');
        line.appendChild(makeElement('span', 'category-name', row.category_name));
        const track = makeElement('div', 'category-track');
        const fill = makeElement('div', 'category-fill');
        fill.style.width = `${Math.round(row.total / largest * 100)}%`;
        track.appendChild(fill);
        line.append(track, makeElement('span', 'category-value', String(row.total)));
        categoryBars.appendChild(line);
    });

    const systemInfo = document.querySelectorAll('.status-list em');
    if (systemInfo[0]) systemInfo[0].textContent = 'Connected';
    if (systemInfo[1]) systemInfo[1].textContent = 'Connected';
    if (systemInfo[2]) systemInfo[2].textContent = 'Provider required';
    if (systemInfo[3]) systemInfo[3].textContent = 'Private storage';
}

/* ============================== ACCOUNT DIRECTORY ============================== */

async function loadAccounts() {
    const data = await adminRequest('/api/administrator/accounts');
    allAccounts = data.accounts;
    renderAccounts(1);
    renderAccounts(2);
    renderAccounts(3);
    renderAccounts(5);
}

function renderAccounts(roleId) {
    const targetId = roleId === 1 ? 'residentList' : roleId === 2 ? 'personnelList' : roleId === 5 ? 'responderList' : 'dispatcherList';
    const container = document.getElementById(targetId);
    const search = roleId === 1 ? document.getElementById('residentSearch')?.value.toLowerCase() || '' : '';
    const statusFilter = roleId === 1 ? document.getElementById('residentStatusFilter')?.value || 'all' : 'all';
    const verificationFilter = roleId === 1 ? document.getElementById('residentVerificationFilter')?.value || 'all' : 'all';
    const accounts = allAccounts.filter(account => Number(account.role_id) === roleId).filter(account => {
        const name = roleId === 1 ? `${account.first_name || ''} ${account.surname || ''}` : account.staff_full_name || '';
        const matchesSearch = !search || `${name} ${account.mobile_number} ${account.barangay_name || ''} ${account.user_id}`.toLowerCase().includes(search);
        const matchesStatus = statusFilter === 'all' || account.account_status === statusFilter;
        const matchesVerification = verificationFilter === 'all' || account.identity_status === verificationFilter;
        return matchesSearch && matchesStatus && matchesVerification;
    });
    container.replaceChildren();
    if (!accounts.length) { appendEmpty(container, 'No accounts found.'); return; }
    accounts.forEach(account => {
        const name = roleId === 1
            ? `${account.first_name || ''} ${account.middle_name || ''} ${account.surname || ''}`.replace(/\s+/g, ' ').trim()
            : account.staff_full_name || `${roleId === 2 ? 'Personnel' : roleId === 5 ? 'Responder' : 'Dispatcher'} #${account.user_id}`;
        const subtitle = `Account #${account.user_id} · ${account.mobile_number}`;
        const detail = roleId === 1 ? [account.barangay_name || 'Barangay unavailable', `Identity: ${account.identity_status || 'Pending'}`] : roleId === 5 ? [account.organization_name || 'Independent / Unaffiliated', account.qualifications || 'Qualifications not listed', account.unit_id ? `Unit #${account.unit_id}` : 'Independent Responder'] : [account.staff_type || 'Staff', account.shift || 'Shift not set', account.unit_id ? `Unit #${account.unit_id}` : 'No unit assigned'];
        const card = createRecordCard(name, subtitle, detail, account.account_status);
        const nextStatus = account.account_status === 'Suspended' ? 'Active' : 'Suspended';
        addActions(card, [{
            label: nextStatus === 'Active' ? 'Reactivate' : 'Suspend',
            style: nextStatus === 'Active' ? 'small-button-primary' : 'small-button-danger',
            callback: async () => {
                if (!window.confirm(`Set account #${account.user_id} to ${nextStatus}?`)) return;
                try {
                    await adminRequest(`/api/administrator/accounts/${account.user_id}/status`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
                    showToast('Account status updated.');
                    await refreshAdminData();
                } catch (error) { showToast(error.message); }
            }
        }]);
        container.appendChild(card);
    });
}

/* ============================== IDENTITY VERIFICATION ============================== */

async function loadVerifications() {
    const [pending, approved, rejected] = await Promise.all([
        adminRequest('/api/administrator/identity-verifications?status=Pending'),
        adminRequest('/api/administrator/identity-verifications?status=Approved'),
        adminRequest('/api/administrator/identity-verifications?status=Rejected')
    ]);
    pendingVerifications = pending.verifications;
    reviewedVerifications = approved.verifications.concat(rejected.verifications);
    renderVerifications();
}

function renderVerifications() {
    const pendingContainer = document.getElementById('verificationPendingList');
    const reviewedContainer = document.getElementById('verificationReviewedList');
    pendingContainer.replaceChildren();
    reviewedContainer.replaceChildren();
    if (!pendingVerifications.length) appendEmpty(pendingContainer, 'No identity verifications are awaiting review.');
    pendingVerifications.forEach(record => {
        const name = `${record.first_name} ${record.middle_name || ''} ${record.surname}`.replace(/\s+/g, ' ').trim();
        const card = createRecordCard(name, `Account #${record.user_id} · ${record.mobile_number}`, [record.id_type, record.barangay_name, record.complete_address], record.verification_status);
        addActions(card, [
            { label: 'View ID', style: 'small-button-primary', callback: () => window.open(`${API_BASE_URL}/api/administrator/identity-verifications/${record.verification_id}/document`, '_blank', 'noopener') },
            { label: 'Approve', style: 'small-button-primary', callback: () => reviewIdentity(record.verification_id, 'Approved') },
            { label: 'Reject', style: 'small-button-danger', callback: () => reviewIdentity(record.verification_id, 'Rejected') }
        ]);
        pendingContainer.appendChild(card);
    });
    if (!reviewedVerifications.length) appendEmpty(reviewedContainer, 'No reviewed identity documents yet.');
    reviewedVerifications.forEach(record => {
        const name = `${record.first_name} ${record.surname}`;
        const card = createRecordCard(name, `Account #${record.user_id} · ${record.mobile_number}`, [record.id_type, record.barangay_name], record.verification_status);
        addActions(card, [{ label: 'View ID', style: 'small-button-primary', callback: () => window.open(`${API_BASE_URL}/api/administrator/identity-verifications/${record.verification_id}/document`, '_blank', 'noopener') }]);
        reviewedContainer.appendChild(card);
    });
}

async function reviewIdentity(verificationId, status) {
    const remarks = status === 'Rejected' ? window.prompt('Enter the reason for rejecting this identity document:') : window.prompt('Optional review remarks:');
    if (status === 'Rejected' && !remarks?.trim()) { showToast('A rejection reason is required.'); return; }
    try {
        await adminRequest(`/api/administrator/identity-verifications/${verificationId}`, { method: 'PATCH', body: JSON.stringify({ status, remarks: remarks || null }) });
        showToast(`Identity verification ${status.toLowerCase()}.`);
        await refreshAdminData();
    } catch (error) { showToast(error.message); }
}

/* ============================== REGISTRATION REQUESTS ============================== */

async function loadRequests() {
    const [pending, approved, rejected] = await Promise.all([
        adminRequest('/api/administrator/registration-requests?status=Pending'),
        adminRequest('/api/administrator/registration-requests?status=Approved'),
        adminRequest('/api/administrator/registration-requests?status=Rejected')
    ]);
    pendingRequests = pending.requests;
    decidedRequests = approved.requests.concat(rejected.requests);
    renderRequests();
}

function renderRequests() {
    const pendingContainer = document.getElementById('requestPendingList');
    const decidedContainer = document.getElementById('requestDecidedList');
    const filter = document.getElementById('requestTypeFilter').value;
    pendingContainer.replaceChildren();
    decidedContainer.replaceChildren();
    const renderGroup = (items, container, isPending) => {
        const filtered = items.filter(item => filter === 'all' || item.requested_role === filter);
        if (!filtered.length) { appendEmpty(container, isPending ? 'No pending registration requests.' : 'No decided requests.'); return; }
        filtered.forEach(item => {
            const card = createRecordCard(item.full_name, `Request #${item.request_id} · ${item.mobile_number}`, [item.requested_role, item.request_type, item.details || 'No additional details'], item.request_status);
            if (isPending) addActions(card, [
                { label: 'Approve', style: 'small-button-primary', callback: () => reviewRequest(item.request_id, 'Approved') },
                { label: 'Reject', style: 'small-button-danger', callback: () => reviewRequest(item.request_id, 'Rejected') }
            ]);
            container.appendChild(card);
        });
    };
    renderGroup(pendingRequests, pendingContainer, true);
    renderGroup(decidedRequests, decidedContainer, false);
}

async function reviewRequest(requestId, status) {
    let mobileVerified = false;
    if (status === 'Approved') {
        mobileVerified = window.confirm('Before approval, confirm that you have personally verified the applicant’s mobile number. Continue only if verified.');
        if (!mobileVerified) return;
    } else if (!window.confirm('Reject this staff registration request?')) {
        return;
    }
    try {
        const result = await adminRequest(`/api/administrator/registration-requests/${requestId}`, {
            method: 'PATCH',
            body: JSON.stringify({ status, mobileVerified })
        });
        showToast(`Registration request ${status.toLowerCase()}.`);
        await refreshAdminData();
        if (result.account && result.account.temporaryPassword) {
            const message = makeElement('div', 'temporary-password-panel');
            message.append(
                makeElement('p', '', `Staff account #${result.account.userId} has been created for ${result.account.mobileNumber}.`),
                makeElement('p', '', 'Copy this temporary password now. It will not be displayed again.'),
                makeElement('code', '', result.account.temporaryPassword)
            );
            const copy = makeElement('button', 'button button-primary', 'Copy Temporary Password');
            copy.type = 'button';
            copy.addEventListener('click', async () => {
                try { await navigator.clipboard.writeText(result.account.temporaryPassword); showToast('Temporary password copied.'); }
                catch (_) { showToast('Clipboard access is unavailable. Copy the password manually.'); }
            });
            message.appendChild(copy);
            openModal('Staff Request Approved', message);
        }
    } catch (error) { showToast(error.message); }
}

/* ============================== DIRECT STAFF ACCOUNT CREATION ============================== */

async function openCreateStaffModal(roleName) {
    const content = document.createElement('form');
    content.id = 'createStaffForm';
    content.className = 'admin-create-form';
    const roleId = roleName === 'Personnel' ? 2 : roleName === 'Responder' ? 5 : 3;
    const fields = [
        ['Full name', 'fullName', 'text'],
        ['Mobile number', 'mobileNumber', 'tel'],
        ['Staff type / department', 'staffType', 'text'],
        ['Shift (optional)', 'shift', 'text']
    ];
    fields.forEach(([label, name, type]) => {
        const wrapper = makeElement('label', 'create-field');
        wrapper.appendChild(makeElement('span', '', label));
        const input = makeElement('input');
        input.name = name;
        input.type = type;
        input.required = name !== 'shift';
        if (name === 'mobileNumber') input.placeholder = '09XXXXXXXXX';
        wrapper.appendChild(input);
        content.appendChild(wrapper);
    });
    if (roleId === 2 || roleId === 5) {
        const wrapper = makeElement('label', 'create-field');
        wrapper.appendChild(makeElement('span', '', roleId === 5 ? 'Affiliated response unit (leave blank for independent Responder)' : 'Response unit (optional)'));
        const select = makeElement('select');
        select.name = 'unitId';
        const empty = makeElement('option', '', 'No unit assigned');
        empty.value = '';
        select.appendChild(empty);
        responseUnits.filter(unit => unit.is_active && unit.effective_status !== 'Deployed').forEach(unit => {
            const option = makeElement('option', '', `${unit.unit_code} · ${unit.unit_type}`);
            option.value = unit.unit_id;
            select.appendChild(option);
        });
        wrapper.appendChild(select);
        content.appendChild(wrapper);
    }
    if (roleId === 5) {
        [['Organization (optional)', 'organizationName'], ['Qualifications (optional)', 'qualifications']].forEach(([label, name]) => {
            const wrapper = makeElement('label', 'create-field');
            wrapper.appendChild(makeElement('span', '', label));
            const input = makeElement('input'); input.name = name; input.type = 'text'; input.maxLength = name === 'qualifications' ? 1000 : 160;
            wrapper.appendChild(input); content.appendChild(wrapper);
        });
    }
    const verifiedLabel = makeElement('label', 'create-verified-check');
    const verified = makeElement('input');
    verified.type = 'checkbox';
    verified.name = 'mobileVerified';
    verified.required = true;
    verifiedLabel.append(verified, makeElement('span', '', 'I have verified this mobile number with the staff member.'));
    content.appendChild(verifiedLabel);
    const submit = makeElement('button', 'button button-primary', 'Create Account');
    submit.type = 'submit';
    content.appendChild(submit);
    openModal(`Create ${roleName} Account`, content);
    content.addEventListener('submit', async function (event) {
        event.preventDefault();
        if (!content.reportValidity()) return;
        const form = new FormData(content);
        const payload = {
            roleId,
            fullName: form.get('fullName'),
            mobileNumber: form.get('mobileNumber'),
            staffType: form.get('staffType'),
            shift: form.get('shift'),
            unitId: form.get('unitId'),
            organizationName: form.get('organizationName'),
            qualifications: form.get('qualifications'),
            mobileVerified: verified.checked
        };
        submit.disabled = true;
        try {
            const result = await adminRequest('/api/administrator/accounts/staff', { method: 'POST', body: JSON.stringify(payload) });
            closeModal();
            const message = makeElement('div', 'temporary-password-panel');
            message.append(makeElement('p', '', `Account #${result.account.userId} created for ${result.account.mobileNumber}.`), makeElement('p', '', 'Copy this temporary password now. It will not be displayed again.'), makeElement('code', '', result.account.temporaryPassword));
            const copy = makeElement('button', 'button button-primary', 'Copy Temporary Password');
            copy.type = 'button';
            copy.addEventListener('click', async () => { try { await navigator.clipboard.writeText(result.account.temporaryPassword); showToast('Temporary password copied.'); } catch (_) { showToast('Clipboard access is unavailable. Copy the password manually.'); } });
            message.appendChild(copy);
            openModal('Staff Account Created', message);
            await refreshAdminData();
        } catch (error) {
            showToast(error.message);
            submit.disabled = false;
        }
    });
}

document.querySelectorAll('[data-create]').forEach(button => button.addEventListener('click', () => openCreateStaffModal(button.dataset.create)));


/* ============================== RESPONSE UNIT MANAGEMENT ============================== */

async function loadResponseUnits() {
    const data = await adminRequest('/api/administrator/response-units');
    responseUnits = Array.isArray(data.units) ? data.units : [];
    personnelAccounts = Array.isArray(data.personnel) ? data.personnel : [];
    renderResponseUnits();
}

function renderResponseUnits() {
    const container = document.getElementById('responseUnitList');
    const unassigned = document.getElementById('unassignedPersonnelList');
    container.replaceChildren();
    unassigned.replaceChildren();

    if (!responseUnits.length) {
        appendEmpty(container, 'No response units have been created. Create the first unit to make it available for Dispatcher assignment.');
    }

    responseUnits.forEach(unit => {
        const card = makeElement('article', 'admin-response-unit-card');
        const heading = makeElement('div', 'admin-response-unit-heading');
        const identity = makeElement('div', '');
        identity.append(
            makeElement('strong', '', `${unit.unit_code} · ${unit.unit_type}`),
            makeElement('small', '', `${unit.personnel_count} active Personnel member(s) · ${unit.is_active ? 'Active inventory' : 'Archived'}`)
        );
        const statusClass = unit.is_active ? String(unit.effective_status || unit.availability_status).toLowerCase() : 'archived';
        const status = makeElement('span', `unit-status-badge unit-status-${statusClass}`, unit.is_active ? (unit.effective_status || unit.availability_status) : 'Archived');
        heading.append(identity, status);

        const memberList = makeElement('div', 'admin-unit-members');
        if (!unit.personnel || !unit.personnel.length) {
            memberList.appendChild(makeElement('p', 'empty-state', 'No active Personnel members assigned. This unit cannot be dispatched yet.'));
        } else {
            unit.personnel.forEach(member => {
                const row = makeElement('div', 'admin-unit-member');
                row.append(
                    makeElement('span', '', `${member.full_name} · ${member.staff_type || 'Personnel'}${member.shift ? ` · ${member.shift}` : ''}`)
                );
                const remove = makeElement('button', 'small-button-danger', 'Remove');
                remove.type = 'button';
                remove.disabled = unit.effective_status === 'Deployed';
                remove.addEventListener('click', async () => {
                    if (!window.confirm(`Remove ${member.full_name} from ${unit.unit_code}?`)) return;
                    remove.disabled = true;
                    try {
                        await adminRequest(`/api/administrator/personnel/${member.user_id}/unit`, {
                            method: 'PATCH', body: JSON.stringify({ unitId: null })
                        });
                        await loadResponseUnits();
                        showToast('Personnel removed from the response unit.');
                    } catch (error) { showToast(error.message); remove.disabled = false; }
                });
                row.appendChild(remove);
                memberList.appendChild(row);
            });
        }

        const availablePersonnel = personnelAccounts.filter(person => person.unit_id === null || person.unit_id === undefined);
        if (unit.is_active) {
            const assignment = makeElement('div', 'admin-unit-assignment');
            const select = makeElement('select');
            select.setAttribute('aria-label', `Assign Personnel to ${unit.unit_code}`);
            const placeholder = makeElement('option', '', 'Select unassigned Personnel');
            placeholder.value = '';
            select.appendChild(placeholder);
            availablePersonnel.forEach(person => {
                const option = makeElement('option', '', `${person.full_name} · ${person.staff_type}`);
                option.value = person.user_id;
                select.appendChild(option);
            });
            const assign = makeElement('button', 'small-button-primary', 'Assign Personnel');
            assign.type = 'button';
            assign.disabled = unit.effective_status === 'Deployed' || !availablePersonnel.length;
            assign.addEventListener('click', async () => {
                if (!select.value) { showToast('Select a Personnel account first.'); return; }
                assign.disabled = true;
                try {
                    await adminRequest(`/api/administrator/personnel/${select.value}/unit`, {
                        method: 'PATCH', body: JSON.stringify({ unitId: unit.unit_id })
                    });
                    await loadResponseUnits();
                    showToast('Personnel assigned to the response unit.');
                } catch (error) { showToast(error.message); assign.disabled = false; }
            });
            assignment.append(select, assign);
            memberList.appendChild(assignment);
        }

        const actions = makeElement('div', 'admin-unit-actions');
        const edit = makeElement('button', 'button button-secondary', 'Edit Unit');
        edit.type = 'button';
        edit.addEventListener('click', () => openEditResponseUnitModal(unit));
        actions.appendChild(edit);
        card.append(heading, memberList, actions);
        container.appendChild(card);
    });

    const noUnitPersonnel = personnelAccounts.filter(person => person.unit_id === null || person.unit_id === undefined);
    if (!noUnitPersonnel.length) {
        appendEmpty(unassigned, 'All active Personnel accounts are assigned to a response unit.');
    } else {
        noUnitPersonnel.forEach(person => {
            const row = createRecordCard(
                person.full_name,
                `Account #${person.user_id} · ${person.mobile_number}`,
                [person.staff_type || 'Personnel', person.shift || 'Shift not set'],
                'Unassigned'
            );
            unassigned.appendChild(row);
        });
    }
}

function openCreateResponseUnitModal() {
    const form = makeElement('form', 'admin-create-form');
    [['Unit code', 'unitCode', 'text'], ['Unit type', 'unitType', 'text']].forEach(([label, name, type]) => {
        const wrapper = makeElement('label', 'create-field');
        wrapper.appendChild(makeElement('span', '', label));
        const input = makeElement('input');
        input.name = name;
        input.type = type;
        input.required = true;
        input.maxLength = name === 'unitCode' ? 50 : 80;
        if (name === 'unitCode') input.placeholder = 'e.g. AMB-01';
        if (name === 'unitType') input.placeholder = 'e.g. Ambulance';
        wrapper.appendChild(input);
        form.appendChild(wrapper);
    });
    const submit = makeElement('button', 'button button-primary', 'Create Unit');
    submit.type = 'submit';
    form.appendChild(submit);
    openModal('Create Response Unit', form);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        submit.disabled = true;
        try {
            await adminRequest('/api/administrator/response-units', {
                method: 'POST', body: JSON.stringify({ unitCode: form.unitCode.value, unitType: form.unitType.value })
            });
            closeModal();
            await loadResponseUnits();
            showToast('Response unit created. Assign active Personnel before dispatching it.');
        } catch (error) { showToast(error.message); submit.disabled = false; }
    });
}

function openEditResponseUnitModal(unit) {
    const form = makeElement('form', 'admin-create-form');
    const fields = [
        ['Unit code', 'unitCode', unit.unit_code, 50],
        ['Unit type', 'unitType', unit.unit_type, 80]
    ];
    fields.forEach(([label, name, value, maxLength]) => {
        const wrapper = makeElement('label', 'create-field');
        wrapper.appendChild(makeElement('span', '', label));
        const input = makeElement('input');
        input.name = name;
        input.required = true;
        input.maxLength = maxLength;
        input.value = value;
        wrapper.appendChild(input);
        form.appendChild(wrapper);
    });
    const statusWrapper = makeElement('label', 'create-field');
    statusWrapper.appendChild(makeElement('span', '', 'Availability'));
    const statusSelect = makeElement('select');
    statusSelect.name = 'availabilityStatus';
    ['Available', 'Offline'].forEach(value => {
        const option = makeElement('option', '', value);
        option.value = value;
        statusSelect.appendChild(option);
    });
    statusSelect.value = unit.effective_status === 'Deployed' ? 'Available' : unit.availability_status;
    statusSelect.disabled = unit.effective_status === 'Deployed';
    statusWrapper.appendChild(statusSelect);
    form.appendChild(statusWrapper);

    const activeWrapper = makeElement('label', 'create-verified-check');
    const active = makeElement('input');
    active.type = 'checkbox';
    active.name = 'isActive';
    active.checked = Boolean(unit.is_active);
    active.disabled = unit.effective_status === 'Deployed';
    activeWrapper.append(active, makeElement('span', '', 'Unit is active and available for Dispatcher selection when status is Available.'));
    form.appendChild(activeWrapper);

    const submit = makeElement('button', 'button button-primary', 'Save Changes');
    submit.type = 'submit';
    form.appendChild(submit);
    openModal(`Edit ${unit.unit_code}`, form);
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        submit.disabled = true;
        try {
            await adminRequest(`/api/administrator/response-units/${unit.unit_id}`, {
                method: 'PATCH',
                body: JSON.stringify({
                    unitCode: form.unitCode.value,
                    unitType: form.unitType.value,
                    availabilityStatus: statusSelect.disabled ? 'Available' : statusSelect.value,
                    isActive: active.checked
                })
            });
            closeModal();
            await loadResponseUnits();
            showToast('Response unit updated.');
        } catch (error) { showToast(error.message); submit.disabled = false; }
    });
}

document.getElementById('createResponseUnitButton').addEventListener('click', openCreateResponseUnitModal);

/* ============================== EMERGENCY TYPE MANAGEMENT ============================== */
async function loadIncidentCategories() {
    const data = await adminRequest('/api/administrator/incident-categories');
    const target = document.getElementById('incidentCategoryList');
    target.replaceChildren();
    (data.categories || []).forEach(category => {
        const row = makeElement('article', 'record-row category-management-row');
        const main = makeElement('div', 'record-main');
        const name = document.createElement('input'); name.value = category.category_name; name.maxLength = 100; name.setAttribute('aria-label', 'Emergency type name');
        const description = document.createElement('input'); description.value = category.description || ''; description.maxLength = 2000; description.setAttribute('aria-label', 'Emergency type description');
        main.append(name, description);
        const status = makeBadge(category.is_active ? 'Active' : 'Inactive');
        const actions = makeElement('div', 'record-actions');
        const save = createActionButton('Save', 'primary', async () => { save.disabled = true; try { await adminRequest(`/api/administrator/incident-categories/${category.category_id}`, { method: 'PATCH', body: JSON.stringify({ categoryName: name.value, description: description.value }) }); showToast('Emergency type updated.'); await loadIncidentCategories(); } catch (error) { showToast(error.message); save.disabled = false; } });
        const toggle = createActionButton(category.is_active ? 'Deactivate' : 'Activate', '', async () => { toggle.disabled = true; try { await adminRequest(`/api/administrator/incident-categories/${category.category_id}/active`, { method: 'PATCH', body: JSON.stringify({ isActive: !category.is_active }) }); showToast('Emergency type availability updated.'); await loadIncidentCategories(); } catch (error) { showToast(error.message); toggle.disabled = false; } });
        actions.append(save, toggle); row.append(main, status, actions); target.appendChild(row);
    });
}
document.getElementById('createCategoryForm').addEventListener('submit', async event => {
    event.preventDefault(); const form = event.currentTarget; const button = form.querySelector('button[type="submit"]'); button.disabled = true;
    try { await adminRequest('/api/administrator/incident-categories', { method: 'POST', body: JSON.stringify({ categoryName: form.elements.categoryName.value, description: form.elements.description.value }) }); form.reset(); showToast('Emergency type added.'); await loadIncidentCategories(); }
    catch (error) { showToast(error.message); } finally { button.disabled = false; }
});

/* ============================== ACTIVITY LOGS ============================== */

async function loadActivityLogs() {
    const type = document.getElementById('logTypeFilter').value;
    const data = await adminRequest(`/api/administrator/activity-logs?type=${encodeURIComponent(type)}`);
    const container = document.getElementById('logList');
    container.replaceChildren();
    if (!data.logs.length) { appendEmpty(container, 'No administrative activity recorded yet.'); return; }
    data.logs.forEach(log => {
        const row = makeElement('div', 'log-item');
        const time = new Date(log.created_at).toLocaleString();
        row.append(makeElement('strong', '', log.activity_type), makeElement('small', '', time), makeElement('p', '', log.description));
        container.appendChild(row);
    });
    const recent = document.getElementById('recentActivity');
    recent.replaceChildren();
    data.logs.slice(0, 5).forEach(log => {
        const row = makeElement('div', 'log-item');
        row.append(makeElement('strong', '', log.activity_type), makeElement('small', '', new Date(log.created_at).toLocaleString()), makeElement('p', '', log.description));
        recent.appendChild(row);
    });
}

/* ============================== SETTINGS NOTICE ============================== */

document.getElementById('saveSettingsButton').addEventListener('click', function () {
    showToast('These settings are not saved: the current database schema does not include a system-settings table.');
});

/* ============================== REFRESH ALL ADMIN DATA ============================== */

async function refreshAdminData() {
    try {
        await Promise.all([loadOverview(), loadAccounts(), loadVerifications(), loadRequests(), loadActivityLogs(), loadResponseUnits(), loadIncidentCategories()]);
    } catch (error) {
        showToast(error.message);
    }
}

/* ============================== FILTERS ============================== */

document.getElementById('residentSearch').addEventListener('input', () => renderAccounts(1));
document.getElementById('residentStatusFilter').addEventListener('change', () => renderAccounts(1));
document.getElementById('residentVerificationFilter').addEventListener('change', () => renderAccounts(1));
document.getElementById('requestTypeFilter').addEventListener('change', renderRequests);
document.getElementById('logTypeFilter').addEventListener('change', loadActivityLogs);

/* ============================== LOGOUT ============================== */

document.getElementById('adminLogoutButton').addEventListener('click', async function () {
    try {
        await adminRequest('/api/session/logout', { method: 'POST' });
        sessionStorage.removeItem('emrs.csrfToken');
        window.location.href = '../Landing/index.html';
    } catch (error) { showToast(error.message); }
});

/* ============================== INITIALIZE ADMIN PORTAL ============================== */

async function initializeAdminPortal() {
    try {
        if (!adminCsrfToken) {
            const response = await fetch(`${API_BASE_URL}/api/csrf/token`, { credentials: 'include' });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || 'Your administrator session needs to be renewed.');
            adminCsrfToken = data.csrfToken;
            sessionStorage.setItem('emrs.csrfToken', adminCsrfToken);
        }
        await refreshAdminData();
        document.querySelector('.admin-user-text strong').textContent = 'System Administrator';
        document.querySelector('.admin-user-text small').textContent = 'Authenticated account';
    } catch (error) {
        document.getElementById('adminConnectionNotice').lastElementChild.textContent = error.message;
        showToast(error.message);
        setTimeout(() => { window.location.href = '../Authentication/Staff/staff-login.html'; }, 1500);
    }
}

initializeAdminPortal();
