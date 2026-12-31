ChemSourceGuides.register('exam', api => {
  const img = alt => ({ref:'',alt});
  const options = (...texts) => texts.map((text,i) => ({answerId:'o'+i,text}));
  const questions = [
    { type:'single_choice',prompt:'Wskaż wodę.',options:options('H₂O','CO₂','O₂'),correctAnswerIds:['o0'],explanation:'Woda składa się z wodoru i tlenu.' },
    { type:'multiple_choice',prompt:'Wybierz stany skupienia wody w opisie.',sourceText:'W szklance znajduje się lód i ciekła woda.',options:options('Stały','Ciekły','Plazma'),correctAnswerIds:['o0','o1'],points:2,negativePoints:0.25,images:[img('Szklanka z wodą i pływającymi kostkami lodu')] },
    { type:'true_false',prompt:'Cząsteczka wody zawiera dwa atomy tlenu.',options:options('Prawda','Fałsz'),correctAnswerIds:['o1'] },
    { type:'short_text',prompt:'Nazwij przemianę gazu w ciecz.',acceptedAnswers:['skraplanie','kondensacja'],caseInsensitive:true },
    { type:'number',prompt:'Podaj liczbę moli w 36 g wody. Przyjmij $M=18$ g/mol.',correctNumber:2,tolerance:0.01,timeLimitSeconds:90 },
    { type:'matching',prompt:'Połącz nazwy z oznaczeniami.',pairs:[{pairId:'p1',left:'Wodór',right:'H'},{pairId:'p2',left:'Tlen',right:'O'}] },
    { type:'ordering',prompt:'Ułóż etapy ogrzewania od lodu do pary.',items:[{itemId:'gaz',text:'Para'},{itemId:'lod',text:'Lód'},{itemId:'ciecz',text:'Woda ciekła'}],correctOrder:['lod','ciecz','gaz'] },
    { type:'fill_blanks',prompt:'Wpisz nazwy przemian.',template:'Lód przechodzi w wodę przez {{pierwsza}}, a woda w lód przez {{druga}}.',
      blanks:[{blankId:'pierwsza',acceptedAnswers:['topnienie']},{blankId:'druga',acceptedAnswers:['krzepnięcie','zamarzanie']}] },
    ...ChemSourceGuides.tasks('exam'),
    { type:'open_answer',prompt:'**Uzasadnij**, dlaczego chłodna szyba pokrywa się kroplami.',
      promptFormat:{font:'serif',size:'large',color:'#154e51'},gradingMode:'ai',points:2,answerKey:'Para wodna w powietrzu ochładza się przy szybie i skrapla po osiągnięciu punktu rosy.',
      aiInstruction:'1 punkt za ochłodzenie, 1 za powiązanie ze skraplaniem pary wodnej.',timeLimitSeconds:240 }
  ].map((q,i) => ({questionId:'q'+(i+1),categories:[i<4?'podstawy':'zastosowania'],...q}));
  questions[1].options[0].images = [img('Kostka lodu na jasnym tle')];
  const basic = api.createExam({examId:'woda',metadata:{name:'Woda'},questions:[questions[0]]});
  const advanced = api.createExam({
    examId:'woda',metadata:{name:'Woda i jej przemiany',description:'Sprawdzenie wiedzy z działu o wodzie.',instruction:'Czytaj uważnie. W pytaniach wielokrotnych zaznacz wszystkie poprawne warianty.',
      tags:['chemia'],categories:['podstawy','zastosowania'],passThreshold:65,afterFinishMessage:'Sprawdź, czy wszystkie odpowiedzi otwarte zostały ocenione.'},
    availability:{mode:'range',timeZone:'Europe/Warsaw',from:'2030-03-04T08:00:00Z',until:'2030-03-04T12:00:00Z'},
    display:{mode:'page',questionsPerPage:3},navigation:{allowFlagging:true},
    timing:{mode:'exam',limitSeconds:1800},randomization:{questionOrder:true,answerOrder:true,totalQuestions:9,categoryQuotas:[{category:'podstawy',count:4}]},
    scoring:{equalPoints:false,partialPoints:true,negativePointsEnabled:true,defaultNegativePoints:0.1,multipleChoiceStrategy:'correct_minus_incorrect'},
    attempts:{mode:'limited',maxAttempts:2,cooldownSeconds:900,resultStrategy:'best'},
    security:{leavePolicy:'warn'},resultVisibility:{feedbackMode:'after_submit',explanations:true,points:true,ownAnswers:true},questions
  });
  return { reference:`## Definicja egzaminu • wersja ${basic.version}
Tworzysz wyłącznie definicję dydaktyczną. Nie dołączaj prób, ocen, sesji, zdarzeń, tożsamości, list uczestników, wiadomości ani raportów. To plik dla uprawnionego autora. Zawiera poprawne odpowiedzi, więc nigdy nie udostępniaj go zdającym. Studio odtwarza widok ucznia z osobnej wersji. Nie proponuj przesyłania do czatu prawdziwych danych zdających.
Wymagaj version 1 (liczba), metadata jako obiektu, questions jako tablicy do 500 własnych zadań. examId np. "woda". status na poziomie głównym draft (domyślnie) lub published, do generowania wyłącznie draft. W sumie co najmniej jedno pytanie. questionRefs opcjonalna tablica do 500 unikalnych tekstowych questionId obecnych w banku tego repozytorium. Dołączane po własnych pytaniach. Zmiana banku wpływa na korzystające egzaminy. Nie wpisuj obiektów ani pliku banku zamiast ID. Gdy nie znasz banku, pomiń pole. Zachowuj poprzednie powiązania. Żadnego powtórzenia ID między questions i questionRefs.
metadata.name wymagany wiersz 1–180, description do 5000, instruction do 10000 (oba puste), beforeStartMessage i afterFinishMessage do 5000, wartości domyślne pokazuje prosty plik. passThreshold liczba 0–100% (60). tags i categories listy do 30 unikalnych tekstów po 80, domyślnie []. Kategorie służą grupowaniu i losowaniu. Nie istnieje pole sections, nagłówek części można umieścić w sourceText. Nie uzależniaj pytania od sąsiedniego przy losowaniu.
metadata.cover domyślnie null lub pojedynczy obiekt obrazu. Obraz w dowolnym miejscu ma ref (tekst do 240), alt (wiersz do 300) oraz opcjonalne repositoryId. Dla ilustracji do dodania podaj {"ref":"","alt":"Widok szklanki z lodem z boku"}. Autor uzupełni ją w bibliotece, układ odpowiada polu docelowemu. Dla istniejących plików zachowaj referencje z photos/, bank-photos/ albo assets/shared/, bez przechodzenia do katalogu nadrzędnego. Nigdy nie twórz odsyłaczy do cudzych folderów. Tablice obrazów domyślnie puste. Przy opcjach, po każdej stronie pary i przy elemencie kolejności co najwyżej 4 ilustracje.

### Ustawienia opcjonalne
Prosty przykład jest równocześnie zapisem wartości domyślnych wszystkich sekcji. Przełączniki mają typ boolean. Liczby czasowe i liczności to liczby całkowite.
- availability.mode always (bez terminów), from (od), until (do) lub range (przedział). from i until domyślnie null, aktywne granice wymagają ISO 8601 z Z albo przesunięciem UTC. Koniec później niż początek. timeZone poprawna strefa IANA (Europe/Warsaw). Przelicz zmianę czasu. Nie wysyłaj daty lokalnej bez strefy. audienceMode all lub selected wymaga w tym drugim przypadku istniejących uczestników w userIds. Nie generuj danych osobowych. W pliku nowym pomiń ustawienia odbiorców, skonfiguruje je prowadzący w Studio. Import zachowuje grupę odbiorców. Nie kopiuj dat demonstracyjnych bez polecenia.
- display.mode one, page lub all. questionsPerPage 1–100 (1) dla page. navigation.allowBack wstecz, allowFreeNavigation dowolny wybór, allowSkip pomijanie, requireAnswerBeforeNext obowiązkowa odpowiedź przed przejściem, allowFlagging zaznaczenie do powrotu. Wszystkie true poza requireAnswerBeforeNext. Dla liniowej ścieżki wyłącz dowolne skoki i pomijanie. Nie obiecuj powrotu przy allowBack false.
- timing.mode none, exam lub question. limitSeconds 1–2592000 (3600) dotyczy całej próby. questionLimitSeconds 1–86400 (120) dotyczy pytania. display countdown odlicza w dół, countup w górę, hidden ukrywa zegar, limit nadal działa. W question licznik startuje po pokazaniu pytania, także dla kilku na stronie. Zalecane one. Na pytaniu timeLimitSeconds null dziedziczy, 0 wyłącza limit, 1–86400 zastępuje.
- randomization.questionOrder i answerOrder false mieszają po włączeniu kolejność pytań i wariantów. totalQuestions null oznacza wszystkie, inaczej 1–500. categoryQuotas do 50 obiektów {category: tekst 1–80, count: liczba 1–500}, domyślnie []. Każda kategoria raz, suma do totalQuestions. Używaj dokładnych nazw z pytania i zapewnij pokrycie. Losowanie najpierw wybiera przydziały bez powtórzeń, potem uzupełnia pulę. Bez questionOrder wybrany zestaw zachowuje kolejność autora.
- scoring.equalPoints true narzuca defaultPoints (1). Przy false liczą się points z pytań. Wszystkie wartości punktowe 0–10000. negativePointsEnabled false aktywuje po włączeniu karę negativePoints lub defaultNegativePoints (0) gdy pytanie ma zero. Kara tylko za podjętą błędną odpowiedź z zerową częścią punktów. partialPoints false daje pełne albo zero. Po włączeniu matching, ordering i fill_blanks przyznają ułamek za trafne pary, pozycje i luki. multipleChoiceStrategy all_or_nothing wymaga identycznego zbioru. Przy partialPoints strategia per_option liczy odsetek poprawnych decyzji łącznie z niewybranymi dystraktorami. correct_minus_incorrect dzieli różnicę trafień i błędnych zaznaczeń przez liczbę poprawnych opcji, minimum zero.
- attempts.mode one, limited lub unlimited. maxAttempts 1–1000 (1) dla limited. cooldownSeconds 0–31536000 (0) pomiędzy próbami. resultStrategy best, first, last lub average wybiera wynik najlepszy, pierwszy, ostatni lub średnią.
- security.leavePolicy allow_resume pozwala wznowić, warn ostrzega, log rejestruje opuszczenie, end_attempt kończy próbę po wykrytym wyjściu. Nie gwarantuj wykrywania wszystkich zdarzeń przeglądarki. Uzgodnij restrykcje z autorem.
- resultVisibility.feedbackMode immediate natychmiast, after_submit po wysłaniu, never bez automatycznego pokazania klucza. Ustaw jawnie. studentResultVisible (true) steruje podsumowaniem. scorePercent true, points false, passFail true, ownAnswers false, explanations false, time true. correctAnswers i errors są automatycznie true dla immediate i after_submit. Przy never ustaw obydwa false, jeśli odpowiedzi mają być ukryte. Nie wstawiaj klucza do komunikatów startu ani końca.

### Pytania
Podaj unikalny questionId, wymagany type z ${api.QUESTION_TYPES.join(', ')}, prompt do 10000 (można pominąć przy fill_blanks z template). Używaj **pogrubienia**, *kursywy*, __podkreślenia__, ^góry^, ~dołu~, wzorów "$\\\\frac{1}{2}$", "$\\\\ce{H2O}$". promptFormat to opcjonalny obiekt, color pusty lub #RRGGBB, align left/center/right/justify, font sans/serif/mono/arial, size normal/small/large/xlarge, bold false. sourceText wprowadzenie do 20000, domyślnie puste. Niepuste włącza splitScreen (domyślnie false), oddzielając źródło od polecenia. images do 12 obrazów. tags do 20, categories do 12, unikalne wiersze po 80. points 1, negativePoints 0, timeLimitSeconds null. explanation do 10000 służy omówieniu. ID opcji, par, pozycji i luk unikalne w obrębie zadania.
- single_choice wymaga options (2–30 obiektów z answerId, text do 1000 i opcjonalnie images) oraz correctAnswerIds jako tablicy z dokładnie jednym istniejącym ID. Opcja musi mieć tekst lub obraz. Nie używaj indeksów.
- multiple_choice jak wyżej z jednym lub kilkoma różnymi ID w correctAnswerIds. Sprawdź każdy dystraktor przy strategii częściowej.
- true_false dwie opcje Prawda i Fałsz, jedno ID w correctAnswerIds. Używaj zdań bez podwójnego przeczenia.
- short_text wymaga acceptedAnswers (1–100 niepustych wierszy do 2000), caseInsensitive true, normalizacja NFKC i spacji. Dodaj dopuszczalne synonimy. Nie ma tolerancji literówek.
- number wymaga correctNumber jako skończonej liczby. tolerance domyślnie 0, nieujemna do 9007199254740991, błąd bezwzględny mniejszy lub równy tolerancji zalicza. Jednostkę podaj w poleceniu.
- matching wymaga pairs (2–30 obiektów). Każdy pairId wiąże właściwe left z right (teksty do 1000). Możesz dodać leftImages i rightImages. Każda strona potrzebuje tekstu lub obrazu. Włącz answerOrder, by rozdzielić poprawne pary.
- ordering wymaga items (2–40 obiektów z itemId, text do 1000 lub images) i correctOrder (dokładna permutacja wszystkich itemId od pierwszego do ostatniego).
- fill_blanks wymaga template do 10000 ze znacznikami {{id}} i blanks (1–50 definicji, jedna na znacznik w tej samej kolejności). Podaj blankId, acceptedAnswers (1–50 tekstów po 1000) i opcjonalne caseInsensitive true. Zachowaj identyczne nazwy i kolejność.
- open_answer wymaga gradingMode ai (domyślnie), manual lub ungraded. answerKey do 10000 wymagany przy ai. aiInstruction do 2000 rozkłada punkty na kryteria. multiline true dopuszcza wiele linii. Manualne sprawdzanie pozostawia wynik do decyzji prowadzącego, ungraded poza punktacją. W przypadku braku skonfigurowanego AI nie zakładaj automatycznej oceny. Nie obiecuj oceny tekstu przekraczającego limit 8000 znaków asystenta. Nie dodawaj ocen ani historii do definicji.
Częste błędy to correct jako boolean przy opcji zamiast correctAnswerIds, ID spoza banku, przypadkowe pokazywanie klucza przy wielu próbach oraz mylenie minut z sekundami.`,
    examples:[['Prosty egzamin',basic],['Rozbudowany egzamin ze wszystkimi typami',advanced]]
  };
});
