# Pytania punktowane w Studio i w powtórkach

Audyt obejmuje dziewięć typów z listy, modele, tworzenie i edycję, pracę ucznia, ocenę oraz przepływ błędów do zeszytu. Pierwsza tabela opisuje stan po zmianach, druga kod sprzed zmian. Podstawą jest przegląd kodu oraz testy lokalne. Nie przeprowadzono 54 osobnych prób na urządzeniach.

## Pokrycie po zmianach

[PEŁNE] oznacza dostępną ścieżkę od utworzenia punktowanego pytania do ponownego rozwiązania w zeszycie, z uwzględnieniem uprawnień i ustawień wymienionych poniżej. W kolumnie zeszytu oceniam tworzenie testu z istniejących pytań, wyświetlenie, odpowiedź i ponowne ocenienie. Samodzielna edycja klucza przez ucznia w zeszycie jest [NIE DOTYCZY] we wszystkich wierszach. Klucz ustawia autor materiału źródłowego.

| Typ | Egzamin | Prezentacja | Lekcja | Quiz | Fiszki | Zeszyt błędów |
|---|---|---|---|---|---|---|
| ABCD, jedna | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| ABCD, wiele | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Prawda / Fałsz | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Krótka odpowiedź | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Kolejność z przeciąganiem | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Suwak z tolerancją | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Punkt na obrazku | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Łączenie w pary | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |
| Luki w tekście | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] | [PEŁNE] |

### Kiedy uczeń zobaczy punkty i błąd

- **Egzamin** zachowuje zasady podejść, terminów, nawigacji, publikacji wyników, dotychczasowe klucze, punktację częściową i kary. Suwak i wskazanie punktu dają wynik poprawny albo błędny, do którego stosowane są ustawienia egzaminu. Do zeszytu trafiają wyłącznie zadania dostępne w udostępnionych wynikach zakończonego podejścia. Serwer sprawdza widoczność dla wersji z podejścia i bieżącej wersji. Wyłączenie pokazywania własnych odpowiedzi może oznaczać brak treści pomyłki. Samo ukrycie klucza wyklucza powtórkę tego zadania.
- **Prezentacja i lekcja** pokazują punkty przy ocenianym zadaniu. Domyślna wartość to 1 pkt. Nadal działają wcześniejsze reguły przejścia dalej. Nie powstał nowy zbiorczy wynik zaliczenia lekcji ani prezentacji. Otwarte pytanie na slajdzie do samodzielnego omówienia jest poza tabelą.
- **Quiz** stosuje ustawioną wagę pytania. Dla zamkniętego quizu ocena jest lokalna, także gdy opublikowano klucz do ćwiczenia. Test mieszany z pytaniem otwartym korzysta ze sprawdzania na serwerze. To odrębna ścieżka od egzaminu.
- **Fiszki** oznaczają punktowane pytania w talii w kreatorze quizów. Na karcie widać wynik, a po ocenie powtórki zapisują się `lastPoints` i `maxPoints`. Algorytm wyznaczania następnego terminu działa jak wcześniej. Odwracanie zwykłej fiszki i odkrywanie masek polegają na samoocenie. Dla tych czynności punktacja jest [NIE DOTYCZY]. Doraźny test ABCD tworzony automatycznie z tekstu zwykłych fiszek nie ma oddzielnych trwałych pytań w zeszycie. Do zapisu tych pytań użyj kart punktowanych.
- **Zeszyt** wymaga włączonego modułu oraz dostępu do źródła. Zapis automatyczny zależy od preferencji dla quizów, lekcji, prezentacji, trudnych fiszek i wyników egzaminu. Działa też ręczny zapis. Aktualny wpis zachowuje ostatnią błędną odpowiedź po późniejszej poprawie. Starych, nadpisanych odpowiedzi nie da się odtworzyć. Ostatni błąd jest widoczny w szczegółach i po zakończeniu testu. Generator prywatnych pytań AI i importer CSV mają własne, węższe formaty. Test z istniejących wpisów obejmuje wszystkie dziewięć typów.

## Stan przed zmianami i różnice

W tej tabeli [BRAK] oznacza brak pełnoprawnego typu w modelu danego modułu, a więc także jego edytora, odpowiedzi i automatycznej oceny. [CZĘŚCIOWE] podaje brakującą część. Wpisy w zeszycie przechowywały ostatnią próbę. Poprawna odpowiedź mogła zastąpić treść poprzedniego błędu.

| Typ | Egzamin | Prezentacja | Lekcja | Quiz | Fiszki | Zeszyt błędów |
|---|---|---|---|---|---|---|
| ABCD, jedna | [PEŁNE] | [CZĘŚCIOWE – bez wagi] | [CZĘŚCIOWE – bez wagi] | [PEŁNE] | [CZĘŚCIOWE – bez wyniku w punktach] | [PEŁNE] |
| ABCD, wiele | [PEŁNE] | [CZĘŚCIOWE – bez wagi] | [BRAK] | [PEŁNE] | [CZĘŚCIOWE – bez wyniku w punktach] | [PEŁNE] |
| Prawda / Fałsz | [PEŁNE] | [CZĘŚCIOWE – tylko dwie opcje, bez wagi] | [CZĘŚCIOWE – szablon wyboru, bez wagi] | [PEŁNE] | [BRAK] | [PEŁNE] |
| Krótka odpowiedź | [PEŁNE] | [CZĘŚCIOWE – bez wagi] | [CZĘŚCIOWE – bez wagi] | [PEŁNE] | [CZĘŚCIOWE – bez wyniku w punktach] | [PEŁNE] |
| Kolejność | [CZĘŚCIOWE – tylko strzałki] | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [CZĘŚCIOWE – tylko z egzaminu, bez przeciągania] |
| Suwak | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [BRAK] |
| Punkt na obrazku | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [BRAK] |
| Łączenie w pary | [PEŁNE] | [BRAK] | [BRAK] | [BRAK] | [BRAK] | [PEŁNE] |
| Luki w tekście | [PEŁNE] | [BRAK] | [CZĘŚCIOWE – bez wagi] | [BRAK] | [BRAK] | [PEŁNE] |

Wcześniej zadanie liczbowe `number` przyjmowało wpisaną liczbę, a `image_occlusion` odsłaniało maski obrazka. Żadne nie sprawdzało gestu wskazania punktu. W lekcji kilka dopuszczonych odpowiedzi w `choice` nadal oznacza wybór jednej spośród akceptowanych. Dla kilku zaznaczeń służy `multiple_choice`.

## Identyfikatory, kontrolki i ocena

| Typ | Egzamin | Prezentacja | Lekcja | Quiz i talia | Ustawienie klucza i sprawdzenie |
|---|---|---|---|---|---|
| Jedna | `single_choice` | `single_choice` | `abcd`, `choice` | `single` | Zaznacz właściwą pozycję. Sprawdzany jest jeden wybór. |
| Wiele | `multiple_choice` | `multiple_choice` | `multiple_choice` | `multiple` | Zaznacz pola przy poprawnych opcjach. Poza egzaminem wymagany jest zgodny zbiór. |
| Prawda / Fałsz | `true_false` | `true_false` | `true_false` | `true_false` | Wybierz wartość logiczną. Zostają też wcześniejsze zestawy dwóch opcji. |
| Tekst | `short_text` | `short_text` | `text` | `text` | Dodaj warianty przyciskiem. Porównanie respektuje reguły modułu, np. wielkość liter lub tolerancję literówek. |
| Kolejność | `ordering` | `ordering` | `ordering` | `ordering` | Autor układa od góry do dołu, może odwrócić cały klucz. Uczeń przeciąga elementy lub używa strzałek. Ocena porównuje pozycje. |
| Suwak | `slider` | `slider` | `slider` | `slider` | Ustaw zakres, krok, cel i tolerancję. Dozwolona wartość musi leżeć na skali. Granica tolerancji jest wliczana. Środek skali można jawnie zatwierdzić. |
| Punkt | `hotspot` | `hotspot` | `hotspot` | `hotspot` | Wgraj obraz i kliknij cel. Pozycja i promień są w procentach. Sprawdzana jest odległość od celu w układzie 0–100 na obu osiach. |
| Pary | `matching` | `matching` | `matching` | `matching` | Wpisz po jednej parze w każdym wierszu. „Zmień połączenia” zamienia prawe strony. Uczeń klika dwa kafelki lub korzysta z list. |
| Luki | `fill_blanks` | `fill_blanks` | `fill_blanks`, `gaps`, `gaps-text` | `fill_blanks` | Wstaw lukę i dodaj jej warianty. Nowe luki ignorują wielkość liter i nadmiar spacji. Starsze zachowują własne ustawienia. |

Nowe wspólne zadania przewidują od 2 do 12 pozycji lub od 1 do 12 luk z maksymalnie 12 wariantami każda. Egzamin zachowuje własne ograniczenia dla dotychczasowych typów. Obraz celu jest kompresowany w przeglądarce i trafia do definicji pytania. Wejście to PNG, JPG lub WebP do 12 MB, a po kompresji obowiązuje limit 120 000 znaków na obraz i limit pliku materiału. Obraz celu nie wymaga zewnętrznego linku. Nie jest osobnym zasobem w menedżerze zdjęć.

## Gdzie w kodzie szukać definicji, edytorów i oceniania

W tabeli skróty ścieżek `studio/`, `lesson/`, `exam/`, `presentation/`, `quiz/`, `flashcards/` i `notebook/` odnoszą się do katalogu `public/members/module/`. Ścieżki z `app/`, `public/` i `netlify/` są względem katalogu repozytorium.

| Obszar | Model i edycja | Widok ucznia i ocena |
|---|---|---|
| Wspólne kontrolki | [scored-questions.js](public/assets/js/scored-questions.js) zawiera `labels`, listy typów dla modułów, `create`, `validate`, `editor` i `pairEditor`. [answer-fields.js](public/members/module/studio/answer-fields.js) obsługuje starsze klucze egzaminu i warianty tekstu. | W tym samym `scored-questions.js` są `control`, `mount`, `answered`, `evaluate`, `display` i `publicData`. React używa [scored.jsx](app/assessment/scored.jsx). Style znajdują się w [scored-questions.css](public/assets/css/scored-questions.css). |
| Egzamin i bank | [studio/exam-model.js](public/members/module/studio/exam-model.js) z `QUESTION_TYPES`, [studio/exam-builder.js](public/members/module/studio/exam-builder.js) z `questionTypeFields`, `studio/answer-fields.js` | [app/assessment/exam.jsx](app/assessment/exam.jsx), [exam/script.js](public/members/module/exam/script.js), [netlify/exam-common.js](netlify/exam-common.js) z `safeQuestion`, `gradeQuestion`, `resultForStudent`, [netlify/functions/exam.js](netlify/functions/exam.js) z `sanitizeAnswer` i zapisem podejścia |
| Prezentacja | [studio/presentation-model.js](public/members/module/studio/presentation-model.js) z `quizType`, [studio/presentation-builder.js](public/members/module/studio/presentation-builder.js) z `QUIZ_TYPES`, `renderQuizEditor` i `renderQuizProperties` | [presentation/script.js](public/members/module/presentation/script.js) wywołuje `gradeQuiz` i `evaluateQuiz` z modelu. [netlify/presentation-common.js](netlify/presentation-common.js) waliduje definicję. |
| Lekcja | [studio/lesson-model.js](public/members/module/studio/lesson-model.js) z `TASK_TYPES` i serializacją Markdown, [studio/lesson-source.js](public/members/module/studio/lesson-source.js), [studio/script.js](public/members/module/studio/script.js) z `renderLessonTaskInspector`, [app/studio/canvases.jsx](app/studio/canvases.jsx) | [lesson/lesson-parser.js](public/members/module/lesson/lesson-parser.js) z `parseTask` i `checkAnswer`, [lesson/script.js](public/members/module/lesson/script.js) z `renderTask`. Osobny klocek tldraw obsługuje [lesson-board.js](public/assets/js/lesson-board.js). |
| Quiz | [studio/quiz-model.js](public/members/module/studio/quiz-model.js) z `QUESTION_TYPES`, `createQuestion` i `score`, [studio/quiz-builder.js](public/members/module/studio/quiz-builder.js), [app/studio/builders.jsx](app/studio/builders.jsx) | [app/assessment/quiz.jsx](app/assessment/quiz.jsx), [quiz/script.js](public/members/module/quiz/script.js), [quiz-practice.js](public/assets/js/quiz-practice.js) z `TYPES`, `compare` i `evaluate`, [netlify/quiz-common.js](netlify/quiz-common.js), [netlify/functions/quiz.js](netlify/functions/quiz.js) |
| Fiszki | Model quizu z `mode: deck` i `DECK_TYPES` w `quiz-practice.js`. Lista i szczegóły w [flashcards/script.js](public/members/module/flashcards/script.js) i [quiz-flashcards.js](public/assets/js/quiz-flashcards.js). | `practiceCard`, [study-view.js](public/assets/js/study-view.js), [study-client.js](public/assets/js/study-client.js), [study-scheduler.js](public/assets/js/study-scheduler.js) i [netlify/study-progress.js](netlify/study-progress.js) |
| Zeszyt | [notebook-model.js](public/assets/js/notebook-model.js), [notebook-client.js](public/assets/js/notebook-client.js) z `rate`, [netlify/notebook.js](netlify/notebook.js) z `lastWrong`, [netlify/notebook-source.js](netlify/notebook-source.js) z kontrolą źródła i `examItem` | [notebook/script.js](public/members/module/notebook/script.js), [notebook/player.js](public/members/module/notebook/player.js) z `gradeLocal`, [netlify/notebook-training.js](netlify/notebook-training.js) z `grade` dla egzaminów |
| Import oraz przykłady | [studio/material-source.js](public/members/module/studio/material-source.js), [studio/source-guides.js](public/members/module/studio/source-guides.js) oraz `studio/guide-lesson.js`, `studio/guide-presentation.js`, `studio/guide-quiz.js` i `studio/guide-exam.js` | [Przykładowa lekcja](Examples/lessons/lekcja-chemia-organiczna.md) i [instrukcja tablicy](readme.md#tablica-na-slajdzie-w-lekcji) |

## Plan ujednolicenia i zgodność danych

1. **Zachować starsze formaty.** Wykonano. Nazwy `single`, `single_choice`, `abcd` itp. są czytane przez dotychczasowe moduły. Dotychczasowych plików nie trzeba przepisywać.
2. **Wydzielić wspólne kontrolki, sprawdzanie odpowiedzi i widok wyniku.** Wykonano dla nowych typów. Definicje używają pola `interaction`, a lekcje w Markdown pola `interaction_json`. Obiekty pytań i kontenery pozostają w formacie właściciela.
3. **Podłączyć kreatory i odtwarzacze.** Wykonano. Wspólne kontrolki mają przyciski i pola formularza. Kierunek kolejności wyznacza autor. Klucze istniejących egzaminów nadal opierają się na identyfikatorach. Nowa tablica nie zmienia oceny, a historyczne bloki bez `board_mode` pozostają odnośnikami.
4. **Oddzielić odpowiedź od klucza egzaminu.** Wykonano. Suwak udostępnia zakres i krok, obraz udostępnia ilustrację oraz opis. Ocena następuje na serwerze. Przesuwanie elementów nie zmienia identyfikatorów. Zamiana par w Studio przenosi również obrazy prawej strony.
5. **Powiązać zapis pomyłki i powtórkę.** Wykonano. Zeszyt zachowuje ostatnią błędną odpowiedź niezależnie od bieżącej. Powtórki pobierają aktualny materiał lub uprawnioną wersję z podejścia egzaminacyjnego. Przy zmianie sensu pytania lub kolejności klucza autor powinien utworzyć nowe pytanie z nowym identyfikatorem. W ćwiczeniach poza egzaminem historyczne odpowiedzi oparte na indeksach mogą inaczej wyglądać po podmianie materiału.
6. **Sprawdzić zgodność przed publikacją.** Lokalnie wykonano kompilację i testy automatyczne. Następny etap na środowisku testowym obejmuje przeciąganie na ekranie dotykowym, pisanie rysikiem w tldraw, odświeżenie próby z konta ucznia i kontrolę widoczności przy wyłączonych wynikach. Nie wprowadzano migracji w produkcji.

## Weryfikacja

`npm run build` skompilowało interfejs i zaliczyło 1521 testów bez pominięć. To liczba dla całego repozytorium. `git diff --check` nie zgłosiło błędów.

- [scored-questions.test.js](tests/scored-questions.test.js) sprawdza poprawne, błędne i niepełne odpowiedzi, granice tolerancji, gesty, warianty, edycję i powtórkę w zeszycie.
- [platform-react.test.js](tests/platform-react.test.js) obejmuje edytory Studio, blokady egzaminu, ponowienie quizu w obu widokach i podgląd tldraw.
- [exam-engine.test.js](tests/exam-engine.test.js) przechodzi od rozpoczęcia przez zapis paczki odpowiedzi po ocenę na serwerze. [study-progress.test.js](tests/study-progress.test.js) sprawdza zapis punktów i ocen powtórek.
- [notebook.test.js](tests/notebook.test.js) sprawdza zapis błędu i późniejszej poprawy oraz dostęp do egzaminu. [material-source.test.js](tests/material-source.test.js) sprawdza eksport i ponowny import.
- [lesson-ai-help-ui.test.js](tests/lesson-ai-help-ui.test.js) obejmuje wysłanie błędu i poprawy z lekcji oraz otwieranie, ukrywanie i ponowne użycie ramki. [presentation-player.test.js](tests/presentation-player.test.js) obejmuje blokadę przejścia przy niepoprawnym wyniku suwaka.
- Testy interfejsu korzystają z JSDOM i kontrolowanych danych. Testy tldraw weryfikują zachowanie ramki, bez uruchamiania rysowania w obcym dokumencie.
