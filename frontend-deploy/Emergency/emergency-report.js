/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
let csrfToken = null;

/* ============================== PAGE ELEMENTS ============================== */

const reportForm = document.getElementById('emergencyReportForm');
const categorySelect = document.getElementById('categoryId');
const barangaySelect = document.getElementById('barangayId');
const submitButton = document.getElementById('submitReportButton');
const formMessage = document.getElementById('formMessage');
const confirmationPanel = document.getElementById('confirmationPanel');

/* ============================== REQUEST HELPERS ============================== */

async function apiRequest(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
    }
    if (options.method && options.method !== 'GET' && csrfToken) {
        headers['X-CSRF-Token'] = csrfToken;
    }
    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...options,
        headers,
        credentials: 'include'
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || 'The request could not be completed.');
    return data;
}

/* ============================== LOAD REPORT OPTIONS ============================== */

async function loadFormOptions() {
    try {
        const [security, data] = await Promise.all([
            apiRequest('/api/csrf/token'),
            apiRequest('/api/emergency-reports/form-data')
        ]);
        csrfToken = security.csrfToken;
        categorySelect.innerHTML = '<option value="">Select incident category</option>';
        barangaySelect.innerHTML = '<option value="">Select barangay</option>';

        data.categories.forEach(function (category) {
            const option = document.createElement('option');
            option.value = category.category_id;
            option.textContent = category.category_name;
            categorySelect.appendChild(option);
        });

        const requestedCategory = new URLSearchParams(window.location.search).get('category');
        if (requestedCategory) {
            const matchingCategory = Array.from(categorySelect.options).find(option => option.textContent.toLowerCase() === requestedCategory.toLowerCase());
            if (matchingCategory) categorySelect.value = matchingCategory.value;
        }

        data.barangays.forEach(function (barangay) {
            const option = document.createElement('option');
            option.value = barangay.barangay_id;
            option.textContent = barangay.barangay_name;
            barangaySelect.appendChild(option);
        });

        if (!data.categories.length || !data.barangays.length) {
            formMessage.textContent = 'Report options are not configured in the database yet. Please contact the system administrator.';
            submitButton.disabled = true;
        }
    } catch (error) {
        formMessage.textContent = `${error.message} Check that the EMRS backend is running.`;
        submitButton.disabled = true;
    }
}

/* ============================== SUBMIT EMERGENCY REPORT ============================== */

reportForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!reportForm.reportValidity()) return;

    const payload = {
        categoryId: categorySelect.value,
        barangayId: barangaySelect.value,
        address: document.getElementById('address').value,
        landmark: document.getElementById('landmark').value,
        description: document.getElementById('description').value,
        incidentDateTime: document.getElementById('incidentDateTime').value
            ? new Date(document.getElementById('incidentDateTime').value).toISOString()
            : null
    };

    submitButton.disabled = true;
    submitButton.textContent = 'Submitting...';
    formMessage.textContent = '';

    try {
        const result = await apiRequest('/api/emergency-reports', {
            method: 'POST',
            body: JSON.stringify(payload)
        });
        document.getElementById('confirmationMessage').textContent = result.message;
        document.getElementById('referenceNumber').textContent = result.report.reference_number;
        reportForm.hidden = true;
        confirmationPanel.hidden = false;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
        formMessage.textContent = error.message;
        submitButton.disabled = false;
        submitButton.textContent = 'Submit Emergency Report';
    }
});

loadFormOptions();
