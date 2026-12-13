// Keep the index on the device. Keys are the existing English card names,
// available in every locale as data-search-alias. Aliases describe real tasks.
const aliases: Record<string, string[]> = {
  'EXIF Viewer': ['view photo metadata','read exif','exif reader','exif data viewer','image metadata viewer','check photo gps'],
  'EXIF Remover': ['remove exif','delete exif','strip exif','remove photo metadata','remove image metadata','exif cleaner',
    'remove exif data','remove metadata from photo','image metadata remover','사진 exif 삭제','usuwanie danych exif','rimuovere dati exif'],
  'Remove GPS Data from Photos': ['remove location from photos','remove location from photo','strip gps from photo',
    'remove photo location','remove gps from jpeg','फोटो से लोकेशन कैसे हटाएं','quitar ubicación de una foto',
    'remover localização da foto','standort aus fotos entfernen','supprimer la géolocalisation des photos'],
  'JSON Diff': ['compare json','json compare','json comparison','json difference','compare json objects','json comparison tool'],
  'JSON Formatter': ['format json','json format','json beautifier','json pretty print','pretty print json','json validator','json 정렬'],
  'SQL Formatter': ['format sql','sql beautifier'],
  'Unit Converter': ['convert units','measurement converter'],
  'Resize Image': ['resize photo','image resize','photo resizer','image resizer','resize picture','resize jpg'],
  'Compress Image': ['image compressor','photo compressor','compress photo','compress jpg','jpg compressor','shrink image','optimize image','reduce image size'],
  'Merge PDF': ['join pdf','combine pdf','merge pdfs','merge pdf files','pdf merger','fusionner des pdf','pdf 합치기','pdf 結合'],
  'Split PDF': ['pdf splitter','separate pdf'],
  'Compress PDF': ['pdf compressor','shrink pdf','reduce pdf size','compress pdf file','pdf komprimieren','comprimir pdf','comprimere pdf'],
  'PDF to JPG': ['pdf to image','pdf converter'],
  'JPG to PDF': ['image to pdf','photo to pdf','images to pdf','pdf converter'],
  'PDF to Word': ['pdf to docx','pdf converter'],
  'Word to PDF': ['docx to pdf','pdf converter'],
  'PDF to PowerPoint': ['pdf to pptx','pdf converter'],
  'PowerPoint to PDF': ['pptx to pdf','pdf converter'],
  'PDF to Excel': ['pdf to xlsx','pdf converter'],
  'Excel to PDF': ['xlsx to pdf','pdf converter'],
  'Excel to CSV': ['xlsx to csv','エクセル csv 変換','convertir excel en csv','convertire excel in csv','엑셀 csv 변환'],
  'CSV to Excel': ['csv to xlsx'],
  'Image to Text': ['image ocr','photo to text','ocr image'],
  'HEIC to JPG': ['convertir heic en jpg','konwersja heic na jpg'],
  'JPG to PNG': ['jpg to png converter','convertir jpg en png'],
  'Blur Faces in Photos': ['写真 顔 ぼかし','blur face in photo'],
  'MP4 to MP3': ['convertir mp4 en mp3','convertire mp4 in mp3','konwerter mp4 na mp3','mp4 को mp3 में बदलें'],
  'Compare PDF Files': ['comparar dois pdfs','porównywanie plików pdf'],
  'Redact PDF': ['tarjar pdf'],
  'QR Code Generator': ['create qr code','generate qr code','qr generator','qr code maker','qr code erstellen','qr code maken','generator kodów qr','qr 코드 만들기','क्यूआर कोड बनाएं'],
  'QR Code Reader from Image': ['qr code reader','read qr code','scan qr code'],
  'Word Counter': ['word count','character counter','character count','count characters','count words','wörter zählen','contador de palabras','compteur de mots','contatore parole','文字数 カウント','文字数カウント','woorden tellen','licznik słów','contador de palavras'],
  'Percentage Calculator': ['percent calculator','calcolo percentuale','calculadora de porcentagem','calculadora de porcentajes','kalkulator procentowy','procenten berekenen','prozentrechner','प्रतिशत कैलकुलेटर','퍼센트 계산기'],
  'Password Generator': ['generate password','random password','generador de contraseñas','générateur de mot de passe','पासवर्ड जनरेटर','パスワード 生成'],
};

function normalize(text: string) {
  return text.toLowerCase().normalize('NFD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1').normalize('NFC')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ').trim().replace(/\bjpeg\b/g, 'jpg');
}

export function indexTool(title: string, english: string, description: string) {
  const names = [normalize(title), normalize(english)];
  const synonyms = (aliases[english] ?? []).map(normalize);
  return { names, synonyms, detail: normalize(description) };
}

export function searchTools(index: ReturnType<typeof indexTool>[], value: string) {
  const query = normalize(value);
  const phrase = query.replace(/^convert\s+/, '').replace(/\s+files?$/, '') || query;
  const words = phrase.split(' ');
  const scores = index.map(({names, synonyms, detail}, i) => {
    // Whole names win over descriptive matches, even for reversed conversions.
    if (names.includes(query)) return {i, score: 0};
    if (names.includes(phrase) || synonyms.includes(query) || synonyms.includes(phrase)) return {i, score: 1};
    if (names.some(s => s.includes(phrase))) return {i, score: 2};
    if (names.some(s => words.every(word => s.includes(word)))) return {i, score: 3};
    if (synonyms.some(s => words.every(word => s.includes(word)))) return {i, score: 4};
    const text = names.join(' ') + ' ' + detail;
    return {i, score: words.every(word => text.includes(word)) ? 5 : Infinity};
  });
  // An explicit direction should never suggest the opposite transformation.
  const limit = phrase.includes(' to ') && scores.some(item => item.score <= 1) ? 1 : 5;
  return scores.filter(item => item.score <= limit).sort((a,b) => a.score - b.score).map(item => item.i);
}
