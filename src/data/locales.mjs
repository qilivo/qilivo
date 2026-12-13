// Language tags are metadata. Path prefixes use the lowercase spelling agreed in the SEO plan.
export const locales = [
  {slug:'en',tag:'en',name:'English',label:'Language'},
  {slug:'de',tag:'de',name:'Deutsch',label:'Sprache'},
  {slug:'fr',tag:'fr',name:'Français',label:'Langue'},
  {slug:'es',tag:'es',name:'Español',label:'Idioma'},
  {slug:'it',tag:'it',name:'Italiano',label:'Lingua'},
  {slug:'pt-br',tag:'pt-BR',name:'Português (Brasil)',label:'Idioma'},
  {slug:'hi',tag:'hi',name:'हिन्दी',label:'भाषा'},
  {slug:'ja',tag:'ja',name:'日本語',label:'言語'},
  {slug:'ko',tag:'ko',name:'한국어',label:'언어'},
  {slug:'nl',tag:'nl',name:'Nederlands',label:'Taal'},
  {slug:'pl',tag:'pl',name:'Polski',label:'Język'},
];

export function localizedPath(englishPath, locale) {
  if (locale.slug === 'en') return englishPath;
  return '/' + locale.slug + (englishPath.startsWith('/en/') ? englishPath.slice(3) : englishPath);
}

// Non-catalog pages share the same public routes in dev, the static export and the sitemap.
export const sitePages = [
  {path:'/', cardTitle:'Free Tools for Everyone.', cardSection:'Free, open-source utilities'},
  {path:'/about/', cardTitle:'About Qilivo', cardSection:'Privacy and source code'},
  {path:'/contact/', cardTitle:'Contact Qilivo', cardSection:'Questions and feedback'},
  {path:'/support/', cardTitle:'Support Qilivo', cardSection:'Free, open-source utilities'},
];

// Keep sentences grammatical around links. The same link nodes and accessible
// labels are reused; each language can choose the position of each tool name.
export const aboutLinkedCopy = {
  de:[
    '{0}, {1} und {2} laufen in der lokalen Vorschau von Qilivo. Wenn Sie die Konvertierung starten, wird die Datei an LibreOffice auf Ihrem Computer übergeben. Das Hilfsprogramm legt für den Auftrag einen temporären Arbeitsordner an und fordert nach Abschluss dessen Löschung an.',
    '{0} ruft die eingegebene Adresse auf und prüft Links auf derselben Website. Die Website kann die angeforderten Pfade, die Abfrageparameter und Ihre IP-Adresse sehen.',
    'Wenn Sie im {0} die Leseposition speichern, merkt sich Ihr Browser einen Fingerabdruck des Buchs, die Kapitelnummer und die Bildlaufposition. Um das Lesezeichen zu löschen, öffnen Sie dieselbe Datei erneut und deaktivieren die Option. Wenn Sie die Website-Daten im Browser löschen, werden alle Lesezeichen entfernt. Heruntergeladene Dateien bleiben an dem Ort, an dem Sie sie gespeichert haben.',
  ],
  fr:[
    '{0}, {1} et {2} utilisent la version locale de Qilivo. Lorsque vous lancez la conversion, le fichier est transmis à LibreOffice sur votre ordinateur. Le programme crée un dossier de travail temporaire et demande sa suppression à la fin du traitement.',
    'L’outil {0} accède à l’adresse saisie et vérifie les liens sur le même site. Ce site peut voir les chemins demandés, les paramètres de requête et votre adresse IP.',
    'Si vous choisissez de mémoriser votre position dans le {0}, le navigateur conserve une empreinte du livre, le numéro du chapitre et la position de défilement. Pour supprimer ce marque-page, rouvrez le même fichier et désactivez l’option. Effacer les données du site dans votre navigateur supprime tous les marque-pages. Les fichiers téléchargés restent à l’endroit où vous les avez enregistrés.',
  ],
  es:[
    '{0}, {1} y {2} utilizan la versión local de Qilivo. Al iniciar la conversión, el archivo se envía a LibreOffice en tu equipo. El programa crea una carpeta temporal de trabajo y solicita que se elimine al terminar.',
    'La herramienta {0} accede a la dirección indicada y comprueba los enlaces del mismo sitio. Ese sitio puede ver las rutas solicitadas, los parámetros de consulta y tu dirección IP.',
    'Si eliges recordar tu posición en el {0}, el navegador guarda una huella digital del libro, el número de capítulo y la posición de desplazamiento. Para eliminar el marcador, abre de nuevo el mismo archivo y desactiva la opción. Si borras los datos del sitio en el navegador, se eliminan todos los marcadores. Los archivos descargados permanecen donde los guardaste.',
  ],
  it:[
    '{0}, {1} e {2} funzionano con la versione locale di Qilivo. Quando avvii la conversione, il file viene passato a LibreOffice sul tuo computer. Il programma crea una cartella di lavoro temporanea e ne richiede la rimozione al termine.',
    'Lo strumento {0} visita l’indirizzo inserito e controlla i collegamenti dello stesso sito. Il sito può vedere i percorsi richiesti, i parametri della richiesta e il tuo indirizzo IP.',
    'Se scegli di ricordare la posizione di lettura nel {0}, il browser salva un’impronta del libro, il numero del capitolo e la posizione di scorrimento. Per eliminare il segnalibro, riapri lo stesso file e disattiva l’opzione. Se cancelli i dati del sito dal browser, vengono eliminati tutti i segnalibri. I file scaricati rimangono dove li hai salvati.',
  ],
  'pt-br':[
    '{0}, {1} e {2} usam a versão local do Qilivo. Ao iniciar a conversão, o arquivo é enviado ao LibreOffice no seu computador. O programa cria uma pasta de trabalho temporária e solicita a exclusão dela ao concluir o processo.',
    'A ferramenta {0} acessa o endereço informado e verifica os links do mesmo site. Esse site pode ver os caminhos solicitados, os parâmetros da consulta e seu endereço IP.',
    'Se você optar por lembrar a posição de leitura no {0}, o navegador armazenará uma impressão digital do livro, o número do capítulo e a posição de rolagem. Para excluir o marcador, reabra o mesmo arquivo e desative a opção. Limpar os dados do site no navegador remove todos os marcadores. Os arquivos baixados permanecem no local onde você os salvou.',
  ],
  hi:[
    '{0}, {1} और {2} Qilivo के स्थानीय संस्करण में चलते हैं। रूपांतरण शुरू करने पर फ़ाइल आपके कंप्यूटर पर स्थापित LibreOffice को भेजी जाती है। सहायक प्रोग्राम काम के लिए एक अस्थायी फ़ोल्डर बनाता है और काम पूरा होने पर उसे हटाने का अनुरोध करता है।',
    '{0} आपके दिए पते को खोलता है और उसी वेबसाइट के लिंक जाँचता है। वह वेबसाइट अनुरोध में भेजे गए पथ, क्वेरी पैरामीटर और आपका IP पता देख सकती है।',
    'अगर आप {0} में पढ़ने की जगह याद रखने का विकल्प चुनते हैं, तो ब्राउज़र उस किताब का डिजिटल फ़िंगरप्रिंट, अध्याय संख्या और स्क्रॉल की स्थिति सहेजता है। बुकमार्क हटाने के लिए वही फ़ाइल फिर खोलें और विकल्प बंद करें। सभी बुकमार्क हटाने के लिए ब्राउज़र में इस साइट का डेटा मिटाएँ। डाउनलोड की गई फ़ाइलें आपके चुने हुए स्थान पर बनी रहती हैं।',
  ],
  ja:[
    '{0}、{1}、{2} は、Qilivo のローカル版で動作します。変換を開始すると、お使いのコンピューターの LibreOffice にファイルが渡されます。補助プログラムは作業用の一時フォルダーを作成し、処理の終了時に削除を要求します。',
    '{0}は、入力したアドレスにアクセスし、同じサイト内のリンクを調べます。アクセス先のサイトには、要求したパス、クエリパラメーター、お使いの IP アドレスが伝わります。',
    '{0}で読書位置の保存を選ぶと、ブラウザーは本を識別するフィンガープリント、章番号、スクロール位置を保存します。このしおりを削除するには、同じファイルを開き直して保存設定をオフにしてください。ブラウザーでこのサイトのデータを消去すると、すべてのしおりが削除されます。ダウンロードしたファイルは保存先に残ります。',
  ],
  ko:[
    '{0}, {1}, {2} 도구는 Qilivo의 로컬 버전에서 작동합니다. 변환을 시작하면 파일이 사용자 컴퓨터의 LibreOffice로 전달됩니다. 보조 프로그램은 임시 작업 폴더를 만들고 작업이 끝나면 폴더 삭제를 요청합니다.',
    '{0} 도구는 입력한 주소에 접속하여 같은 사이트의 링크를 확인합니다. 해당 사이트에서는 요청한 경로, 쿼리 매개변수 및 사용자의 IP 주소를 볼 수 있습니다.',
    '{0}에서 읽던 위치를 기억하도록 설정하면 브라우저에 책을 식별하는 지문, 장 번호, 스크롤 위치가 저장됩니다. 해당 책갈피를 지우려면 같은 파일을 다시 열고 이 설정을 끄세요. 브라우저에서 이 사이트의 데이터를 지우면 모든 책갈피가 삭제됩니다. 다운로드한 파일은 저장한 위치에 남습니다.',
  ],
  nl:[
    '{0}, {1} en {2} gebruiken de lokale versie van Qilivo. Zodra je de conversie start, gaat het bestand naar LibreOffice op je computer. Het hulpprogramma maakt een tijdelijke werkmap en vraagt na afloop om die te verwijderen.',
    'Het hulpmiddel {0} bezoekt het ingevoerde adres en controleert links op dezelfde website. Die website kan de opgevraagde paden, de queryparameters en je IP-adres zien.',
    'Als je in de {0} kiest om de leespositie te onthouden, bewaart de browser een digitale vingerafdruk van het boek, het hoofdstuknummer en de scrollpositie. Open hetzelfde bestand opnieuw en zet de optie uit om deze bladwijzer te verwijderen. Wis de sitegegevens in de browser om alle bladwijzers te verwijderen. Gedownloade bestanden blijven op de plaats waar je ze hebt opgeslagen.',
  ],
  pl:[
    'Narzędzia {0}, {1} i {2} działają w lokalnej wersji Qilivo. Po rozpoczęciu konwersji plik trafia do programu LibreOffice na Twoim komputerze. Program pomocniczy tworzy tymczasowy folder roboczy i po zakończeniu zadania wysyła żądanie jego usunięcia.',
    'Narzędzie {0} otwiera podany adres i sprawdza odnośniki w tej samej witrynie. Witryna ta może zobaczyć ścieżki i parametry zapytania oraz Twój adres IP.',
    'Po włączeniu zapamiętywania miejsca w narzędziu {0} przeglądarka zapisuje cyfrowy odcisk książki, numer rozdziału i pozycję przewijania. Aby usunąć tę zakładkę, ponownie otwórz ten sam plik i wyłącz tę opcję. Aby usunąć wszystkie zakładki, wyczyść dane witryny w przeglądarce. Pobrane pliki pozostaną tam, gdzie zostały zapisane.',
  ],
};

