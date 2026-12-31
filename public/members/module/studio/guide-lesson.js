ChemSourceGuides.register('lesson', api => {
  const title = 'Woda w przyrodzie';
  const image = { type:'image', alt:'Obieg wody między chmurą, jeziorem i lasem. Strzałki pokazują kierunek transportu.', width:85 };
  const question = 'Dlaczego po deszczu kałuża może zniknąć bez wrzenia?';
  const tasks = {
    ...Object.fromEntries(ChemSourceGuides.tasks('lesson').map(({type,prompt,interaction,points})=>[type,{question:prompt,interaction,points}])),
    text: { question:'Nazwij przemianę gazu w ciecz.', answers:['skraplanie','kondensacja'], placeholder:'Podaj nazwę' },
    number: { question:'Ile atomów wodoru zawiera cząsteczka wody?', answers:['2'], hint:'Sprawdź indeks we wzorze.' },
    choice: { question:'W którym stanie skupienia jest lód?', options:['stałym','ciekłym','gazowym'], answers:['stałym'] },
    abcd: { question:'Która przemiana wymaga dostarczenia ciepła?', options:['Krzepnięcie','Topnienie','Skraplanie','Resublimacja'], answers:['B'], feedback:'Topnienie wymaga energii.' },
    gaps: { question:'Uzupełnij opis.', text:'Lód to {{stan}}, a para to {{stan}}.', options:['ciecz','gaz','ciało stałe'], answers:['ciało stałe','gaz'] },
    'gaps-text': { question:'Wpisz symbole pierwiastków.', text:'Wodór {{symbol}}, tlen {{symbol}}.', answers:['H','O'], checkMode:'each', caseSensitive:true }
  };
  const text = text => ({ type:'text', text });
  const blocks = [
    { type:'heading', level:1, text:title },
    text('Prześledź **zmiany stanu**. Woda *paruje* z powierzchni. Wzór H~2~O, pole powierzchni w m^2^. Zobacz [panel kursanta](/members/).'),
    { type:'list', items:['Parowanie','Skraplanie','Opad'], ordered:true },
    { type:'list', items:['Obserwuj powierzchnię.','Zanotuj temperaturę.'] },
    { type:'table', caption:'Postacie wody', headers:['Stan','Przykład'], rows:[['Stały','Lód'],['Ciekły','Deszcz']] },
    { type:'quote', text:'Gdzie trafia woda z kałuży?' },
    { type:'callout', tone:'tip', text:'Zwróć uwagę na temperaturę.' },
    { type:'code', language:'python', code:'kelvin = celsius + 273.15' },
    { type:'style', font:'georgia', size:'large', align:'center', color:'#154e51', background:'#e6f4f4', bold:true, blocks:[text('Bilans wody')] },
    { type:'accordion', title:'Co oznacza bilans?', open:true, blocks:[text('Porównaj dopływ, odpływ i zmianę zapasu.')] },
    { type:'formula', mode:'math', title:'Gęstość', expression:'\\rho = \\frac{m}{V}' },
    { type:'formula', left:'2H2 + O2', right:'2H2O', arrow:'->', above:'energia' },
    { type:'atonom', formula:'woda', title:'Model wody' },
    { type:'flashcards', cards:[{front:'Lód',back:'Stan stały'},{front:'Para',back:'Stan gazowy'}] },
    { type:'link', url:'/members/', icon:'book', title:'Powrót do kursu' },
    { type:'board', variant:'whiteboard', boardMode:'inline' }, { type:'contact', internal:'Pytanie o obieg wody' },
    { type:'ai', authorContext:'Odwołaj się do doświadczeń ucznia. Zadawaj krótkie pytania pomocnicze.' }
  ];
  const refs = [
    { type:'youtube', video:'aqz-KE-bpKQ', title:'Przykład osadzenia filmu' },
    { type:'slides', presentation:'DEMO_GoogleSlides_2026' },
    { type:'google', url:'https://drive.google.com/file/d/DEMO_Material_2026/view', width:90, heightPercent:65 },
    { type:'pdf', pdfId:'DEMO_Dokument_2026' },
    { type:'pdf', pdfId:'DEMO_Dokument_2026',pdfMode:'drive',controls:false,protection:'3' },
    { type:'presentation', repository:'demo', presentation:'woda' },
    { type:'quiz', repository:'demo', quiz:'stany' }, { type:'study', repository:'demo', quiz:'powtorka' },
    { type:'exam', repository:'demo', exam:'woda', requirement:'optional' }
  ];
  const slides = [
    { blocks:blocks.slice(0,5), transition:'rise', background:'mint', decoration:'bubbles' },
    { blocks:blocks.slice(5,10) },
    { blocks:blocks.slice(10,14) },
    { id:'obieg', layout:'canvas', background:'custom', backgroundColor:'#ecf6ff', textTone:'dark',
      progressConfigured:true, includeInLesson:'ON', requiredToAdvance:true, condition:{type:'previous_completed'},
      blocks:[{ type:'heading', text:'Droga kropli', id:'podpis', layout:{mode:'canvas',x:6,y:8,width:88,height:13} },
        { ...image, id:'cykl', layout:{mode:'canvas',x:10,y:26,width:80,height:65} }] },
    { blocks:blocks.slice(14) },
    ...Object.entries(tasks).map(([type, task], i) => ({ title:'Sprawdź wiedzę ' + (i+1), task:{type,...task} })),
    { blocks:[{ type:'student-answer', questionId:'kaluza', question, maxLength:800 }] },
    { blocks:[{ type:'answer-review', questionId:'kaluza', question, aiInstruction:'Oceń rozróżnienie parowania i wrzenia.',
      answerKeyBlocks:[text('Parowanie zachodzi z powierzchni cieczy także poniżej temperatury wrzenia.')] }] }
  ];
  const build = (title, slides, navigation) => api.serializeLesson(api.createLesson({ filename:'woda.md', title, slides, navigation, navigationConfigured:true }), { draft:true });
  return { reference:`## Markdown lekcji • schemat ${api.SCHEMA_VERSION}
Napisz 1–100 niepustych slajdów. Umieść dokładnie jeden tytuł # w pierwszym, zwykłym slajdzie. Oddzielaj slajdy samodzielnym --- z pustymi wierszami dookoła, bloki pustym wierszem. Zakończ każdy blok :::nazwa osobnym wierszem :::. Parametry mają postać pole: wartość w kolejnych wierszach. Wyjątki to style, accordion i layout z atrybutami po nazwie. Wszystkie nazwy techniczne zapisuj małymi literami. Teksty pól są jednowierszowe, chyba że podano JSON. Pola z końcówką _json to pojedyncze wartości JSON, z podwójnym cudzysłowem i ucieczkami \\n, \\" i \\\\. Przełączniki zapisuj true lub false. Pola opcjonalne mają podane wartości domyślne lub pusty tekst. Wartości jednowierszowe dyrektyw, w tym title, description, label, button, url, mają limit 500 znaków, o ile nie podano inaczej. Nie używaj w nich :::. Zwykła treść slajdu podlega limitowi pliku. Zachowaj nazwę .md w Studio i nie dodawaj YAML.

### Struktura, postęp i układ
Opcjonalny komentarz chemdisk-lesson z navigation na początku ustawia sequential (domyślnie, kolejne kroki z uwzględnieniem blokad) lub free (swobodny wybór). Komentarz chemdisk-step na początku slajdu to jeden obiekt JSON w jednym wierszu. Użyj własnego stabilnego id (bez niego powstaje z treści), includeInLesson "ON", "OFF" lub domyślnie "INHERIT" określa wliczanie do postępu, requiredToAdvance domyślnie true decyduje o wymaganiu kroku. condition zawiera type, materialId (tekst do 128, domyślnie pusty) i minimumScore (liczba 0–100%, domyślnie 0). next_click oznacza przejście dalej, previous_completed wymaga poprzedniego kroku, correct_answer poprawnego zadania, material_completed ukończenia materiału, quiz_completed ukończenia quizu, exam_completed ukończenia egzaminu, exam_passed jego zdania, minimum_score progu. Użyj prawdziwego materialId z kursu przy warunku zewnętrznym. Nie twórz cykli. Bez warunku domyślne next_click, wymagany egzamin może wyprowadzić własny warunek z karty. Nie umieszczaj postępu ucznia w pliku.
:::slide występuje najwyżej raz na początku części. transition (fade) należy do ${api.SLIDE_TRANSITIONS.join(', ')}. background (default) do ${api.SLIDE_BACKGROUNDS.join(', ')}. Dla custom podaj background_color #RRGGBB (domyślnie #f8fafc). decoration (none) z ${api.SLIDE_DECORATIONS.join(', ')}, text_tone (auto) z ${api.SLIDE_TEXT_TONES.join(', ')}. layout flow układa bloki kolejno. W canvas otocz każdy pojedynczy blok :::layout id=cykl x=10 y=26 width=80 height=65. Unikalne id, współrzędne w % od lewego górnego rogu 0–92 (5,5), rozmiary 8–100 (44,28), precyzja 0,1. Suma współrzędnej i wymiaru do 100. Zostaw margines. Długie zadanie umieść na osobnym slajdzie flow.

### Katalog bloków i składnia
• heading ma 1, 2 albo 3 znaki # i spację. text to zwykły akapit. Obsługiwane są **pogrubienie**, *kursywa*, pojedyncze odwrotne apostrofy dla kodu, ^indeks górny^, ~dolny~, [etykieta](adres). Link może zaczynać się od https://, http://, mailto:, / lub #, bez spacji i podwójnego ukośnika na początku. list zaczynaj od - lub od 1. i spacji. quote poprzedź >, a callout zapisz jako > **Ważne:** treść. Tytuły Wskazówka, Uwaga i Sukces rozróżniają ton. code otwierają trzy odwrotne apostrofy i opcjonalny język do 24 liter, cyfr, +, - lub _. Zamknij trzema na nowej linii. Nie wstawiaj takiej linii do ciała.
• :::table wymaga headers i od 1 do 30 powtórzeń row. Użyj 2–8 niepustych nagłówków i tylu samo komórek w wierszach, po 240 znaków. Separator |. caption to podpis do 180, align left/center/right, domyślnie left.
• :::style obejmuje bloki aż do :::. font (sans) z ${api.STYLE_FONTS.join(', ')}, size (normal) z ${api.STYLE_SIZES.join(', ')}, align (left) z ${api.STYLE_ALIGNS.join(', ')}, opcjonalne color i background #RRGGBB, bold domyślnie false. :::accordion Tytuł ma opcjonalne końcowe open=true. Domyślnie zwinięty, tytuł Więcej informacji. Oba wymagają zawartości. Wewnątrz nie wolno umieszczać kolejnego style, accordion, zadania, studentanswer ani answerreview.
• :::image ma ref pozostawione puste oraz obowiązkowy sensowny alt (do 220 znaków w odtwarzaczu). Podaj width 20–100% (100) i align left/center/right (center). To klikalne miejsce na ilustrację. Po dodaniu zdjęcia ref wskazuje photos/ lub assets/shared/ z nazwą bez spacji do 100 znaków i rozszerzeniem png, jpg, jpeg, webp, gif lub svg. repository to opcjonalne ID biblioteki, owner to opcjonalna źródłowa nazwa .md dla photos/. Alternatywnie dla znanego istniejącego adresu HTTPS można użyć ![opis](adres). Nie wstawiaj pustych nawiasów.
• :::linkcard wymaga url, pozostałe pola to title (Otwórz materiał), description, icon (link) z ${api.LINK_ICONS.join(', ')}, color (#0e665a), new_tab (false). Karty modułów poniżej mają teksty title, description i button. Jeśli pominięte, Studio wstawia podpisy pokazane w przykładach. repository to ID biblioteki autora do 40 małych liter ASCII, cyfr i myślników. ID materiału do 80, ta sama zasada, pierwszy znak litera lub cyfra.
• :::youtube wymaga id filmu (11 znaków) albo url YouTube i opcjonalnego title. :::googleslides wymaga id lub url, published (false, true dla opublikowanego /d/e/), controls (true) i title. :::googlemedia podaj url z Dysku Google (plik, folder), Dokumentów, Arkuszy, Prezentacji lub NotebookLM, opcjonalne title, width 20–100% (100), height_percent 20–150% (60). Stare height było w pikselach przy odniesieniu 800. :::pdf wymaga id źródła do 500 znaków. Dla PDF z Dysku na slajdzie podaj pdf_mode drive, controls true lub false i protection 1 lub 3. Bez pdf_mode zostaje kafelek. pdf_mode local jest zarezerwowany dla plików wgranych w Studio, zachowaj ich id, owner i repository. protection 1 (domyślne), 2 i 3 przyjmują ID Google 10–200 lub odpowiedni link Google, 4 i 5 wymagają pełnego HTTPS bez danych logowania. Nie wymyślaj dostępu.
• :::presentation wymaga repository i presentation. :::quiz wymaga repository i quiz. study: true wybiera pulę fiszek, domyślnie false. :::exam wymaga repository i exam. requirement optional, completed, passed lub minimum_score z minimum_score 0–100 (0). Wzory odwołań w ostatnim przykładzie są pokazowe. Pomiń integrację, gdy autor nie dostarczy danych.
• :::atonom ma formula (nazwa związku do 140 znaków bez ukośnika wstecznego i nawiasów ostrych, domyślnie fenol) i title. :::formula mode chemistry wymaga left oraz right przy reakcji, arrow wybierz spośród ${api.FORMULA_ARROWS.filter(Boolean).join(', ')}. Dla samego związku zostaw arrow i right puste. Strony po 300 znaków, warunki above i below po 120. Nie używaj komend TeX w chemii. W mode math użyj samego expression do 500 znaków bez znaków $ % # & < >, z domkniętymi klamrami do 12 poziomów. Dozwolone komendy po ukośniku to ${api.MATH_COMMANDS.join(', ')}. title opisuje wzór.
• :::aihelp daje pytanie do asystenta. include_slide i include_task (oba true) dołączają slajd i próbę zadania. context_json do 16000 znaków daje dodatkowe wskazówki. Można wyłączyć oba przełączniki dla kontekstu autora. Opcjonalne repository i prompt (istniejąca nazwa .json lub .txt do 80 znaków przed rozszerzeniem bez ścieżek), point numer punktu TXT 1–9999 (1). Nie ujawniaj odpowiedzi. :::board variant whiteboard osadza tldraw z board_mode inline po kliknięciu lub auto od razu. Bez board_mode otwiera odnośnik zgodnie z new_tab (true). Dla variant bitpaper tylko odnośnik i opcjonalna plansza path z nazwą .json. :::contactform otwiera prywatną wiadomość do prowadzących. Ma internal (proponowany temat do 240 znaków) oraz new_tab false. Platforma dołącza link do kroku lekcji. Opcjonalne contact_id to unikalny identyfikator przycisku, daily_limit, weekly_limit i monthly_limit ograniczają liczbę nowych rozmów na kursanta (0–9999, 0 wyłącza dany limit).
• :::flashcards działa lokalnie. Podaj title, color (#7c3aed) i 2–20 wierszy przód => tył. Obie strony wymagane. Do nauki z harmonogramem użyj :::quiz ze study.
• :::studentanswer wymaga unikalnego question_id (1–96 znaków ASCII, pierwszy alfanumeryczny, potem też . _ : -) i question_json do ${api.MAX_OPEN_QUESTION_CHARS}. label (Twoja odpowiedź), placeholder_json (Wpisz swoją odpowiedź…), min_height 80–800 px (180), multiline true, max_length 0–${api.MAX_STUDENT_ANSWER_CHARS} (0 oznacza brak dodatkowego limitu), required true, save_progress true, allow_edit true, button (Zapisz odpowiedź). Na późniejszym slajdzie :::answerreview powtarza question_id, question_json z pytania i pokazuje key_json (wymagany Markdown do ${api.MAX_ANSWER_KEY_CHARS} bez kontenerów i pytań otwartych). show_student_answer true, order student-first lub key-first, ai_enabled true, ai_instruction_json do ${api.MAX_AI_REVIEW_INSTRUCTION_CHARS} na kryteria. Klucz to treść dydaktyczna widoczna w omówieniu.

### Zadania
Najwyżej jedno :::task na końcu slajdu. Bezpośrednio przed nim wpisz osobny :::question z treścią polecenia pomiędzy liniami otwarcia i zamknięcia. Bez :::question poprzedzający akapit może stać się pytaniem. Dla typów z interaction_json użyj reguł z sekcji o interakcji. Dla pozostałych wymagaj jawnego type i answer. label określa podpis, placeholder przykład, hint podpowiedź, success komunikat po trafieniu. Dla wielowierszowych pól stosuj label_json, hint_json, success_json, text_json jako tekst JSON. options i answer rozdzielaj | lub podaj options_json i answer_json jako tablice tekstów. Nie umieszczaj | wewnątrz odpowiedzi. Typy i kompletne domyślne etykiety są pokazane w przykładzie.
• text przyjmuje warianty odpowiedzi. case_sensitive false lub true. number przyjmuje poprawną liczbę z kropką lub przecinkiem bez jednostki.
• choice podaj co najmniej 2 różne options (najlepiej do 8) i treść trafnej opcji w answer. abcd ma dokładnie 4 opcje i jedną literę A–D.
• gaps wymaga options i text ze znacznikami {{luka}}. W answer podaj kolejno treści opcji dla każdej luki. gaps-text ma luki wpisywane, pomiń options. check_mode all sprawdza razem, each pojedynczo. case_sensitive jak w text. Liczba odpowiedzi równa liczbie znaczników. Nie myl pytań otwartych z zadaniem samosprawdzającym.
### Zgodność z wcześniejszymi plikami
Do generowania użyj nazw z przykładów. Przy odczycie zastanego pliku :::zadanie oznacza :::task. Polskie odpowiedniki pól to typ, etykieta, przyklad, podpowiedz, sukces, opcje, tekst, odpowiedz, odpowiedzi, tryb_sprawdzania i wielkosc_liter. answers także oznacza answer. W typach tekst odpowiada text, liczba odpowiada number, wybor to choice, luki_tekstowe to gaps-text. Dla pytań otwartych i AI jednowierszowe question, placeholder, ai_instruction, key oraz context mogą zastępować odpowiednie pola z _json. Wybierz jeden zapis dla każdej wartości. W :::pdf starsze type oznacza protection, a url zastępuje id. W :::googlemedia stare id zastępuje url. Unikaj jednoczesnego zapisu pod dwiema nazwami.
Typowe pułapki to stosowanie tabel GFM zamiast :::table, brak osobnego zamknięcia dyrektywy wewnętrznej, drugi task, nieznane ID lub przecinek między opcjami zamiast |.`,
    examples: [
      ['Prosta lekcja', build('Dodawanie', [{blocks:[text('Dwie pary to cztery elementy.')]},{ title:'Sprawdzenie', task:{type:'number',question:'Ile to 2 + 2?',answers:['4']} }], 'free')],
      ['Rozbudowana lekcja z sześcioma zadaniami', build(title, slides, 'sequential')],
      ['Katalog integracji w pliku demonstracyjnym', build('Integracje', refs.map(b=>({blocks:[b]})), 'free')]
    ] };
});
