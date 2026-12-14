(function initializeLandingSettings() {
  'use strict';
  const api = window.NextMedLandingDelivery;
  if (!api) return;
  const controllers = new WeakMap(), mounted = new Set();
  let defaultController = null;

  function markup() {
    return `<form id="landing-delivery-form" class="landing-delivery-form">
      <fieldset id="landing-delivery-fields" disabled>
        <legend>Źródło strony głównej</legend>
        <label class="landing-delivery-toggle"><input id="landing-external-enabled" type="checkbox" role="switch"> Przekieruj stronę główną na inną domenę</label>
        <label>Adres zewnętrznej strony<input class="text-field" id="landing-external-url" type="text" placeholder="start.netlify.app" maxlength="1000" aria-describedby="landing-external-hint"></label>
        <p class="field-hint" id="landing-external-hint">Włączenie przekierowania zmienia stronę widoczną dla odwiedzających. Logowanie, panel i kurs pozostają w tej aplikacji. Wyłączone przekierowanie pokazuje lokalną stronę NextMed.</p>
        <label>Plik JSON — właściciel/repozytorium/ścieżka<input class="text-field" id="landing-config-location" type="text" placeholder="szkola/strona/landing/config.json" maxlength="360" spellcheck="false" required></label>
        <label>Gałąź repozytorium<input class="text-field" id="landing-config-ref" type="text" value="main" maxlength="100" spellcheck="false" required></label>
        <p class="field-hint">Dotyczy publikacji w publicznej bibliotece plików. Repozytorium musi być publiczne, a token wybranego dostawcy mieć do niego dostęp. Nowy plik otrzyma kopię aktualnej publikacji; istniejącego poprawnego landingu nie nadpiszemy. Zapis tych ustawień nie publikuje treści szkicu.</p>
        <label>Publiczny adres JSON<input class="text-field" id="landing-config-url" type="url" readonly aria-label="Publiczny adres konfiguracji JSON"></label>
        <div class="admin-editor-actions"><button class="button button-primary primary" type="submit">Zapisz ustawienia publikacji</button><button class="button button-secondary" id="landing-config-copy" type="button">Kopiuj adres JSON</button></div>
      </fieldset>
      <button class="button button-secondary" id="landing-settings-reload" type="button">Wczytaj aktualne ustawienia</button>
      <p class="admin-status status" id="landing-settings-status" role="status" aria-live="polite"></p>
      <p class="field-hint">Nowe wejścia na stronę użyją zapisanych ustawień po odświeżeniu cache. Sam wybór tej zakładki niczego nie publikuje.</p>
    </form>`;
  }

  function mount(host = document, options = {}) {
    let form = host.querySelector('#landing-delivery-form');
    if (!form) {
      if (host === document) return null;
      host.innerHTML = markup();
      form = host.querySelector('#landing-delivery-form');
    }
    let controller = controllers.get(form);
    if (controller) { controller.configure(options); return controller; }
    controller = createController(form, options);
    controllers.set(form, controller); mounted.add(controller);
    if (!defaultController) defaultController = controller;
    return controller;
  }

  function createController(form, initialOptions) {
    let options = initialOptions;
    const byId = id => form.querySelector(`[id="${id}"]`);
    const fields = byId('landing-delivery-fields'), status = byId('landing-settings-status');
    const enabled = byId('landing-external-enabled'), external = byId('landing-external-url');
    const locationField = byId('landing-config-location'), ref = byId('landing-config-ref'), url = byId('landing-config-url');
    const reload = byId('landing-settings-reload');
    let current = null, busy = false, baseline = '', loading = null, writeUnconfirmed = false;
    const snapshot = () => JSON.stringify([enabled.checked, external.value, locationField.value, ref.value]);
    const hasUnsavedChanges = () => Boolean(current && (writeUnconfirmed || snapshot() !== baseline));
    function notifyState() {
      if (typeof options.onStateChange !== 'function') return;
      try { options.onStateChange(); }
      catch { console.error('Nie udało się odświeżyć kontrolek publikacji.'); }
    }
    const errors = {
      AUTH_REQUIRED: 'Zaloguj się jako administrator, aby zmienić ustawienia publikacji.',
      AUTH_EXPIRED: 'Sesja wygasła. Zaloguj się ponownie; zachowaj niezapisane ustawienia.',
      ADMIN_REQUIRED: 'Ustawienia publikacji są dostępne tylko dla administratora.',
      SESSION_REPLACED: 'Sesja została zastąpiona. Zaloguj się ponownie.',
      INVALID_EXTERNAL_LANDING_URL: 'Wpisz poprawny adres HTTPS, np. start.netlify.app.',
      LANDING_REDIRECT_LOOP: 'Wpisz inną domenę. Przekierowanie na tę aplikację utworzyłoby pętlę.',
      INVALID_LANDING_REPOSITORY: 'Podaj właściciela i repozytorium, np. szkola/strona.',
      INVALID_LANDING_PATH: 'Podaj ścieżkę do pliku .json, bez .., spacji i początkowego ukośnika.',
      INVALID_LANDING_REF: 'Wpisz poprawną nazwę gałęzi, np. main.',
      LANDING_PATH_RESERVED: 'landing/route.json w repozytorium ustawień jest zarezerwowany. Wybierz inny plik JSON.',
      LANDING_CONFLICT: 'Ustawienia zmieniły się w innej karcie. Wczytaj je ponownie przed zapisem.',
      LANDING_STATIC_CONFIG_INVALID: 'Docelowy plik istnieje, ale nie jest poprawnym landingiem. Niczego w nim nie nadpisano. Wybierz nową ścieżkę.',
      SITE_ASSETS_NOT_CONFIGURED: 'Skonfiguruj publiczne repozytorium i token wybranego dostawcy w środowisku serwera, a następnie wykonaj deploy. Publikacja na platformie może działać bez tego repozytorium.',
      SITE_ASSETS_TOKEN_REJECTED: 'Token nie ma dostępu do jednego z repozytoriów.',
      SITE_ASSETS_WRITE_REJECTED: 'Token wymaga uprawnień do odczytu i zapisu obu repozytoriów.',
      SITE_ASSETS_REPOSITORY_NOT_FOUND: 'Nie znaleziono repozytorium lub token nie ma do niego dostępu.',
      SITE_ASSETS_REPOSITORY_NOT_PUBLIC: 'Repozytorium JSON musi być publiczne.',
      SITE_ASSETS_REF_NOT_FOUND: 'Nie znaleziono wskazanej gałęzi repozytorium.',
      SITE_ASSETS_TIMEOUT: 'Serwer repozytorium odpowiada zbyt długo. Spróbuj ponownie.'
    };
    function report(text, error = false) { status.textContent = text; status.dataset.state = error ? 'error' : 'success'; }
    function target() {
      const parts = locationField.value.trim().split('/');
      return api.target({ ...current?.settings.target, repository: parts.slice(0, 2).join('/'), path: parts.slice(2).join('/'), ref: ref.value });
    }
    function value() {
      return api.normalize({ externalEnabled: enabled.checked, externalUrl: external.value, target: target() }, window.location.origin);
    }
    function previewUrl() { try { url.value = api.rawUrl(target()); } catch { url.value = ''; } }
    function show(payload) {
      const settings = api.normalize(payload.settings);
      current = { ...payload, settings };
      enabled.checked = settings.externalEnabled; external.value = settings.externalUrl;
      locationField.value = `${settings.target.repository}/${settings.target.path}`; ref.value = settings.target.ref;
      url.value = api.rawUrl(settings.target); external.required = enabled.checked;
      baseline = snapshot(); writeUnconfirmed = false;
      notifyState();
    }
    async function request(method, body) {
      const token = await window.ChemAuth.getAccessToken({ forceRefresh: method !== 'GET' });
      const controller = new AbortController(); const timer = window.setTimeout(() => controller.abort(), 60_000);
      try {
        const response = await fetch('/.netlify/functions/admin-landing-settings', {
          method, credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
          headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
          ...(body ? { body: JSON.stringify(body) } : {})
        });
        const payload = await response.json();
        if (!response.ok) { const error = new Error(payload.error); error.code = payload.error; error.status = response.status; throw error; }
        return payload;
      } finally { window.clearTimeout(timer); }
    }
    function message(error) { return errors[error?.code] || 'Nie udało się zapisać lub wczytać ustawień. Sprawdź połączenie i uprawnienia repozytorium; możesz ponowić operację.'; }
    function load(force = false) {
      if (loading) return loading;
      if (busy || (current && !force)) return Promise.resolve(current);
      busy = true; fields.disabled = true; reload.disabled = true; report('Wczytuję ustawienia…');
      notifyState();
      loading = (async () => {
        try {
          show(await request('GET'));
          let refreshFailed = false;
          if (typeof options.onLoaded === 'function') {
            try { await options.onLoaded(current); } catch { refreshFailed = true; }
          }
          report(refreshFailed
            ? 'Wczytano ustawienia. Nie udało się odświeżyć informacji o publikacji. Bieżący szkic jest zachowany; odśwież stan publikacji przed opublikowaniem zmian.'
            : 'Wczytano. Zmiany zaczną obowiązywać po zapisaniu.', refreshFailed);
        }
        catch (error) { report(message(error), true); }
        finally { busy = false; fields.disabled = !current; reload.disabled = false; loading = null; notifyState(); }
        return current;
      })();
      return loading;
    }
    form.addEventListener('submit', async event => {
      event.preventDefault(); if (!current || busy) return;
      let settings;
      try { settings = value(); } catch (error) { report(message(error), true); return; }
      const previous = current.settings;
      const redirectChanged = previous.externalEnabled !== settings.externalEnabled
        || (settings.externalEnabled && previous.externalUrl !== settings.externalUrl);
      const redirectWarning = redirectChanged
        ? settings.externalEnabled ? `Odwiedzający stronę główną zostaną przekierowani na ${settings.externalUrl}.` : 'Przekierowanie zostanie wyłączone. Odwiedzający zobaczą lokalną stronę NextMed.'
        : settings.externalEnabled ? `Aktywne przekierowanie pozostaje: ${settings.externalUrl}.` : 'Odwiedzający pozostaną na lokalnej stronie NextMed.';
      if (!window.confirm(`Zastosować ustawienia publikacji?\n${redirectWarning}\nJSON: ${settings.target.repository}/${settings.target.path} (${settings.target.ref})\nNowy plik otrzyma kopię aktualnej publikacji. Istniejący poprawny landing zostanie użyty bez nadpisywania. Treść szkicu nie zostanie opublikowana.`)) return;
      busy = true; fields.disabled = true; reload.disabled = true; report('Sprawdzam repozytorium i zapisuję ustawienia…');
      notifyState();
      try {
        show(await request('PUT', { settings, expectedSha: current.sha }));
        for (const key of ['nextmed.landing.route.v1', 'nextmed.landing.publication.v1', 'nextmed.landing.publication.v2', 'chem.landing.public.v3', 'chem.landing.public.v2', 'nextmed.site-brand.v1']) {
          try { localStorage.removeItem(key); } catch {}
        }
        try {
          localStorage.setItem('nextmed.landing.route.v2', JSON.stringify({ settings: current.settings, checkedAt: Date.now() }));
        } catch {}
        let refreshFailed = false;
        if (typeof options.onSaved === 'function') {
          try { await options.onSaved(current); } catch { refreshFailed = true; }
        }
        report(refreshFailed
          ? 'Ustawienia zapisano. Nie udało się odświeżyć informacji o publikacji. Zachowaj szkic i wczytaj informacje ponownie przed publikacją.'
          : options.onSaved ? 'Ustawienia zapisano. Informacje o miejscu publikacji są aktualne; treść szkicu pozostaje bez zmian.'
            : 'Zapisano. Nowe wejście na stronę główną użyje tych ustawień. W otwartym edytorze landingu odśwież stronę przed następną publikacją.', refreshFailed);
      } catch (error) {
        if (typeof error?.code !== 'string' || error.status >= 500 || error.code === 'LANDING_CONFLICT') writeUnconfirmed = true;
        report(writeUnconfirmed
          ? `${message(error)} Nie potwierdzono aktualnej wersji ustawień. Wczytaj aktualne ustawienia przed publikacją; wpisana treść pozostaje w formularzu.`
          : message(error), true);
      }
      finally { busy = false; fields.disabled = false; reload.disabled = false; notifyState(); }
    });
    form.addEventListener('input', notifyState);
    form.addEventListener('change', notifyState);
    enabled.addEventListener('change', () => { external.required = enabled.checked; });
    locationField.addEventListener('input', previewUrl); ref.addEventListener('input', previewUrl);
    reload.addEventListener('click', () => {
      if (hasUnsavedChanges() && !window.confirm('Odrzucić niezapisane ustawienia publikacji i wczytać je ponownie?')) return;
      void load(true);
    });
    byId('landing-config-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(url.value); report('Skopiowano publiczny adres JSON.'); }
      catch { url.focus(); url.select(); report('Zaznaczono adres — skopiuj go ręcznie.'); }
    });
    return { load, hasUnsavedChanges, isBusy: () => busy, configure(next) { options = { ...options, ...next }; } };
  }

  window.NextMedAdminLanding = {
    mount,
    load(force = false) { return (defaultController || mount())?.load(force); },
    isBusy() { return Array.from(mounted).some(controller => controller.isBusy()); },
    hasUnsavedChanges() { return Array.from(mounted).some(controller => controller.hasUnsavedChanges()); }
  };
  // The legacy admin page owns existing markup and still loads lazily on its tab.
  if (document.getElementById('landing-delivery-form')) mount();
})();
