/* ============================== DASHBOARD PREFERENCES ============================== */
/* The preferred language and view mode persist in this browser for later visits. */

(function initializeDashboardPreferences() {
    const LANGUAGE_KEY = 'emrs.dashboardLanguage';
    const VIEW_KEY = 'emrs.dashboardViewMode';
    const languageSelect = document.getElementById('dashboardLanguageSelect');
    const viewToggle = document.getElementById('dashboardViewToggle');

    if (!languageSelect && !viewToggle) return;

    const translations = {
        en: {
            language: 'Language', simpleView: 'Simplified View', fullView: 'Full View',
            sosTitle: 'EMERGENCY SOS', pressHold: 'PRESS AND HOLD', holdThree: 'Hold for 3 seconds', keepHolding: 'Keep holding... ',
            exploreServices: 'Explore Resident Services', explorePublic: 'Explore Public Services',
            residentServices: 'Resident Services', publicServices: 'Public Services', quickAccess: 'Quick Access',
            home: 'Home', sosTrack: 'SOS Track', community: 'Community', alerts: 'Alerts', profile: 'Profile', services: 'Services', register: 'Register',
            guestDashboard: 'Guest Dashboard', createAccount: 'Create Account', residentAccount: 'RESIDENT'
        },
        fil: {
            language: 'Wika', simpleView: 'Pinadaling View', fullView: 'Buong View',
            sosTitle: 'EMERGENCY SOS', pressHold: 'PINDUTIN AT HAWAKAN', holdThree: 'Hawakan nang 3 segundo', keepHolding: 'Patuloy na hawakan... ',
            exploreServices: 'Tingnan ang mga Serbisyo ng Residente', explorePublic: 'Tingnan ang mga Pampublikong Serbisyo',
            residentServices: 'Mga Serbisyo ng Residente', publicServices: 'Mga Pampublikong Serbisyo', quickAccess: 'Mabilisang Pag-access',
            home: 'Home', sosTrack: 'Subaybayan ang SOS', community: 'Komunidad', alerts: 'Mga Alerto', profile: 'Profile', services: 'Mga Serbisyo', register: 'Magrehistro',
            guestDashboard: 'Dashboard ng Bisita', createAccount: 'Gumawa ng Account', residentAccount: 'RESIDENTE'
        },
        ceb: {
            language: 'Pinulongan', simpleView: 'Yano nga Tan-aw', fullView: 'Kompletong Tan-aw',
            sosTitle: 'EMERGENCY SOS', pressHold: 'PINDOTA UG HUPTI', holdThree: 'Hupti sulod sa 3 segundos', keepHolding: 'Padayon sa paghupot... ',
            exploreServices: 'Tan-awa ang mga Serbisyo sa Residente', explorePublic: 'Tan-awa ang Publikong mga Serbisyo',
            residentServices: 'Mga Serbisyo sa Residente', publicServices: 'Publikong mga Serbisyo', quickAccess: 'Dali nga Pag-access',
            home: 'Balay', sosTrack: 'Subay sa SOS', community: 'Komunidad', alerts: 'Mga Alerto', profile: 'Profile', services: 'Mga Serbisyo', register: 'Pagparehistro',
            guestDashboard: 'Dashboard sa Bisita', createAccount: 'Paghimo og Account', residentAccount: 'RESIDENTE'
        }
    };

    let activeLanguage = 'en';
    window.EMRSDashboardTranslate = key => (translations[activeLanguage] || translations.en)[key] || translations.en[key] || key;

    function applyLanguage(language) {
        activeLanguage = translations[language] ? language : 'en';
        const dictionary = translations[activeLanguage];
        document.documentElement.lang = language === 'fil' ? 'fil' : language === 'ceb' ? 'ceb' : 'en';
        document.querySelectorAll('[data-i18n]').forEach(element => {
            const key = element.dataset.i18n;
            if (dictionary[key]) element.textContent = dictionary[key];
        });
        if (languageSelect) languageSelect.value = language;
        if (viewToggle) updateViewButton(language);
    }

    function updateViewButton(language = languageSelect?.value || 'en') {
        if (!viewToggle) return;
        const dictionary = translations[language] || translations.en;
        const isSimplified = document.body.classList.contains('simplified-view');
        viewToggle.textContent = isSimplified ? dictionary.fullView : dictionary.simpleView;
        viewToggle.setAttribute('aria-pressed', String(isSimplified));
    }

    const savedLanguage = localStorage.getItem(LANGUAGE_KEY) || 'en';
    const savedView = localStorage.getItem(VIEW_KEY) || 'full';
    document.body.classList.toggle('simplified-view', savedView === 'simplified');
    applyLanguage(savedLanguage);

    if (languageSelect) {
        languageSelect.addEventListener('change', () => {
            const language = translations[languageSelect.value] ? languageSelect.value : 'en';
            localStorage.setItem(LANGUAGE_KEY, language);
            applyLanguage(language);
        });
    }

    if (viewToggle) {
        viewToggle.addEventListener('click', () => {
            const simplified = !document.body.classList.contains('simplified-view');
            document.body.classList.toggle('simplified-view', simplified);
            localStorage.setItem(VIEW_KEY, simplified ? 'simplified' : 'full');
            updateViewButton();
        });
    }
})();
