ChemSourceGuides.register('presentation', api => {
  const layouts = {
    blank:'puste płótno', title:'tytuł i podtytuł', 'title-content':'tytuł z rozwinięciem',
    'title-image':'nagłówek nad ilustracją', 'text-image':'tekst i grafika obok siebie',
    'two-columns':'porównanie w dwóch kolumnach', 'image-full':'grafika na cały ekran', quote:'cytat i autor',
    table:'tabela z nagłówkiem', question:'pytanie do dyskusji bez oceniania', quiz:'zadanie interaktywne',
    'open-question':'pytanie otwarte do wpisania', section:'przekładka działu'
  };
  const make = (type, x, y, width, height, props) => ({ type, x,y,width,height,...props });
  const heading = content => make('heading',6,5,88,14,{ content, fontSize:36, color:'#163847' });
  const paragraph = (content,x=6,width=88) => make('text',x,25,width,58,{content,fontSize:26,lineHeight:1.35});
  const quiz = (quizType,question,data) => make('quiz',6,6,88,88,{quizType,question,...data});
  const image = (alt,full=false) => full ? make('image',0,0,100,100,{alt,fit:'cover'}) : make('image',54,23,40,67,{alt,borderRadius:18});
  function slide(slideId,title,layout,elements,extra) {
    return {slideId,title,layout,elements:elements.map((e,i)=>({elementId:slideId+'-e'+(i+1),...e})),...extra};
  }
  const first = slide('start','Woda','title',[make('heading',8,30,84,20,{content:'Woda i jej przemiany',align:'center'}),
    make('text',10,55,80,20,{content:'Od kropli do pary',align:'center',fontSize:28})],
    {backgroundType:'gradient',notes:'Poproś o opis ostatniego deszczu.'});
  const slides = [first,
    slide('cele','Cel lekcji','title-content',[heading('Co będziesz umieć?'),paragraph('Rozpoznasz trzy stany wody i opiszesz parowanie.')]),
    slide('budowa','Cząsteczka','text-image',[heading('Budowa cząsteczki'),paragraph('Woda H<sub>2</sub>O zawiera tlen i wodór.',6,41),image('Model kątowy cząsteczki wody z podpisami atomów')],{aiContext:'Wyjaśnij działanie indeksu dolnego.'}),
    slide('schemat','Droga wody','title-image',[heading('Obieg wody'),make('image',9,23,82,69,{alt:'Schemat opadu, parowania i kondensacji'})]),
    slide('chmura','Chmura','image-full',[image('Chmury kłębiaste nad jeziorem',true)],{required:false}),
    slide('dzial','Przemiany','section',[make('shape',0,0,100,100,{shape:'rectangle',fill:'#123449',borderWidth:0,z:0,locked:true}),
      make('heading',9,39,82,25,{content:'Zmiany stanu',align:'center',color:'#ffffff',z:1})]),
    slide('porownanie','Dwa kierunki','two-columns',[heading('Przeciwne przemiany'),paragraph('Parowanie\nCiecz staje się gazem.',6,41),
      {...paragraph('Skraplanie\nGaz staje się cieczą.',53,41),animationType:'fade-in',animationOrder:1}]),
    slide('motto','Obserwacja','quote',[paragraph('„Na chłodnej szybie osiadły krople.”')]),
    slide('stany','Stany','table',[heading('Jak wygląda woda?'),make('table',7,24,86,60,{headers:['Stan','Postać'],rows:[['Stały','Lód'],['Gazowy','Para']]})]),
    slide('liczby','Temperatura','blank',[heading('Ze stopni Celsjusza na kelwiny'),make('icon',7,26,10,19,{symbol:'K',groupId:'jednostki'}),
      make('formula',21,25,70,20,{mode:'math',expression:'T = t + 273.15',groupId:'jednostki',fontSize:30}),
      make('code',8,51,84,22,{language:'python',code:'kelvin = celsius + 273.15'}),
      make('button',8,78,38,12,{label:'Wróć do kursu',href:'/members/'}),make('contact',50,78,42,12,{label:'Zapytaj prowadzącego'})]),
    slide('chemia','Reakcja','question',[heading('Czy liczba atomów się zgadza?'),make('formula',6,30,88,35,{expression:'2H2 + O2 -> 2H2O'})]),
    slide('test','Stan ciekły','quiz',[quiz('single_choice','Co jest cieczą?',{blockNextUntilCorrect:true,options:[{id:'a',text:'Deszcz',correct:true},{id:'b',text:'Lód',correct:false}]})]),
    slide('test2','Przykłady','quiz',[quiz('multiple_choice','Wskaż formy stałe.',{options:[{id:'a',text:'Grad',correct:true},{id:'b',text:'Para',correct:false},{id:'c',text:'Śnieg',correct:true}],explanation:'Grad i śnieg zawierają lód.'})]),
    slide('test3','Wzór','quiz',[quiz('short_text','Wpisz wzór wody.',{acceptedAnswers:['H2O','H₂O'],caseInsensitive:false})]),
    ...ChemSourceGuides.tasks('presentation').map(({type,prompt,interaction,points},i)=>slide('test-'+i,'Ćwiczenie '+(i+1),'quiz',[quiz(type,prompt,{interaction,points})])),
    slide('wniosek','Podsumowanie','open-question',[quiz('open_answer','Opisz parowanie własnymi słowami.',{placeholder:'Podaj przykład i wyjaśnij go.'})],{aiScope:'off'})
  ];
  const build = (slides, settings={}) => api.createPresentation({presentationId:'woda',metadata:{title:'Woda i jej przemiany'},slides,settings});
  return {
    reference:`## Prezentacja • wersja ${api.createPresentation().version}
Wymagane version 2 (liczba), metadata (obiekt), slides (tablica 1–300). presentationId np. "woda" zostanie zastąpiony otwartym ID. metadata.title wymagany wiersz 1–180, description wiersz do 800 domyślnie pusty, tags tablica do 20 niepustych wierszy po 60 (domyślnie []), status draft lub published (zawsze importuj draft). Inne sekcje są opcjonalne.
settings.aspectRatio "16:9" domyślnie lub "4:3". theme light, dark, chemistry, minimal (light). fontFamily, headingFont, bodyFont to rodziny ogólna, tytułów i akapitów, wszystkie domyślnie inter. Pełny zbiór to ${api.FONTS.join(', ')}. Nadaj także fontFamily każdemu tekstowi, szczególnie gdy zmieniasz motyw. showSlideNumbers oraz allowFullscreen domyślnie true. progress.mode visited (odwiedzone), highest (najdalszy slajd) albo all_required (wszystkie wymagane).
settings.aiHelpEnabled false włącza się tylko na życzenie. aiScope slide (bieżący), presentation (całość w ramach dostępnego miejsca) lub author (tylko autora). aiContext to opcjonalne wspólne wskazówki do 16000 znaków. Takie samo pole na slajdzie dopisuje kontekst lokalny. Slajd może nadpisać aiScope tymi samymi wartościami lub off, domyślnie inherit. Dla aktywnego author wymagane wskazówki wspólne lub lokalne. Kontekst ma limit ${api.AI_CONTEXT_LIMIT} znaków, priorytet ma bieżący slajd. Nie polegaj na przesyłaniu notes, URL, kluczy i wyjaśnień quizu. Model widzi ALT zamiast pikseli.

### Slajd
Wymagane slideId i elements (tablica 0–100 rzeczywistych obiektów). Kolejność tablicy slides wyznacza kolejność nauki. title nazwa slajdu do 180, domyślnie Nowy slajd, nie tworzy nagłówka na ekranie. notes do 5000 to notatki prowadzącego, domyślnie puste. required true wlicza slajd do wymaganych. layout domyślnie blank. Podaj elementy nawet gdy wybierasz szablon. Nie polegaj na automatycznym ich rozmieszczeniu. W rozbudowanym pliku znajdziesz działające kompozycje.
${api.LAYOUTS.map(k => '- ' + k + ' — ' + layouts[k]).join('\n')}
backgroundType solid (zwykle domyślne) z background #ffffff, gradient z gradientFrom #eaf7f3, gradientTo #ffffff i gradientAngle 0–360 stopni (135), theme z motywu lub image z istniejącym backgroundRef i opcjonalnym backgroundRepositoryId. Przy podanym backgroundRef domyślny typ to image. Dla zdjęcia do dodania później wybierz element image na cały ekran. Tło nie ma osobnego ALT.

### Elementy
Wymagaj type i elementId. slideId i elementId są unikalne w całym pliku. Geometria każdej warstwy jest liczbowa. x,y 0–98% od lewego górnego rogu (10,10), width,height 2–100% (40,25). x+width i y+height do 100. rotation od -180 do 180 stopni (0). z całkowite 0–999 (1) rośnie ku widzowi. groupId pusty tekst lub wspólne stabilne ID elementów grupy na danym slajdzie. locked false, true blokuje manipulację. animationType none (brak), fade-in, slide-up, zoom-in. animationOrder całkowite 0–99, 0 widoczne od razu. Numeruj od 1, powtórzenie animuje razem. Nie ukrywaj przycisku za innym elementem.
- text i heading wymagają content do 10000 znaków. Wyjątki w zwykłym tekście to pary <sub>2</sub>, <sup>2</sup> i <br>. Bez atrybutów i zagnieżdżeń. fontFamily z listy, fontSize 8–160 (32 lub 44), fontWeight 100–900 co 100 (400 lub 700, przy bold bez wagi 800). bold, italic, underline, strikethrough domyślnie false. color #17233a. align left/center/right/justify, verticalAlign top/center/bottom, pierwsze domyślne. lineHeight 0.8–3 (1.15), letterSpacing -5–20 (0).
- image ma ref "" i wymagany alt do 300, opcjonalne repositoryId "" lub ID mediów. Istniejące ref to photos/ lub assets/shared/ i nazwa do 100 znaków przed rozszerzeniem png, jpg, jpeg, gif, webp, svg. fit contain mieści całość, cover wypełnia z kadrowaniem. cropMode false przełącza edycję kadru, aspectLocked true zachowuje proporcje. focalX i focalY punkt kadru 0–100% (50,50). borderRadius 0–80 (0), opacity 0–1 (1).
- shape ma shape rectangle, rounded (domyślne), circle, line lub arrow. fill #dff4ef, border #0d7a6a, borderWidth 0–12 (1), opacity 0–1 (1). Prostokąt jako tło trzymaj niżej od tekstu.
- icon ma wymagany symbol do 12 znaków np. K, color #0d7a6a, background #dff4ef, fontSize 12–180 (56), borderRadius 0–80 (24).
- formula wymaga expression w jednym wierszu do 1000. mode chemistry (domyślnie opakowane w \\\\ce) lub math z bezpiecznym TeX np. "\\\\frac{m}{V}". color #17233a, fontSize 12–140 (42).
- table wymaga headers (1–8 wierszy tekstu po 160) i rows (1–20 tablic komórek po 240 o długości zgodnej z headers). headerColor #0d7a6a, accentColor #dff4ef, fontSize 8–48 (18).
- contact to przycisk pytania do prowadzącego. Ustaw label do 120 znaków, color, background i borderRadius jak dla button. Nie podawaj href. Platforma sama dołączy link do slajdu. Opcjonalne contactDaily, contactWeekly i contactMonthly ograniczają liczbę nowych rozmów na kursanta z tego przycisku (0–9999, 0 wyłącza dany limit).
- button ma label do 120 (Otwórz), wymagane href do 500 (HTTPS, /ścieżka, #kotwica lub mailto:), color #ffffff, background #0d7a6a, borderRadius 0–80 (14).
- code ma wymagany code do 10000, language wiersz do 24 domyślnie pusty, color #e8eef8, background #101927, fontSize 8–48 (18). To przykład do czytania.
- embed wymaga url HTTPS do 500. Dozwolone www.youtube.com lub www.youtube-nocookie.com /embed/ID, docs.google.com z /presentation/, /document/, /spreadsheets/ lub /forms/, drive.google.com/file/d/ID/preview. title do 180 (Osadzony materiał). Film demonstracyjny w ostatnim pliku pokazuje format, stosuj wyłącznie adres podany przez autora.
- quiz ma wymagane question do 1000 i quizType. Dla single_choice jedna poprawna opcja, multiple_choice co najmniej jedna, liczy się cały zbiór. options to 2–6 obiektów z unikalnym w obrębie quizu id, text 1–300 i correct logicznym (domyślnie false, zawsze podawaj). Dla short_text wymagane acceptedAnswers (1–20 niepustych wierszy po 300), caseInsensitive true, spacje są normalizowane. Dla open_answer wystarczy wpisanie i zatwierdzenie niepustej wypowiedzi, bez automatycznej oceny. W obu tekstowych pomiń options, Studio może przechować nieaktywne warianty na wypadek zmiany typu. placeholder do 180 (Wpisz odpowiedź…), explanation do 1000 domyślnie puste, blockNextUntilCorrect false, true blokuje przejście do zaliczenia. fontSize 12–48 (18), color #17233a, background #ffffff, borderColor #d9e2ec, borderRadius 0–40 (14).

### Projekt wizualny
Jednostki typografii i obramowań odpowiadają szerokości bazowej 960 px. Przy 16:9 wysokość to 540, przy 4:3 to 720. Zostaw 6–8% marginesu i 3–5% między kolumnami. Oszacuj znaki w wierszu jako 0,85 × 9,6 × width / (0,58 × fontSize). Liczbę wierszy pomnóż przez fontSize × lineHeight. Wynik musi być mniejszy niż wysokość bazowa × height / 100 z zapasem 15%. Uwzględnij zawijanie słów i obrót. Gdy treść się nie mieści, podziel ją. Przejrzyj pary prostokątów dla każdej fazy animacji.
Wybierz dwie rodziny pisma, trzy stopnie hierarchii (tytuł 36–48, treść 24–30, podpis co najmniej 18), jasne tło i ciemny tekst o kontraście co najmniej 4,5:1. Jeden akcent koloru. Jeden wniosek na slajd. Przeplataj porównania, schematy, pytania i krótkie podsumowania. Rezerwuj 40–50% szerokości na ilustrację. Dla quizu zostaw ok. 88% × 85% i unikaj długich opcji. Na telefonie sprawdź czytelność. Typowe błędy to wpisanie pikseli do pól procentowych, użycie tekstu zamiast liczby, wklejenie adresu strony YouTube zamiast embed, powielanie ID i nakładanie quizu na animację.`,
    examples:[['Prosta prezentacja',build([first])],['Rozbudowana prezentacja',build(slides,{theme:'chemistry',aiHelpEnabled:true,aiScope:'presentation',aiContext:'Prowadź od obserwacji do wniosku.'})],
      ['Osadzanie wideo', build([slide('film','Pokaz','blank',[make('embed',6,6,88,88,{url:'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',title:'Film demonstracyjny'})])])]]
  };
});
