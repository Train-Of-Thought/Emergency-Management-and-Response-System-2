/* ============================== API CONFIGURATION ============================== */

const API_BASE_URL = window.EMRS_API_BASE_URL || 'http://127.0.0.1:3000';
let registrationCsrfToken = null;

/* ============================== CSRF TOKEN INITIALIZATION ============================== */

async function refreshRegistrationCsrfToken() {
    const response = await fetch(`${API_BASE_URL}/api/csrf/token`, {
        method: 'GET',
        credentials: 'include',
        cache: 'no-store'
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.csrfToken) {
        throw new Error(
            data.message ||
            'Unable to initialize registration security. Please reload the page.'
        );
    }

    registrationCsrfToken = data.csrfToken;
    return registrationCsrfToken;
}

/* ============================== SHARED REQUEST HELPER ============================== */

async function registrationRequest(path, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const headers = { ...(options.headers || {}) };

    if (method !== 'GET' && method !== 'HEAD') {
        if (!registrationCsrfToken) {
            await refreshRegistrationCsrfToken();
        }

        headers['X-CSRF-Token'] = registrationCsrfToken;
    }

    const requestOptions = {
        ...options,
        method,
        headers,
        credentials: 'include',
        cache: options.cache || 'no-store'
    };

    let response = await fetch(`${API_BASE_URL}${path}`, requestOptions);
    let data = await response.json().catch(() => ({}));

    // Recover once from a stale anonymous/registration CSRF token.
    if (
        response.status === 403 &&
        method !== 'GET' &&
        data.message === 'CSRF token validation failed.'
    ) {
        await refreshRegistrationCsrfToken();

        headers['X-CSRF-Token'] = registrationCsrfToken;

        response = await fetch(`${API_BASE_URL}${path}`, requestOptions);
        data = await response.json().catch(() => ({}));
    }

    if (!response.ok) {
        throw new Error(
            data.message ||
            'The registration request could not be completed.'
        );
    }

    return data;
}

/* ============================== REGISTRATION PAGE ============================== */

const registerForm = document.getElementById('registerForm');

if (registerForm) {
    const registerMessage = document.getElementById('registerMessage');
    const mobileInput = document.getElementById('mobile');
    const barangaySelect = document.getElementById('ward');

    const mpinInputs = Array.from(
        document.querySelectorAll('.mpin-digit')
    );

    let editingExistingDetails = false;

    // MPIN validation is handled below so that editing an existing
    // registration can leave the existing MPIN unchanged.
    mpinInputs.forEach(function (input) {
        input.required = false;
    });

    /* ============================== INITIALIZE REGISTRATION ============================== */

    async function initializeRegistration() {
        try {
            await refreshRegistrationCsrfToken();

            const barangayData = await registrationRequest(
                '/api/registration/barangays'
            );

            barangaySelect.innerHTML =
                '<option value="">Select your barangay</option>';

            barangayData.barangays.forEach(function (barangay) {
                const option = document.createElement('option');

                option.value = barangay.barangay_id;
                option.textContent = barangay.barangay_name;

                barangaySelect.appendChild(option);
            });

            const startResult = await registrationRequest(
                '/api/registration/start',
                { method: 'POST' }
            );

            // Only redirect when registration is genuinely at a later stage.
            if (startResult.stage !== 'account_details') {
                window.location.href = 'verification.html';
                return;
            }

            /* ============================== RESTORE SAVED DETAILS ============================== */

            const details = startResult.accountDetails;

            if (details) {
                editingExistingDetails = true;

                document.getElementById('firstName').value =
                    details.firstName || '';

                document.getElementById('middleName').value =
                    details.middleName || '';

                document.getElementById('surname').value =
                    details.surname || '';

                document.getElementById('address').value =
                    details.completeAddress || '';

                // The form accepts the last 10 digits without the leading zero.
                mobileInput.value = String(details.mobileNumber || '')
                    .replace(/\D/g, '')
                    .slice(-10);

                barangaySelect.value = String(details.barangayId);

                /* ============================== PRESERVE EXISTING MPIN ============================== */

                mpinInputs.forEach(function (input) {
                    input.required = false;
                    input.value = '';
                });

                const mpinDescription =
                    document.querySelector('.field-description');

                if (mpinDescription) {
                    mpinDescription.textContent =
                        'Leave the MPIN fields empty to keep your existing MPIN, or enter a new four-digit MPIN.';
                }

                const mpinLabel =
                    document.querySelector('.mpin-inputs')
                        ?.closest('.form-section')
                        ?.querySelector('label');

                if (mpinLabel) {
                    mpinLabel.innerHTML =
                        'Security MPIN <span class="required">Optional when editing</span>';
                }

                registerMessage.textContent =
                    'Your saved account details have been restored. You can edit them below.';

                registerMessage.className = 'form-message success';
            }

        } catch (error) {
            registerMessage.textContent = error.message;
            registerMessage.className = 'form-message error';
        }
    }

    /* ============================== MOBILE NUMBER INPUT ============================== */

    mobileInput.addEventListener('input', function () {
        mobileInput.value = mobileInput.value
            .replace(/\D/g, '')
            .slice(0, 10);
    });

    /* ============================== MPIN INPUT HANDLING ============================== */

    mpinInputs.forEach(function (input, index) {
        input.addEventListener('input', function () {
            input.value = input.value
                .replace(/\D/g, '')
                .slice(0, 1);

            if (input.value && index < mpinInputs.length - 1) {
                mpinInputs[index + 1].focus();
            }
        });

        input.addEventListener('keydown', function (event) {
            if (
                event.key === 'Backspace' &&
                !input.value &&
                index > 0
            ) {
                mpinInputs[index - 1].focus();
            }
        });

        input.addEventListener('paste', function (event) {
            const pasted = event.clipboardData
                .getData('text')
                .replace(/\D/g, '')
                .slice(0, 4);

            if (!pasted) return;

            event.preventDefault();

            mpinInputs.forEach(function (digit, digitIndex) {
                digit.value = pasted[digitIndex] || '';
            });

            mpinInputs[Math.min(pasted.length, 3)].focus();
        });
    });

    /* ============================== SUBMIT ACCOUNT DETAILS ============================== */

    registerForm.addEventListener('submit', async function (event) {
        event.preventDefault();

        if (!registerForm.reportValidity()) return;

        const mobile = mobileInput.value.trim();
        const mpin = mpinInputs.map(input => input.value).join('');

        if (!/^9\d{9}$/.test(mobile)) {
            registerMessage.textContent =
                'Enter a valid 10-digit Philippine mobile number starting with 9.';

            registerMessage.className = 'form-message error';
            mobileInput.focus();
            return;
        }

        /* ============================== MPIN VALIDATION ============================== */

        if (mpin) {
            if (
                !/^\d{4}$/.test(mpin) ||
                /^(\d)\1{3}$/.test(mpin) ||
                ['1234', '4321'].includes(mpin)
            ) {
                registerMessage.textContent =
                    'Choose a valid, less predictable four-digit MPIN.';

                registerMessage.className = 'form-message error';
                mpinInputs[0].focus();
                return;
            }
        } else if (!editingExistingDetails) {
            registerMessage.textContent =
                'Please create a four-digit MPIN.';

            registerMessage.className = 'form-message error';
            mpinInputs[0].focus();
            return;
        }

        const submitButton =
            registerForm.querySelector('[type="submit"]');

        submitButton.disabled = true;
        submitButton.textContent = 'Saving details...';

        try {
            await registrationRequest('/api/registration/details', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({
                    firstName: document.getElementById('firstName').value.trim(),
                    middleName: document.getElementById('middleName').value.trim(),
                    surname: document.getElementById('surname').value.trim(),
                    mobileNumber: `0${mobile}`,
                    barangayId: Number(barangaySelect.value),
                    completeAddress: document.getElementById('address').value.trim(),
                    mpin: mpin || undefined
                })
            });

            try {
                await registrationRequest(
                    '/api/registration/otp/request',
                    { method: 'POST' }
                );

            } catch (otpError) {
                sessionStorage.setItem(
                    'emrs.registrationOtpNotice',
                    otpError.message
                );
            }

            window.location.href = 'verification.html';

        } catch (error) {
            registerMessage.textContent = error.message;
            registerMessage.className = 'form-message error';

            submitButton.disabled = false;
            submitButton.textContent =
                'Proceed to Identity Verification';
        }
    });

    initializeRegistration();
}

/* ============================== IDENTITY VERIFICATION PAGE ============================== */

const verificationForm = document.getElementById('verificationForm');

if (verificationForm) {
    const idType = document.getElementById('idType');
    const idPhoto = document.getElementById('idPhoto');
    const idCamera = document.getElementById('idCamera');
    const imagePreview = document.getElementById('imagePreview');
    const fileMessage = document.getElementById('fileMessage');

    const verificationMessage =
        document.getElementById('verificationMessage');

    const otpInput = document.getElementById('registrationOtp');
    const otpMessage = document.getElementById('otpMessage');

    const verifyOtpButton =
        document.getElementById('verifyOtpButton');

    const resendOtpButton =
        document.getElementById('resendOtpButton');

    const submitVerificationButton =
        verificationForm.querySelector('[type="submit"]');

    let mobileVerified = false;
    let previewUrl = null;

    /* ============================== RETURN TO ACCOUNT DETAILS ============================== */

    const backToDetailsLink =
        document.getElementById('backToAccountDetails');

    if (backToDetailsLink) {
        backToDetailsLink.addEventListener('click', async function (event) {
            event.preventDefault();

            backToDetailsLink.style.pointerEvents = 'none';
            backToDetailsLink.textContent =
                'Returning to account details...';

            try {
                await registrationRequest(
                    '/api/registration/back-to-details',
                    { method: 'POST' }
                );

                window.location.href = 'register.html';

            } catch (error) {
                verificationMessage.textContent = error.message;

                backToDetailsLink.style.pointerEvents = '';
                backToDetailsLink.textContent =
                    'Back to account details';
            }
        });
    }

    /* ============================== INITIALIZE VERIFICATION ============================== */

    async function initializeVerification() {
        try {
            await refreshRegistrationCsrfToken();

            const status = await registrationRequest(
                '/api/registration/status'
            );

            if (
                status.stage === 'identity_submission' &&
                status.mobileVerified
            ) {
                mobileVerified = true;

                /* ============================== HIDE BACK LINK AFTER VERIFICATION ============================== */

                if (backToDetailsLink) {
                    backToDetailsLink.hidden = true;
                }

                document.getElementById(
                    'mobileVerificationSection'
                ).hidden = true;

                submitVerificationButton.disabled = false;

            } else {
                submitVerificationButton.disabled = true;
            }

            const notice = sessionStorage.getItem(
                'emrs.registrationOtpNotice'
            );

            if (notice) {
                otpMessage.textContent = notice;

                sessionStorage.removeItem(
                    'emrs.registrationOtpNotice'
                );
            }

        } catch (error) {
            otpMessage.textContent =
                `${error.message} Please restart registration if your session expired.`;

            verifyOtpButton.disabled = true;
            resendOtpButton.disabled = true;
            submitVerificationButton.disabled = true;
        }
    }

    /* ============================== ID TYPE SELECTION ============================== */

    document.querySelectorAll('[data-id-type]').forEach(function (button) {
        button.addEventListener('click', function () {
            idType.value = button.dataset.idType;

            document.querySelectorAll('[data-id-type]').forEach(item => {
                item.classList.toggle(
                    'selected',
                    item === button
                );
            });
        });
    });

    /* ============================== ID IMAGE PREVIEW ============================== */

    function showSelectedFile(file) {
        imagePreview.hidden = true;
        imagePreview.removeAttribute('src');

        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
            previewUrl = null;
        }

        fileMessage.textContent = '';
        fileMessage.className = 'form-message';

        if (!file) return;

        if (!['image/jpeg', 'image/png'].includes(file.type)) {
            fileMessage.textContent =
                'Please choose a JPG or PNG image.';

            fileMessage.className = 'form-message error';
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            fileMessage.textContent =
                'The selected image must be 5 MB or smaller.';

            fileMessage.className = 'form-message error';
            return;
        }

        previewUrl = URL.createObjectURL(file);

        imagePreview.src = previewUrl;
        imagePreview.hidden = false;

        fileMessage.textContent =
            'Image selected and ready to upload.';

        fileMessage.className = 'form-message success';
    }

    /* ============================== FILE INPUT EVENTS ============================== */

    idPhoto.addEventListener('change', function () {
        if (idPhoto.files.length) {
            idCamera.value = '';
            showSelectedFile(idPhoto.files[0]);
        }
    });

    idCamera.addEventListener('change', function () {
        if (idCamera.files.length) {
            idPhoto.value = '';
            showSelectedFile(idCamera.files[0]);
        }
    });

    /* ============================== RESEND OTP ============================== */

    resendOtpButton.addEventListener('click', async function () {
        resendOtpButton.disabled = true;

        otpMessage.textContent =
            'Requesting verification code...';

        try {
            const result = await registrationRequest(
                '/api/registration/otp/request',
                { method: 'POST' }
            );

            otpMessage.textContent = result.message;

        } catch (error) {
            otpMessage.textContent = error.message;

        } finally {
            resendOtpButton.disabled = false;
        }
    });

    /* ============================== VERIFY OTP ============================== */

    verifyOtpButton.addEventListener('click', async function () {
        const otp = otpInput.value.trim();

        if (!/^\d{6}$/.test(otp)) {
            otpMessage.textContent =
                'Enter the six-digit verification code.';

            return;
        }

        verifyOtpButton.disabled = true;

        try {
            const result = await registrationRequest(
                '/api/registration/otp/verify',
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json'
                    },
                    body: JSON.stringify({ otp })
                }
            );

            mobileVerified = true;

            /* ============================== HIDE BACK LINK AFTER OTP SUCCESS ============================== */

            if (backToDetailsLink) {
                backToDetailsLink.hidden = true;
            }

            document.getElementById(
                'mobileVerificationSection'
            ).hidden = true;

            submitVerificationButton.disabled = false;
            otpMessage.textContent = result.message;

        } catch (error) {
            otpMessage.textContent = error.message;
            verifyOtpButton.disabled = false;
        }
    });

    /* ============================== SUBMIT IDENTITY VERIFICATION ============================== */

    verificationForm.addEventListener('submit', async function (event) {
        event.preventDefault();

        if (!mobileVerified) {
            verificationMessage.textContent =
                'Verify your mobile number before submitting your identity document.';

            return;
        }

        if (!verificationForm.reportValidity()) return;

        const selectedFile =
            idPhoto.files[0] || idCamera.files[0];

        if (
            !selectedFile ||
            !['image/jpeg', 'image/png'].includes(selectedFile.type) ||
            selectedFile.size > 5 * 1024 * 1024
        ) {
            verificationMessage.textContent =
                'Select a valid JPG or PNG identity document up to 5 MB.';

            return;
        }

        const formData = new FormData();

        formData.append('idType', idType.value);
        formData.append('identityDocument', selectedFile);

        submitVerificationButton.disabled = true;
        submitVerificationButton.textContent = 'Submitting...';

        try {
            await registrationRequest(
                '/api/registration/identity/submit',
                {
                    method: 'POST',
                    body: formData
                }
            );

            window.location.href =
                '../Login/login.html?registered=1';

        } catch (error) {
            verificationMessage.textContent = error.message;

            submitVerificationButton.disabled = false;
            submitVerificationButton.textContent =
                'Submit & Complete Registration';
        }
    });

    /* ============================== CLEAN UP IMAGE PREVIEW ============================== */

    window.addEventListener('pagehide', function () {
        if (previewUrl) {
            URL.revokeObjectURL(previewUrl);
        }
    });

    initializeVerification();
}