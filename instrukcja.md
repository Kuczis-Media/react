# ChemDisk — kompletna instrukcja od zera

Ta instrukcja jest przeznaczona dla osoby, która nie musi znać programowania. Prowadzi od założenia kont, przez wdrożenie aplikacji, aż do codziennego dodawania lekcji, użytkowników i płatności.

Aktualizacja konfiguracji i nawigacji: 27 września 2026 r. Nazwy pojedynczych przycisków w GitHubie, Netlify, Google lub Stripe mogą z czasem zostać lekko zmienione, ale opisane miejsca i zasady pozostają takie same.

## Szybki start z kreatorem

Uruchom `npm run setup` w katalogu aplikacji i otwórz lokalny adres z terminala. Kreator działa przed pierwszym wdrożeniem, bez konta administratora. Wybierz GitHub albo Gitea, dodaj repozytoria formularzem i uzupełnij Netlify oraz opcjonalne AI i Stripe. Otrzymasz `platforma.env`, JSON repozytoriów bez tokenów i instrukcję uruchomienia. Lokalnie zmień nazwę `platforma.env` na `.env`; w Netlify zaimportuj pobrany plik, a potem wykonaj deploy.

Pełna, aktualna ścieżka instalacji: **[SETUP.md](SETUP.md)**. Po uruchomieniu platformy wszystkie narzędzia administracyjne są w **Studio**, a jego boczne menu prowadzi między użytkownikami, formularzami, płatnościami, AI i konfiguracją. Dashboard ma jedno wejście do Studio.

## 1. Najważniejsze pojęcia

W tej aplikacji występują trzy różne rodzaje kont i dwa różne rodzaje repozytoriów.

### Konta

1. **Konto GitHub** — służy do przechowywania kodu aplikacji oraz osobnych plików lekcji i promptów.
2. **Konto Netlify** — publikuje stronę, uruchamia funkcje serwerowe, obsługuje logowanie, formularze i magazyn danych.
3. **Konto Stripe** — obsługuje płatności.
4. **Konto Google** — służy do utworzenia klucza Gemini oraz opcjonalnie do przechowywania Prezentacji, PDF-ów i Formularzy Google.

Kursant nie musi mieć konta GitHub, Netlify ani Stripe. Kursant ma zwykłe konto utworzone w systemie logowania strony.

### Repozytoria

- **Repozytorium aplikacji** zawiera kod ChemDisk. Otrzymujesz do niego od właściciela oprogramowania link GitHub. W tej instrukcji nie podajemy konkretnego adresu, ponieważ właściciel może go zmienić.
- **Repozytorium materiałów** tworzysz osobno. Zawiera lekcje `.md`, prompty `.json`/`.txt`, bank pytań, egzaminy, natywne prezentacje i ich obrazy. Może być prywatne.
- Można podłączyć jedno albo kilka repozytoriów materiałów.
- Obrazy można trzymać prywatnie razem z materiałem w `photos/` albo współdzielić z wielu materiałów przez `assets/shared/`. Starsze publiczne adresy HTTPS w lekcjach nadal działają.

### Co oznacza deploy

**Deploy** to opublikowanie nowej wersji kodu aplikacji na Netlify.

- Zmiana kodu aplikacji wymaga nowego deployu.
- Dodanie, poprawienie lub usunięcie lekcji albo promptu w repozytorium materiałów nie wymaga deployu aplikacji.
- Opublikowanie dashboardu w Studio również nie wymaga deployu.
- Zmiana klucza lub zmiennej środowiskowej wymaga uruchomienia nowego deployu, aby funkcje dostały nową konfigurację.

## 2. Jak działa całość

| Element | Do czego służy | Czy wymaga klucza |
| --- | --- | --- |
| GitHub — repo aplikacji | Przechowuje kod ChemDisk i uruchamia automatyczne deploye | Nie dla aplikacji; potrzebny jest dostęp konta GitHub |
| GitHub — repo materiałów | Przechowuje prywatne lekcje, prompty i egzaminy | Tak, fine-grained token |
| Netlify Hosting | Publikuje stronę z katalogu `public` | Nie |
| Netlify Functions | Bezpiecznie łączy stronę z Gemini, GitHubem i Stripe | Korzysta z kluczy zapisanych w Netlify |
| Netlify Identity | Rejestracja, logowanie, reset hasła, użytkownicy i role | Nie |
| Netlify Forms | Publiczny formularz na stronie głównej | Nie |
| Netlify Blobs | Rozmowy kursantów, aktywny dashboard, cennik i historia dostępu | W tej aplikacji używa tokenu Netlify |
| Gemini API | Asystent AI | Tak, `GEMINI_API_KEY` |
| Stripe | Checkout i płatności za czas dostępu | Tak, klucz tajny i sekret webhooka |
| Google Drive / Slides / Forms | PDF-y, prezentacje, filmy Drive i formularze | Nie, ale pliki muszą mieć prawidłowe udostępnianie |
| YouTube | Filmy w dashboardzie i lekcjach | Nie |
| NumWorks | Kalkulator naukowy | Nie |
| tldraw | Zewnętrzna biała tablica | Nie |
| ATONOM | Lokalne modele związków chemicznych | Nie |

Pozostałe połączenia techniczne, które nie wymagają własnego klucza:

- `identity.netlify.com` dostarcza używany przez aplikację interfejs Netlify Identity;
- `cdn.jsdelivr.net` dostarcza część ikon i publicznych grafik;
- `cdnjs.cloudflare.com` dostarcza Font Awesome na stronie publicznej;
- `fonts.googleapis.com` dostarcza używane kroje pisma;
- MathJax z jsDelivr wyświetla wzory matematyczne i reakcje chemiczne w czacie, kreatorze oraz lekcjach;
- `raw.githubusercontent.com` może dostarczać publiczne obrazy użyte w lekcjach;
- publiczna strona ATONOM jest osobnym odnośnikiem na stronie głównej, a chroniony moduł ATONOM znajduje się również lokalnie w ChemDisk.

Awaria CDN albo zablokowanie go przez rozszerzenie przeglądarki może czasowo ukryć ikonę, font, wzór lub zewnętrzny moduł, ale nie zmienia kont i ról użytkowników.

## 3. Kolejność pierwszej konfiguracji

Najbezpieczniej wykonać czynności w tej kolejności:

1. Załóż konto GitHub i uzyskaj dostęp do repozytorium aplikacji.
2. Załóż konto Netlify i wdroż projekt z GitHuba.
3. Włącz Netlify Identity.
4. Utwórz pierwsze konto administratora.
5. Utwórz prywatne repozytorium materiałów.
6. Utwórz wąski token GitHub tylko do repozytorium materiałów.
7. Dodaj zmienne GitHub do Netlify.
8. Utwórz klucz Gemini i dodaj go do Netlify.
9. Utwórz token Netlify i dodaj go do Netlify.
10. Utwórz sandbox Stripe, klucz testowy i webhook.
11. Wykonaj ponowny deploy.
12. Przetestuj logowanie, administratora, lekcję, czat, formularz i płatność.
13. Dopiero po pełnych testach przełącz Stripe na prawdziwe płatności.

## 4. Konto GitHub i dostęp do kodu

### 4.1. Założenie konta

1. Otwórz [stronę rejestracji GitHub](https://github.com/signup).
2. Podaj e-mail, utwórz hasło i nazwę użytkownika.
3. Potwierdź adres e-mail.
4. Włącz uwierzytelnianie dwuskładnikowe, czyli 2FA. Jest to szczególnie ważne, ponieważ konto będzie miało dostęp do kodu i materiałów.

### 4.2. Otrzymanie aplikacji

1. Właściciel oprogramowania przekazuje Ci link do repozytorium aplikacji.
2. Jeśli repozytorium jest prywatne, właściciel musi również nadać Twojemu kontu dostęp.
3. Zaakceptuj ewentualne zaproszenie wysłane przez GitHub.
4. Otwórz otrzymany link po zalogowaniu.
5. Jeżeli widzisz listę plików, dostęp działa.

Nie wpisuj linku właściciela na stałe do tej instrukcji. W Netlify wybierzesz repozytorium z listy udostępnionej Twojemu kontu.

## 5. Utworzenie strony na Netlify

### 5.1. Konto Netlify

1. Otwórz [Netlify](https://app.netlify.com/).
2. Kliknij rejestrację.
3. Najwygodniej wybierz logowanie przez GitHub.
4. Potwierdź dostęp Netlify do konta GitHub.
5. Jeśli Netlify pyta o utworzenie zespołu, możesz na początku utworzyć własny zespół.

### 5.2. Import repozytorium aplikacji

1. Na głównym ekranie Netlify kliknij **Add new project**.
2. Wybierz **Import an existing project**.
3. Wybierz **GitHub**.
4. Zezwól aplikacji Netlify na odczyt repozytorium aplikacji.
5. Wybierz repozytorium otrzymane od właściciela oprogramowania.
6. Jeżeli go nie widzisz:
   - kliknij konfigurację dostępu GitHub;
   - przy aplikacji Netlify wybierz dostęp do wskazanego repozytorium;
   - upewnij się, że zaakceptowano zaproszenie do prywatnego repozytorium;
   - wróć do Netlify i odśwież listę.
7. Ustaw lub sprawdź:
   - **Build command:** `npm run build`
   - **Publish directory:** `public`
   - **Functions directory:** `netlify/functions`
8. Ustawienia te znajdują się już w `netlify.toml`, więc Netlify powinno je wykryć automatycznie.
9. Kliknij **Publish** albo **Deploy**.
10. Poczekaj, aż deploy otrzyma status **Published**.

Netlify nada stronie tymczasowy adres zakończony `.netlify.app`. Własną domenę można dodać później w **Domain management → Production domains**.

### 5.3. Automatyczne aktualizacje kodu

Po połączeniu z GitHubem każdy push lub commit do używanej gałęzi repozytorium aplikacji uruchamia nowy deploy. Materiały z osobnego repo nie uruchamiają deployu i nie muszą go uruchamiać.

Jeżeli Netlify jest połączone bezpośrednio z repozytorium właściciela, jego nowy commit na używanej gałęzi uruchomi deploy automatycznie. Jeżeli utworzysz własny fork lub osobną kopię repozytorium, późniejsze zmiany właściciela nie pojawią się w niej samoczynnie — trzeba je scalić do swojej kopii.

### 5.4. Własna domena

1. W Netlify otwórz **Domain management → Production domains**.
2. Kliknij **Add a domain**.
3. Wybierz kupno domeny albo dodanie domeny posiadanej u innego operatora.
4. Przy domenie zewnętrznej przepisz rekordy DNS dokładnie według instrukcji Netlify.
5. Poczekaj na aktywację DNS i certyfikatu HTTPS.
6. Ustaw właściwy adres jako domenę główną.
7. Wyślij nowe zaproszenie testowe Identity i sprawdź, czy link prowadzi na prawidłową domenę.
8. Zaktualizuj adres endpointu Stripe, jeżeli chcesz używać własnej domeny zamiast `.netlify.app`, i skopiuj sekret tego endpointu do Netlify.

Dodanie domeny do tej samej witryny nie kopiuje ani nie usuwa użytkowników, Forms i Blobs. Utworzenie nowej witryny Netlify jest już migracją danych.

### 5.5. Sprawdzanie deployu i powrót do starszej wersji

1. Wejdź do zakładki **Deploys**.
2. Otwórz najnowszy deploy.
3. Sprawdź, czy etap `npm run build` zakończył się powodzeniem.
4. W razie błędu otwórz log i znajdź pierwszą czerwoną informację.
5. Jeżeli nowy kod jest wadliwy, wybierz wcześniej działający deploy i użyj opcji ponownego opublikowania.

Powrót do starszego deployu kodu nie cofa automatycznie site-wide danych Blobs, historii Stripe ani commitów repozytorium materiałów.

## 6. Włączenie logowania Netlify Identity

Aplikacja ma już gotowy interfejs logowania. Nie trzeba pisać formularza ani instalować dodatkowego kodu.

1. Otwórz projekt w Netlify.
2. Wejdź w **Project configuration → Identity**.
3. Kliknij **Enable Identity**.
4. Otwórz ustawienia rejestracji.
5. Wybierz jeden z trybów:
   - **Invite only** — zalecany dla zamkniętego kursu; konto powstaje po zaproszeniu;
   - **Open** — każdy może utworzyć konto, ale bez roli i tak nie otworzy materiałów.
6. Pozostaw potwierdzanie e-maila włączone, jeśli chcesz ograniczyć fałszywe konta.
7. Wykonaj nowy deploy, jeśli Netlify o to poprosi.

Oficjalna instrukcja: [włączenie Netlify Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/get-started/).

## 7. Pierwszy administrator

Pierwszego administratora trzeba nadać w Netlify. Następnych administratorów można już tworzyć z panelu ChemDisk.

1. W Netlify przejdź do **Project configuration → Identity → Users**.
2. Zaproś swój adres e-mail.
3. Otwórz wiadomość z zaproszeniem.
4. Wejdź w link i ustaw hasło mające co najmniej 10 znaków.
5. Wróć do listy użytkowników Identity.
6. Otwórz swoje konto.
7. W edycji ról lub `app_metadata` dodaj rolę:

   ```json
   {
     "roles": ["admin"]
   }
   ```

8. Zapisz.
9. Wyloguj się ze strony ChemDisk i zaloguj ponownie.
10. W bocznym menu powinien pojawić się jedno wejście **Studio** z edytorami i administracją.

Jeśli Netlify pokazuje osobne pole **Roles**, wpisz po prostu `admin`; nie trzeba wtedy ręcznie edytować JSON. Oficjalna dokumentacja potwierdza, że role można ustawiać w szczegółach użytkownika: [Identity w Functions i role](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/use-identity-in-functions/).

Nie wpisuj ról do `user_metadata`. Uprawnienia aplikacji pochodzą wyłącznie z `app_metadata`.

## 8. Wszystkie zmienne i klucze

### 8.1. Zmienne, które trzeba skonfigurować

| Zmienna | Czy obowiązkowa | Skąd ją wziąć | Do czego służy |
| --- | --- | --- | --- |
| `GEMINI_API_KEY` | Opcjonalny fallback AI | Google AI Studio | Awaryjne wywołania Gemini, gdy panel nie ma kompletnej konfiguracji |
| `GEMINI_MODEL` | Opcjonalna | Identyfikator modelu Google | Model fallbacku Gemini; domyślnie `gemini-2.5-flash` |
| `OPENAI_API_KEY` | Opcjonalny fallback AI | OpenAI Platform | Awaryjne wywołania OpenAI, gdy nie ma konfiguracji Gemini |
| `OPENAI_MODEL` | Opcjonalna | Identyfikator modelu OpenAI | Model fallbacku OpenAI; domyślnie `gpt-4.1-mini` |
| `GITHUB_CONTENT_TOKEN` | Dla repo materiałów | GitHub fine-grained PAT | Odczyt, zapis i usuwanie lekcji/promptów |
| `GITHUB_CONTENT_REPOSITORY` | Przy jednym repo | Właściciel i nazwa repo GitHub | Wskazuje repo, np. `login/nazwa-repo` |
| `GITHUB_CONTENT_REF` | Zalecana | Nazwa gałęzi | Zwykle `main` |
| `GITHUB_CONTENT_ROOT` | Opcjonalna | Własny układ repo | Pusty albo np. `materials` |
| `GITHUB_CONTENT_REPOSITORIES` | Przy wielu repo | Tworzysz samodzielnie jako JSON | Lista repozytoriów do selektora |
| `GITHUB_CONTENT_TOKEN_DOWOLNA_NAZWA` | Opcjonalna | Osobny token GitHub | Token dla repo innego właściciela |
| `GITHUB_SITE_ASSETS_TOKEN` | Dla uploadu logo i obrazów | GitHub fine-grained PAT | Zapis do jednego publicznego repo assetów strony |
| `GITHUB_SITE_ASSETS_DIRECTORY` | Opcjonalna | Własny układ repo | Pusty katalog główny albo np. `branding` |
| `NETLIFY_API_TOKEN` | Dla Forms, Blobs i pełnego panelu admina | Konto Netlify | Dostęp serwerowy do bieżącej witryny |
| `STRIPE_SECRET_KEY` | Dla płatności | Sandbox lub live Stripe | Tworzenie i sprawdzanie Checkout |
| `STRIPE_WEBHOOK_SECRET` | Dla płatności | Endpoint webhooka Stripe | Sprawdzenie podpisu zdarzeń |

### 8.2. Zmienne ustawiane automatycznie przez Netlify

Nie twórz ich ręcznie w produkcyjnym projekcie:

| Zmienna | Znaczenie |
| --- | --- |
| `SITE_ID` | Identyfikator projektu Netlify; w interfejsie może nazywać się **Project ID** |
| `URL` | Główny adres produkcyjny strony |
| `DEPLOY_PRIME_URL` | Główny adres danego deployu |
| `DEPLOY_URL` | Adres konkretnego deployu |

`SITE_ID` wpisuje się ręcznie tylko do lokalnego pliku `.env`, jeśli uruchamiasz projekt na swoim komputerze.

### 8.3. Gdzie dodać zmienne w Netlify

1. Otwórz projekt Netlify.
2. Wejdź w **Project configuration → Environment variables**.
3. Kliknij dodanie zmiennej.
4. Wpisz nazwę, na przykład `GEMINI_API_KEY`.
5. Wklej wartość.
6. Oznacz sekret jako zawierający poufną wartość, jeśli interfejs oferuje taką opcję.
7. Zakres musi obejmować **Functions**. Na planach bez osobnego wyboru zakresu pozostaw dostępność domyślną.
8. Dla produkcyjnych sekretów wybierz kontekst **Production**.
9. Dla Deploy Preview używaj osobnych danych testowych albo nie udostępniaj tam sekretów.
10. Po dodaniu lub zmianie zmiennych uruchom **Deploys → Trigger deploy → Deploy site**.

Oficjalna instrukcja: [zmienne środowiskowe Netlify](https://docs.netlify.com/build/environment-variables/get-started/).

### 8.4. Najważniejsza zasada bezpieczeństwa

Kluczy nigdy nie wolno:

- wklejać do pliku w `public`;
- dodawać do `dashboard.md`, lekcji lub promptu;
- commitować do GitHuba;
- wpisywać w kod JavaScript działający w przeglądarce;
- wysyłać kursantom;
- pokazywać na zrzucie ekranu.

Klucz w repozytorium prywatnym również należy uznać za ujawniony. Repozytorium prywatne nie jest sejfem na sekrety.

## 9. Prywatne repozytorium lekcji i promptów

### 9.1. Utworzenie repozytorium

1. Zaloguj się do GitHuba.
2. W prawym górnym rogu kliknij **+ → New repository**.
3. Wybierz właściciela.
4. Wpisz dowolną nazwę repozytorium materiałów.
5. Wybierz **Private**.
6. Zaznacz utworzenie pliku README, aby repo nie było puste.
7. Kliknij **Create repository**.

Oficjalna instrukcja: [tworzenie repozytorium GitHub](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository).

### 9.2. Wymagana struktura

Repo powinno wyglądać tak:

```text
repozytorium-materialow/
├── catalog.json             # opcjonalny
├── lessons/
│   ├── stechiometria.md
│   └── izotopy.md
└── prompts/
    ├── korepetytor.json
    └── zestaw-promptow.txt
```

GitHub nie przechowuje pustych folderów. Aby utworzyć pierwszy folder:

1. Kliknij **Add file → Create new file**.
2. W polu nazwy wpisz `lessons/start.md`.
3. Wpisz na przykład `# Pierwsza lekcja` albo pozostaw plik pusty i później wczytaj go do Lesson Buildera.
4. Kliknij **Commit changes**.
5. Powtórz z plikiem `prompts/start.json` i wpisz poprawną treść, np.:

   ```json
   {
     "prompt": "Pomagaj uczniowi zrozumieć zadanie krok po kroku."
   }
   ```

Można też od razu utworzyć nową lekcję i prompt w Studio po podłączeniu tokenu.

### 9.3. Token GitHub ograniczony tylko do repo materiałów

Nie używaj klasycznego tokenu do całego konta. Utwórz **fine-grained personal access token** ograniczony do wybranego repozytorium.

1. Kliknij zdjęcie profilowe GitHub.
2. Wybierz **Settings**.
3. Na dole lewego menu wybierz **Developer settings**.
4. Wybierz **Personal access tokens → Fine-grained tokens**.
5. Kliknij **Generate new token**.
6. Wpisz nazwę, np. `ChemDisk materiały`.
7. Ustaw datę wygaśnięcia. Zanotuj ją w kalendarzu.
8. W **Resource owner** wybierz właściciela repozytorium materiałów.
9. W **Repository access** wybierz **Only select repositories**.
10. Wskaż wyłącznie repozytorium lub repozytoria materiałów.
11. W **Repository permissions** znajdź **Contents**.
12. Ustaw **Read and write**.
13. Pozostałe dodatkowe uprawnienia pozostaw wyłączone lub tylko domyślne.
14. Kliknij **Generate token**.
15. Natychmiast skopiuj wartość zaczynającą się zwykle od `github_pat_`.
16. Wklej ją do Netlify jako `GITHUB_CONTENT_TOKEN`.

Jeśli repo należy do organizacji, token może oczekiwać na zatwierdzenie przez administratora organizacji. Do czasu zatwierdzenia aplikacja nie odczyta plików.

Oficjalna instrukcja: [zarządzanie fine-grained tokenami GitHub](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens).

### 9.4. Konfiguracja jednego repozytorium

Dodaj do Netlify:

```dotenv
GITHUB_CONTENT_TOKEN=github_pat_TUTAJ_WKLEJ_TOKEN
GITHUB_CONTENT_REPOSITORY=TWOJ_LOGIN/NAZWA_REPOZYTORIUM
GITHUB_CONTENT_REF=main
GITHUB_CONTENT_ROOT=
```

Ważne:

- `GITHUB_CONTENT_REPOSITORY` nie jest drugim kluczem. Jest zwykłym adresem w formie `właściciel/repo`.
- Bez tej zmiennej sam token nie wystarczy. W panelu pojawi się wtedy „Wymaga konfiguracji”.
- `GITHUB_CONTENT_ROOT` pozostaw pusty, jeżeli foldery `lessons` i `prompts` są w katalogu głównym.
- Jeżeli foldery leżą w `materials/lessons` i `materials/prompts`, ustaw `GITHUB_CONTENT_ROOT=materials`.

### 9.5. Konfiguracja kilku repozytoriów

Ustaw `GITHUB_CONTENT_TOKEN` oraz jedną zmienną `GITHUB_CONTENT_REPOSITORIES`:

```dotenv
GITHUB_CONTENT_TOKEN=github_pat_TUTAJ_WKLEJ_TOKEN
GITHUB_CONTENT_REPOSITORIES=[{"id":"glowne","label":"Materiały główne","repository":"TWOJ_LOGIN/pierwsze-repo","ref":"main","root":"","default":true,"lessonMedia":true},{"id":"organiczna","label":"Chemia organiczna","repository":"TWOJ_LOGIN/drugie-repo","ref":"main","root":""}]
```

Zasady:

- całość musi być poprawnym JSON-em w jednym wierszu;
- `id` zawiera małe litery, cyfry i myślniki;
- `label` jest nazwą widoczną w selektorze;
- `repository` ma format `właściciel/repo`;
- `default: true` ustaw przy jednym repo;
- `lessonMedia: true` ustaw przy jednym wybranym kontenerze obrazów lekcji; to niezależny wybór od repozytorium domyślnego. Możesz go też zaznaczyć jako **Biblioteka obrazów lekcji** w **Studio → Biblioteki materiałów** lub kreatorze `.env`;
- maksymalnie można skonfigurować 20 repozytoriów;
- jeden token może obejmować kilka jawnie wybranych repo tego samego właściciela.
- ustawienie `GITHUB_CONTENT_REPOSITORIES` zastępuje konfigurację pojedynczego repo z `GITHUB_CONTENT_REPOSITORY`, `GITHUB_CONTENT_REF` i `GITHUB_CONTENT_ROOT`.

Jeżeli repozytoria mają różnych właścicieli zasobów, utwórz drugi token:

```dotenv
GITHUB_CONTENT_TOKEN=github_pat_TOKEN_PIERWSZEGO_WLASCICIELA
GITHUB_CONTENT_TOKEN_SZKOLA=github_pat_TOKEN_DRUGIEGO_WLASCICIELA
GITHUB_CONTENT_REPOSITORIES=[{"id":"glowne","label":"Moje materiały","repository":"LOGIN/pierwsze-repo","default":true},{"id":"szkola","label":"Materiały szkoły","repository":"ORGANIZACJA/drugie-repo","tokenEnv":"GITHUB_CONTENT_TOKEN_SZKOLA"}]
```

Nazwa dodatkowej zmiennej tokenu musi zaczynać się od `GITHUB_CONTENT_TOKEN`.

### 9.6. Czy po dodaniu lekcji trzeba robić deploy

Nie.

1. Dodajesz lub poprawiasz plik w `lessons/`.
2. GitHub zapisuje commit w repo materiałów.
3. Aplikacja pobiera aktualną listę przez GitHub API.
4. Lista może być pamiętana najwyżej przez około 20 sekund.
5. Administrator może kliknąć odświeżenie w zakładce **Materiały**.

Deploy jest potrzebny tylko po zmianie konfiguracji `GITHUB_CONTENT_*`, a nie po zmianie plików.

### 9.7. Opcjonalny `catalog.json`

Plik pozwala dodać tytuł, opis i tagi używane przez wyszukiwarkę:

```json
{
  "assets": {
    "lessons/izotopy.md": {
      "title": "Izotopy",
      "description": "Lekcja o liczbach A i Z.",
      "tags": ["atom", "matura"]
    },
    "prompts/korepetytor.json": {
      "title": "Korepetytor chemii",
      "description": "Naprowadza ucznia bez podawania od razu wyniku.",
      "tags": ["ai", "pomoc"]
    }
  }
}
```

Plik jest opcjonalny. Bez niego aplikacja użyje nazwy pliku.

### 9.8. Obrazy w prezentacjach, egzaminach, lekcjach i quizach

W prezentacji kliknij **Obrazy prezentacji**. W egzaminie użyj **Obrazy egzaminu** albo **Obrazy tego egzaminu** przy pytaniu lub okładce. To biblioteki konkretnego materiału — dodane tutaj pliki nie pojawią się we wspólnej bibliotece Studio.

1. Wybierz zdjęcie z dysku, przeciągnij je lub wklej przez `Ctrl+V`/`Cmd+V`. W prezentacji możesz wkleić zdjęcie bezpośrednio na slajd.
2. Przy pierwszym dodawaniu zdjęć Studio pyta: **Tworzyć miniatury zdjęć?** Wybierz **Tak, twórz miniatury** lub **Nie, tylko oryginały**. Opcjonalnie zapamiętaj wybór dla tego materiału na swoim urządzeniu. Ustawienie zmienisz później w bibliotece, w polu **Miniatury nowych zdjęć**.
3. Studio samo zapisze pierwszy szkic, aby przygotować folder materiału. Obrazy trafiają do `presentations/<id>/photos/` lub `exams/<id>/photos/`, obok pliku JSON.
4. W bibliotece wybierz obraz do wstawienia. W prezentacji możesz go przesunąć, skalować uchwytami, kadrować lub zastąpić innym zdjęciem.
5. Kliknij **Zapisz szkic**, aby utrwalić układ slajdu lub zmiany w pytaniu. **Opublikuj** udostępnia gotowy materiał uczniom.

Obsługiwane są PNG, JPG, WebP, GIF i bezpieczny SVG do 4 MB. Po wyrażeniu zgody miniatury rastrowych zdjęć powstają automatycznie i są zapisywane w podfolderze `photos/.thumbs/`; podczas pobierania dużego obrazu widać najpierw małą wersję. Usunięcie zdjęcia ze slajdu lub pytania nie kasuje pliku. Plik usuniesz osobno w bibliotece, po potwierdzeniu — razem z powiązaną miniaturą. Obraz z miniaturą pozostaje jedną kartą w bibliotece. Starsze zdjęcia bez miniatur działają: biblioteka pokazuje podgląd oryginału i przycisk **Utwórz miniaturę**, którym możesz dodać małą wersję bez ponownego wysyłania zdjęcia.

**Przycisk „Obrazy lekcji” w kreatorze** otwiera folder tylko tej lekcji. Ustaw nazwę pliku i wybierz repozytorium. Dla `woda.md` zdjęcia zapiszą się w `lessons/woda/photos/` już przed publikacją. Możesz wgrać kilka plików i zamknąć okno bez zmiany slajdu. Aby dodać zdjęcie do wybranego slajdu, kliknij przy nim **Wstaw na slajd** z numerem slajdu. Aby podmienić obraz, zaznacz jego klocek i użyj **Biblioteka** w panelu właściwości. Zmiana nazwy pliku lekcji wskazuje inny folder dla nowych obrazów. Nie przenosi wcześniej dodanych plików.

Na karcie obrazu możesz sprawdzić, ile razy występuje w bieżącym szkicu i w zapisanym materiale. **Odłącz obraz** zostawia plik w bibliotece. Usunięcie go z biblioteki obejmuje też miniaturę. Przed usunięciem sprawdź miejsca użycia, także w innych materiałach korzystających z tego samego pliku.

**Główny kafelek „Obrazy lekcji” otwiera wyłącznie przypisany kontener lekcji.** W **Studio → Biblioteki materiałów** zaznacz **Biblioteka obrazów lekcji** przy jednym istniejącym repozytorium i zapisz konfigurację. To przypisanie jest niezależne od ostatniego repozytorium wybranego w edytorze i od repozytorium domyślnego. Główna biblioteka korzysta z jego `root/assets/shared/`, a miniatury z `root/assets/shared/.thumbs/`. Przy braku przypisania pokaże odnośnik do ustawień; nie wyśle pliku do przypadkowego kontenera.

Przypisanie jest częścią konfiguracji `GITHUB_CONTENT_REPOSITORIES` lub `GITEA_CONTENT_REPOSITORIES` jako opcjonalne `"lessonMedia":true`. Po zmianie konfiguracji wykonaj wdrożenie. Zdjęcia dodawane później przez bibliotekę nie wymagają kolejnych wdrożeń.

Biblioteki otwierane wewnątrz quizów, fiszek, prezentacji i egzaminów zachowują własne repozytoria oraz foldery. Wklejanie do pytania z maskami korzysta z biblioteki repozytorium quizu. Dotychczasowe obrazy z lokalnego folderu `photos` lekcji lub quizu nadal znajdziesz w zakładce **W tym materiale**. Zmiana przypisania głównego kafelka nie przenosi plików ani nie zmienia odwołań w materiałach. Starsze obrazy, które faktycznie zapisano razem w jednym kontenerze, nadal pozostają jego zawartością — nie są automatycznie klasyfikowane po nazwach.

W ustawieniach lekcji wybierz **Nowe obrazy lekcji** albo w klocku **Obraz** użyj pola **Zapisuj nowe zdjęcia w**. Oba pola zapamiętują ten sam wybór na urządzeniu.

- **Folder tej lekcji** zapisuje zdjęcia w repozytorium lekcji. Wystarczy wybrać repozytorium i podać prawidłową nazwę pliku `.md`. Zdjęcia można wysłać już przy pierwszym szkicu, przed publikacją.
- **Wspólna biblioteka obrazów** korzysta z kontenera przypisanego do obrazów lekcji. W starszej konfiguracji bez przypisania kreator korzysta z folderu wspólnego w repozytorium lekcji. Jeżeli przypisany kontener jest niedostępny, Studio wyświetla błąd.

Zmiana miejsca zapisu nie przenosi dotychczasowych plików. Wysyłka zapisuje zdjęcie w bibliotece od razu. Uczeń zobaczy zmianę po publikacji lekcji.

Przy dodawaniu zdjęć do wspólnej biblioteki Studio pyta o miniatury raz dla całej dodawanej partii. Możesz zapamiętać wybór na urządzeniu — będzie wspólny dla lekcji i quizów w tym repozytorium — albo zmienić go w polu **Miniatury nowych zdjęć**. **Anuluj dodawanie** nie wysyła żadnego zdjęcia. Przy zdjęciu bez miniatury kliknij **Utwórz miniaturę**; przycisk **Uzupełnij miniatury (liczba)** zrobi to dla wszystkich brakujących miniatur w bibliotece, także poza bieżącą stroną i wynikami wyszukiwania. Operację można zatrzymać, a później ponowić tylko brakujące pliki. SVG nie wymaga miniatury. Każdy obraz pozostaje pojedynczą kartą i po potwierdzeniu usuwa się razem ze swoją miniaturą. Usunięcie wspólnego pliku wpływa na wszystkie używające go lekcje i quizy.

Pliki możesz przeciągnąć na całe otwarte okno biblioteki. Wyszukiwanie obejmuje całą bibliotekę, a wyniki są podzielone na strony po 24 obrazy; podglądy pobierają się w miarę przewijania. Kliknij zdjęcie, aby powiększyć podgląd; `Esc` go zamyka i przywraca fokus. **Zmień nazwę** zmienia opis widoczny w bibliotece, zachowując odwołania w materiałach. Po błędzie sieci wpisana nazwa pozostaje do ponownego zapisania. Błędy wczytywania biblioteki lub podglądu mają przycisk ponowienia.

Podczas uzupełniania wielu miniatur każda karta otrzymuje status **Miniatura gotowa** od razu po potwierdzonym zapisie danego pliku. Zamknięcie biblioteki zatrzymuje kolejne pliki, ale rozpoczęty zapis może jeszcze się zakończyć. Jeżeli w tym czasie ponownie otworzysz tę samą bibliotekę, jej statusy odświeżą się po zakończeniu zapisu.

**Stan miniatury nieznany** oznacza, że Studio nie mogło odczytać folderu miniatur. Kliknij **Odśwież** w bibliotece albo **Sprawdź ponownie miniatury** przy folderze zdjęć. Poczekaj na wynik przed ponownym uzupełnianiem. Zdjęcia z nieznanym stanem są pomijane. Gdy zabraknie potwierdzenia po wysłaniu pliku, Studio ponownie sprawdzi folder. Oryginału nie trzeba wysyłać drugi raz.

W repozytorium miniatura zachowuje pełną nazwę zdjęcia z dopisanym rozszerzeniem `.webp`. Na przykład `photos/.thumbs/model.webp.webp` jest jedną miniaturą obrazu `photos/model.webp`. Dzięki temu zdjęcia `model.png` i `model.webp` mają osobne podglądy.

Podgląd w bibliotece, lekcje, quizy i fiszki pokazują miniaturę do czasu wczytania i przygotowania pełnego zdjęcia. Dotyczy to zarówno widoku ucznia, jak i podglądów Studio, w tym pytań z maskami. Brak miniatury nie blokuje wyświetlenia oryginału; jeśli oryginału nie uda się pobrać, dostępna miniatura pozostaje widoczna. Obrazy przesłane do prywatnego repozytorium przez bibliotekę są pobierane przez chroniony endpoint platformy. Klocek **Obraz** pozwala też podać publiczny adres HTTPS; obrazy z zewnętrznych adresów są wczytywane bez miniatur z biblioteki.

## 10. Dostawcy AI — Gemini i OpenAI

Aplikacja używa Gemini lub OpenAI tylko po stronie Netlify Functions. Kursant nie otrzymuje klucza, identyfikatora konfiguracji ani diagnostyki dostawcy.

### 10.1. Konfiguracja w panelu administratora

1. Otwórz dashboard jako administrator.
2. Wejdź w **Studio → Konfiguracja AI**.
3. Kliknij **Nowa konfiguracja**, wpisz nazwę i wybierz Google Gemini albo OpenAI.
4. W sekcji **2. Klucz API** wklej klucz albo wybierz wcześniej zapisane **Źródło klucza**. Nie musisz jeszcze zapisywać konfiguracji.
5. Kliknij **Pobierz modele**, wyszukaj nazwę lub identyfikator i wybierz model z listy. Następnie kliknij **3. Zapisz konfigurację i klucz**. Wartość klucza trafia do osobnego chronionego magazynu i nie wraca w odpowiedziach serwera. Identyfikator modelu nadal można wpisać ręcznie.
6. Kliknij **Testuj**. Otrzymasz znormalizowany stan bez treści odpowiedzi i bez szczegółów mogących ujawnić sekret.
7. W razie potrzeby ustaw konfigurację jako domyślną albo przypisz ją tylko do chatu.

Lista pochodzi z konta dostawcy powiązanego z wybranym kluczem; Google jest odczytywany ze wszystkich stron API. Widoczne są również modele przeznaczone do innych zadań — znane modele wymagające innej obsługi niż czat tekstowy są wyszarzone. OpenAI nie podaje w katalogu zgodności modelu z Responses API, dlatego nowe identyfikatory pozostają dostępne do wyboru, a faktyczne użycie zależy od możliwości modelu i uprawnień konta.

Dla klucza z ENV użyj **Wybierz model z tego klucza** na karcie dostawcy. Zapis utworzy konfigurację wybranego modelu z kopią klucza po stronie serwera; następnie ustaw ją jako domyślną albo przypisz do modułu **Chat**. Analogicznie można użyć klucza innej zapisanej konfiguracji. Każda kopia klucza jest zarządzana osobno.

Klucz można zastąpić lub usunąć bez deployu. Panel pokazuje wyłącznie informację, czy klucz istnieje, i cztery ostatnie znaki zapamiętane podczas zapisu. Usunięcie konfiguracji usuwa również jej sekret i przypisania modułów. Zmiany trafiają do audit logu bez wartości klucza.

### 10.2. Klucz Gemini

#### Utworzenie klucza

1. Zaloguj się na konto Google.
2. Otwórz [Google AI Studio](https://aistudio.google.com/apikey).
3. Zaakceptuj warunki korzystania.
4. Otwórz sekcję **API Keys**.
5. Nowemu użytkownikowi Google może automatycznie utworzyć projekt i klucz.
6. Jeśli klucza nie ma, kliknij **Create API key**.
7. Wybierz istniejący projekt Google Cloud albo utwórz nowy.
8. Skopiuj wygenerowany klucz.
9. Wklej klucz w **Studio → Konfiguracja AI**. Opcjonalnie, jako fallback zgodny ze starszą konfiguracją, dodaj w Netlify:

   ```dotenv
   GEMINI_API_KEY=TUTAJ_WKLEJ_KLUCZ
   ```

10. Deploy jest potrzebny tylko po zmianie fallbacku ENV; zmiana klucza w panelu działa bez deployu.

Aktualne klucze tworzone w AI Studio mogą być kluczami autoryzacyjnymi powiązanymi z kontem usługi. Jest to prawidłowe. Oficjalna instrukcja: [klucze Gemini API](https://ai.google.dev/gemini-api/docs/api-key).

#### Limity i koszty

- Wywołania korzystają z limitów projektu Google.
- Model wybiera administrator; fallback ENV używa `GEMINI_MODEL` albo `gemini-2.5-flash`.
- Funkcja ma dodatkowy limit 12 żądań na minutę na użytkownika w danej instancji.
- Netlify nakłada również limit 30 żądań na minutę według IP i domeny.
- Włączenie płatnego poziomu Gemini może powodować koszty. Ustaw budżet i alerty w Google Cloud.
- W Google AI Studio sprawdzaj **Usage** oraz stan limitów.

### 10.3. Klucz OpenAI

1. Utwórz klucz API na koncie OpenAI z dostępem tylko do potrzebnego projektu.
2. Dodaj konfigurację OpenAI w **AI / Modele**, wpisz aktualny identyfikator modelu i zapisz.
3. Ustaw klucz, uruchom **Testuj**, a następnie ustaw konfigurację jako domyślną lub przypisz do wybranego modułu.
4. Kontroluj Usage, budżet i limity po stronie OpenAI. ChemDisk normalizuje informację o tokenach, ale dostawca pozostaje źródłem prawdy dla kosztów.

Opcjonalny fallback Netlify to `OPENAI_API_KEY` oraz `OPENAI_MODEL`. Jest sprawdzany po fallbacku Gemini, aby dotychczasowe wdrożenia nie zmieniły dostawcy samoczynnie.

### 10.4. Test chatu

1. Utwórz prompt w `prompts/`.
2. Dodaj w dashboardzie kartę **Asystent AI**.
3. Zaloguj się kontem z aktywnym dostępem.
4. Wyślij krótkie pytanie.
5. Jeśli pojawia się błąd usługi:
   - sprawdź status i test konfiguracji w **AI / Modele**;
   - przy fallbacku ENV sprawdź nazwę `GEMINI_API_KEY` albo `OPENAI_API_KEY`;
   - sprawdź, czy klucz nie został cofnięty;
   - sprawdź limity i rozliczenia projektu Google;
   - sprawdź log funkcji `chat` w Netlify;
   - wykonaj deploy po zmianie klucza.

## 11. Token Netlify

`NETLIFY_API_TOKEN` pozwala funkcjom tej aplikacji odczytywać i usuwać zgłoszenia Forms oraz korzystać z magazynów Blobs ze wskazanej witryny.

W przeciwieństwie do fine-grained tokenu GitHub, osobisty token Netlify jest powiązany z kontem Netlify i jego dostępem do zespołów. Jeżeli chcesz ograniczyć skutki ewentualnego wycieku, użyj osobnego konta operatorskiego mającego dostęp tylko do potrzebnego zespołu lub projektu, ustaw datę wygaśnięcia i regularnie obracaj token.

### 11.1. Utworzenie

1. Zaloguj się do Netlify.
2. Kliknij ikonę użytkownika i otwórz **User settings**.
3. Przejdź do **Applications**.
4. Otwórz **Personal access tokens**.
5. Kliknij utworzenie nowego tokenu.
6. Nadaj nazwę, np. `ChemDisk produkcja`.
7. Ustaw rozsądną datę wygaśnięcia.
8. Jeśli Netlify pyta o zespół, przyznaj dostęp do zespołu będącego właścicielem projektu.
9. Wygeneruj token i od razu go skopiuj.
10. W projekcie Netlify dodaj:

   ```dotenv
   NETLIFY_API_TOKEN=TUTAJ_WKLEJ_TOKEN
   ```

11. Nie dodawaj produkcyjnego `SITE_ID` ręcznie w Netlify — jest zmienną systemową.
12. Wykonaj deploy.

Oficjalna instrukcja: [ustawienia użytkownika i tokeny Netlify](https://docs.netlify.com/manage/accounts-and-billing/user-settings/).

### 11.2. Do testów lokalnych

Do lokalnego `.env` wpisuje się także:

```dotenv
NETLIFY_API_TOKEN=token_witryny_testowej
SITE_ID=project_id_witryny_testowej
```

`Project ID` znajdziesz w **Project configuration → General → Project information**.

Używaj osobnej witryny testowej. Lokalny projekt z produkcyjnym tokenem i `SITE_ID` może zmienić prawdziwy dashboard, cennik lub historię płatności.

## 12. Stripe w sandboxie

Ta aplikacja sprzedaje jednorazowe okresy dostępu: godzinę, dzień, tydzień, miesiąc, pół roku lub rok. Nie tworzy automatycznie odnawianych subskrypcji.

Nie potrzebujesz:

- klucza `pk_test_` ani `pk_live_`;
- identyfikatorów produktów `prod_...`;
- identyfikatorów cen `price_...`.

Aplikacja tworzy cenę Checkout po stronie serwera na podstawie cennika ustawionego przez administratora.

### 12.1. Konto i sandbox

1. Otwórz [Stripe Dashboard](https://dashboard.stripe.com/).
2. Utwórz konto i potwierdź e-mail.
3. Uzupełnienie wszystkich danych firmy jest konieczne dopiero przed prawdziwymi płatnościami.
4. Kliknij wybór konta w Dashboardzie.
5. Wybierz **Switch to sandbox → Create sandbox**.
6. Nadaj nazwę, np. `ChemDisk test`.
7. Dla pierwszych testów możesz wybrać utworzenie sandboxa od zera.
8. Otwórz sandbox. U góry powinna być widoczna informacja, że pracujesz w środowisku testowym.

Stripe zaleca obecnie sandboxy jako izolowane środowiska testowe. Oficjalna instrukcja: [zarządzanie sandboxami Stripe](https://docs.stripe.com/sandboxes/dashboard/manage).

### 12.2. Tajny klucz testowy

1. Będąc we właściwym sandboxie, przejdź do **Developers → API keys**.
2. Znajdź **Secret key** zaczynający się od `sk_test_`.
3. Kliknij odsłonięcie i skopiuj klucz.
4. W Netlify dodaj:

   ```dotenv
   STRIPE_SECRET_KEY=sk_test_TUTAJ_DALSZA_CZESC
   ```

5. Ustaw kontekst produkcyjnego wdrożenia tej testowej instalacji, ale pamiętaj, że jest to nadal sandbox Stripe.
6. Uruchom deploy.

Oficjalna instrukcja: [klucze Stripe](https://docs.stripe.com/keys).

### 12.3. Webhook

Webhook jest najważniejszym mechanizmem przyznawania dostępu po płatności.

1. Najpierw wykonaj deploy aplikacji, aby publiczny adres funkcji istniał.
2. Skopiuj główny adres strony Netlify lub własnej domeny.
3. W sandboxie Stripe otwórz **Workbench → Webhooks** albo **Developers → Webhooks / Event destinations**.
4. Kliknij utworzenie endpointu lub event destination.
5. Wybierz zdarzenia z własnego konta Stripe.
6. Jako adres endpointu wpisz:

   ```text
   https://TWOJA-DOMENA/.netlify/functions/stripe-webhook
   ```

7. Wybierz dokładnie zdarzenia:

   ```text
   checkout.session.completed
   checkout.session.async_payment_succeeded
   ```

8. Zapisz endpoint.
9. Otwórz jego szczegóły.
10. Kliknij **Reveal** przy signing secret.
11. Skopiuj sekret zaczynający się od `whsec_`.
12. W Netlify dodaj:

   ```dotenv
   STRIPE_WEBHOOK_SECRET=whsec_TUTAJ_DALSZA_CZESC
   ```

13. Uruchom ponowny deploy.

Sekret webhooka sandboxa nie działa dla endpointu live i odwrotnie. Oficjalna instrukcja: [webhooki Stripe](https://docs.stripe.com/webhooks).

### 12.4. Ustawienie cennika

1. Zaloguj się jako administrator.
2. Otwórz **Studio → Płatności**.
3. Wybierz walutę.
4. Wpisz ceny.
5. Zaznacz dostępne okresy.
6. Zdecyduj:
   - czy płatności są globalnie włączone;
   - czy można dokupić kolejny okres przed końcem obecnego.
7. Zapisz.
8. Panel powinien potwierdzić tryb testowy Stripe.

Zmiana waluty nie przelicza cen automatycznie. Po zmianie waluty wpisz wszystkie kwoty ponownie.

### 12.5. Test płatności

1. Utwórz lub zaproś zwykłego użytkownika.
2. Użytkownik musi być zalogowany.
3. Otwórz **Kup lub przedłuż**.
4. Wybierz pakiet.
5. W Stripe Checkout użyj:

   ```text
   Numer: 4242 4242 4242 4242
   Data: dowolna przyszła, np. 12/34
   CVC: dowolne 3 cyfry
   Pozostałe dane: dowolne poprawne wartości testowe
   ```

6. Po powrocie sprawdź, czy użytkownik dostał rolę i termin.
7. W panelu administratora sprawdź historię płatności.
8. W Stripe otwórz webhook i sprawdź, czy dostarczenie zakończyło się kodem `200`.
9. Sprawdź logi funkcji `stripe-webhook` w Netlify.

Do odrzucenia z powodu braku środków użyj `4000 0000 0000 9995`. Nie wpisuj prawdziwych danych kart w sandboxie. Oficjalne numery: [testowanie Stripe](https://docs.stripe.com/testing).

### 12.6. Przejście na prawdziwe płatności

1. Zakończ pełną aktywację konta Stripe.
2. Uzupełnij dane firmy, właściciela i rachunku wypłat.
3. Przejdź do środowiska live.
4. Skopiuj klucz `sk_live_...`.
5. Utwórz osobny webhook live z tymi samymi dwoma zdarzeniami.
6. Skopiuj nowy sekret `whsec_...`.
7. W Netlify ustaw produkcyjne wartości:

   ```dotenv
   STRIPE_SECRET_KEY=sk_live_...
   STRIPE_WEBHOOK_SECRET=whsec_...
   ```

8. Ogranicz je do kontekstu **Production**.
9. Deploy Preview i testowa witryna powinny nadal używać wyłącznie sandboxa.
10. Wykonaj deploy.
11. Przeprowadź małą prawdziwą płatność kontrolną.
12. Sprawdź webhook, rolę i historię użytkownika.

Zwrot pieniędzy wykonuje się osobno w Stripe. Odebranie dostępu w ChemDisk nie zwraca płatności.

## 13. Panel kursanta

### Zeszyt błędów

**Administrator** wchodzi do **Studio → Ustawienia zeszytu błędów**. Bezpośredni adres to `/members/module/studio/notebook/`. Po każdej zmianie kliknij **Zapisz zmiany**.

- Przełącznik **Dostęp do zeszytu** włącza lub wyłącza cały moduł. Wyłączenie zachowuje wcześniejsze wpisy. Zwykłe zakładki slajdów nadal działają lokalnie.
- **Pokaż kafelek** steruje skrótem w panelu kursanta. Kiedy skrót jest ukryty, włączony zeszyt pozostaje dostępny z linku. Domyślnie skrót jest nad materiałami. Aby przenieść go do konkretnego działu, w edytorze **Panel kursanta** dodaj kartę **Zeszyt błędów** i opublikuj panel. Skrót nad materiałami zniknie.
- W sekcji **Nauka** ustaw domyślny cel dzienny oraz dostępność testów i automatycznego zbierania błędów. Każdy kursant osobno wybiera, co zapisywać.
- W **Ograniczeniach dostępu** możesz wpisać role Identity i identyfikatory kursów oddzielone przecinkami. Role ograniczają dostęp do modułu. Kursy określają dozwolone materiały. Puste pola zostawiają dostęp w ramach zwykłych uprawnień użytkownika.
- W sekcji **Asystent AI** ustaw pomoc, generowanie prywatnych zestawów, limit pytań i opcjonalną instrukcję JSON lub TXT. Generowanie jest początkowo wyłączone. Wymaga włączonej pomocy AI i testów oraz skonfigurowanego dostawcy na platformie.

**Kursant** otwiera **Panel kursanta → Zeszyt błędów** lub `/members/module/notebook/`.

1. W lekcji i prezentacji kliknij zakładkę przy slajdzie. Przy pytaniu lub fiszce wybierz **Zapisz do zeszytu**. W komunikacie po zapisie możesz od razu dopisać notatkę. Powtórne kliknięcie usuwa wpis. W egzaminie można zapisywać udostępnione zadania zamknięte z zakończonych prób, gdy wolno pokazać rozwiązanie.
2. Przy pierwszym wejściu otwórz zeszyt na urządzeniu, na którym były dawne zakładki lekcji i prezentacji. Po synchronizacji zobaczysz je również na innych urządzeniach na tym samym koncie.
3. W **Ustawieniach** wybierz rodzaje błędów do automatycznego zapisu i odstępy powtórek. Na telefonie ustawienia otworzysz ikoną suwaków. Opcja **Odpowiedzi „Nie wiem”** dodaje przycisk do zadań w materiałach. Jego użycie zapisuje trudność i pozwala dalej rozwiązywać zadanie. Po ocenie odroczonej otwórz lub odśwież wynik quizu.
4. Kliknij licznik **Na dziś** albo **Błędne**. Użyj wyszukiwarki i filtrów. Na telefonie wybór widoku znajduje się nad wyszukiwarką. Tytuł wpisu otwiera podgląd, a **•••** pozwala przejść do źródła, zmienić status, zobaczyć historię, zapisać notatkę albo usunąć wpis.
5. Zaznacz wpisy, kliknij **Do zestawu** i wybierz **Nowy zestaw**. **Zaznacz wszystkie wyniki** obejmuje wszystkie strony wyników. W **Moich zestawach** możesz przesuwać elementy strzałkami lub przeciągać je myszą. Usunięcie zestawu zachowuje materiały.
6. **Rozpocznij powtórkę** łączy teorię, pytania i fiszki. **Utwórz test** pozwala zmienić tryb, zakres i liczbę pozycji. Rozwiń **Nazwa, punktacja i zasady testu**, aby ustawić próg, czas na pytanie, losowanie i pokazywanie wyników. Symulacja egzaminu pokazuje wynik na końcu. Limit czasu biegnie także po zamknięciu strony.
7. W trakcie nauki kliknij numer pozycji, aby otworzyć listę. Wróć do zeszytu, aby przerwać sesję. **Kontynuuj** wznawia naukę, a **Historia** pokazuje także starsze testy. Wyniki w zeszycie są prywatnym treningiem. Nie zmieniają zaliczeń kursu.
8. W **Przed egzaminem** wybierz szybką sesję lub podaj datę, dzienny czas nauki, liczbę pytań i zestawy. Kliknij **Zapisz plan**. W kolejnych dniach użyj **Zacznij na dziś**.
9. **Zapytaj AI** pojawia się przy materiałach, których autor zezwolił na pomoc. Przed wysłaniem możesz dołączyć prywatną notatkę. W kreatorze testu tryb **Wygeneruj z AI** tworzy prywatny zestaw z maksymalnie 10 wybranych źródeł. Generowanie i ocenianie przez AI korzystają z limitu konta.

Przed zmianą urządzenia sprawdź komunikat **Zsynchronizowano**. Gdy zabraknie internetu, pozostaw dane witryny w przeglądarce do wznowienia zapisu. Otwarcie nowego materiału wymaga połączenia. Jeśli źródło zostało zmienione, otwórz wpis, aby sprawdzić nową wersję. Gdy materiał jest niedostępny, prywatną notatkę znajdziesz w **••• → Notatka i historia**.

Po zalogowaniu kursant widzi:

- stronę Start;
- działy i harmonijki z materiałami;
- wyszukiwarkę;
- zmianę jasnego lub ciemnego motywu;
- profil i zmianę imienia, nazwiska lub hasła;
- status i czas dostępu;
- zakup lub przedłużenie dostępu;
- formularz kontaktowy.

Użytkownik bez aktywnej roli może się zalogować i kupić dostęp, ale nie może otworzyć `/members/`.

Ikona biblioteki lekcji i Studio są przeznaczone wyłącznie dla administratora.

### 13.1. Zmiana własnego hasła

1. Kliknij swoją kartę profilu w lewym menu albo nazwę konta u góry.
2. W części **Zmień hasło** wpisz obecne hasło.
3. Wpisz nowe hasło mające co najmniej 10 znaków i różniące się od obecnego.
4. Powtórz nowe hasło dokładnie tak samo.
5. Kliknij **Zmień hasło**.

Obecne hasło jest ponownie sprawdzane przez Netlify Identity. ChemDisk nie zapisuje żadnego z wpisanych haseł. Jeśli obecne hasło jest nieprawidłowe albo nowe pola różnią się od siebie, formularz nie wykona zmiany.

### 13.2. Szukanie materiałów i powtórki

**Panel kursanta.** Wpisz fragment nazwy lub opisu w górnym polu **Szukaj**. Klawisz `/` przenosi do niego kursor. W sekcji **Materiały** możesz zawęzić wyniki do jednego rodzaju, np. lekcji. Na telefonie przesuń pasek filtrów w bok. **Wyczyść filtry** przywraca pełny kurs. Przycisk **Lista** przełącza między kafelkami i zwartym widokiem. Przeglądarka zapamiętuje ten wybór. Skróty do narzędzi znajdziesz pod `Ctrl+K` lub `⌘+K`.

**Lekcje i prezentacje.** W otwartym materiale użyj `/`, pola w planie lekcji albo przycisku **Szukaj slajdu**. Na telefonie w planie lekcji wybierz **Szukaj**. Podaj numer kroku lub fragment treści. Możesz pominąć polskie znaki. Kliknij wynik, żeby otworzyć krok. W lekcji pasujący akapit zostanie na chwilę wyróżniony. W polu wyszukiwania `Enter` i `Shift+Enter` przechodzą między wynikami. `Esc` czyści wyszukiwanie. Wyszukiwarka obejmuje dostępne treści i opisy ilustracji. Tekst wewnątrz samego obrazu lub filmu pozostaje poza wyszukiwaniem.

**Zakładki.** Kliknij ikonę zakładki w nagłówku materiału. Filtr **Zakładki** pokaże oznaczone kroki lub slajdy. Możesz dodatkowo wpisać hasło. Zakładki opublikowanego materiału są przypisane do konta w danej przeglądarce. Wyczyszczenie danych witryny je usuwa. W podglądzie oraz gdy zapis w przeglądarce jest niedostępny, zakładki działają do opuszczenia materiału.

**Czytanie i powrót do zadań.** Przycisk **Aa** powiększa tekst akapitów, list i tabel w lekcji o zwykłym układzie. Na slajdach o stałym układzie przycisk jest ukryty. Niedokończona odpowiedź w zwykłym zadaniu pozostaje w pamięci otwartej lekcji po zmianie kroku. Przycisk **Wróć do pominiętego kroku** prowadzi do pierwszego dostępnego wcześniejszego kroku wymaganego do ukończenia lekcji. Po zakończeniu wybierz **Przejrzyj lekcję**, by wrócić do treści z zachowaniem postępu. **Zacznij od nowa** po potwierdzeniu resetuje postęp i zapisane odpowiedzi.

**Fiszki.** Rozwiń **Szukaj w fiszkach** w trakcie nauki. Wyniki obejmują karty z wybranej puli lub zaznaczonego zestawu. Wpisz fragment tekstu, tag lub opis obrazu. `Enter` otwiera pierwszy wynik. Rozwijanie podglądu nie zmienia ocen ani kolejki powtórek. **Wróć do nauki** lub `Esc` zamyka wyniki. W menadżerze fiszek możesz przeszukiwać osobno pytania, odpowiedzi i tagi.

## 14. Role i długość dostępu

| Rola | Znaczenie |
| --- | --- |
| `admin` | Administrator i stały dostęp |
| `active` | Stały dostęp kursanta |
| `hour` | 1 godzina |
| `day` | 24 godziny |
| `week` | 7 dni |
| `month` | 30 dni |
| `halfyear` | 182 dni |
| `year` | 365 dni |

Ręcznie nadany okres czasowy zaczyna się przy pierwszym poprawnym logowaniu po przypisaniu. Okres kupiony przez Stripe zaczyna się po potwierdzeniu płatności.

Aplikacja dopuszcza jedną aktywną sesję konta. Nowe logowanie na innym urządzeniu zastępuje poprzednią sesję. Kilka kart w tej samej przeglądarce może działać równocześnie.

## 15. Dodawanie i obsługa użytkowników

### 15.1. Zaproszenie nowego użytkownika

1. Zaloguj się jako administrator.
2. Otwórz **Studio → Zarządzanie**.
3. Wybierz zakładkę **Użytkownicy**.
4. Rozwiń **Zaproś nowego użytkownika**.
5. Wpisz e-mail, imię i nazwisko.
6. Wybierz dostęp:
   - brak;
   - stały;
   - jeden z okresów czasowych.
7. Opcjonalnie zaznacz **Administrator**.
8. Kliknij **Wyślij zaproszenie**.
9. Użytkownik dostanie e-mail i sam ustawi hasło.

### 15.2. Zmiana danych lub dostępu

1. Znajdź konto po e-mailu albo nazwisku.
2. Rozwiń konto.
3. Zmień imię, nazwisko, rodzaj dostępu albo rolę administratora.
4. Zapisz.
5. Poproś użytkownika o wylogowanie i ponowne logowanie.

Sama poprawka imienia lub nazwiska nie odnawia aktywnego okresu.

### 15.3. Odebranie dostępu

- Dla dostępu nadanego ręcznie wybierz **Brak dostępu** i zapisz.
- Dla płatnego dostępu użyj akcji odebrania dostępu w historii płatności.
- Odebranie dostępu nie wykonuje zwrotu pieniędzy.
- Refund wykonuje się w Stripe przy odpowiedniej płatności.

### 15.4. Usunięcie konta

1. Rozwiń użytkownika.
2. Kliknij **Usuń konto**.
3. Przeczytaj komunikat.
4. Potwierdź wyłącznie po sprawdzeniu e-maila.

Usunięcie konta jest trwałe dla Identity i historii ChemDisk. Dane transakcji pozostają w Stripe. Administrator nie może usunąć własnego aktualnie zalogowanego konta.

### 15.5. Pobranie listy kontaktów na wydarzenie

1. Zaloguj się jako administrator.
2. Otwórz **Studio → Użytkownicy i dostęp**.
3. Poczekaj, aż nad listą pojawi się liczba kont. Przyciski eksportu pozostają nieaktywne, dopóki aplikacja nie pobierze całej listy.
4. Kliknij **Pobierz JSON** albo **Pobierz XML**:
   - JSON jest wygodny do dalszego użycia w aplikacjach i automatyzacjach;
   - XML przydaje się w programach, które wymagają tego formatu.
5. Gotowy plik znajdziesz w folderze pobranych plików przeglądarki. Nazwa zawiera datę i godzinę eksportu.

Eksport zawsze obejmuje wszystkie konta, nawet jeżeli w polu wyszukiwania widać tylko część z nich. Każdy wpis zawiera wyłącznie `email`, `firstName` i `lastName`. Plik nie zawiera haseł, ról, identyfikatorów kont, informacji o dostępie ani płatnościach Stripe.

To nadal są dane osobowe. Udostępniaj plik tylko osobom, które muszą go otrzymać do organizacji wydarzenia, nie wysyłaj go przez publiczny link i usuń niepotrzebne kopie po zakończeniu pracy.

## 16. Panel administratora

Wybierz narzędzie w kategorii **Zarządzanie** w Studio. Między sekcjami przechodzisz wspólnym menu; na telefonie użyj listy „Przejdź do sekcji Studio”. Konta, formularze i ustawienia nie są już dialogiem nad dashboardem.

### Użytkownicy

- zapraszanie;
- wyszukiwanie;
- eksport wszystkich e-maili, imion i nazwisk do JSON albo XML;
- zmiana profilu;
- nadawanie i odbieranie dostępu;
- nadawanie administratora;
- usuwanie kont.

### Formularze

- pokazuje odpowiedzi formularzy Netlify;
- obsługuje publiczny `contact` oraz wcześniejsze zgłoszenia `members-contact`, jeśli pozostały w Netlify Forms.
- nie pokazuje odpowiedzi Google Forms;
- przycisk **Pobierz wszystko** tworzy jeden plik JSON ze wszystkimi formularzami Netlify i wszystkimi ich odpowiedziami;
- usunięcie zgłoszenia jest trwałe;
- odpowiedzi można również eksportować z zakładki Forms w Netlify.

### Dashboard

- bezpośrednia edycja Markdown;
- podgląd;
- publikacja do Netlify Blobs bez deployu;
- przywrócenie statycznego `public/members/dashboard.md` z ostatniego deployu.

### Materiały

- wybór repozytorium;
- kontrola połączenia;
- liczba lekcji, promptów i egzaminów;
- wymuszenie odświeżenia listy;
- token nie jest pokazywany w przeglądarce.

### Postępy

- lista i wyszukiwarka kursantów;
- postęp kursu, działów i materiałów;
- próby egzaminów ładowane dopiero po rozwinięciu wybranego egzaminu;
- raporty globalne i audit log;
- ręczne ukończenie, reset i ustawienia nawigacji użytkownika.

### AI / Modele

- wiele konfiguracji Google Gemini i OpenAI;
- bezpieczne ustawianie, zastępowanie i usuwanie klucza bez deployu;
- ręczny identyfikator modelu lub lista pobrana od dostawcy;
- test klucza i dostępności modelu wykonywany server-side;
- konfiguracja domyślna oraz osobne przypisanie dla chatu, sprawdzania AI, formularzy AI i wspólny fallback dla innych/przyszłych modułów;
- pełny klucz nigdy nie wraca do przeglądarki.

### Płatności

- ceny i waluta;
- dostępne pakiety;
- globalne wyłączenie płatności;
- blokada lub zezwolenie na sumowanie okresów;
- historia płatności i operacji administratora;
- odebranie płatnego dostępu.

## 17. Studio treści

Studio jest dostępne tylko dla konta z rolą `admin`. Zawiera:

1. **Dashboard Builder**
2. **Lesson Builder**
3. **Quiz Builder**
4. **Prompt Builder**
5. **Exam Builder**
6. **Presentation Studio**
7. **Obrazy lekcji** — biblioteka przypisanego kontenera lekcji
8. **Strona i wygląd** — strona główna, marka, obrazy strony i publikacja
9. skrót do **AI / Modele** w chronionym panelu administratora

Na stronie głównej Studio działa **Eksplorator treści**. Wybierz repozytorium i rozwiń folder **Lekcje**, **Egzaminy**, **Prezentacje**, **Quizy**, **Prompty** albo **Media wspólne**. Każdy materiał jest osobnym zwijanym folderem. Każda lista wyświetla maksymalnie 12 pozycji na stronie. Przyciski **Poprzednia strona** i **Następna strona** zastępują widoczne wiersze, dzięki czemu interfejs nie rozrasta się po długim przeglądaniu. **Odśwież listę** ponawia odczyt bez przeładowania edytora. Tak samo działają biblioteki plików w Dashboard Builderze, Lesson Builderze, Prompt Builderze, Quiz Builderze, Exam Builderze, Presentation Studio oraz obrazy w Media Managerze. Wpisanie nowego wyszukiwania lub zmiana repozytorium wraca do pierwszych 12 wyników. Po otwarciu materiału zobaczysz definicję oraz folder `photos`; zdjęcia są pobierane dopiero w tej chwili. Kliknij **Otwórz**, aby wczytać plik do odpowiedniego Buildera. **Duplikuj** poprosi o nową nazwę i skopiuje definicję razem z lokalnym `photos`; media wspólne pozostaną współdzielonymi referencjami. Quiz otwiera się bezpośrednio w aktywnym Quiz Builderze.

### Edytor prezentacji

Najczęściej używane elementy — nagłówek, tekst, obraz i quiz — dodasz z paska nad slajdem. **Kształty** zawierają prostokąt, koło, linię i strzałkę, a **Więcej** tabelę, wzór, ikonę, przycisk, kod i osadzony materiał. W menu **Plik** znajdziesz nową prezentację, eksport PDF i tryb **Większy slajd**. Podgląd, obrazy, zapis i publikacja pozostają na górnym pasku.

Formatowanie pojawia się po zaznaczeniu elementu: tekst ma czcionkę, rozmiar, styl, kolor i wyrównanie, a kształt wypełnienie i obramowanie. Menu **Format** zawiera dodatkowe style i indeksy, a **Ułóż** grupowanie, kolejność warstw, wyśrodkowanie, duplikowanie i usunięcie. `Esc` zamyka menu i przywraca fokus jego przyciskowi. Menu mieszczą się w obszarze edytora, także na telefonie.

Po lewej są większe miniatury z numerami i nazwami slajdów. Zapisane prezentacje można rozwinąć nad listą; na telefonie miniatury przewijają się poziomo. Panel po prawej pokazuje podstawowe ustawienia zaznaczenia. **Pozycja, animacja i warstwy**, dodatkowa typografia oraz **Ustawienia prezentacji** są zwijane. Gdy nic nie jest zaznaczone, najpierw zobaczysz nazwę i tło slajdu. Powiększenie, pozycja w prezentacji i komunikat zapisu znajdują się pod obszarem slajdu, obok zwijanych notatek prezentera.

Wpisz numer slajdu albo fragment tytułu lub treści nad miniaturami. Enter przechodzi do następnego wyniku. Na telefonie **Zwiń** ukrywa listę i daje więcej miejsca na slajd. W odtwarzaczu tę samą wyszukiwarkę znajdziesz pod przyciskiem **Lista slajdów**.

#### Pytania ucznia do AI w prezentacji

1. Wybierz slajd, otwórz **Pomoc AI** i zaznacz **Pozwól uczniom zadawać pytania AI**. Domyślnie pomoc jest wyłączona, także w starszych prezentacjach.
2. Ustaw domyślny zakres. **Bieżący slajd** przekazuje jego treść. **Cała prezentacja** uwzględnia też pozostałe dostępne slajdy. **Tylko kontekst autora** korzysta wyłącznie ze wskazówek i rozmowy.
3. Dodaj wskazówki wspólne i opcjonalnie wskazówki dla wybranego slajdu. Każde pole mieści 16 000 znaków. Oba pola to materiał dla modelu, który może pojawić się w odpowiedzi. Nie wpisuj tam poufnych danych ani klucza.
4. Wybierz **Jak w prezentacji** lub zmień zakres na tym slajdzie. Slajdy z opcjami **Wyłącz na tym slajdzie** i **Tylko kontekst autora** są pomijane przy pytaniach o całą prezentację z innych slajdów. Wskazówki przypisane do slajdu są dołączane tylko do pytań na nim.
5. Rozwiń **Sprawdź, co otrzyma AI**, kliknij **Zastosuj** i sprawdź **Podgląd**. Administrator może przetestować także lokalny szkic. Zapisz zmiany w bibliotece i opublikuj materiał dla uczniów.

Kontekst obejmuje tekst, wzory, tabele, kod, opisy ALT ilustracji, polecenia i warianty wyboru. Model nie otrzymuje plików zdjęć, notatek prezentera, oznaczeń poprawności, kluczy ani omówień quizów. W limicie 80 000 znaków pierwszeństwo ma pełny bieżący slajd wraz ze wskazówkami. Potem dołączane są najbliższe całe slajdy. Jeśli część się nie zmieści, w podglądzie kontekstu i przy odpowiedzi zobaczysz informację o pominięciu.

W odtwarzaczu kliknij **Zapytaj AI**. Podpowiedzi wstawiają tekst do edycji. Wyślij go przyciskiem lub skrótem Ctrl/Cmd + Enter. Możesz przerwać oczekiwanie i wyczyścić rozmowę. Każdy slajd ma oddzielną rozmowę. Odtwarzacz przechowuje w pamięci rozmowy z maksymalnie sześciu ostatnio otwieranych paneli pomocy, a do modelu wysyła trzy ostatnie pary pytań i odpowiedzi z bieżącego slajdu. Zmiana slajdu przerywa oczekiwanie. Rozmowa nie wpływa na wynik. Funkcja korzysta z konfiguracji i limitów modułu czatu.

### Quiz Builder

1. Otwórz **Studio treści → Quiz** i wybierz repozytorium.
2. Ustaw ID, tytuł, opis, próg zaliczenia i opcjonalne losowanie pytań.
3. Dodaj pytania: **Jedna odpowiedź**, **Wiele odpowiedzi**, **Prawda / fałsz**, **Odpowiedź tekstowa**, **Pytanie otwarte**, **Fiszka — przód i tył** albo **Obraz z maskami**.
4. Zaznacz poprawne warianty lub wpisz akceptowane odpowiedzi tekstowe — po jednej w wierszu.
5. Obraz okładki lub pytania wybierz w tym samym Media Managerze. Przed pierwszym zapisem dostępne są media wspólne; po utworzeniu `quiz.json` możesz też używać lokalnego `quizzes/<quizId>/photos/`.
6. Sprawdź działanie w panelu **Podgląd ucznia**, a potem kliknij **Zapisz szkic** albo **Opublikuj**. `Ctrl/Cmd+S` zapisuje szkic do biblioteki. Cofanie wpisanego tekstu działa standardowym skrótem przeglądarki.

Treść odpowiedzi wpisujesz bezpośrednio w pola przy pytaniu. Zaznaczenie obok pola oznacza poprawny wariant. Quiz obsługuje do 12 wariantów, a pytanie ćwiczeniowe w puli fiszek do 6. Podgląd zwykłego quizu pokazuje po 6 pytań; przechodzenie między stronami i odświeżanie podglądu zachowuje wpisane odpowiedzi. **Podgląd** przy pytaniu przechodzi od razu do właściwej strony. Stan **Niezapisane zmiany** pozostaje widoczny do zapisu; edycja podczas zapisu wymaga kolejnego zapisu.

W menu **Plik** założysz nowy quiz lub pulę, zaimportujesz CSV i usuniesz materiał. **Znajdź pytanie** lub **Znajdź kartę** przenosi do wyszukiwarki. Możesz wpisać numer albo fragment treści lub odpowiedzi. Enter otwiera kolejny wynik.

W quizie licznik pokazuje liczbę udzielonych odpowiedzi. Przycisk obok prowadzi najpierw do wymaganych pytań bez odpowiedzi, potem do pozostałych i na końcu do sprawdzania. Wpisywanie pytania do AI nie zmienia licznika.

W menadżerze fiszek filtr **Z pomocą AI** pokazuje karty z włączoną pomocą. Możesz sortować według terminu powtórki, tytułu i liczby prób. **Zaznacz stronę** obejmuje widoczne karty. **Wyczyść filtry** przywraca kolejność autora i zachowuje zaznaczenie. W trakcie nauki **Więcej** zawiera tasowanie, odświeżanie kolejki, test ABCD i przejście do menadżera.

**Fiszki i miniatury.** Kliknij **Plik → Nowa pula fiszek**, wybierz kurs i uzupełnij przód oraz tył. Każda strona może zawierać tekst i do 8 obrazów. Zdjęcia możesz wkleić do pola, przeciągnąć na odpowiednią stronę, wybrać jako pliki lub pobrać ze wspólnej biblioteki lekcji i quizów. Przy dodawaniu plików pojawia się wybór tworzenia miniatur, z możliwością zapamiętania decyzji. Obraz bez miniatury nadal działa; brakujące miniatury utworzysz w Media Managerze. Uczeń, menadżer fiszek i podgląd pokazują miniaturę, a następnie pełne zdjęcie. Zdjęcia fiszek są ładowane blisko widoku, najwyżej trzy naraz. Przy błędzie dostępne jest ponowienie. Odkrywanie odpowiedzi ponownie zachowuje już wczytane obrazy.

**Pomoc AI przy pytaniu lub fiszce.** W ustawieniach danego pytania rozwiń **Pomoc AI** i zaznacz **Pozwól uczniowi zadawać pytania AI**. Opcja jest domyślnie wyłączona. Działa dla wszystkich typów: jedna/wiele odpowiedzi, prawda/fałsz, tekst, pytanie otwarte, fiszka i obraz z maskami.

- **Własny kontekst dla AI**: do 16 000 znaków objaśnień i dodatkowego materiału. To osobne pole od klucza i instrukcji oceniania.
- **Dołącz treść bieżącego pytania / przód i tył fiszki**: zaznaczone dołącza automatyczny kontekst do własnych notatek. Odznaczone pozostawia notatki autora i rozmowę. Możesz więc użyć samej bieżącej treści, samych notatek albo obu źródeł; odznaczone dołączanie treści i puste pole własnego kontekstu dają rozmowę ogólną.
- Zapisz materiał, aby ustawienia obowiązywały u ucznia. Pole własnego kontekstu nie jest wyświetlane jako treść pytania ani zwracane w publicznej definicji, ale otrzymuje je model AI.

Uczeń rozwija **Zapytaj AI o to pytanie / tę fiszkę** i wpisuje wiadomość bez opuszczania karty; może dopytywać. Serwer przy każdym pytaniu sprawdza aktualny zapis, zgodę autora i dostęp. Fiszka dołącza pełny przód, tył, wyjaśnienie i ilustracje; zwykłe pytanie polecenie, opcje i ilustracje, bez oznaczeń poprawności i prywatnego klucza. Dla obrazu z maskami przekazywane są polecenie i ALT, bez niezasłoniętego oryginału i odpowiedzi masek. Niedostępne ilustracje są jawnie opisane; do 24 obrazów i 8 MiB. Rozmowa korzysta z konfiguracji i limitów **Czatu**, zaczyna się dopiero po wysłaniu pytania i nie zmienia ocen ani terminów powtórek. W lokalnym podglądzie Studio widoczna jest informacja o funkcji; rozmowę przetestujesz po zapisaniu w **podglądzie ucznia**. Niezapisane zmiany blokują ten link, aby nie otwierać starszej wersji.

**Menadżer fiszek** pokazuje po 12 pul i 25 kart na stronie. Rozwinięcie karty pobiera jej obrazy; przeglądanie, wyszukiwanie i pytanie do AI nie zapisują samooceny. Nauka i ocenianie trudności działają w sesji otwartej przyciskiem **Ucz się**.

W menadżerze wybór puli można zwinąć na telefonie. **Ustawienia sesji** zawierają limit i kolejność, a reset jest w osobnej sekcji zarządzania postępem. Zaznaczanie kart oraz zmiana limitu lub kolejności zachowują rozwiniętą kartę i wpisane pytanie AI. Wyszukiwanie rozpoznaje także zapis bez polskich znaków. W Studio przód i tył mają oddzielne pola, narzędzia zdjęć i zwijane formatowanie; dodatkowy opis oraz zgoda na pomoc AI są w osobnych sekcjach.

**Algorytm powtórek.** Otwórz pulę w **Studio → Quiz**, rozwiń **Algorytm powtórek** w ustawieniach materiału i dostosuj parametry:

| Parametr | Zakres | Standardowo |
| --- | --- | --- |
| Powtórz — odstęp po zapomnieniu | 1–60 min | 1 min |
| Trudna — minimalny odstęp | 10–720 min | 240 min |
| Dobra — minimalny odstęp | 1–30 dni | 1 dzień |
| Łatwa — minimalny odstęp | 1–90 dni | 3 dni |
| Tempo wydłużania odstępów | 0,5–2 | 1 |
| Maksymalny odstęp | 30–3650 dni | 365 dni |

Tabela pod polami pokazuje kolejne terminy dla nowej karty oraz karty z poprzednim odstępem 10 dni. Minimalne odstępy muszą rosnąć w kolejności ocen; limit dni musi pomieścić odstęp „Łatwa”. „Trudna” ma również limit 2 dni. Zapisz pulę, aby zastosować ustawienia. Nowa konfiguracja obowiązuje przy kolejnej ocenie — nie kasuje postępów ani nie zmienia od razu istniejących terminów. **Przywróć ustawienia standardowe** resetuje parametry algorytmu, zachowując postęp uczniów. Puste lub błędne pole blokuje zapis; szkic puli i karty pozostają do poprawienia. Ctrl/Cmd+S uwzględnia liczbę wpisaną bez opuszczania pola.

**AI i odpowiedzi quizowe.** Pytania wyboru/ABCD i akceptowane odpowiedzi tekstowe są sprawdzane według zapisanego klucza. Ocenianie otwartego pytania w trybie AI otrzymuje zapisane pytanie, odpowiedź ucznia, klucz, kryteria, ALT obrazka i dodatkowe wyjaśnienie autora. Browser nie może podmienić klucza w żądaniu. Pomoc AI ma zakres wybrany przez autora; przy włączonym dołączaniu fiszki otrzymuje zapis obu stron i ilustracji; ten sam obraz użyty kilkukrotnie jest wysyłany raz z zachowaniem opisów. Zmiana karty anuluje oczekiwanie na odpowiedź AI, również podczas odnawiania sesji.

Quiz jest zapisywany jako strukturalny JSON, bez dowolnego HTML. Przeglądarka i backend walidują typy pytań, stabilne identyfikatory, punktację oraz referencje mediów. Zapis do GitHuba jest wykonywany dopiero po kliknięciu jednej z dwóch jawnych akcji.

Po publikacji otwórz **Dashboard Builder**, dodaj klocek **Quiz ChemDisk**, wybierz repozytorium i quiz z biblioteki, a następnie opublikuj dashboard. Kursant otworzy wspólny odtwarzacz pod `/members/module/quiz/`; draft nie zostanie mu zwrócony. Wynik procentowy, zaliczenie i liczba prób zapisują się w centralnym postępie. Jeśli wyłączysz powtórzenia, ukończony quiz pozostanie zablokowany po odświeżeniu i ponownym logowaniu.

Przycisk **Usuń** przy definicji wymaga potwierdzenia i aktualnej wersji SHA. Jeśli materiał zawiera lokalne obrazy, drugie pytanie pozwala usunąć również `photos` albo zachować ten folder. Przy egzaminie najpierw zobaczysz wykryte odwołania z Dashboardu i lekcji. Usunięcie nie kasuje lokalnego draftu, historii postępu ani kart odwołujących się do pliku. Pliki z **Media wspólne** nigdy nie są automatycznie usuwane razem z materiałem.

W rozwiniętym `photos` możesz usunąć pojedynczy niepotrzebny obraz albo kliknąć **Zarządzaj**, aby otworzyć Media Manager. Pokazuje on miniatury, rozmiar, lokalną liczbę użyć i wyszukiwarkę. Obsługuje przeciąganie, wybór wielu plików oraz wklejanie obrazów przez `Ctrl+V`/`Cmd+V`. Usuwanie zapisuje odwracalny commit GitHub. Dla pliku wspólnego zawsze pojawia się mocne ostrzeżenie, bo może być używany w wielu materiałach. Przy kasowaniu całego materiału wybierasz osobno, czy usunąć także jego lokalne zdjęcia; `assets/shared` nigdy nie jest wtedy kasowane.

W każdym builderze:

- lewa biblioteka, górne narzędzia oraz prawy panel mogą być zwijane niezależnie;
- kolumny mają niezależne przewijanie;
- szkic zapisuje się lokalnie w przeglądarce;
- dostępne są cofanie i ponawianie;
- podgląd można oglądać po prawej albo otworzyć w osobnym, pełnym oknie.

## 18. Dashboard Builder — instrukcja

### 18.1. Zwykły sposób pracy

1. Otwórz **Studio treści → Dashboard**.
2. Kliknij wczytanie aktywnego dashboardu.
3. Zmień tytuł i opis powitalny.
4. Przeciągnij **Sekcję** na obszar roboczy.
5. Do sekcji dodaj tekst, komunikat, harmonijkę albo kartę modułu.
6. Kliknij klocek.
7. Uzupełnij ustawienia po prawej.
8. Sprawdź zakładkę **Podgląd**.
9. Opcjonalnie otwórz pełny podgląd w nowym oknie.
10. Kliknij publikację.
11. Odśwież panel kursanta.

Publikacja zapisuje dashboard w Netlify Blobs. Nie wymaga commitu ani deployu.

Duży dashboard można porządkować podczas edycji: kliknij strzałkę w nagłówku całej sekcji albo zagnieżdżonej harmonijki, aby ukryć jej zawartość w obszarze roboczym. Ponowne kliknięcie ją rozwinie. Jest to wyłącznie ustawienie widoku edytora — nie zmienia tego, co zobaczy kursant.

### 18.2. Klocki struktury

| Klocek | Zastosowanie | Jak uzupełnić |
| --- | --- | --- |
| Sekcja | Główny dział i pozycja menu | Wpisz tytuł i dodaj klocki |
| Harmonijka | Rozwijana grupa w sekcji | Wpisz tytuł, umieść treść i karty |
| Organizer po kolei | Numerowana ścieżka z blokadą kolejnych modułów | Ułóż co najmniej dwa moduły w wymaganej kolejności |
| Pole tekstowe | Opis działu | Wpisz krótki tekst |
| Komunikat | Wyróżniona informacja | Wpisz ostrzeżenie lub wskazówkę |

Sekcja **Pomoc i konto** jest wymagana. Jeśli jej zabraknie, aplikacja dołączy bezpieczny domyślny szablon.

### 18.3. Organizer modułów wykonywanych po kolei

1. Przeciągnij **Organizer po kolei** do wybranej sekcji.
2. Nadaj mu tytuł, na przykład „Powtórka przed egzaminem”.
3. Dodaj do środka co najmniej dwa moduły, na przykład Prezentację, PDF, Lekcję, Quiz ChemDisk i Egzamin.
4. Ustaw kolejność przeciąganiem lub przyciskami strzałek.
5. Skonfiguruj każdy materiał i upewnij się, że ma włączone lub dziedziczone śledzenie postępu.
6. Opublikuj dashboard.

Organizer można również dodać do harmonijki, która już istnieje. Zaznacz tę harmonijkę i kliknij **Dodaj organizer po kolei** w jej ustawieniach albo przycisk **+1→** w nagłówku harmonijki. Powstanie osobny organizer wewnątrz; pozostałe materiały tej harmonijki nadal można otwierać w dowolnej kolejności. Jeżeli cała istniejąca harmonijka ma działać sekwencyjnie, zamiast dodawać dziecko zmień jej ustawienie **Sposób przechodzenia** na **Po kolei (organizer)**.

Uczeń może od razu rozpocząć pierwszy krok. Następny przycisk pozostaje zablokowany do czasu ukończenia wszystkich wcześniejszych kroków. Google Slides w organizerze pokazują przycisk **Zakończ krok** i nie odblokowują kolejnego modułu przy samym otwarciu; jest to świadoma deklaracja ucznia, bo zewnętrzny podgląd Google nie udostępnia ChemDisk wiarygodnego stanu obejrzenia. PDF otwiera się bezpośrednio z numerowanej karty w wybranym trybie i po poprawnym otwarciu odblokowuje następny krok. Lekcja wymaga ukończenia wymaganych kroków, Quiz ChemDisk zapisuje ukończenie po sprawdzeniu odpowiedzi, a egzamin kończy się dopiero po zapisaniu zakończonej próby. Blokada jest sprawdzana przez serwer postępu; Exam Engine sprawdza ją dodatkowo przed otwarciem egzaminu. Organizer nie może zawierać kolejnej harmonijki — jeśli potrzebujesz drugiej ścieżki, dodaj osobny organizer.

## 19. Wszystkie karty i moduły dashboardu

Każdą kartę dodaje się tak samo:

1. Przeciągnij ją z lewej biblioteki do sekcji lub harmonijki.
2. Kliknij dodaną kartę.
3. Wpisz tytuł i opis.
4. Uzupełnij pola specyficzne dla modułu.
5. Sprawdź wygenerowany adres i podgląd.

### 19.0. Natywna prezentacja ChemDisk

1. Otwórz **Studio treści → Prezentacja**.
2. Wybierz repozytorium i kliknij **Nowa**, albo otwórz prezentację z biblioteki po lewej.
3. Ustaw trwałe `presentationId`, tytuł, motyw, proporcje i sposób liczenia postępu.
4. Dodawaj slajdy i wybieraj układ: pusty, tytuł, tytuł z treścią, tytuł z obrazem, tekst z obrazem, dwie kolumny, pełny obraz, cytat, tabela, quiz interaktywny, pytanie otwarte, dyskusja w grupie lub dział.
5. Z górnego paska dodaj tekst, nagłówek, obraz, kształt/linię, wzór, ikonę, tabelę, przycisk, kod albo bezpieczny embed. Element można przeciągać, zmieniać jego rozmiar ośmioma uchwytami, wyrównywać, przesuwać między warstwami, zablokować, duplikować i usunąć.
6. Obraz wybierz w Media Managerze. Możesz użyć lokalnego `photos/` albo `assets/shared/`; nie wpisuj ręcznie ścieżki GitHub.
7. Dla obrazu możesz włączyć **Tryb Przytnij** i przeciągnąć widoczny fragment niezależnie od rozmiaru ramki. Narożniki domyślnie zachowują proporcje; przełącznik w panelu pozwala to wyłączyć.
8. Ustaw tło jako kolor, gradient, obraz albo motyw i zdecyduj, czy zastosować je tylko do bieżącego slajdu, czy do wszystkich.
9. Dodaj notatki prowadzącego, sprawdź podgląd i kliknij **Zapisz szkic**. Gdy materiał jest gotowy dla uczniów, kliknij **Opublikuj**.
10. W Dashboard Builderze dodaj kartę **Prezentacja ChemDisk**, wybierz repozytorium i prezentację, a następnie opublikuj dashboard.

Uczeń otwiera wspólny odtwarzacz ChemDisk. Postęp korzysta ze stabilnych `slideId`, więc sama zmiana kolejności slajdów nie kasuje odwiedzin. Draft jest dostępny tylko w podglądzie administratora; zwykły kursant widzi wyłącznie wersję opublikowaną.

Wybierz **Quiz** z paska albo gotowy układ **Quiz interaktywny** / **Pytanie otwarte**. Kliknij treść pytania lub odpowiedzi bezpośrednio na slajdzie i zacznij pisać. Kółkiem oznaczysz poprawną odpowiedź jednokrotnego wyboru, a checkboxami — kilka poprawnych odpowiedzi. **Dodaj odpowiedź** tworzy kolejne pole (łącznie 2–6), a **×** usuwa odpowiedź. Aby przesunąć całą kartę quizu, przeciągnij uchwyt **Przesuń**. Panel boczny pozwala edytować te same treści; wygląd, pozycja i animacje są w osobnych rozwijanych ustawieniach.

Dostępne rodzaje: **Jedna odpowiedź**, **Wiele odpowiedzi**, **Krótka odpowiedź** i **Pytanie otwarte**. Wiele odpowiedzi wymaga zaznaczenia dokładnie poprawnego zestawu i kliknięcia **Sprawdź odpowiedź**. Przy krótkiej odpowiedzi wpisz akceptowane warianty, każdy w osobnej linii; możesz wyłączyć pomijanie wielkości liter. Uzupełnienie klucza jest wymagane przed publikacją. Pytanie otwarte służy do samodzielnej pracy: uczeń wpisuje tekst i zatwierdza go, a potem widzi omówienie lub przykładową odpowiedź. Nie jest ono oceniane automatycznie. Tekst pozostaje przy powrocie na slajd w tej samej otwartej prezentacji; nie jest zapisywany jako praca do oceny w panelu administratora. Przyciskiem **Zmień odpowiedź** uczeń może wrócić do edycji.

Opcjonalna blokada wymaga poprawnej odpowiedzi w pytaniach sprawdzanych automatycznie albo wpisania i zatwierdzenia odpowiedzi otwartej. Na telefonach i mniejszych tabletach quiz pojawia się pod slajdem, z czytelnym tekstem i przyciskami. Jeżeli slajd zawiera wyłącznie quiz, pusty podgląd slajdu jest pomijany. Na większym ekranie quiz pozostaje na slajdzie; dłuższą zawartość karty można przewinąć. Animacje i blokada działają w obu układach.

Przeciąganie zdjęcia i uchwytów rozmiaru zachowuje wczytany obraz. **Shift** ogranicza przesunięcie do jednej osi, **Alt** wyłącza przyciąganie do prowadnic, a **Esc** anuluje ruch. Plik przeciągnięty z dysku trafia w okolice miejsca upuszczenia, z zachowaniem proporcji. Przejście z miniatury do oryginału następuje po przygotowaniu większego obrazu. Przykładowe pytania wielu odpowiedzi, krótkie i otwarte są w `Examples/presentations/prezentacja-jasna/presentation.json`.

Lista slajdów w Studio pokazuje uproszczone miniatury ich zawartości. Ilustracje są ładowane w miarę przewijania listy, korzystając z miniaturek plików, jeśli są dostępne. Edycja, zmiana rozmiaru i kolejności aktualizują podgląd; miniatura jest orientacyjna, a pełny wygląd sprawdzisz przez **Podgląd**.

Definicja prezentacji i zapisany postęp są pobierane równolegle. Link ze wskazanym repozytorium otwiera materiał wyłącznie z tej biblioteki; po przeniesieniu pliku popraw repozytorium w karcie kursu. Przy błędzie zapisu użyj **Ponów zapis** przy komunikacie postępu. Podgląd Studio i okno prezentera nie zapisują postępu ucznia.

Biblioteka otwierana z odtwarzacza lekcji pokazuje po 20 pozycji. Wyszukiwarka obejmuje całą wybraną bibliotekę, a przyciski **Poprzednia / Następna** zmieniają stronę. Samo przeglądanie innego repozytorium nie zmienia otwartej lekcji. W razie błędu pobrania listy użyj **Spróbuj ponownie**.

### 19.1. Prezentacja Google

- Wklej pełny link albo ID prezentacji.
- Tryb `1` to zwykły podgląd.
- Tryb `2` ogranicza interfejs dostawcy.
- Tryb `4` przyjmuje dowolny pełny adres HTTPS i próbuje pokazać go wewnątrz ChemDisk.
- Tryb `5` przyjmuje dowolny pełny adres HTTPS i otwiera go bezpośrednio w zwykłym widoku przeglądarki, bez masek.
- Prezentacja musi mieć uprawnienia pozwalające kursantowi ją otworzyć.

Przykład adresu:

```text
/members/module/slides/?id=ID_PREZENTACJI&type=2
```

### 19.2. Dokument PDF z Google Drive

- Wklej link albo ID pliku Drive.
- Tryb `1` to podgląd z ograniczonym interfejsem.
- Tryb `2` wymusza pobranie.
- Tryb `3` to zwykły podgląd.
- Tryb `4` osadza dowolny pełny adres HTTPS wewnątrz ChemDisk.
- Tryb `5` otwiera pełny adres HTTPS bezpośrednio w przeglądarce, bez dodatkowych zabezpieczeń interfejsu.

```text
/members/module/pdf/?id=ID_PLIKU&type=1
```

Ograniczony interfejs nie jest DRM. Osoba mogąca obejrzeć dokument może użyć narzędzi przeglądarki lub wykonać zrzut.

W trybach `4` i `5` wklej cały adres zaczynający się od `https://`, nie samo ID. ChemDisk usuwa parametr z widocznego paska adresu po jego odczytaniu. Nie każda strona pozwala działać w iframe: jeśli tryb `4` pokazuje pusty ekran lub błąd, właściciel strony prawdopodobnie blokuje osadzanie. Wtedy wybierz tryb `5`.

### 19.3. Film

- `type=1` — YouTube z ograniczonym interfejsem;
- `type=2` — plik wideo z Google Drive;
- `type=3` — YouTube z pełniejszym odtwarzaczem.

```text
/members/module/film/?id=ID_FILMU&type=1
```

Usunięty moduł `filmv1` nie jest dostępny. Stare odnośniki są migrowane do modułu `film`.

### 19.4. Odtwarzacz YT

- Wklej ID albo pełny link YouTube.
- Odtwarzacz ma własne kontrolki ChemDisk.
- Film musi pozwalać na osadzanie.

```text
/members/module/yt/?id=ID_FILMU
```

### 19.5. Lekcja interaktywna

- Wybierz repozytorium.
- Wybierz plik `.md` z listy albo wpisz jego nazwę.
- Dla repo innego niż domyślne link zawiera `repo=identyfikator`.

```text
/members/module/lesson/?file=izotopy.md
/members/module/lesson/?repo=organiczna&file=alkany.md
```

### 19.6. Google Forms

- Wklej ID Formularza Google.
- Użyj testu lub ankiety udostępnionej właściwym odbiorcom.
- Wyniki trafiają do Google, a nie do Netlify Forms.

```text
/members/module/forms/?id=ID_FORMULARZA
```

### 19.7. Asystent AI

Wybierz:

- plik `.json` z jedną instrukcją; albo
- konkretny punkt pliku `.txt`.

```text
/members/module/chat/?prompt=korepetytor.json
/members/module/chat/?plik=zestaw.txt&punkt=2
/members/module/chat/?repo=organiczna&prompt=organiczna.json
```

Czat wymaga kompletnej konfiguracji w **AI / Modele** albo awaryjnego `GEMINI_API_KEY`/`OPENAI_API_KEY`, aktywnego dostępu użytkownika i poprawnego promptu.

### 19.8. Kalkulator naukowy

Moduł `kalkulator` osadza symulator NumWorks. Wymaga internetu i dostępności zewnętrznej usługi.

```text
/members/module/kalkulator/
```

### 19.9. Kalkulator klasyczny

Moduł `classic` działa lokalnie i obsługuje podstawowe działania, nawiasy, modulo oraz klawiaturę.

```text
/members/module/classic/
```

### 19.10. Biała tablica

Moduł `whiteboard` osadza tldraw. Dane i dostępność zależą od zewnętrznej usługi.

W edytorze lekcji wybierz **Tablica** lub przy zadaniu kliknij **Dodaj tablicę tldraw do obliczeń**. Wybierz **Od razu na slajdzie**, aby tablica pokazała się razem z zadaniem. Wariant **Na slajdzie po kliknięciu** ładuje ją na życzenie. Kliknij **Powiększ**, żeby uzyskać więcej miejsca, albo **Schowaj**, żeby wrócić do zadania. Szkic jest wspólny dla slajdów w otwartej lekcji. Odpowiedź wpisz osobno w polu zadania. Platforma nie ocenia rysunku i nie przesyła go do zeszytu błędów.

```text
/members/module/whiteboard/
```

### 19.11. BitPaper

Lokalna tablica ma:

- ołówek, gumkę i tekst;
- zaznaczanie i przesuwanie;
- cofanie i ponawianie;
- okna zadań i obrazy;
- eksport/import JSON;
- eksport PNG.

```text
/members/module/bitpaper/
```

Opcjonalny parametr `path=nazwa.json` automatycznie wczytuje planszę opublikowaną w katalogu modułu. BitPaper nie synchronizuje wielu osób w czasie rzeczywistym.

### 19.12. ATONOM

- Wpisz polską nazwę związku, np. `fenol`, `etanol` albo `cis-but-2-en`.
- Dashboard otwiera lokalny model.
- Link zawiera parametr `formula`.

```text
/members/module/atonom/?formula=kwas%20octowy
```

ATONOM pokazuje wzór, rodzinę, atomy, wiązania, przybliżoną masę molową oraz model do obracania.

### 19.13. Wiadomości

Kursant otwiera swoją skrzynkę z menu **Wiadomości**. Przycisk **Nowe pytanie** rozpoczyna rozmowę. Dotychczasowe odnośniki `/members/module/contact/` nadal działają. Parametr `internal` otwiera okno nowego pytania i proponuje temat, który można zmienić.

```text
/members/module/contact/?internal=Pytanie%20z%20dzialu%20stechiometria
```

### 19.14. Link zewnętrzny

- Wklej pełny bezpieczny adres HTTPS.
- Używaj do stron, których nie obsługuje gotowy moduł.
- Sprawdź, czy użytkownik nie potrzebuje osobnego konta lub zgody.

### 19.15. Egzamin

1. Najpierw utwórz i opublikuj egzamin w **Studio treści → Egzamin**.
2. W Dashboard Builderze przeciągnij kartę **Egzamin**.
3. Wybierz repozytorium i egzamin z biblioteki.
4. Ustaw nazwę, opis, ikonę oraz zwykłe opcje centralnego postępu.
5. Opublikuj dashboard.

Karta przechowuje tylko stabilne `repositoryId` i `examId`. Nie kopiuje pytań ani odpowiedzi. Ten sam egzamin można dodać w kilku miejscach.

## 20. Lesson Builder — tworzenie lekcji

**Pytania wyboru i ABCD:** po dodaniu zadania wpisuj pytanie oraz odpowiedzi bezpośrednio na jego karcie w widoku **Treść**. Litery A, B, C… służą do oznaczenia jednej poprawnej odpowiedzi. Każde pole obsługuje kilka wierszy i dopasowuje wysokość; zaznaczanie tekstu nie przeciąga slajdu. Strzałki przy odpowiedzi zmieniają jej kolejność, przenosząc wraz z nią klucz. **ABCD** ma cztery warianty, **Wybór** od dwóch do ośmiu; zmianę typu ustawisz na karcie. Przejście z ponad czterech wariantów do ABCD wymaga zgody na usunięcie nadmiaru. **Wklej gotową listę odpowiedzi** pozwala wstawić po jednym wariancie w wierszu. Puste dodane pole pozostaje w szkicu, a publikacja wymaga jego uzupełnienia. Ustawienia podpowiedzi i komunikatów są zwijane w inspektorze. Cofanie/ponawianie aktualizuje również tekst widocznych pól.

Na telefonie i tablecie (do 1180 px) kreator pokazuje jeden panel naraz: **Treść**, **Dodaj element**, **Ustawienia** albo **Podgląd**. Po dodaniu elementu otwierają się jego ustawienia. Przełączanie paneli zachowuje wpisaną treść. Na komputerze nadal można korzystać z trzech paneli oraz zmieniać szerokość ustawień.

Nad slajdami są skróty dodawania tekstu, obrazu, pytania wyboru i pytania otwartego. Pozostałe elementy znajdziesz w wyszukiwanej bibliotece. **Ustawienia zdjęć i nawigacji** rozwija ustawienia biblioteki zdjęć i nawigacji; import, kod, kopiowanie, pobieranie oraz usuwanie są w menu **Plik**. Szkic zapisuje się na urządzeniu, a **Opublikuj** udostępnia zmiany w repozytorium i kursie.

Po dodaniu **Pytania otwartego** kreator proponuje omówienie. **Utwórz slajd z omówieniem** dodaje powiązany slajd bezpośrednio za pytaniem, z miejscem na wzorcową odpowiedź i opcjonalne kryteria AI. **Później** pozostawia samo pytanie; przycisk utworzenia omówienia jest nadal dostępny w ustawieniach. Samo utworzenie omówienia nie uruchamia AI.

U ucznia niezapisany tekst jest szkicem w bieżącej karcie przeglądarki. **Zapisz odpowiedź** (także Ctrl/Cmd+Enter) zatwierdza tekst i synchronizuje go z kontem, jeśli śledzenie postępu jest włączone. Błąd daje **Ponów zapis** bez ponownego wpisywania; zmiany wpisane podczas zapisu pozostają szkicem. Stan wyraźnie odróżnia zapis lokalny od zapisu na koncie. W omówieniu **Sprawdź odpowiedź z AI** uruchamia analizę z możliwością przerwania i limitem oczekiwania 45 s. Zmiana odpowiedzi lub slajdu anuluje oczekiwanie; spóźniona analiza nie zastępuje nowej. Jeżeli nie uda się zapisać samej analizy, **Ponów zapis analizy** synchronizuje wynik bez kolejnego wywołania AI.

### 20.1. Nowa lekcja

1. Otwórz **Studio treści → Lekcja**.
2. Kliknij **Plik → Nowa lekcja**.
3. Wpisz nazwę pliku kończącą się `.md`, np. `stechiometria-1.md`.
4. Wpisz tytuł lekcji.
5. Edytuj pierwszy slajd.
6. Dodawaj kolejne slajdy.
7. Przeciągaj klocki na wybrany slajd.
8. Klikaj klocki i edytuj ich ustawienia po prawej.
9. Sprawdź podgląd po prawej i pełny podgląd w nowym oknie.
10. Wybierz repozytorium.
11. Kliknij **Opublikuj**.

Jeżeli w GitHubie istnieje pusty plik `.md`, builder wczyta go jako startową lekcję gotową do edycji.

### 20.2. Edycja istniejącej lekcji

1. W lewej bibliotece wybierz repozytorium.
2. Wyszukaj lekcję.
3. Kliknij plik.
4. Edytuj.
5. Kliknij **Opublikuj zmiany**.

Każdy zapis tworzy commit. Builder używa wersji SHA i nie nadpisuje po cichu nowszej zmiany wykonanej przez inną osobę.

### 20.3. Ręczny obieg pliku

Jeżeli nie chcesz dawać Studio prawa zapisu:

1. Twórz lekcję w builderze.
2. Kliknij **Pobierz .md**.
3. Otwórz repo materiałów.
4. Wejdź do `lessons`.
5. Kliknij **Add file → Upload files**.
6. Wgraj plik i zapisz commit.

Możesz też użyć **Importuj .md**, **Markdown** albo **Kopiuj**.

### 20.4. Usunięcie lekcji

1. Najpierw wczytaj plik z GitHuba.
2. Kliknij **Usuń z GitHuba**.
3. Sprawdź nazwę i potwierdź.

GitHub tworzy commit usuwający plik, dlatego zawartość można odzyskać z historii repo. Karta dashboardu wskazująca usunięty plik przestanie działać i trzeba ją poprawić lub usunąć.

## 21. Wszystkie klocki lekcji

Na jednym slajdzie można umieścić wiele klocków treści i najwyżej jedno zadanie sprawdzające.

Na dole przewijanej biblioteki klocków znajduje się sekcja **Narzędzia lekcji**. Są w niej: **Kreator równań**, **Zapytaj AI** i **Tablica**. Klocek **Zapytaj prowadzącego** znajduje się w grupie **Multimedia i aplikacje**. Kliknięcie działa tak samo jak przeciągnięcie. Studio automatycznie zaznacza dodany klocek i pokazuje jego ustawienia w panelu **Narzędzia i podgląd**.

### Nowy slajd

Tworzy kolejny krok lekcji. Kursant przechodzi między slajdami przyciskami i planem lekcji.

Po zaznaczeniu slajdu wybierz **Układ elementów**:

- **Automatyczny** — dotychczasowy, zgodny wstecznie układ klocków jeden pod drugim;
- **Swobodny** — płótno 16:9, na którym każdy główny klocek można przeciągnąć i skalować czterema narożnymi uchwytami.

W swobodnym układzie zaznacz klocek w podglądzie, przeciągnij etykietę **Przeciągnij** albo użyj pól X, Y, szerokości i wysokości w inspektorze. Pozycje są zapisywane procentowo w pliku lekcji, więc zachowują proporcje na różnych ekranach. Na telefonie elementy automatycznie przechodzą w czytelny układ pionowy. Przełączenie starego slajdu na układ swobodny nadaje klockom bezpieczne pozycje startowe; można je później dowolnie poprawić.

Po kliknięciu całego slajdu wybierz w prawym panelu jego przejście:

- **Brak przejścia** — slajd pojawia się natychmiast;
- **Łagodne zanikanie** — spokojne pojawienie się;
- **Subtelnie w górę** — niewielki ruch ku górze;
- **Delikatnie z boku** — krótki ruch poziomy;
- **Miękkie przybliżenie** — bardzo lekkie powiększenie.

Każdy slajd ma własne ustawienie. Domyślne jest łagodne zanikanie. Jeśli użytkownik w systemie włączy ograniczenie animacji, ChemDisk wyłączy ruch niezależnie od wybranej opcji.

### Nagłówek

Wybierz H1, H2 lub H3 i wpisz tytuł fragmentu.

### Tekst

Ustaw:

- treść;
- czcionkę: systemową, Arial, Verdana, szeryfową, Georgia, Times New Roman, zaokrągloną, monospace lub Courier New;
- rozmiar: mały, normalny, duży lub bardzo duży;
- wyrównanie do lewej, środka lub prawej;
- pogrubienie całego bloku;
- własny kolor tekstu;
- własny kolor tła.

W treści można używać:

```md
**pogrubienie**
*kursywa*
^indeks górny^
~indeks dolny~
```

### Obraz z URL

W pustym klocku **Obraz** rozwiń **Obraz z adresu HTTPS**, wklej publiczny adres i wpisz opis ALT. Plik pozostaje na zewnętrznym serwerze.

### Obraz z Media Managera

1. Kliknij **Obraz** nad slajdem. W panelu właściwości wybierz miejsce zapisu i kliknij **Wgraj zdjęcie**. Przycisk **Biblioteka** pozwala wstawić istniejący plik lub wgrać kilka zdjęć naraz.
2. Możesz też przeciągnąć plik bezpośrednio na slajd, aby dodać nowy klocek. Aby podmienić zdjęcie w wybranym klocku, przeciągnij je na pole zdjęcia w panelu, wklej przez `Ctrl+V` lub `Cmd+V` poza polem tekstowym albo wybierz **Zastąp plikiem**.
3. Zdecyduj, czy utworzyć miniaturę. Jeśli wcześniej zapamiętano wybór, możesz go zmienić w bibliotece. Sprawdź podgląd zdjęcia i uzupełnij **Opis alternatywny ALT**. **Odłącz obraz** odłącza obraz i zachowuje plik w bibliotece.

Lokalne pliki trafiają do `lessons/<nazwa-lekcji>/photos/`. Lekcja zapamiętuje odwołanie do zdjęcia, jego repozytorium, folder źródłowy, ALT, szerokość i wyrównanie. W układzie automatycznym zaznaczony obraz ma uchwyt szerokości w prawym dolnym rogu. W układzie swobodnym cały obraz można przesuwać i skalować w obu osiach. Historia i lokalny zapis aktualizują się po puszczeniu uchwytu.

### Lista

Wpisz jeden punkt w każdym wierszu i wybierz listę punktowaną albo numerowaną.

### Tabela

1. Przeciągnij klocek **Tabela** do slajdu albo kliknij go w bibliotece **Treść**.
2. Opcjonalnie wpisz podpis, np. „Porównanie właściwości”.
3. W polu nagłówków rozdziel kolumny pionową kreską `|`, np.:

```text
Substancja | Wzór | Stan skupienia
```

4. W polu wierszy wpisuj każdy wiersz w osobnej linii, a komórki również rozdzielaj znakiem `|`:

```text
Woda | H~2~O | ciecz
Tlen | O~2~ | gaz
Chlorek sodu | NaCl | ciało stałe
```

5. Wybierz wyrównanie do lewej, środka albo prawej.

Tabela może mieć od 2 do 8 kolumn i maksymalnie 30 wierszy. Każdy wiersz musi zawierać tyle samo komórek, ile podano nagłówków. W komórkach działają podstawowe oznaczenia tekstu, np. `**pogrubienie**`, `^indeks górny^` oraz `~indeks dolny~`. Na telefonie szeroka tabela nie ściska całej lekcji — można ją przewijać poziomo.

### Cytat

Użyj do definicji, reguły lub ważnego fragmentu.

### Callout

Wybierz: informacja, wskazówka, uwaga lub „zapamiętaj”. Dodaj tytuł i treść.

### Blok kodu

Służy do kodu albo fragmentu, który ma zachować odstępy i czcionkę monospace. Do estetycznych wzorów użyj osobnego klocka **Wzór chemiczny / matematyczny**.

### Wzór chemiczny / matematyczny

Ten klocek działa jak uproszczony edytor równań z Worda: ma gotowe szablony, klikalne symbole, osobne części równania i podgląd wyniku bezpośrednio w prawym panelu. Wybierz jeden z dwóch trybów.

#### Chemia — wzór lub reakcja

1. Możesz zacząć od gotowego szablonu: woda, spalanie, równowaga, dysocjacja, reakcja strąceniowa albo izotop.
2. W wizualnym układzie wpisz **Substraty / wzór** po lewej i **Produkty** po prawej.
3. Pośrodku wybierz strzałkę.
4. Nad strzałką wpisz lub wstaw przyciskiem temperaturę, `Δ` albo `hν`.
5. Pod strzałką wpisz lub wstaw katalizator albo ciśnienie.
6. Kliknij pole substratów albo produktów, a następnie użyj palety, aby dodać jon, izotop, stopień utlenienia, stan skupienia lub osad.
7. Obserwuj kartę **Podgląd równania**.
8. Dodaj podpis pod wzorem, np. „Spalanie wodoru”.

Dostępne są klikalne strzałki: brak strzałki, `→`, `←`, `↔`, równowaga `⇌` oraz równowaga przesunięta w jedną stronę. Nie trzeba pamiętać ich zapisu tekstowego.

Cyfry we wzorach są zamieniane na indeksy dolne automatycznie. Przydatne przykłady:

```text
H2O
Ca(OH)2
SO4^2-
^14C
Fe^{III}
NaCl (aq)
AgCl v
```

Jeśli chcesz pokazać tylko jeden wzór bez reakcji, wybierz **Bez strzałki — pojedynczy wzór** i pozostaw pole produktów puste.

#### Matematyka — równanie i symbole

Po przełączeniu trybu wybierz gotowy szablon albo kliknij miejsce w równaniu i użyj palety struktur, działań oraz liter greckich. Podgląd aktualizuje się podczas pisania. Dostępne są między innymi:

- potęga: `x^{2}`;
- indeks dolny: `a_{n}`;
- ułamek: `\frac{a}{b}`;
- pierwiastek: `\sqrt{x}`;
- suma: `\sum_{i=1}^{n}`;
- całka: `\int_{a}^{b}`;
- wektor: `\vec{v}`;
- symbole `π`, `Δ`, `∂`, `→`, `×`, `±`, `≈`, `≤`, `≥` i `∞`.

Przykłady:

```text
E = mc^{2}
c = \frac{n}{V}
x_{1,2} = \frac{-b \pm \sqrt{b^{2} - 4ac}}{2a}
\sum_{i=1}^{n} i = \frac{n(n+1)}{2}
```

Kreator przyjmuje tylko bezpieczny zestaw poleceń matematycznych. Nie wklejaj całego dokumentu LaTeX ani kodu HTML.

### Kafelek z linkiem

Tworzy estetyczną kartę prowadzącą do dodatkowego materiału zamiast pokazywania zwykłego, długiego adresu.

1. Wpisz tytuł, np. „Tablica wzorów”.
2. Dodaj krótki opis.
3. Wklej adres strony albo modułu.
4. Wybierz ikonę: link, książka, film, chemia, matematyka, plik lub strona zewnętrzna.
5. Wybierz kolor akcentu.
6. Zaznacz **Otwieraj w nowej karcie**, jeżeli kursant nie powinien opuszczać lekcji.

Możesz użyć pełnego adresu `https://...`, adresu `http://...`, poczty `mailto:...`, kotwicy `#...` albo wewnętrznej ścieżki zaczynającej się od `/`, np. `/members/module/whiteboard/`. Adresy skryptowe, takie jak `javascript:...`, są odrzucane.

### Harmonijka

Dodaje rozwijane wyjaśnienie. Może być domyślnie otwarta. Do środka można przeciągnąć zwykłe klocki treści.

### Wideo YouTube

Wklej link albo 11-znakowe ID. Film jest osadzany z `youtube-nocookie.com`.

### Google Slides

1. Przeciągnij **Google Slides** z grupy **Multimedia i aplikacje** na slajd lekcji.
2. Wklej ID prezentacji albo pełny link z Google Slides lub Dysku.
3. Jeżeli używasz identyfikatora z linku opublikowanego `/d/e/`, zaznacz **Opublikowana prezentacja Google**. Dla pełnego linku Studio rozpoznaje ten tryb automatycznie.
4. Wpisz tytuł widoczny pod prezentacją.

Prezentacja jest wyświetlana bezpośrednio wewnątrz lekcji w proporcjach 16:9. Google nadal sprawdza własne uprawnienia, dlatego przed publikacją udostępnij plik odbiorcom kursu. Studio odrzuca linki spoza `docs.google.com` i `drive.google.com`.

### PDF na slajdzie lekcji

1. W Studio otwórz lekcję i dodaj **Dokument PDF**. Możesz też zaznaczyć istniejący klocek **Google Slides**.
2. W polu **Rodzaj materiału** wybierz **PDF na slajdzie · Dysk Google** albo **PDF na slajdzie · z komputera**.
3. Dla Dysku Google wklej link do pliku lub jego ID. Sprawdź dostęp z konta ucznia. Dla pliku z komputera wybierz PDF bez hasła do 4 MB i zaczekaj na potwierdzenie przesłania.
4. Ustaw tytuł i zdecyduj, czy włączyć **Pokaż pasek narzędzi podglądu**. Sprawdź podgląd i kliknij **Opublikuj** lub **Opublikuj zmiany**.

Plik z komputera pozwala całkowicie ukryć pasek. Stronę zmienisz, klikając lewą lub prawą część kartki, przesuwając palcem albo używając strzałek po ustawieniu fokusu na dokumencie. Z włączonym paskiem możesz też wpisać numer strony, powiększyć obraz albo pobrać plik. Pełny ekran jest dostępny w obsługujących go przeglądarkach.

W trybie Dysku Google przełącznik steruje paskiem lekcji. Google może wyświetlać własne przyciski w ramce. Ukrycie paska nie zabezpiecza przed kopiowaniem. Dotychczasowy kafelek otwierający osobny podgląd wybierzesz jako **PDF jako kafelek z odnośnikiem**.

### ATONOM

Wpisz nazwę związku. Lekcja najpierw pokazuje estetyczny kafelek. Model ładuje się dopiero po kliknięciu **Pokaż związek**, dzięki czemu nie zajmuje od razu całego slajdu.

### Zapytaj prowadzącego

1. Przeciągnij **Zapytaj prowadzącego** na slajd.
2. Wpisz tytuł, opis i tekst przycisku.
3. Opcjonalnie wpisz propozycję tematu. W starszych materiałach służy do tego pole `internal`. W skrzynce temat można zmienić i skrócić do 120 znaków.
4. Wybierz okno nad lekcją lub otwarcie skrzynki w nowej karcie. Do pytania automatycznie dołączy się link do kroku lekcji.

### Zapytaj AI o slajd

Ten klocek daje uczniowi estetyczny przycisk **Zapytaj AI**. Po kliknięciu:

1. otwiera się istniejący moduł ChemDisk AI w nowej karcie;
2. treść bieżącego slajdu jest przekazywana do nowej karty jako kontekst;
3. AI otrzymuje ten kontekst przy każdym pytaniu w rozpoczętej rozmowie, również po błędzie lub skróceniu historii;
4. uczeń wpisuje własne pytanie, a w samej rozmowie widzi tylko swoją wiadomość.

W prawym panelu ustaw tytuł, opis i napis przycisku. Pola repozytorium oraz promptu są opcjonalne:

- pozostaw je puste, aby użyć zwykłego asystenta;
- wybierz repozytorium, a następnie kliknij pole pliku i wybierz prompt `.json` albo `.txt` z wyświetlonej listy; nazwę nadal można wpisać ręcznie;
- plik `.json` przypisuje jedną instrukcję;
- przy pliku `.txt` podaj również numer punktu.

Kontekst ma osobny limit **48 000 znaków** i obejmuje tekst aktywnego slajdu, akapity, wzory, ALT ilustracji, fiszki, zadanie i bieżącą próbę ucznia, zgodnie z zaznaczeniami autora. Ukryte klucze i kryteria z omówień są pomijane w zwykłej pomocy. W **Dodatkowym kontekście autora dla AI** można wpisać do **16 000 znaków**, np. treść i opis osadzonej prezentacji Google. AI otrzymuje tytuły zewnętrznych materiałów, bez odczytywania ich iframe; ilustracje lekcji są opisywane przez ALT. Osobny odtwarzacz prezentacji nie ma przycisku rozmowy AI — powyższe ustawienia dotyczą klocka AI w lekcji.

W inspektorze osobno zaznacz **Dołącz widoczną treść slajdu…** oraz **Dołącz zadanie, warianty odpowiedzi i bieżącą próbę ucznia**. Własny kontekst jest niezależny od obu przełączników. Sekcja **Sprawdź kontekst przekazywany do AI** pokazuje finalny tekst i liczbę znaków; po wpisaniu próbnej odpowiedzi użyj **Odśwież podgląd kontekstu**. Dwa wyłączone zakresy i puste notatki oznaczają jawnie rozmowę ogólną.

Klocek wymaga działającej konfiguracji dostawcy dla modułu Czat. Tekst kontekstu nie trafia do adresu URL — jest w nim tylko losowy identyfikator rozmowy. Wpis przekazania między kartami wygasa po 10 minutach; po poprawnym odczycie czat przechowuje kontekst w pamięci bieżącej karty do 12 godzin, również po odświeżeniu. Nowy czat ogólny go nie dziedziczy. Wskaźnik przy polu wiadomości pokazuje dołączony slajd. Nieudany zapis/odczyt nie otwiera ani nie wysyła rozmowy bez materiału: pojawia się komunikat i ponowienie; uczeń może świadomie wybrać czat ogólny. Ocenianie odpowiedzi otwartej korzysta z osobnych pól: pytania, kontekstu powiązanego slajdu (do 48 000 znaków), odpowiedzi ucznia, klucza (do 10 000 znaków) i kryteriów autora.

### Tablica interaktywna

Klocek tworzy kartę otwierającą jedno z dwóch istniejących narzędzi:

- **Biała tablica** — szybkie szkicowanie i notatki;
- **BitPaper** — rozbudowana plansza z rysowaniem, tekstem, zaznaczaniem oraz importem i eksportem.

Wpisz tytuł, opis i tekst przycisku, wybierz rodzaj tablicy oraz zdecyduj, czy ma otworzyć się w nowej karcie. Dla BitPaper można opcjonalnie podać bezpieczną nazwę gotowej planszy `.json`, np. `stechiometria.json`. Puste pole otwiera nową planszę.

### Fiszki

Wpisuj jedną kartę w wierszu:

```text
Pojęcie => Wyjaśnienie
```

Dodaj co najmniej dwie fiszki i wybierz kolor. Kursant klika kartę, aby zobaczyć tył.

## 22. Wszystkie zadania interaktywne lekcji

Po dodaniu zadania kliknij je i skonfiguruj w prawym panelu. Zadanie może zablokować przejście dalej do chwili poprawnej odpowiedzi.

Pod polem **Treść pytania** znajduje się paleta **Wzory i indeksy**. Kliknij gotowy wzór H₂O, CO₂, H₂SO₄, NH₄⁺ albo SO₄²⁻, aby wstawić go w miejscu kursora. Aby utworzyć własny indeks, zaznacz fragment tekstu i kliknij `x₂` lub `x²`. Studio zapisuje bezpieczną składnię `~indeks dolny~` i `^indeks górny^`, a podgląd oraz odtwarzacz pokazują już gotowy zapis typograficzny.

### 22.1. Quiz ABCD

1. Przeciągnij **Quiz ABCD**.
2. Wpisz pytanie.
3. Uzupełnij dokładnie cztery odpowiedzi.
4. Zaznacz ptaszkiem poprawną.
5. Dodaj podpowiedź i komunikat sukcesu.

### 22.2. Wybór jednej odpowiedzi

1. Przeciągnij **Wybór**.
2. Dodaj od 2 do 8 opcji.
3. Zaznacz poprawną.
4. Wpisz podpowiedź.

### 22.3. Pytanie tekstowe

1. Wpisz pytanie.
2. Wpisz każdą akceptowaną odpowiedź lub alias w osobnym wierszu.
3. Opcjonalnie włącz rozróżnianie wielkości liter.

Przykładowe aliasy:

```text
atom
Atom
atom węgla
```

Bez włączenia rozróżniania wielkości liter `atom` i `Atom` są traktowane tak samo.

### 22.4. Pytanie liczbowe

1. Wpisz polecenie.
2. Wpisz dokładny poprawny wynik.
3. Uczeń może użyć przecinka albo kropki dziesiętnej.

Moduł nie stosuje automatycznej tolerancji i nie rozpoznaje jednostek. Jeśli odpowiedzią jest `7`, nie wpisuj jako poprawnej wartości `7 mol`, chyba że używasz pytania tekstowego.

### 22.5. Luki z listy

1. Dodaj możliwe odpowiedzi do listy.
2. W polu **Tekst przed luką 1** wpisz początek zdania.
3. Kliknij **Dodaj lukę tutaj** przy fragmencie, po którym ma znaleźć się luka.
4. W następnym zwykłym polu wpisz dalszy tekst.
5. Powtórz dla kolejnych luk.
6. Na karcie każdej luki wpisz jej krótki opis i wybierz prawidłową odpowiedź.

Uczeń uzupełnia luki listami wyboru.

### 22.6. Luki wpisywane ręcznie

1. Wpisz początek zdania w pierwszym zwykłym polu tekstowym.
2. Kliknij **Dodaj lukę tutaj**.
3. W kolejnym polu wpisz tekst po luce i dodaj następne luki tam, gdzie ich potrzebujesz.
4. Przy każdej luce wpisz prawidłową odpowiedź.
5. Wybierz:
   - **Każda luka osobno** — uczeń sprawdza kolejne pola;
   - **Wszystkie luki naraz** — jeden przycisk sprawdza całe zadanie.
6. Opcjonalnie włącz rozróżnianie wielkości liter.

Edytor pokazuje wyłącznie zwykłe fragmenty tekstu i czytelne karty luk. Nie trzeba wpisywać ani oglądać składni `{{luka}}`; pojawia się ona wyłącznie wewnątrz wygenerowanego pliku Markdown.

## 23. Odtwarzacz lekcji

Odtwarzacz:

- pobiera `.md` z wybranego prywatnego repo;
- pokazuje plan lekcji w kompaktowym, zwijanym panelu po lewej;
- pokazuje dużą prezentację po prawej;
- pozwala zwinąć górny pasek;
- ma domyślnie włączony przełącznik **Nauka po kolei**, który wymaga rozwiązania zadania przed przejściem dalej;
- po wyłączeniu **Nauki po kolei** pozwala przejść do dowolnego dalszego slajdu, pominąć trudne zadanie i wrócić do niego później;
- pamięta postęp w danej karcie przeglądarki;
- pozwala rozwinąć **Tryb nauki i postęp** i użyć **Resetuj postęp**, potwierdzić operację i zacząć bieżącą lekcję od początku;
- umożliwia powtórzenie lekcji;
- pokazuje bibliotekę plików wyłącznie administratorowi.

Odpowiedzi są zawarte w pliku pobieranym przez przeglądarkę. Lekcja służy do samosprawdzenia, a nie do tajnego egzaminu.

## 24. Instrukcje dla AI i edycja kodu

**Tworzenie materiału z pomocą zewnętrznego czatu**

1. W Studio otwórz edytor egzaminu, lekcji, prezentacji lub quizu. Pod tytułem wybierz **Instrukcje dla AI**. Tę samą opcję znajdziesz w menu **Plik**.
2. Wybierz **Kopiuj instrukcję** i wklej ją do wybranego czatu razem z tematem i wymaganiami. Instrukcja opisuje format materiału. Treść otwartego szkicu pozostaje w Studio.
3. Wróć do Studio i wybierz **Przejdź do edytora kodu**. Okno można też otworzyć bezpośrednio przez **Edytuj kod**. Przed zastąpieniem obecnego materiału możesz pobrać własną kopię.
4. Wklej gotowy kod lub wczytaj plik. Lekcje korzystają z Markdown, a egzaminy, prezentacje i quizy z JSON. Wybierz **Sprawdź kod** i **Zastosuj w edytorze**. Sprawdź treść, odpowiedzi i ilustracje w podglądzie, a potem zapisz materiał.

**Edycja zapisanej instrukcji asystenta kursu**

Wybierz **Studio → Edytor instrukcji AI**, otwórz plik z **Biblioteki instrukcji** i kliknij **Edytuj kod** pod tytułem. Możesz też wybrać **Więcej → Kod źródłowy**. Po zmianie JSON lub TXT kliknij **Zastosuj w edytorze**, a następnie **Zapisz**.

### 24.1. Prompt JSON

1. Otwórz **Studio → Instrukcje AI**. Przycisk **Nowa instrukcja** tworzy pusty plik.
2. Wybierz format **JSON — jedna instrukcja**.
3. Nadaj nazwę kończącą się `.json`.
4. Wpisz instrukcję dla asystenta.
5. Sprawdź walidację.
6. Kliknij **Zapisz** (także `Ctrl+S` / `Cmd+S`) albo pobierz plik ręcznie. Edytor zachowuje wersję pliku i jego repozytorium po odświeżeniu karty. Jeśli plik zmienił ktoś inny, edytor zgłosi konflikt.

Nad treścią widzisz stan **Szkic na tym urządzeniu**, **Niezapisane zmiany** lub **Zapisano w bibliotece**. Licznik znaków pomaga pilnować limitu 10 000. Bibliotekę i podgląd kodu można zwinąć; stan zapisu i walidacja nadal są widoczne przy edytowanej treści. **Więcej → Kod źródłowy** pozwala wkleić gotowy JSON/TXT także do pustej instrukcji.

Wynik ma postać:

```json
{
  "prompt": "Jesteś korepetytorem chemii. Naprowadzaj ucznia krok po kroku..."
}
```

### 24.2. Prompt TXT z kilkoma punktami

1. Wybierz format **TXT — warianty instrukcji**.
2. Nadaj nazwę kończącą się `.txt`.
3. Dodawaj punkty.
4. Każdy punkt może być niezależną instrukcją dla innej karty czatu.
5. Zapisz.

Możesz dodać do 100 punktów, zmieniać ich kolejność, duplikować i usuwać je przyciskami na karcie. Każdy punkt ma własny numer i licznik znaków. Zmiana TXT na JSON łączy bieżącą treść punktów w jedną instrukcję po potwierdzeniu; zmiana JSON na TXT tworzy z niej jeden punkt. Działa cofanie i ponawianie zmian. Import nie obcina punktów ani treści po przekroczeniu limitu — zgłasza błąd. Nazwę importowanego pliku zawierającą spacje lub polskie znaki zastępuje bezpieczna nazwa `nowy-prompt`, z zachowaniem formatu pliku.

Plik wygląda tak:

```txt
::punkt 1
Naprowadzaj na rozwiązanie, ale nie podawaj od razu wyniku.

::punkt 2
Sprawdź odpowiedź, jednostki i cyfry znaczące.
```

Kartę do drugiego punktu tworzy się parametrem `punkt=2`.

Zwykły TXT bez nagłówków także działa: w karcie lekcji wybierz punkt **1**, który oznacza wtedy całą instrukcję. Bezpośredni link `/members/module/chat/?repo=biologia&plik=instrukcja.txt` wczytuje cały plik bez selektora punktu. Import takiego TXT do edytora tworzy jeden punkt, a zapis używa formatu `::punkt 1`. Dla wielu niezależnych instrukcji używaj jawnych nagłówków `::punkt N`, aby odróżnić je od listy kroków wewnątrz jednej instrukcji.

Instrukcje JSON można podać jako tekst, tablicę tekstów lub w polu `prompt`, `instructions`, `instruction`, `system`, `systemInstruction`, `text`, `value` albo `content` (tekst lub tablica tekstów). Studio zapisuje JSON w jednolitym formacie `{ "prompt": "..." }`. Instrukcja autora zastępuje ogólny styl „najpierw podaj wynik”, dzięki czemu można zamiast tego wymagać pytań naprowadzających.

Czat potwierdza **serwer wczytał instrukcję do odpowiedzi** dopiero po potwierdzeniu z backendu. Błędny lub niedostępny plik kończy żądanie komunikatem o błędzie; serwer nie przechodzi wtedy po cichu na ogólny czat. Dotyczy to obu dostawców oraz zwykłych i strumieniowanych odpowiedzi.

### 24.3. Dostępne działania

- wybór repozytorium;
- wyszukiwanie promptów;
- import `.json` lub `.txt`;
- edycja kodu źródłowego;
- kopiowanie;
- pobranie;
- utworzenie i aktualizacja pliku w wybranym repozytorium;
- usunięcie z repozytorium.

Prompt Builder nie wysyła treści do Gemini. Tylko przygotowuje i waliduje pliki.

## 25. Ręczna edycja dashboardu

Jeśli nie chcesz używać buildera:

1. Otwórz **Studio → Ustawienia panelu kursanta**.
2. Edytuj Markdown.
3. Kliknij podgląd.
4. Kliknij **Opublikuj zmiany**.

Podstawy:

```md
# Tytuł dashboardu

Opis powitalny.

## Nazwa działu

Opis działu.

### Rozwijana harmonijka

> Ważny komunikat.

- [Nazwa karty](/members/module/lesson/?file=lekcja.md) — Krótki opis.
```

HTML nie jest wykonywany.

Przycisk **Przywróć plik z wdrożenia** wyłącza wersję zapisaną w Blobs i przywraca `public/members/dashboard.md`.

## 26. Google Drive, Slides i Forms

Te usługi nie wymagają kluczy API w ChemDisk.

### Prezentacja

1. Utwórz prezentację.
2. Kliknij **Udostępnij**.
3. Ustaw dostęp właściwy dla kursantów.
4. Skopiuj link.
5. Wklej do karty Prezentacja.

### PDF lub film Drive

1. Wgraj plik na Dysk Google.
2. Ustaw udostępnianie.
3. Skopiuj link.
4. Wklej do PDF albo Film z `type=2`.

### Formularz Google

1. Utwórz formularz.
2. Ustaw zbieranie odpowiedzi i dostęp.
3. Skopiuj link lub ID.
4. Dodaj kartę Google Forms.
5. Odpowiedzi przeglądaj w Google Forms lub połączonym Arkuszu Google.

Jeżeli iframe jest pusty albo pyta o dostęp, problem zwykle dotyczy ustawień udostępniania Google, a nie kodu ChemDisk.

## 27. Wiadomości i formularze

### Pytania w kursie

- **Lekcja** — w grupie **Multimedia i aplikacje** dodaj **Zapytaj prowadzącego**. Działają też wcześniej opublikowane klocki `:::contactform`.
- **Prezentacja** — w menu dodawania elementów wybierz **Zapytaj prowadzącego**. Przesuń przycisk na slajdzie, dobierz kolory i podpis. W pliku prezentacji to element `type: "contact"`.
- **Quiz i fiszki** — w edytorze pytania lub karty zaznacz **Dodaj przycisk „Zapytaj prowadzącego”** (`contactEnabled: true`). W ustawieniach można włączyć lub wyłączyć przycisk na wszystkich pytaniach jednocześnie. Opublikuj zmiany.

Po kliknięciu przycisku kursant pisze wiadomość w materiale. Serwer sprawdza dostęp do źródła i dołącza odnośnik do niego. Odpowiedzi do zadań, klucze oceniania i notatki autora nie są pobierane do rozmowy. Rozmowa jest widoczna dla właściciela konta oraz administratorów tej platformy.

W **Studio → Wiadomości od kursantów** administratorzy korzystają ze wspólnej skrzynki. Filtr **Czekają na odpowiedź** pokazuje otwarte rozmowy, w których ostatni napisał kursant. Każdy administrator ma osobny licznik nieprzeczytanych rozmów. W wątku widać autora i czas wysłania odpowiedzi. Wyszukiwanie obejmuje temat, materiał, rozmówcę i ostatnią wiadomość. **Zakończ** zamyka rozmowę bez kasowania historii. Kolejna odpowiedź otwiera ją ponownie.

Powiadomienia i odpowiedzi pojawiają się w aplikacji. Otwarta rozmowa odświeża się co 12 sekund, lista co 48 sekund oraz po powrocie do karty. Niedokończona odpowiedź pozostaje w pamięci bieżącej strony do jej przeładowania. Wiadomość może mieć do 4000 znaków, a wątek do 250 wiadomości. Kursant może rozpocząć do 20 rozmów na godzinę.

### Limity pytań do prowadzących

1. W **Studio → Ustawienia wiadomości** wpisz maksymalną liczbę nowych rozmów dziennie, tygodniowo lub miesięcznie i kliknij **Zapisz zmiany**. Te same ustawienia otworzysz w skrzynce zespołu przyciskiem **Limity pytań**. Każdy kursant ma własny licznik obejmujący wszystkie materiały i przycisk **Nowe pytanie** w skrzynce.
2. Przy edycji przycisku w lekcji lub prezentacji rozwiń **Limity pytań**. W quizie lub fiszce opcja pojawi się po zaznaczeniu **Dodaj przycisk „Zapytaj prowadzącego”**. Wpisz dodatkowe ograniczenia i opublikuj materiał. Dwa przyciski na jednym slajdzie mogą mieć różne limity.
3. Puste pole lub 0 wyłącza dane ograniczenie. Można wprowadzić liczby całkowite do 9999. Na początku wszystkie trzy pola są puste. Zabezpieczenia przed spamem pozostają włączone.
4. Wszystkie ustawione limity obowiązują równocześnie. Przy limicie ogólnym 5 dziennie i limicie 2 tygodniowo na slajdzie kursant może dziś wysłać z tego slajdu najwyżej 2 pytania. Gdy wyśle oba, zostają mu dziś 3 pytania z innych miejsc.
5. Okno pytania pokazuje dostępne liczby i daty odnowienia według czasu polskiego. Liczniki dotyczą dnia kalendarzowego, tygodnia od poniedziałku i miesiąca od pierwszego dnia. Zmiana limitu ogólnego uwzględnia już rozpoczęte rozmowy z tego okresu. Odpowiedzi w rozmowie i ponowne otwarcie wątku nie zużywają puli.

Przy edycji kodu lekcji użyj pól `daily_limit`, `weekly_limit` i `monthly_limit` w `:::contactform`. Zachowaj unikalne `contact_id` przycisku. W prezentacji, quizie i fiszkach pola JSON nazywają się `contactDaily`, `contactWeekly` i `contactMonthly`. Zachowaj odpowiednio `elementId` lub `questionId`.

### Formularz na stronie głównej

Publiczny formularz `contact` nadal korzysta z Netlify Forms i reCAPTCHA. Wcześniejsze zgłoszenia z formularza kursanta `members-contact` pozostają w Netlify Forms. Eksport formularzy nie obejmuje prywatnych rozmów.

Po deployu Netlify wykrywa formularze w HTML. Odpowiedzi znajdziesz:

- w **Studio → Formularze Netlify**; albo
- w zakładce **Forms** projektu Netlify.

W panelu administratora kliknij **Pobierz wszystko**, aby dostać jeden plik JSON ze wszystkimi formularzami ChemDisk oraz wszystkimi ich odpowiedziami. Eksport może zawierać dane osobowe, więc przechowuj go bezpiecznie i usuń po wykorzystaniu. Usuwanie odpowiedzi jest trwałe. Możesz też pobrać eksport z panelu Netlify. Oficjalna instrukcja: [zgłoszenia Netlify Forms](https://docs.netlify.com/manage/forms/submissions/).

## 28. Dane w Netlify Blobs

Blobs przechowują między deployami:

- wiadomości i listy rozmów w `chemdisk-progress` pod prefiksem `messages/v1/`,
- opublikowany dashboard;
- konfigurację cen;
- historię płatności i operacji dostępu.

Nowy deploy nie usuwa tych danych. Deploy Preview tej samej witryny może mieć dostęp do tych samych site-wide stores, jeśli otrzyma produkcyjny token i identyfikator. Dlatego nie testuj operacji administracyjnych na podglądzie podłączonym do produkcji.

Oficjalny opis: [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/).

## 29. Testy lokalne

Ta część jest opcjonalna. Jest przydatna przed zmianą kodu.

### 29.1. Przygotowanie

1. Zainstaluj Node.js co najmniej `20.12.2`.
2. Pobierz repozytorium aplikacji przez GitHub Desktop albo `git clone`.
3. Otwórz terminal w katalogu projektu.
4. Uruchom:

   ```bash
   npm install
   ```

5. Zaloguj Netlify CLI:

   ```bash
   npx netlify login
   ```

6. Połącz katalog z osobną witryną testową:

   ```bash
   npx netlify link
   ```

### 29.2. Lokalny `.env`

Skopiuj `.env.example` jako `.env` i wpisz wyłącznie testowe dane:

```dotenv
GEMINI_API_KEY=klucz_testowego_projektu
GITHUB_CONTENT_TOKEN=github_pat_token_testowego_repo
GITHUB_CONTENT_REPOSITORY=LOGIN/testowe-materialy
GITHUB_CONTENT_REF=main
GITHUB_CONTENT_ROOT=
GITHUB_CONTENT_REPOSITORIES=
NETLIFY_API_TOKEN=token_testowej_witryny
SITE_ID=project_id_testowej_witryny
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```

Plik `.env` jest ignorowany przez Git i nie wolno go commitować.

### 29.3. Uruchomienie

```bash
npm run dev
```

Otwórz adres pokazany przez Netlify CLI, zwykle `http://localhost:8888`.

Nie otwieraj samego `public/index.html` z dysku. Identity i Functions wtedy nie działają.

### 29.4. Testy automatyczne

```bash
npm test
npm run build
```

W tym projekcie oba polecenia uruchamiają testy `node --test`. Netlify wykonuje `npm run build` przed publikacją.

## 30. Lista testów po wdrożeniu

Przed przyjęciem prawdziwej płatności sprawdź:

1. Publiczna strona się otwiera.
2. Rejestracja lub zaproszenie dochodzi e-mailem.
3. Reset hasła działa.
4. Konto bez roli nie otwiera `/members/`.
5. Konto z rolą `active` otwiera dashboard.
6. Konto `admin` widzi Studio z narzędziami administracyjnymi.
7. Zwykły kursant nie widzi Studio ani biblioteki lekcji.
8. Zmiana imienia i nazwiska pozostaje po odświeżeniu.
9. Zmiana hasła odrzuca błędne obecne hasło, wymaga 10 znaków i pozwala zalogować się nowym hasłem.
10. Drugie logowanie zastępuje sesję z innego urządzenia.
11. Dashboard Builder publikuje i pokazuje zmiany po odświeżeniu.
12. Przywrócenie pliku dashboardu działa.
13. Repo materiałów ma status gotowy.
14. Nowa lekcja pojawia się bez deployu.
15. Lekcja otwiera wszystkie użyte klocki.
16. Quiz ABCD sprawdza zaznaczoną odpowiedź.
17. Luki z listy działają.
17. Luki tekstowe działają osobno i wszystkie naraz.
18. Klocek wzoru pokazuje poprawne indeksy, reakcję ze strzałką i temperaturą oraz wzór matematyczny z ułamkiem i pierwiastkiem.
19. Kafelek z linkiem otwiera bezpieczny adres i nie pokazuje użytkownikowi surowego długiego linku.
20. Każdy slajd używa wybranego przejścia, a opcja **Brak przejścia** wyłącza animację.
21. ATONOM pokazuje kafelek, a model dopiero po kliknięciu.
22. Klocek **Zapytaj AI** otwiera czat, pokazuje informację o kontekście i odpowiada na pytanie dotyczące slajdu.
23. Klocki białej tablicy i BitPaper otwierają właściwe narzędzia.
24. Prompt JSON i wskazany punkt TXT działają w czacie.
25. Obraz można załączyć do czatu.
26. Wiadomość z publicznej strony trafia do Netlify Forms. Pytanie z kursu pojawia się w Studio, a odpowiedź w skrzynce kursanta.
27. Administrator widzi i może usunąć testowe zgłoszenie.
28. **Pobierz wszystko** zapisuje komplet formularzy i odpowiedzi do JSON.
29. Prezentacja i PDF działają także w trybie `4` z dozwolonym iframe oraz w trybie `5` jako bezpośredni adres.
30. Prezentacja, PDF, film, YouTube i Google Forms działają przy docelowym udostępnianiu.
31. Kalkulatory i obie tablice się otwierają.
32. Stripe pokazuje tryb testowy.
33. Płatność `4242 4242 4242 4242` kończy się sukcesem.
34. Webhook ma odpowiedź `200`.
35. Płatność nadaje prawidłową rolę i termin.
34. Odebranie dostępu nie wykonuje przypadkowego refundu.
35. `npm test` i `npm run build` kończą się bez błędów.

## 31. Co można usuwać i jak to odzyskać

| Operacja | Skutek | Możliwość odzyskania |
| --- | --- | --- |
| Lekcja/prompt usunięty przez Studio | Commit usuwający w GitHubie | Tak, z historii Git |
| Aktywny dashboard przywrócony do wdrożenia | Wyłączenie wersji Blobs | Można ponownie opublikować posiadaną treść |
| Zgłoszenie Netlify Forms | Trwałe usunięcie odpowiedzi | Nie; wcześniej pobierz CSV |
| Konto Identity | Usunięcie konta i historii ChemDisk | Nie; Stripe zachowuje transakcje |
| Płatny dostęp | Użytkownik traci rolę | Można nadać nowy dostęp; nie jest to refund |
| Dane testowe Stripe | Usunięcie obiektów sandboxa | Nie; dotyczy tylko środowiska testowego |
| Deploy Netlify | Zmiana opublikowanej wersji kodu | Można opublikować wcześniejszy deploy |
| Token API | Unieważnienie integracji | Utwórz nowy token, zmień zmienną i wykonaj deploy |

## 32. Kopie bezpieczeństwa

Raz w miesiącu:

1. Pobierz lub sklonuj repozytorium aplikacji.
2. Pobierz lub sklonuj wszystkie repozytoria materiałów.
3. W **Studio → Formularze Netlify** kliknij **Pobierz wszystko** i zachowaj ważne zgłoszenia w JSON.
4. Zanotuj konfigurację repozytoriów bez wartości tokenów.
5. Sprawdź daty wygaśnięcia tokenów.
6. Sprawdź, kto ma dostęp do GitHuba, Netlify, Google i Stripe.
7. Zachowaj kody odzyskiwania 2FA poza komputerem.

Nie kopiuj sekretów do zwykłego dokumentu udostępnionego wielu osobom.

## 33. Najczęstsze problemy

### „Brak poprawnej konfiguracji repozytorium”

- sam `GITHUB_CONTENT_TOKEN` nie wystarcza;
- dodaj `GITHUB_CONTENT_REPOSITORY` albo poprawny `GITHUB_CONTENT_REPOSITORIES`;
- sprawdź `owner/repo`, `main` i JSON;
- uruchom deploy.

### Repo jest wybrane, ale plików nie widać

- sprawdź foldery `lessons` i `prompts`;
- sprawdź rozszerzenia `.md`, `.json`, `.txt`;
- sprawdź uprawnienie tokenu **Contents: Read and write**;
- odśwież po około 20 sekundach;
- sprawdź, czy token organizacji nie czeka na zatwierdzenie.

### Nie mogę utworzyć nowej lekcji

- kliknij **Plik → Nowa lekcja**;
- podaj nazwę kończącą się `.md`;
- wybierz skonfigurowane repo;
- upewnij się, że token ma zapis;
- przy pustym pliku wczytaj go — builder przygotuje szablon.

### Administrator nie widzi Studio

- sprawdź rolę `admin` w `app_metadata`;
- wyloguj się i zaloguj ponownie;
- sprawdź, czy konto nie ma starego tokenu sesji;
- nie próbuj nadawać uprawnień przez `user_metadata`.

### Kursant widzi ekran logowania mimo nadanej roli

- użytkownik powinien ponownie się zalogować;
- sprawdź dokładną nazwę roli;
- sprawdź, czy okres nie wygasł;
- sprawdź reguły deployu z `netlify.toml`.

### Czat nie działa

- sprawdź `GEMINI_API_KEY`;
- sprawdź limit i billing Google;
- sprawdź poprawność promptu;
- sprawdź aktywny dostęp kursanta;
- sprawdź log funkcji `chat`.

### Stripe pokazuje brak konfiguracji

- wymagane są jednocześnie `STRIPE_SECRET_KEY` i `STRIPE_WEBHOOK_SECRET`;
- oba muszą pochodzić z tego samego sandboxa albo tego samego środowiska live;
- po zmianie wykonaj deploy.

### Płatność jest w Stripe, ale brak dostępu

- sprawdź zdarzenia webhooka;
- wymagane są `checkout.session.completed` i `checkout.session.async_payment_succeeded`;
- sprawdź URL endpointu;
- sprawdź odpowiedź HTTP i log `stripe-webhook`;
- sprawdź, czy sekret `whsec_` pochodzi z tego endpointu.

### Formularza nie ma w Netlify

- aplikacja musi zostać wdrożona przez Netlify;
- sprawdź, czy wykrywanie formularzy jest włączone;
- wyślij testowe zgłoszenie;
- sprawdź zakładkę Forms i filtr spamu.

### Google lub YouTube jest puste

- sprawdź udostępnianie pliku;
- sprawdź, czy film pozwala na osadzanie;
- sprawdź poprawność ID;
- wyłącz na próbę rozszerzenie blokujące skrypty lub cookies;
- sprawdź konsolę i ruch sieciowy przeglądarki.

### Zmiana zmiennej nie pomogła

- sprawdź pisownię;
- sprawdź zakres Functions;
- sprawdź kontekst Production;
- uruchom nowy deploy;
- upewnij się, że oglądasz właściwy projekt i domenę.

## 34. Obsługa postępów uczniów

### 34.1. Pierwsze uruchomienie

Nie dodawaj nowej bazy ani zmiennych środowiskowych. Postęp korzysta z istniejących `NETLIFY_API_TOKEN` i `SITE_ID`. Po wdrożeniu:

1. zaloguj się jako administrator;
2. otwórz **Studio → Dashboard Builder**;
3. kliknij tło dashboardu i ustaw globalne śledzenie, widoczność pasków oraz rejestrowanie otwarć;
4. dla działów, harmonijek i materiałów ustaw `Dziedzicz`, `Włączone` albo `Wyłączone` oraz opcjonalną wagę;
5. opublikuj dashboard — publikacja zapisze komentarze konfiguracyjne w Markdown i zsynchronizuje katalog postępu;
6. dla lekcji otwórz Lesson Builder, ustaw tryb nawigacji oraz opcje poszczególnych kroków i opublikuj lekcję;
7. otwórz materiał z konta testowego, a następnie sprawdź **Studio → Postępy i raporty**.

Brak nowych pól w starym dashboardzie lub lekcji używa bezpiecznych wartości domyślnych. Wyłączenie funkcji nie kasuje już zapisanych danych.

### 34.2. Jak ustawiać dziedziczenie

Kolejność to: ChemDisk → dział → sekcja/harmonijka → kolejna harmonijka → materiał. `INHERIT` przyjmuje ostatnie jawne `ON` lub `OFF`. Studio pokazuje obok kontrolki stan efektywny.

Przykład: dział `ON`, sekcja `OFF`, prezentacja `INHERIT` oznacza efektywne `OFF`. Ustawienie tej prezentacji na `ON` włącza ją niezależnie. Widoczność paska jest osobnym ustawieniem: można ukryć pasek uczniowi i nadal liczyć postęp do raportu administratora.

Nie ma osobnych flag „Uwzględniaj” dla sekcji, działu i kursu. Efektywnie włączony element automatycznie wpływa na każdego rodzica. Sekcja liczy włączone dzieci, dział liczy włączone sekcje, a kurs liczy włączone działy. Waga określa wpływ elementu na jego bezpośredniego rodzica; element z wagą `3` wpływa trzy razy bardziej niż sąsiedni element z wagą `1`.

### 34.3. Ustawienia lekcji

W Lesson Builderze wybierz lekcję, aby ustawić nawigację swobodną lub sekwencyjną. Następnie wybierz krok i skonfiguruj:

- stabilny `stepId`;
- uwzględnianie w procencie lekcji;
- osobną wymagalność do przejścia dalej;
- warunek przejścia i opcjonalny minimalny wynik.

Nie używaj numeru kroku jako ręcznego identyfikatora. `stepId` ma pozostać taki sam po zmianie kolejności. Krok dodatkowy może nie wpływać na procent, a nadal być wymagany — są to dwie różne opcje.

W trybie sekwencyjnym serwer blokuje nieznane i zbyt odległe kroki. W raporcie użytkownika administrator może ustawić pomijanie według lekcji, dozwolone lub zabronione oraz ręcznie ustawić, odblokować albo zablokować krok. Dla klocka egzaminowego można wymagać ukończenia, zaliczenia albo minimalnego wyniku. Serwer sprawdza aktualny wynik Exam Engine przed odblokowaniem kolejnego kroku.

### 34.4. Czytanie raportu

Lista użytkowników pokazuje konta Identity także wtedy, gdy nie mają jeszcze rekordu postępu. Można wyszukiwać po nazwie, e-mailu i ID, filtrować stan oraz sortować po aktywności, postępie, nazwie albo e-mailu.

Po kliknięciu konta zobaczysz procent kursu i kompaktową listę najwyższych działów. Kliknij wiersz, aby wczytać jego szczegóły, przyciski administracyjne i bezpośrednie dzieci; kolejne poziomy rozwija się tak samo. Ustawienia ucznia i reset całego kursu są schowane w osobnym rozwijanym bloku. Otwarcie zwykłego materiału innego niż lekcja, Quiz ChemDisk i egzamin zalicza go na 100%; lekcja liczy wykonane kroki, natywny quiz kończy się dopiero po sprawdzeniu odpowiedzi, a egzamin liczy zapisane odpowiedzi i kończy postęp dopiero po wysłaniu lub timeoutcie. Dla PDF, prezentacji, quizu i filmu zachowane dane szczegółowe trzeba interpretować osobno: wynik pozostaje oddzielony od samego postępu. Dla filmu wiarygodne są zakresy odtworzone przez kontrolowany player, a wynik quizu i egzaminu pozostaje zapisany osobno.

Google Slides, Google Drive i Google Forms są obcymi iframe'ami. ChemDisk nie może samodzielnie odczytać ich wewnętrznej nawigacji. Moduł zostanie zaliczony przy otwarciu, ale dokładną pozycję lub wynik zobaczysz tylko dla odtwarzacza, który emituje zweryfikowane komunikaty integracyjne ChemDisk.

Sekcja **Raporty globalne i historia zmian** pokazuje rozkład kont w czterech przedziałach wraz z ich udziałem procentowym. „Otwarte, ale nieukończone” jest wskaźnikiem pomocniczym, a nie dowodem porzucenia nauki: oznacza wyłącznie zapisane otwarcie bez statusu ukończenia. Historia zmian obejmuje operacje administratorów, nie zwykłą aktywność kursantów; każdy wpis opisuje czynność, ucznia, materiał, zmianę wartości, czas i administratora.

### 34.5. Reset i ręczne zmiany

W raporcie ucznia można oznaczyć materiał jako ukończony/nieukończony oraz zresetować materiał, sekcję, dział lub cały kurs. Reset wymaga potwierdzenia. Każda operacja administratora trafia do audit logu razem z administratorem, użytkownikiem, zakresem, poprzednią i nową wartością oraz czasem.

Kursant może zresetować pojedynczy własny materiał przy pasku na dashboardzie albo cały własny kurs z karty postępu lub ustawień profilu. Funkcja używa wyłącznie zalogowanej sesji i nie pozwala wskazać innego użytkownika.

Usunięcie elementu w Dashboard Builderze zaczyna obowiązywać po publikacji. Jego rekordy zostają logicznie unieważnione dla wszystkich kursantów i przestają wpływać na raporty oraz agregaty. System nie skanuje przy tym całego magazynu Blobs; sprząta wpis danego użytkownika przy jego następnym odczycie lub zapisie. Ponowne użycie tego samego ID nie przywraca starego postępu.

Wyłączenie śledzenia nie jest resetem. Aby zachować historię, użyj przełącznika `OFF`; aby usunąć stan konkretnego użytkownika, użyj jawnej operacji resetu.

### 34.6. Diagnostyka

- brak zakładki **Postępy**: sprawdź świeżą rolę `admin` i ponowne logowanie;
- `PROGRESS_STORAGE_UNAVAILABLE`: sprawdź `NETLIFY_API_TOKEN`, `SITE_ID` oraz dostęp tokenu do witryny;
- materiał inny niż lekcja nie zalicza się po otwarciu: sprawdź, czy tracking jest efektywnie `ON`, materiał jest opublikowany w katalogu i nie jest kontenerem;
- brak paska przy zapisanym procencie: sprawdź dziedziczone `showProgress`;
- lekcja nie pozwala przejść dalej: sprawdź tryb sekwencyjny, warunek poprzedniego kroku oraz nadpisanie użytkownika;
- nowy materiał nie wchodzi do procentu kursu: opublikuj ponownie Dashboard Builder, aby zsynchronizować katalog;
- dane po `OFF` nadal są w raporcie: to prawidłowe — historia jest zachowywana.

### 34.7. Kontrola przed produkcją

Uruchom `npm test` i `npm run build`, a następnie przetestuj dwa różne konta. Próba wysłania `userId` do funkcji kursanta ma zostać odrzucona, zwykły użytkownik nie może wywołać endpointu administratora, a skok w lekcji sekwencyjnej ma zwrócić blokadę. Sprawdź też zapis otwarcia przy globalnym `OFF`, reset każdego zakresu, wagi, dziedziczenie i audit log.

## 35. Exam Builder i obsługa egzaminów

### 35.1. Przygotowanie repozytorium

Exam Builder używa tego samego prywatnego repozytorium i tokenu co Lesson Builder. Nie dodawaj drugiego tokenu ani nowej bazy. Po pierwszym zapisie repo otrzyma strukturę:

```text
exams/
├── question-bank.json
├── .question-bank/
│   └── photos/
└── identyfikator-egzaminu/
    ├── exam.json
    └── photos/
```

`exam.json` przechowuje definicję i klucz odpowiedzi. Przy dostępie dla wybranych osób zapisuje również ich stabilne ID, ale nie nazwy ani e-maile. Próby uczniów są zapisywane wyłącznie w Netlify Blobs `chemdisk-exams`, a postęp kursu nadal w istniejącym `chemdisk-progress`. Nie dodawaj prób, wyników ani profili użytkowników do GitHuba.

### 35.2. Utworzenie pierwszego egzaminu

1. Zaloguj się jako administrator i otwórz **Studio treści → Egzamin**.
2. Wybierz repozytorium treści.
3. Kliknij **Plik → Nowy egzamin**.
4. W **Informacje** wpisz trwały identyfikator małymi literami, nazwę, opis, instrukcję, komunikaty i próg zaliczenia.
5. Dodaj pytania w zakładce **Pytania** albo utwórz je w **Banku pytań** i dołącz do egzaminu.
6. Przejdź kolejno przez zakładki wyświetlania, nawigacji, czasu, losowania, punktacji, prób, dostępu, bezpieczeństwa i wyników.
7. Kliknij **Zapisz szkic** i sprawdź **Podgląd ucznia**.
8. Gdy konfiguracja jest gotowa, kliknij **Opublikuj**.

Szkic jest zapisany w repozytorium treści, ale zwykły kursant go nie otworzy. Podgląd administratora używa izolowanej próby: nie zużywa limitu, nie trafia do raportów i nie zmienia postępu.

**Gdy podczas zapisu pojawi się konflikt wersji**

1. Zostaw kartę otwartą. W oknie porównania kliknij **Pobierz mój szkic**. W tytule sprawdź, czy porównujesz egzamin, czy wspólny bank pytań. Pobierana kopia dotyczy wskazanego pliku.
2. Rozwiń różnice. Studio proponuje połączenie niezależnych zmian, jeśli zna wersję początkową. Przy spornych polach wybierz **Twój szkic** lub **Biblioteka**. Pytanie, odpowiedzi i klucz zawsze wybierasz razem.
3. Kliknij **Zastosuj w edytorze** i sprawdź wynik. Dopiero **Zapisz szkic** lub **Opublikuj** wysyła zmiany. Jeśli potrzebujesz czasu, wybierz **Wróć do szkicu**. Do porównania wrócisz przyciskiem **Porównaj wersje**.

Jeśli widzisz jedynie komunikat „Plik został w międzyczasie zmieniony”, przed ponownym otwarciem egzaminu pobierz kopię przez **Plik → Edytuj kod → Pobierz .json**. Jeśli tworzysz nowy egzamin i przypadkowo używasz identyfikatora istniejącego egzaminu, nadaj nowemu szkicowi własne ID.

### 35.3. Pytania i bank

Obsługiwane są: jedna odpowiedź, wiele odpowiedzi, prawda/fałsz, krótki tekst, liczba, dopasowywanie, kolejność, uzupełnianie luk i odpowiedź otwarta. Każde pytanie ma stabilne `questionId`. Nie zmieniaj go po użyciu pytania, jeżeli chcesz zachować czytelną analizę historycznych prób.

W pytaniu wyboru kliknij pole odpowiedzi i wpisz tekst; kółkiem lub polem wyboru zaznacz klucz. **Dodaj odpowiedź** albo `Ctrl/Cmd+Enter` tworzy kolejny wariant i przenosi do niego kursor. Strzałki zmieniają kolejność bez odpinania klucza i obrazów. Możesz przygotować 2–30 wariantów, a prawda/fałsz ma dwa. Zmiana rodzaju pytania pyta o zgodę, jeśli zastępuje odpowiedzi lub usuwa część klucza. Lista pytań i bank pokazują po 12 pozycji; wyszukiwarka przeszukuje także pozostałe strony.

W **Studio → Egzaminy → Pytania** użyj **Pytanie ABCD**, **Wiele odpowiedzi** lub **Pytanie otwarte**, aby od razu utworzyć właściwe zadanie. Pozostałe typy są w **Inny rodzaj pytania…**. Rozwiń **Listę pytań**, aby znaleźć istniejące zadanie; po wybraniu edytor przewija się do niego. Przyciski **Poprzednie / Następne** przechodzą między zadaniami bez wracania do listy. Poprawną odpowiedź oznacza czytelne pole **Poprawna**. Przycisk **fx** dodaje wzór do wybranego pola. Obrazy oraz dodatkowe ustawienia są zwijane, a pełny **Podgląd ucznia** pozostaje na górnym pasku.

Pytanie otwarte przyjmuje całą odpowiedź do 8000 znaków. Uczeń widzi licznik, a błędne lub za długie dane nie są po cichu obcinane. Wybierz ocenianie ręczne, AI albo bez punktów. Dla AI wpisz klucz i zasady punktacji cząstkowej. Sprawdzanie dostaje pełną zapisaną odpowiedź, polecenie, wprowadzenie, klucz, kryteria, wyjaśnienie i opisy ALT ilustracji. AI w tym module korzysta z opisów, nie ogląda samych plików obrazów — wpisz w ALT informacje potrzebne do oceny. Kontekst większy niż 80 000 znaków pozostaje do ręcznej oceny; nie jest oceniany skrócony fragment. AI uruchamiasz świadomie w raporcie, po oddaniu egzaminu.

Bank pozwala tworzyć, edytować, duplikować, usuwać, wyszukiwać, tagować i kategoryzować pytania. Dołączenie pytania z banku zapisuje odwołanie, a nie drugą kopię. Pytanie usunięte z banku trzeba również usunąć z listy odwołań egzaminu; Builder nie opublikuje brakującej referencji.

Zmiany banku również oznaczają **Niezapisane zmiany**. Studio zachowuje jego lokalny szkic po odświeżeniu strony, a zapis egzaminu zapisuje także zmodyfikowany bank. Jeśli edytujesz pytanie w trakcie zapisu, nowsze zmiany pozostają w szkicu do ponownego zapisania. Zapisz bank przed otwarciem egzaminu z innej biblioteki.

Przy pytaniu rozwiń **Tekst źródłowy / wprowadzenie do zadania**. Wpisz tu opis doświadczenia, fragment tekstu albo wspólne wprowadzenie (do 20 000 znaków). Polecenie do wykonania wpisz osobno w edytorze treści pytania. Na ekranie o szerokości co najmniej 1200 px uczeń może przełączać widoki **Jedna kolumna** i **Podziel ekran** bez utraty wpisanej odpowiedzi. Na mniejszym ekranie wprowadzenie jest nad pytaniem. Jeśli egzamin pozwala wracać do pytań, na telefonie można przewijać pasek z ich numerami w poziomie.

W zakładce **Informacje** lub przy edycji pytania użyj **Obrazy egzaminu** albo **Obrazy tego egzaminu**. Studio przygotuje pierwszy szkic, jeśli folder jeszcze nie istnieje. Możesz przeciągnąć obraz, wybrać kilka plików albo wkleić obraz przez `Ctrl+V`/`Cmd+V`. Pole wyboru przy obrazach określa miejsce: treść pytania, konkretna odpowiedź, strona dopasowania albo element kolejności. Pliki trafiają do `exams/<examId>/photos/`. Po wgraniu zdjęcia kliknij **Dodaj do pytania**, **Dodaj do odpowiedzi** lub **Ustaw jako okładkę**, zależnie od wybranego miejsca. Następnie kliknij **Zapisz szkic**. Wcześniejsze odwołania do `assets/shared/` pozostają obsługiwane.

W **Banku pytań** dostępne są te same funkcje: wybór pliku, przeciąganie, wklejanie oraz przycisk **Obrazy banku pytań** z biblioteką miniaturek. Nie wpisuj adresu zdjęcia ręcznie. Obrazy banku trafiają do `exams/.question-bank/photos/`, a ich referencje mają postać `bank-photos/nazwa.png`. Dzięki temu pytanie zachowuje swoje ilustracje we wszystkich egzaminach, do których je dołączysz. Ta biblioteka jest osobna od obrazów lekcji i quizów. Pierwszy upload tworzy pusty bank, jeśli jeszcze nie istnieje; przygotowywane pytania pozostają w szkicu do jawnego zapisania. Po przypisaniu ilustracji kliknij **Zapisz szkic** lub **Opublikuj**, aby zapisać również zmiany banku.

Przy dodawaniu obrazów rastrowych Studio pyta o tworzenie miniaturek. W bibliotece możesz zmienić tę decyzję i utworzyć brakującą miniaturkę już przesłanego obrazu. Oryginał z miniaturką stanowią jedną pozycję, usunięcie pliku z biblioteki usuwa oba, a pliki bez miniaturek nadal działają. SVG nie wymaga osobnej miniaturki.

Wariant odpowiedzi ma też własny przycisk **Dodaj obraz**. Wklejenie lub upuszczenie pliku na kartę odpowiedzi przypisuje ilustrację właśnie do tego wariantu. W trakcie wysyłania możesz dalej pisać w poleceniu; zakończenie uploadu nie odtwarza edytora ani nie kasuje wpisanego tekstu.

Studio pokazuje miniaturę i pole ALT. Po dodaniu tekstu lub przypisaniu obrazu kliknij **Zapisz szkic**, aby utrwalić zmiany w `exam.json`, albo **Opublikuj**, aby udostępnić je uczniom. Komunikat **Niezapisane zmiany** pozostaje widoczny również po przejściu do innej zakładki. Podgląd wymaga zapisania aktualnych zmian, żeby nie pokazać starszej wersji bez nowych zdjęć. Zmiany definicji obowiązują w nowych próbach; rozpoczęta próba ucznia zachowuje wersję z chwili rozpoczęcia.

Jeżeli podczas wysyłania obrazu usuniesz docelowe pytanie lub odpowiedź, plik pozostaje w bibliotece obrazów egzaminu — wybierz go ponownie przy właściwym zadaniu. Przy chwilowym błędzie pobierania obrazu uczeń może użyć **Ponów wczytywanie** bez odświeżania egzaminu i utraty zaznaczonej odpowiedzi.

Jednorazowo można wgrać do ośmiu obrazów pytania albo jedną okładkę. Treść pytania mieści 12 obrazów, a pojedyncza odpowiedź, strona dopasowania lub element kolejności — 4. Każdy plik może mieć maksymalnie 4 MB i musi być prawidłowym PNG, JPG/JPEG, WEBP, GIF albo bezpiecznym SVG. Serwer sprawdza sygnaturę i odrzuca aktywną zawartość SVG, niezgodny typ oraz ścieżki wychodzące poza dozwolony folder. Usunięcie obrazu z pola pytania usuwa referencję z definicji; sam plik usuwa się jawnie w Media Managerze lub eksploratorze.

### 35.4. Najważniejsze ustawienia

- **Wyświetlanie**: jedno pytanie, określona liczba na ekran albo wszystkie.
- **Nawigacja**: cofanie, swobodne przechodzenie, pomijanie, wymagana odpowiedź i oznaczanie do sprawdzenia.
- **Czas**: brak limitu, limit egzaminu albo limit pytania; countdown, count up lub ukryty timer. Ukrycie licznika nie wyłącza limitu serwera.
- **Losowanie**: kolejność pytań/odpowiedzi, liczba z całej puli i limity kategorii.
- **Punktacja**: jednakowe lub indywidualne punkty, częściowe, ujemne oraz strategia wielu odpowiedzi. Tekst może mieć kilka akceptowanych wariantów, a liczba tolerancję.
- **Próby**: jedna, ograniczona liczba albo bez limitu; cooldown oraz wynik najlepszy, pierwszy, ostatni lub średni.
- **Dostęp**: zawsze, od/do daty albo zakres oraz wszyscy uprawnieni lub tylko osoby wybrane wyszukiwarką.
- **Wyniki**: prawidłowa odpowiedź od razu po zatwierdzeniu pytania, dopiero po zakończeniu całego testu albo nigdy; dodatkowo widoczność procentu, punktów, zaliczenia, własnych odpowiedzi, wyjaśnień i czasu.

W **Dostęp** wybierz tryb terminu i strefę (domyślnie `Europe/Warsaw`). Pola pokazują godzinę w tej strefie, a zapis zachowuje moment UTC. Skróty ułatwiają utworzenie okna 1 godziny, 24 godzin lub 7 dni. Koniec musi być późniejszy od początku. Godzina nieistniejąca podczas wiosennej zmiany czasu jest błędem; powtarzająca się jesienią wymaga wyboru pierwszego albo drugiego wystąpienia. Datę importowaną bez `Z` lub offsetu trzeba potwierdzić w wybranej strefie. Poprawne dotychczasowe daty ISO zachowują swój moment. Błędne terminy blokują publikację i wejście, dlatego taki stary egzamin trzeba poprawić w Studio.

Okno dostępności jest otwarte od początku włącznie do końca wyłącznie. Dotyczy rozpoczęcia i wznowienia próby. Uczeń, który już rozwiązuje egzamin, może nadal zapisywać i oddać odpowiedzi zgodnie z osobnym limitem rozwiązywania. W trybie czasu na pytanie presety przy konkretnym zadaniu ustawiają wyłącznie jego limit; „Bez limitu” wyłącza zegar tego zadania. Brak indywidualnego limitu dziedziczy ustawienie zakładki **Czas**.

Po upływie czasu pytania pole i zatwierdzenie blokują się także na ostatnim zadaniu. Sam koniec czasu pytania nie oddaje automatycznie całego egzaminu. Tekst, którego nie udało się zsynchronizować przed terminem, pozostaje w lokalnej kopii; nie jest ponownie wysyłany jako odpowiedź po terminie i nie blokuje przejścia lub oddania pozostałych zadań.

W zakładce **Dostęp** ustaw **Tylko wybrane osoby**, wpisz co najmniej dwa znaki imienia, nazwiska, e-maila lub ID i kliknij znalezione konto. Wybrani pojawią się jako małe etykiety nad wyszukiwarką. Wyszukiwanie dociąga całą stronicowaną listę z Netlify Identity; przycisk **Wczytaj całą listę użytkowników** pozwala zrobić to od razu. Usunięcie etykiety odbiera przydział po ponownym opublikowaniu egzaminu. Pusta lista nie przejdzie walidacji. Osoba nadal potrzebuje aktywnej roli dostępu do kursu.

W trybie **Od razu po zatwierdzeniu** uczeń używa osobnego przycisku **Zatwierdź i sprawdź odpowiedź**. Po ujawnieniu prawidłowej odpowiedzi pole jest blokowane, a Function odrzuci również ręczną próbę późniejszego nadpisania. Tryb **Dopiero po zakończeniu całego testu** nie ujawnia klucza podczas aktywnej próby. Tryb **Nigdy — pełny wynik tylko dla administratora** pokazuje uczniowi tylko potwierdzenie zapisania próby; wynik i klucz pozostają w raporcie administratora.

### 35.5. Egzamin w Dashboardzie i lekcji

W Dashboard Builderze dodaj kartę **Egzamin**, wybierz repo i egzamin, ustaw opis oraz postęp, a następnie opublikuj dashboard. Uczeń zawsze otwiera wspólny Exam Player.

W Lesson Builderze dodaj klocek **Egzamin z biblioteki** i wybierz:

- opcjonalny;
- wymagane ukończenie;
- wymagane zaliczenie;
- wymagany minimalny wynik.

Lokalne minimum lekcji, np. 75%, nie zmienia globalnego progu egzaminu, np. 60%. Krok może być wyłączony z procentu lekcji i jednocześnie wymagany do przejścia — są to niezależne ustawienia. Lekcja przechowuje tylko `repositoryId` i `examId`, więc ten sam egzamin może być użyty w wielu lekcjach.

### 35.6. Próba ucznia

Po kliknięciu **Rozpocznij** serwer zapisuje zestaw i kolejność pytań, czas startu, ewentualny termin końca i numer próby. Zaznaczenie odpowiedzi działa natychmiast i jest buforowane lokalnie w bieżącej karcie oraz w IndexedDB, jeśli jest dostępne. Zmienione odpowiedzi trafiają na serwer mniej więcej co 15 sekund albo razem z przejściem, zatwierdzeniem pytania, jawnym zapisem lub oddaniem egzaminu. Duży zestaw jest dzielony na mniejsze paczki UTF-8. Nowe pytanie pojawia się od razu, natomiast Function potwierdza nawigację w tle i nadal sprawdza jej reguły. Odświeżenie strony odtwarza najnowszy stan serwerowy oraz niezapisany bufor tej karty, jeżeli konfiguracja pozwala wrócić. Bufor nie zawiera klucza odpowiedzi. Jeśli wymuszone zakończenie nastąpiło przed synchronizacją, uczeń może pobrać pełną lokalną kopię niezapisanych odpowiedzi jako JSON i przekazać ją prowadzącemu; nie jest ona automatycznie dopisywana do wyniku po terminie.

Jeśli administrator włączył informację natychmiastową, samo zaznaczenie lub autosave jeszcze niczego nie ujawnia. Dopiero zatwierdzenie konkretnego pytania zapisuje nieodwracalny stan tego pytania i pobiera z serwera ograniczoną informację zwrotną. Pozostałe pytania aktywnej próby nadal nie zawierają klucza.

Timer i punktacja są serwerowe. Przesunięcie zegara urządzenia, edycja HTML ani wysłanie własnego procentu nie zmienia wyniku. System nie zapisuje historii każdego kliknięcia ani każdego przejścia. Rejestruje cykl próby, ukrycie/powrót do karty, utratę/powrót aktywności okna, pełny ekran, utratę/powrót połączenia oraz pomocnicze alerty kopiowania, wklejania, menu i opuszczenia strony kursorem. Zdarzenia mają lokalną kolejkę, stabilne identyfikatory i ponawianie; logi nie konkurują o rewizję odpowiedzi. Raport pokazuje czas zaobserwowania zdarzenia, nawet jeśli dotarło ono później. Duży bufor odpowiedzi nie blokuje małego logu opuszczenia.

Zdarzenia mają charakter pomocniczy: utrata aktywności okna może wynikać z normalnego okna systemowego. Sam blur lub zmiana pełnego ekranu nie kończą próby. Zasada **Zakończ próbę po zgłoszeniu opuszczenia** dotyczy opuszczenia strony. Przeglądarka nie zawsze zgłasza nagłe zabicie procesu, a zablokowanie pamięci lokalnej ogranicza odzyskanie kolejki po zamknięciu. Event log nie jest pełnym proctoringiem.

`progressPercent` oznacza część egzaminu z zapisaną odpowiedzią, a `scorePercent` wynik merytoryczny. Samo otwarcie nie kończy egzaminu. Globalne wyłączenie pasków postępu nie wyłącza zapisu odpowiedzi, timerów ani wyników egzaminu.

### 35.7. Raporty i reset

W Exam Builderze otwórz egzamin i zakładkę **Raporty**. Najpierw zobaczysz zbiorcze metryki i kompaktową listę prób. Dopiero rozwinięcie konkretnej próby pobiera pytania, odpowiedzi ucznia, klucz, punkty, kolejność i event log. Analiza pytań pokazuje odsetek poprawnych/błędnych odpowiedzi, dystrybucję, częsty błędny dystraktor oraz ranking najłatwiejszych i najtrudniejszych.

W **Studio → Postępy i raporty → użytkownik → egzamin** rozwiń **Próby egzaminu, wyniki i czas**. Lista jest pobierana dopiero wtedy, więc raport użytkownika nie tworzy od razu ogromnej strony. Możesz zresetować pojedynczą próbę; wynik kursu zostanie przeliczony z pozostałych prób, a operacja pojawi się w audit logu.

Przed usunięciem egzaminu Builder sprawdza Dashboard i lekcje w wybranym repozytorium oraz pokazuje znalezione miejsca. Najpierw usuń lub zmień odwołania. Sam commit usuwający `exam.json` można odzyskać z historii Git, ale nie naprawia on automatycznie kart ani kroków lekcji.

### 35.8. Koszt i diagnostyka

Egzamin wykonuje więcej wywołań Functions niż zwykły materiał. Zmiany odpowiedzi są grupowane co około 15 sekund, a nawigacja, zatwierdzenie i oddanie przenoszą oczekujące odpowiedzi w tym samym żądaniu. Bardzo duże pakiety wymagają kilku zapisów przed końcową operacją. Dodatkowe autosave pojawiają się przy dłuższym pozostawaniu na pytaniu; logi, ilustracje i indywidualne zatwierdzenia też wymagają wywołań. Raporty korzystają z indeksów zamiast skanować cały magazyn. Wyłączenie centralnego postępu zatrzymuje procent kursu, lecz nie może zatrzymać przechowywania samej próby.

Najczęstsze problemy:

- `EXAM_NOT_PUBLISHED`: zapisałeś draft, ale nie kliknąłeś **Opublikuj**;
- `ATTEMPT_LIMIT_REACHED`: użytkownik wykorzystał limit; zresetuj właściwą próbę albo zmień konfigurację;
- `ATTEMPT_COOLDOWN`: nie minął wymagany odstęp;
- brak egzaminu na liście: sprawdź repozytorium i odśwież bibliotekę;
- brak obrazu: sprawdź ścieżkę względem katalogu egzaminu, format, wielkość i ALT;
- krok lekcji nadal zablokowany: sprawdź wymaganie lokalne, ostatni wynik oraz czy próba została zakończona;
- `EXAM_STORAGE_UNAVAILABLE`: sprawdź `NETLIFY_API_TOKEN`, `SITE_ID` i log Function;
- konflikt zapisu: druga karta ma nowszą rewizję; odśwież próbę, zamiast nadpisywać ją ręcznie.

Po wdrożeniu przetestuj pełny obieg na dwóch kontach: Dashboard → start → autosave → odświeżenie → wynik → raport, a potem Lekcja → egzamin niezaliczony → blokada oraz kolejna zaliczona próba → odblokowanie.

## 36. Bezpieczeństwo i ograniczenia

- Prywatne repo chroni pliki przed przypadkowym publicznym odczytem, ale kursant z dostępem musi otrzymać treść lekcji, aby ją zobaczyć.
- Maski PDF/YouTube utrudniają typowe kliknięcie lub pobranie, ale nie są DRM.
- Publiczne obrazy są dostępne dla każdego, kto zna ich adres.
- Prompt czatu jest pobierany serwerowo i nie jest wysyłany kursantowi jako konfiguracja.
- Każdy sekret przechowuj tylko po stronie Netlify Functions.
- Produkcja i testy powinny używać innych witryn Netlify, repo materiałów, tokenów oraz sandboxa Stripe.
- Tokeny ustawiaj z datą wygaśnięcia i regularnie je wymieniaj.
- Po odejściu administratora odbierz mu dostęp do GitHuba, Netlify, Google i Stripe.
- Włącz 2FA we wszystkich usługach.
- Nie publikuj danych osobowych kursantów w repozytoriach.

## 37. Lista przed uruchomieniem produkcji

- [ ] Mam dostęp do repozytorium aplikacji otrzymanego od właściciela.
- [ ] Netlify publikuje `public` i uruchamia `netlify/functions`.
- [ ] Identity jest włączone.
- [ ] Rejestracja ma właściwy tryb.
- [ ] Pierwszy administrator ma rolę `admin`.
- [ ] Prywatne repo materiałów ma `lessons`, `prompts` i `exams`.
- [ ] Token GitHub ma dostęp tylko do wybranych repo.
- [ ] `GITHUB_CONTENT_REPOSITORY` albo `GITHUB_CONTENT_REPOSITORIES` jest ustawione.
- [ ] Co najmniej jedna konfiguracja w **AI / Modele** przechodzi test albo działa awaryjny klucz ENV.
- [ ] `NETLIFY_API_TOKEN` należy do konta z dostępem do projektu.
- [ ] Stripe sandbox i webhook przechodzą test.
- [ ] Wszystkie formularze są widoczne.
- [ ] Zwykły kursant nie widzi narzędzi administratora.
- [ ] Wszystkie moduły używane w dashboardzie zostały otwarte.
- [ ] Wykonano test płatności i dostępu.
- [ ] `npm test` i `npm run build` przechodzą.
- [ ] Dashboard Builder opublikował katalog postępu, a ustawienia efektywne są zgodne z planem kursu.
- [ ] Dwa konta testowe nie mogą odczytać swoich wzajemnych postępów.
- [ ] Reset i ręczne oznaczenie ukończenia są widoczne w audit logu.
- [ ] Opublikowany egzamin przechodzi pełny test Dashboard → wynik → raport.
- [ ] Aktywna próba nie pokazuje klucza odpowiedzi, a dwa konta nie odczytują wzajemnych prób.
- [ ] Natychmiastowa odpowiedź ujawnia tylko zatwierdzone pytanie i nie pozwala go później zmienić.
- [ ] Wyszukiwarka odbiorców znajduje konto po imieniu, e-mailu i ID, a niewybrana osoba dostaje odmowę.
- [ ] Wymagany egzamin blokuje i odblokowuje krok lekcji zgodnie z wynikiem.
- [ ] Produkcyjne sekrety są ograniczone do Production.
- [ ] Utworzono kopię materiałów i zapisano procedurę odzyskania.

## 38. Limity, koszty i raporty AI

### 38.1. Pierwsza konfiguracja

1. Upewnij się, że Netlify ma `NETLIFY_API_TOKEN` z dostępem do bieżącej witryny oraz automatyczne `SITE_ID`.
2. W **Studio → Konfiguracja AI** utwórz konfigurację, zapisz klucz i sprawdź połączenie.
3. Otwórz **AI Limity**. Ustaw strefę czasową IANA, najczęściej `Europe/Warsaw`, walutę raportu oraz progi ostrzeżeń.
4. Wybierz warstwę. Puste pole oznacza brak limitu; `0` blokuje pierwsze żądanie w danym zakresie.
5. Kliknij **Zapisz wszystkie limity**. Reguły obowiązują od kolejnego requestu.

Możesz mieć jednocześnie np. 20 requestów/godzinę, 100/dzień i 1000/miesiąc. Żądanie przechodzi tylko wtedy, gdy spełnia wszystkie reguły globalne, użytkownika, modułu per użytkownik, dostawcy i konfiguracji. Tryb indywidualny:

- **Dziedzicz domyślne** — bierze domyślny limit użytkownika;
- **Własne limity** — używa tabeli konkretnego konta;
- **Bez limitu użytkownika** — pomija limity per-user, modułu i konfiguracji per-user, ale nadal respektuje limity globalne i dostawcy;
- **AI wyłączone** — serwer zwraca `AI_DISABLED_FOR_USER` bez kontaktu z providerem.

Limit modułu jest liczony per użytkownik. Wpisuj stabilne ID, np. `chat`, `aiGrader`, `aiForms` albo ID nowego modułu używane przez jego backend. Limit providera obejmuje cały ruch OpenAI albo Gemini. Dla `aiConfigId` dostępny jest limit globalny i osobny limit per-user.

### 38.2. Cennik i jawny fallback

W warstwie konfiguracji ustaw cenę tokenów wejścia i wyjścia za 1 000 000 tokenów. Nie kopiuj ceny „na zawsze”: zmieniaj ją po zmianie cennika dostawcy. Raport oznacza koszt jako szacowany. Limity kosztu wpisuje się w mikrojednostkach, czyli `1 000 000` odpowiada jednej jednostce wybranej waluty.

Fallback ustaw jawnie na konkretnej konfiguracji A, wskazując konfigurację B. Nie twórz pętli. Nieustawiony fallback oznacza brak przełączenia. Jeśli primary wykona provider call i dostanie `429`, awarię, błąd klucza albo brak modelu, ten call liczy się jako jeden request; fallback przechodzi własne limity i, jeśli zostanie wywołany, liczy się jako drugi.

### 38.3. Raport i reset

Raport dzień/tydzień/miesiąc pokazuje paski globalne, aktywnych użytkowników oraz tabele dostawców, modeli, konfiguracji, modułów i kont. **Szczegóły** użytkownika pokazują dzień, tydzień, miesiąc oraz rozbicie ruchu. **Wyzeruj** wymaga potwierdzenia, czyści tylko licznik tego konta i zapisuje operację w audycie; sumy globalne pozostają historycznie prawdziwe.

Jeżeli **Pokaż uczniowi własne limity** jest włączone, chat pokazuje użytkownikowi wyłącznie jego dzień i miesiąc. Parametr `userId` w adresie nie jest honorowany — serwer zawsze bierze ID z aktualnej kanonicznej sesji.

Najważniejsze komunikaty:

- `AI_*_LIMIT_REACHED` — wewnętrzny limit ChemDisk, HTTP 429;
- `AI_RATE_LIMITED` — limit po stronie providera;
- `AI_PROVIDER_ERROR` — awaria providera;
- `AI_INVALID_KEY` — klucz odrzucony;
- `AI_LIMIT_STORAGE_UNAVAILABLE` — brak bezpiecznej możliwości sprawdzenia limitu; request nie idzie do providera;
- `AI_USAGE_RECORD_FAILED` — provider został wywołany, ale bezpieczne domknięcie wpisu usage nie powiodło się.

### 38.4. Strona i wygląd

1. Otwórz **Studio → Strona i wygląd**. Jeden kafelek zastępuje wcześniejsze wejścia do edytora, logo/obrazów oraz publikacji strony.
2. W zakładce **Strona główna** wybierz sekcję i zmień tekst, obraz, przyciski lub kolejność. Przełącznik **Widoczna** ukrywa sekcję bez kasowania treści. Sprawdź podgląd komputera i telefonu.
3. W **Marka i kolory** ustaw logo, favicon, nazwę i SEO. Palety strony, panelu, Studio i konta pozostają niezależne.
4. W **Obrazy strony** przeglądaj pliki, dodawaj je z dysku, przez przeciąganie lub wklejenie i kopiuj linki. Sam upload w tym widoku nie zmienia logo ani obrazu sekcji. Aby przypisać obraz, użyj **Wybierz / wgraj** przy właściwym polu marki lub sekcji.
5. **Zapisz szkic** lub `Ctrl/Cmd+S` zachowuje pracę bez publikowania. Przełączanie zakładek zachowuje edycję, a podgląd strony nie pracuje w tle na innych zakładkach.
6. W **Publikacja** wybierz miejsce publikowania, pobierz JSON lub gotowy HTML, wczytaj kopię albo zmień źródło publicznego pliku i opcjonalne przekierowanie. Ustawienia źródła mają osobny przycisk zapisu i nie publikują treści szkicu.
7. **Opublikuj** po potwierdzeniu udostępnia bieżącą stronę. Po zmianie źródła edytor odświeża metadane publikacji bez kasowania szkicu; błąd odczytu wymaga ponowienia przed publikacją.

Biblioteka strony jest publiczna i oddzielona od prywatnych obrazów lekcji. Wyniki są stronicowane po 24, a wyszukiwanie obejmuje całą listę. Dawny panel `/members/module/studio/admin/?tab=landing` prowadzi teraz do tego samego edytora, do zakładki publikacji. Stary adres `?assets=1` otwiera zakładkę obrazów; `?palette=dashboard#appearance` nadal otwiera właściwą paletę.

W zakładce **Strona główna → Dodaj sekcję** wybierz **Treść**, **Obraz z opisem**, **Karty**, **Pytania i odpowiedzi** lub **Wezwanie do działania**. Nowa sekcja pojawi się po aktualnie wybranej. Możesz dodać do 24 własnych sekcji, przestawiać je strzałkami lub przeciąganiem, duplikować i usuwać po potwierdzeniu. Sześć dotychczasowych sekcji pozostaje dostępnych; odznacz **Widoczna**, aby je ukryć.

W sekcjach **Platforma** i **Jak zacząć** możesz zmieniać, dodawać, usuwać i przestawiać kafelki oraz kroki. Możesz też przypisać im obraz i przycisk. Kafelki dopasowują liczbę kolumn do szerokości ekranu. W kartach i FAQ użyj przycisku **Dodaj kartę / Dodaj pytanie**. Sekcja mieści do 12 pozycji. Wpisuj tekst bezpośrednio w polach, zmieniaj kolejność strzałkami i rozwijaj **Obraz i przycisk**, aby wybrać ilustrację z publicznej biblioteki lub dodać link. FAQ pokazuje odpowiedź po kliknięciu pytania. Własne sekcje mają układ wyśrodkowany lub tekst obok obrazu.

Menu wyróżnia aktualnie przeglądaną sekcję. **Zobacz więcej** prowadzi do kolejnej widocznej sekcji za banerem. Jeśli ukryjesz cennik lub główny przycisk baneru już do niego prowadzi, dodatkowy przycisk **Poznaj pakiety** znika. Sprawdzisz to również w podglądzie Studio.

W **Menu i odnośnik do sekcji** zaznacz **Pokaż w menu strony** i wpisz krótką nazwę. **Kopiuj odnośnik** pozwala podpiąć przycisk do tej sekcji. Po usunięciu sekcji sprawdź prowadzące do niej przyciski; edytor pokaże odwołania i zablokuje zapis błędnego linku, zamiast kierować go gdzie indziej. Import, odzyskiwanie i eksport zachowują własne sekcje. Maksymalny rozmiar konfiguracji to 2 MiB; przekroczenie limitu jest zgłaszane bez obcinania treści.

Strona publiczna najpierw ustala właściwą opublikowaną konfigurację, również tę zapisaną wcześniej w Netlify Blobs. W trakcie odczytu pokazuje neutralny komunikat, a potem docelową treść; domyślna strona nie miga przed opublikowaną. Przy problemie z odczytem użyj **Spróbuj ponownie**. **Zapisz szkic** nadal nie publikuje zmian — aby pokazać je odwiedzającym, użyj **Opublikuj**. **Oryginalny model 3D nadal uruchamia się automatycznie** po przygotowaniu treści. W sekcji **Start / Hero → Grafika na początku strony** możesz wybrać model obok tekstu albo na cały baner; można go zatrzymać lub wznowić. Nie blokuje on strony podczas pobierania. Cennik wczytuje się automatycznie po zbliżeniu do jego sekcji. Ustawienia ograniczenia animacji przeglądarki i marki nadal obowiązują.

Do biblioteki assetów dodaj w Netlify:

```dotenv
GITHUB_SITE_ASSETS_TOKEN=github_pat_TUTAJ_WKLEJ_TOKEN
GITHUB_SITE_ASSETS_REPOSITORY=TWOJ_LOGIN/publiczne-obrazy
GITHUB_SITE_ASSETS_REF=main
GITHUB_SITE_ASSETS_DIRECTORY=
```

Repozytorium obrazów wybierasz w konfiguracji; `Kuczis-Media/logo` jest jedynie starszą wartością domyślną dla GitHuba. Przy Gitei użyj `GITEA_SITE_ASSETS_REPOSITORY`, `GITEA_SITE_ASSETS_BRANCH`, `GITEA_SITE_ASSETS_DIRECTORY` oraz tokena dostawcy. Repozytorium musi być publiczne. Po zmianie konfiguracji wykonaj deploy; samo późniejsze dodanie obrazu nie wymaga deployu. Repozytorium obrazów może być inne niż miejsce publikowania JSON strony.

Nowy upload dostaje unikalną nazwę i adres przypięty do SHA commita: jsDelivr dla GitHuba albo wersjonowany adres raw dla Gitei. Przeglądarka pobiera publiczne logo, favicon i obrazy bezpośrednio pod tym adresem; Function obsługuje listowanie i upload w panelu administratora. Token dostawcy nie trafia do kodu strony. Wklejony adres `github.com/.../blob/...` albo `raw.githubusercontent.com/...` jest automatycznie przeliczany na jsDelivr.

Favicon i logo ustawiasz w **Marka i kolory**. Do wersjonowanych obrazów GitHuba edytor używa adresów z SHA commita, aby świeży upload nie trafiał do starego cache.

Edytor zachowuje lokalną kopię niezapisanego draftu, ostrzega przed zamknięciem karty i pozwala przywrócić ostatnią wersję opublikowaną. Serwer wykrywa zapis oparty na starej rewizji, więc druga sesja administratora nie nadpisze po cichu nowszej pracy.

Publiczny odczyt landingu ma krótki cache Netlify CDN z odświeżaniem w tle. Endpointy administratora pozostają bez cache, a obrazy nigdy nie są proxy'owane przez Function. Konfiguracja `node_bundler = "esbuild"` w `netlify.toml` zmniejsza paczki Functions i ich zimny start.

Obraz musi używać HTTPS albo ścieżki lokalnej `/...`. CTA przyjmuje kotwicę `#sekcja`, ścieżkę lokalną lub HTTPS. Edytor nie obsługuje wklejania HTML/JavaScript; tekst jest renderowany jako tekst. Szkic korzysta z `chemdisk-landing`, a publikację można skierować do Blobs lub publicznego repozytorium. Statyczne `public/index.html` pozostaje wersją awaryjną.

### 38.4.1. Generator pliku `.env`

Generator otworzysz z kafelka **Studio → Generator .env**. Przed pierwszym wdrożeniem uruchom w katalogu projektu `npm run setup` i otwórz wskazany adres lokalny — bez logowania do platformy. Pełny przewodnik: [SETUP.md](SETUP.md).

Kreator prowadzi przez pięć kroków: dostawca Git, repozytoria, Netlify, opcjonalne usługi i gotowe pliki. Wybierasz GitHub lub Gitea, wpisujesz adresy bibliotek i tokeny; lista `GITHUB_CONTENT_REPOSITORIES` albo `GITEA_CONTENT_REPOSITORIES` powstaje automatycznie. Każda biblioteka może mieć własną gałąź, katalog, token i status domyślnej.

- Importuj istniejący `.env`, także ze starszymi nazwami zmiennych pojedynczego repozytorium.
- Włącz potrzebne usługi: OpenAI, Gemini, Stripe oraz publiczne obrazy i stronę główną.
- Pobierz `platforma.env`, `repositories.json` i instrukcję `URUCHOMIENIE.md`. JSON zawiera nazwy zmiennych tokenów, bez ich wartości.
- Do Netlify importuj `platforma.env`; lokalnie zmień nazwę na `.env`. Generator wskazuje brakujące pola i blokuje eksport błędnej struktury repozytoriów.
- Edytor zmiennych pozwala dodać własne pola, a podgląd domyślnie maskuje sekrety.

Wpisane tokeny i klucze istnieją tylko w bieżącej karcie. Generator nie wysyła ich do serwera ani nie zapisuje w `localStorage`. Konfigurację zaimportuj w Netlify do **Project configuration → Environment variables**, wybierz właściwy kontekst i zakres obejmujący Functions, a następnie uruchom deploy. Pobranie plików nie tworzy repozytoriów i nie wdraża aplikacji.

### 38.5. Store'y Netlify Blobs dodane dla AI i landing page

- `chemdisk-ai-limit-config` — ustawienia, cenniki, fallbacki i audyt;
- `chemdisk-ai-usage` — agregaty, krótkie rezerwacje i ograniczony log szczegółowy;
- `chemdisk-landing` — osobny draft i opublikowany model strony.

Szkic serwerowy i publikacja bezpośrednio na platformie korzystają z Netlify Blobs, skonfigurowanego przez `NETLIFY_API_TOKEN` i `SITE_ID`. Publikacja do publicznego pliku Git może działać także bez Blobs; niezapisany szkic można wtedy zachować lokalnie lub wyeksportować. Biblioteka publicznych logo i obrazów wymaga publicznego repozytorium oraz tokenu wybranego dostawcy: `GITHUB_SITE_ASSETS_TOKEN` (z fallbackiem do `GITHUB_TOKEN`) albo `GITEA_SITE_ASSETS_TOKEN` (z fallbackiem do `GITEA_TOKEN`). Bez tej konfiguracji ręczne URL-e obrazów nadal działają, ale listowanie i upload są niedostępne. Klucze providerów AI nadal konfiguruj w panelu, a ENV traktuj jako migracyjny fallback.

## 39. Oficjalne źródła

- [Netlify — deploy z repozytorium](https://docs.netlify.com/start/quickstarts/deploy-from-repository/)
- [Netlify — zmienne środowiskowe](https://docs.netlify.com/build/environment-variables/get-started/)
- [Netlify — Identity](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/get-started/)
- [Netlify — rejestracja i zaproszenia](https://docs.netlify.com/manage/security/secure-access-to-sites/identity/registration-login/)
- [Netlify — tokeny użytkownika](https://docs.netlify.com/manage/accounts-and-billing/user-settings/)
- [Netlify — Forms](https://docs.netlify.com/manage/forms/submissions/)
- [Netlify — Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)
- [GitHub — nowe repozytorium](https://docs.github.com/en/repositories/creating-and-managing-repositories/creating-a-new-repository)
- [GitHub — fine-grained personal access tokens](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
- [Google — klucze Gemini API](https://ai.google.dev/gemini-api/docs/api-key)
- [Stripe — sandboxy](https://docs.stripe.com/sandboxes)
- [Stripe — klucze API](https://docs.stripe.com/keys)
- [Stripe — webhooki](https://docs.stripe.com/webhooks)
- [Stripe — karty testowe](https://docs.stripe.com/testing)
