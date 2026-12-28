# Zeszyt błędów — stan na 28 grudnia 2026

## Gdzie wejść

- Po publikacji kursant znajdzie **Zeszyt błędów** w swoim panelu oraz pod `/members/module/notebook/`.
- Administrator znajdzie **Studio → Zarządzanie → Zeszyt błędów** pod `/members/module/studio/notebook/`. Zmienia **Dostęp do zeszytu** i klika **Zapisz zmiany**. Po wyłączeniu dane pozostają w magazynie. **Pokaż kafelek** oddzielnie steruje widocznością skrótu. Kartę można umieścić w wybranym dziale edytora panelu.
- Moduł i skrót są domyślnie włączone. Zbieranie konkretnych błędów wymaga wyboru kursanta. Generowanie AI jest domyślnie wyłączone. Administrator może ustawić role, zakres kursów, dostępność funkcji, cel dzienny, instrukcję i limit pytań na zestaw.
- [Instrukcja obsługi](instrukcja.md#zeszyt-błędów) i [opis techniczny](readme.md#zeszyt-błędów).

## Zrealizowane funkcje i pliki

- `public/members/module/notebook/{index.html,script.js,player.js,style.css}` obejmują widoki kursanta, liczby i filtry, listę oraz kafelki, wyszukiwanie bez polskich znaków, wybór między stronami, notatki z przyczyną błędu, prywatne zestawy, statystyki, plan przed egzaminem, odtwarzanie, samoocenę, testy, symulację, zegary, wznawianie, historię i AI.
- `public/members/module/studio/notebook/{index.html,script.js,style.css}` oraz `public/members/module/studio/{index.html,script.js,dashboard-model.js,navigation.js,tool-picker.js}` zawierają ustawienia, nawigację i edytor karty. `public/members/{index.html,dashboard.js,dashboard-parser.js}` odpowiadają za widoczność i powiązania z materiałami.
- `public/assets/js/{notebook-model.js,notebook-client.js,study-search.js,study-client.js,study-view.js}` oraz `public/assets/css/notebook-links.css` obsługują wspólny model, synchronizację, przyciski i migrację.
- `public/members/module/{lesson,presentation,quiz,flashcards,exam}/{index.html,script.js}`, `app/assessment/{exam,quiz}.jsx` oraz `scripts/build-dashboard.cjs` integrują odtwarzacze i widoki wyników. Budowanie zachowuje UTF-8. Quizy z oceną odroczoną przekazują aktualny wynik po jego otwarciu lub odświeżeniu.
- `netlify/functions/notebook.js` kontroluje sesję i konto, `netlify/notebook.js` zarządza konfiguracją i zapisami, `netlify/notebook-source.js` sprawdza aktualny dostęp i odtwarza źródło, a `netlify/notebook-training.js` obsługuje sprawdzanie odpowiedzi, AI i walidację generowanych zestawów.
- Testy obejmują `tests/notebook.test.js`, `tests/dashboard-navigation.test.js`, `tests/static-integration.test.js` i `tests/studio-tool-visuals.test.js`.

## Architektura i model v1

Dane zapisuje Netlify Blobs w `chemdisk-progress` przy użyciu istniejących zmiennych `SITE_ID` i `NETLIFY_API_TOKEN`. Konfiguracja ma klucz `config/notebook-v1`. Serwer wyznacza prefiks `notebook/v1/<base64url(userId)>/` na podstawie zweryfikowanego konta.

| Ścieżka w obrębie konta | Zawartość |
| --- | --- |
| `items/00…63` | Wpisy pogrupowane według materiału, metadane do wyszukiwania, wersja źródła, ograniczenia dostępu, prywatna notatka, liczniki, termin, oceny z ostatnich 40 powtórek, ostatnia odpowiedź, oznaczenia usunięcia i identyfikatory operacji do deduplikacji |
| `sets/<id>` | Nazwa, kolor, opis, kolejność kluczy |
| `sessions/<id>` | Pytania jako klucze, odpowiedzi, wyniki, flagi, czasy, termin bieżącego pytania, opcje i pozycja |
| `history/00…63` | Skróty sesji bez pełnych odpowiedzi |
| `plan` i `preferences` | Cel i data egzaminu, zestawy, odstępy, zasady automatycznego zapisu |
| `generated/<id>` | Prywatna, sprawdzona struktura quizu AI i referencje do źródeł |

Klucz materiału wiąże rodzaj, repozytorium i plik z identyfikatorem kroku lub pytania, częścią i numerem wystąpienia. Próba egzaminacyjna jest w referencji. Zapis działa warunkowo z etagami. Własne pole notatki i oznaczenia mają znaczniki wersji. Klient przechowuje oczekujące operacje w `localStorage` osobno dla każdego konta i powiadamia karty przez `BroadcastChannel`. Przy pierwszym wejściu importuje zakładki `chem.bookmarks.v1:` z danego urządzenia. Sesje treningowe mają własny stan harmonogramu. Nie dopisują prób egzaminacyjnych ani zmian do oficjalnych wyników lub talii.

Lista wyświetla po 24 wpisy. Indeks jest pobierany porcjami, pełny element dopiero przy otwarciu. Miniatury korzystają ze źródłowych bibliotek, z obsługą oryginału przy braku miniatury. Podgląd prezentacji montuje tylko jeden slajd. Dostęp do wyników egzaminu sprawdzany jest według aktualnej konfiguracji i zapisanej wersji próby. Do AI przekazywany jest dozwolony kontekst autora i materiału, notatka tylko za zgodą kursanta. Generowanie wymaga potwierdzenia.

## Weryfikacja

- `npm run build` zakończyło się pomyślnie. Wszystkie 1481 testów przeszło, bez pominiętych testów. `git diff --check` nie zgłosił błędów.
- `node scripts/run-tests.cjs tests/notebook.test.js` przeszedł 17 testów. Obejmują m.in. konflikty edycji, ponowienie po utracie sieci, izolację kont, aktywne i ukryte egzaminy, usunięcie materiału, reset postępów, zmianę kolejności, pełne 8000 znaków odpowiedzi, ocenę odroczoną i sprawdzenie uprawnień do źródeł AI.
- Lokalny Chrome z uruchomioną funkcją, testowym kontem Identity, repozytorium i magazynem w pamięci. Sprawdzone szerokości 320, 375, 390, 430, 768, 1024, 1280, 1440 i 1920 px, łącznie oba motywy. Sprawdzono włączanie i wyłączanie, skrót domyślny i własny, zapisy z materiałów, błąd automatyczny, miniaturę i zastępczy oryginał, powiększenie, filtrowanie, zestaw, odświeżenie testu i wynik.
- Dodatkowy przebieg ze zwykłą rolą kursanta, dwiema sesjami przeglądarki, zamknięciem notatki przez Gotowe i Escape, wyborem „Nie wiem” i limitem po wznowieniu. Mieszany test z dwóch quizów, lekcji, prezentacji i zakończonego egzaminu uzyskał 5/5 poprawnych odpowiedzi. Przeszła też ośmioelementowa powtórka.
- Pomiar kontrolny dla 10 000 sztucznych wpisów w Chrome przy lokalnych odpowiedziach dał 248 ms do pierwszej strony, 11 wywołań funkcji zeszytu, 24 elementy listy w DOM, około 22,4 MiB zajętej sterty JS i 180 ms do pokazania wyniku wyszukiwania z opóźnieniem pola. Wybrano 5000 wyników. Rzeczywiste czasy będą zależeć od sieci, katalogu i konfiguracji magazynu.

## Ograniczenia i kolejne kroki

1. Nie wykonano wdrożenia. Sprawdzić na testowej witrynie z prawdziwymi rolami, dostępem do Blobs, Git i włączonym zapisem postępów. Zweryfikować scenariusze z realnym opóźnieniem sieci między zmianą kroku i zapisem. Podgląd kroków za blokadą wymaga postępu widocznego dla serwera.
2. AI przetestowano z podstawionym dostawcą. Przed włączeniem generowania w produkcji warto sprawdzić ustawiony model, instrukcje, limity i obsługę obrazów. Generowanie obejmuje do 10 źródeł i do 20 pytań. Pytania otwarte wygenerowane do samooceny nie mają klucza nauczyciela. Egzaminy dopuszczają tylko zakończone, udostępnione zadania z widocznym rozwiązaniem, z wyłączeniem otwartych.
3. Po zmianie ścieżki, repozytorium lub automatycznie wyliczonego ID starego kroku potrzebne może być ponowne przypięcie. Warto rozważyć jawne mapowanie przeniesionych materiałów w Studio. Nie ma zgadywania źródeł po tytule. Po zmianie rewizji, dla egzaminów i materiałów AI lista używa ostrożnych nazw zastępczych. Wyszukiwarka obejmuje metadane, notatki i indeksowany fragment treści do 650 znaków. Podgląd lekcji upraszcza układ i część osadzonych narzędzi. Pełny widok jest pod odnośnikiem do źródła.
4. Przy dużych kontach zmierzyć czas pobierania indeksów ze zdalnego magazynu. Klient nadal pobiera kompletny indeks wpisów, zestawy i streszczenia historii w porcjach. Limit pojedynczej sesji to 2,5 MB. Kolejka offline zależy od miejsca w przeglądarce. Nie ma pełnego odtwarzania offline ani scalania równoczesnej edycji tekstu tej samej notatki.
5. Przy kontynuacji sprawdzić `git status --short`, uruchomić testy modułu i `npm run build`. Testy automatyczne są w repozytorium. Scenariusze Chrome były lokalnymi kontrolami z tymczasowymi danymi. Nie przetestowano fizycznego telefonu, wszystkich osadzeń, każdego typu zadania w przeglądarce ani każdej kombinacji motywu i rozdzielczości.
