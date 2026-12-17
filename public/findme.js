// OmniBeam event album: Find me (2026-12-17). A guest takes a selfie (or picks a photo of themself) and sees only the
// album's photos they are in. Loaded by event.js the first time "Find me" is tapped.
// All of it runs on this device, like the album itself (its photos are encrypted, the server can't see them):
//   - faces are found with RetinaFace MobileNet 0.25 (MIT, public/bg/faces.onnx, also used by File tools > Blur
//     faces), with their five points (eyes, nose, mouth corners);
//   - each face is turned upright to 112 x 112 with those points and made into 128 numbers by SFace (Apache-2.0,
//     OpenCV Zoo face_recognition_sface_2021dec, weights made 8-bit here: public/bg/faceid.onnx, 9.9 MB);
//   - two faces are the same person when their numbers point the same way (cosine 0.36 or more, OpenCV's own line).
// The selfie never leaves the phone. Each album photo's small picture is looked at first; only photos with a face
// are fetched whole (and only when that face is small), so this uses little data.
// window.FindMe.open(api): api = { lang, list() -> [{ n, video }], thumb(n) -> Promise<Blob>, full(n) -> Promise<Blob>,
//   show(Set of n | null), save(Set of n), panel (the element to fill) }
'use strict';
(function () {
  const ORT = '/bg/ort.wasm.min.js?v=1.31.1';
  const MODEL = { faces: '/bg/faces.onnx?v=1', id: '/bg/faceid.onnx?v=1' };
  const SAME = 0.36;
  const TEXT = {
    ar: { 'Find me': 'ابحث عني', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'التقط صورة سيلفي أو اختر صورة لك، وشاهد فقط الصور التي تظهر فيها. يتم فحص وجهك على هذا الهاتف فقط: لا يُرفع أي شيء.', 'Take a selfie': 'التقط سيلفي', 'Choose a photo of me': 'اختر صورة لي', 'Getting ready… (first time: about 12 MB)': 'جارٍ التجهيز… (أول مرة: نحو 12 ميغابايت)', 'No face was found in this photo. Try another one, looking at the camera.': 'لم يُعثر على وجه في هذه الصورة. جرّب صورة أخرى وأنت تنظر إلى الكاميرا.', 'Looking at photo {i} of {n}…': 'جارٍ فحص الصورة {i} من {n}…', 'Stop': 'إيقاف', 'You are in {n} photos.': 'أنت في {n} صور.', 'You are in 1 photo.': 'أنت في صورة واحدة.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'لم يُعثر عليك في أي صورة. جرّب سيلفي أوضح وفي إضاءة جيدة.', 'Show all photos': 'عرض كل الصور', 'Save my photos': 'حفظ صوري', 'Try another selfie': 'جرّب سيلفي آخر', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'هذا المتصفح لا يستطيع ذلك. جرّب Chrome أو Safari أو Firefox.' },
    bn: { 'Find me': 'আমাকে খুঁজুন', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'একটি সেলফি তুলুন বা আপনার একটি ছবি বেছে নিন, আর শুধু সেই ছবিগুলো দেখুন যেগুলোতে আপনি আছেন। আপনার মুখ শুধু এই ফোনেই দেখা হয়: কিছুই আপলোড হয় না।', 'Take a selfie': 'সেলফি তুলুন', 'Choose a photo of me': 'আমার একটি ছবি বেছে নিন', 'Getting ready… (first time: about 12 MB)': 'প্রস্তুত হচ্ছে… (প্রথমবার: প্রায় 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'এই ছবিতে কোনো মুখ পাওয়া যায়নি। ক্যামেরার দিকে তাকিয়ে আরেকটি চেষ্টা করুন।', 'Looking at photo {i} of {n}…': '{n}টির মধ্যে {i} নম্বর ছবি দেখা হচ্ছে…', 'Stop': 'থামান', 'You are in {n} photos.': 'আপনি {n}টি ছবিতে আছেন।', 'You are in 1 photo.': 'আপনি 1টি ছবিতে আছেন।', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'কোনো ছবিতে আপনাকে পাওয়া যায়নি। ভালো আলোতে আরও পরিষ্কার একটি সেলফি চেষ্টা করুন।', 'Show all photos': 'সব ছবি দেখান', 'Save my photos': 'আমার ছবিগুলো সেভ করুন', 'Try another selfie': 'আরেকটি সেলফি চেষ্টা করুন', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'এই ব্রাউজার এটি করতে পারে না। Chrome, Safari বা Firefox চেষ্টা করুন।' },
    de: { 'Find me': 'Finde mich', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Mach ein Selfie oder wähle ein Foto von dir und sieh nur die Fotos, auf denen du bist. Dein Gesicht wird nur auf diesem Handy angesehen: Nichts wird hochgeladen.', 'Take a selfie': 'Selfie machen', 'Choose a photo of me': 'Foto von mir wählen', 'Getting ready… (first time: about 12 MB)': 'Wird vorbereitet … (beim ersten Mal: etwa 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Auf diesem Foto wurde kein Gesicht gefunden. Versuch ein anderes und schau in die Kamera.', 'Looking at photo {i} of {n}…': 'Foto {i} von {n} wird angesehen …', 'Stop': 'Stopp', 'You are in {n} photos.': 'Du bist auf {n} Fotos.', 'You are in 1 photo.': 'Du bist auf 1 Foto.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Du wurdest auf keinem Foto gefunden. Versuch ein deutlicheres Selfie bei gutem Licht.', 'Show all photos': 'Alle Fotos zeigen', 'Save my photos': 'Meine Fotos speichern', 'Try another selfie': 'Anderes Selfie versuchen', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Dieser Browser kann das nicht. Versuch Chrome, Safari oder Firefox.' },
    es: { 'Find me': 'Encuéntrame', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Hazte un selfie o elige una foto tuya y ve solo las fotos en las que sales. Tu cara se analiza solo en este teléfono: no se sube nada.', 'Take a selfie': 'Hacerme un selfie', 'Choose a photo of me': 'Elegir una foto mía', 'Getting ready… (first time: about 12 MB)': 'Preparando… (la primera vez: unos 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'No se encontró ninguna cara en esta foto. Prueba con otra, mirando a la cámara.', 'Looking at photo {i} of {n}…': 'Mirando la foto {i} de {n}…', 'Stop': 'Parar', 'You are in {n} photos.': 'Sales en {n} fotos.', 'You are in 1 photo.': 'Sales en 1 foto.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'No apareces en ninguna foto. Prueba con un selfie más claro y con buena luz.', 'Show all photos': 'Ver todas las fotos', 'Save my photos': 'Guardar mis fotos', 'Try another selfie': 'Probar otro selfie', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Este navegador no puede hacerlo. Prueba Chrome, Safari o Firefox.' },
    fa: { 'Find me': 'مرا پیدا کن', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'یک سلفی بگیرید یا عکسی از خودتان انتخاب کنید و فقط عکس‌هایی را ببینید که در آن‌ها هستید. چهره‌تان فقط روی همین گوشی بررسی می‌شود: چیزی آپلود نمی‌شود.', 'Take a selfie': 'سلفی بگیرید', 'Choose a photo of me': 'انتخاب عکسی از من', 'Getting ready… (first time: about 12 MB)': 'در حال آماده‌سازی… (بار اول: حدود ۱۲ مگابایت)', 'No face was found in this photo. Try another one, looking at the camera.': 'در این عکس چهره‌ای پیدا نشد. عکس دیگری امتحان کنید که به دوربین نگاه می‌کنید.', 'Looking at photo {i} of {n}…': 'در حال بررسی عکس {i} از {n}…', 'Stop': 'توقف', 'You are in {n} photos.': 'شما در {n} عکس هستید.', 'You are in 1 photo.': 'شما در ۱ عکس هستید.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'در هیچ عکسی پیدا نشدید. یک سلفی واضح‌تر در نور خوب امتحان کنید.', 'Show all photos': 'نمایش همه عکس‌ها', 'Save my photos': 'ذخیره عکس‌های من', 'Try another selfie': 'سلفی دیگری امتحان کنید', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'این مرورگر نمی‌تواند این کار را بکند. Chrome، Safari یا Firefox را امتحان کنید.' },
    fr: { 'Find me': 'Me trouver', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Prenez un selfie ou choisissez une photo de vous, et ne voyez que les photos où vous êtes. Votre visage est analysé sur ce téléphone uniquement : rien n\'est envoyé.', 'Take a selfie': 'Prendre un selfie', 'Choose a photo of me': 'Choisir une photo de moi', 'Getting ready… (first time: about 12 MB)': 'Préparation… (la première fois : environ 12 Mo)', 'No face was found in this photo. Try another one, looking at the camera.': 'Aucun visage trouvé sur cette photo. Essayez-en une autre, en regardant l\'objectif.', 'Looking at photo {i} of {n}…': 'Analyse de la photo {i} sur {n}…', 'Stop': 'Arrêter', 'You are in {n} photos.': 'Vous êtes sur {n} photos.', 'You are in 1 photo.': 'Vous êtes sur 1 photo.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Vous n\'avez été trouvé sur aucune photo. Essayez un selfie plus net, avec une bonne lumière.', 'Show all photos': 'Voir toutes les photos', 'Save my photos': 'Enregistrer mes photos', 'Try another selfie': 'Essayer un autre selfie', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Ce navigateur ne peut pas le faire. Essayez Chrome, Safari ou Firefox.' },
    hi: { 'Find me': 'मुझे ढूँढें', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'सेल्फ़ी लें या अपनी एक फ़ोटो चुनें, और सिर्फ़ वही फ़ोटो देखें जिनमें आप हैं। आपका चेहरा सिर्फ़ इसी फ़ोन पर देखा जाता है: कुछ भी अपलोड नहीं होता।', 'Take a selfie': 'सेल्फ़ी लें', 'Choose a photo of me': 'मेरी एक फ़ोटो चुनें', 'Getting ready… (first time: about 12 MB)': 'तैयारी हो रही है… (पहली बार: लगभग 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'इस फ़ोटो में कोई चेहरा नहीं मिला। कैमरे की ओर देखते हुए दूसरी फ़ोटो आज़माएँ।', 'Looking at photo {i} of {n}…': '{n} में से फ़ोटो {i} देखी जा रही है…', 'Stop': 'रोकें', 'You are in {n} photos.': 'आप {n} फ़ोटो में हैं।', 'You are in 1 photo.': 'आप 1 फ़ोटो में हैं।', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'आप किसी फ़ोटो में नहीं मिले। अच्छी रोशनी में ज़्यादा साफ़ सेल्फ़ी आज़माएँ।', 'Show all photos': 'सभी फ़ोटो दिखाएँ', 'Save my photos': 'मेरी फ़ोटो सेव करें', 'Try another selfie': 'दूसरी सेल्फ़ी आज़माएँ', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'यह ब्राउज़र ऐसा नहीं कर सकता। Chrome, Safari या Firefox आज़माएँ।' },
    id: { 'Find me': 'Temukan saya', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Ambil selfie atau pilih foto Anda, lalu lihat hanya foto yang ada Anda di dalamnya. Wajah Anda hanya diperiksa di ponsel ini: tidak ada yang diunggah.', 'Take a selfie': 'Ambil selfie', 'Choose a photo of me': 'Pilih foto saya', 'Getting ready… (first time: about 12 MB)': 'Menyiapkan… (pertama kali: sekitar 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Tidak ada wajah di foto ini. Coba foto lain sambil melihat ke kamera.', 'Looking at photo {i} of {n}…': 'Memeriksa foto {i} dari {n}…', 'Stop': 'Berhenti', 'You are in {n} photos.': 'Anda ada di {n} foto.', 'You are in 1 photo.': 'Anda ada di 1 foto.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Anda tidak ditemukan di foto mana pun. Coba selfie yang lebih jelas dengan cahaya yang baik.', 'Show all photos': 'Tampilkan semua foto', 'Save my photos': 'Simpan foto saya', 'Try another selfie': 'Coba selfie lain', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Browser ini tidak bisa melakukannya. Coba Chrome, Safari, atau Firefox.' },
    it: { 'Find me': 'Trovami', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Scatta un selfie o scegli una tua foto e vedi solo le foto in cui ci sei. Il tuo viso viene esaminato solo su questo telefono: non viene caricato nulla.', 'Take a selfie': 'Scatta un selfie', 'Choose a photo of me': 'Scegli una mia foto', 'Getting ready… (first time: about 12 MB)': 'Preparazione… (la prima volta: circa 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Nessun viso trovato in questa foto. Prova con un\'altra, guardando la fotocamera.', 'Looking at photo {i} of {n}…': 'Esame della foto {i} di {n}…', 'Stop': 'Ferma', 'You are in {n} photos.': 'Sei in {n} foto.', 'You are in 1 photo.': 'Sei in 1 foto.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Non sei stato trovato in nessuna foto. Prova un selfie più nitido, con una buona luce.', 'Show all photos': 'Mostra tutte le foto', 'Save my photos': 'Salva le mie foto', 'Try another selfie': 'Prova un altro selfie', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Questo browser non può farlo. Prova Chrome, Safari o Firefox.' },
    ja: { 'Find me': '自分を探す', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': '自撮りするか自分の写真を選ぶと、自分が写っている写真だけが表示されます。顔はこのスマートフォンの中だけで調べられ、何もアップロードされません。', 'Take a selfie': '自撮りする', 'Choose a photo of me': '自分の写真を選ぶ', 'Getting ready… (first time: about 12 MB)': '準備中…（初回は約 12 MB）', 'No face was found in this photo. Try another one, looking at the camera.': 'この写真には顔が見つかりませんでした。カメラを見ている別の写真で試してください。', 'Looking at photo {i} of {n}…': '{n} 枚中 {i} 枚目を確認中…', 'Stop': '止める', 'You are in {n} photos.': 'あなたは {n} 枚の写真に写っています。', 'You are in 1 photo.': 'あなたは 1 枚の写真に写っています。', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'どの写真にも見つかりませんでした。明るい場所で、よりはっきりした自撮りを試してください。', 'Show all photos': 'すべての写真を表示', 'Save my photos': '自分の写真を保存', 'Try another selfie': '別の自撮りで試す', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'このブラウザではできません。Chrome、Safari、Firefox をお試しください。' },
    ko: { 'Find me': '나 찾기', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': '셀카를 찍거나 내 사진을 고르면 내가 나온 사진만 볼 수 있습니다. 얼굴은 이 휴대폰에서만 확인되며 아무것도 업로드되지 않습니다.', 'Take a selfie': '셀카 찍기', 'Choose a photo of me': '내 사진 고르기', 'Getting ready… (first time: about 12 MB)': '준비 중… (처음 한 번: 약 12MB)', 'No face was found in this photo. Try another one, looking at the camera.': '이 사진에서 얼굴을 찾지 못했습니다. 카메라를 보는 다른 사진으로 해 보세요.', 'Looking at photo {i} of {n}…': '{n}장 중 {i}번째 사진 확인 중…', 'Stop': '중지', 'You are in {n} photos.': '{n}장의 사진에 나왔습니다.', 'You are in 1 photo.': '1장의 사진에 나왔습니다.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': '어떤 사진에서도 찾지 못했습니다. 밝은 곳에서 더 선명한 셀카로 해 보세요.', 'Show all photos': '모든 사진 보기', 'Save my photos': '내 사진 저장', 'Try another selfie': '다른 셀카로 해 보기', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': '이 브라우저에서는 할 수 없습니다. Chrome, Safari 또는 Firefox를 사용해 보세요.' },
    pl: { 'Find me': 'Znajdź mnie', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Zrób selfie lub wybierz swoje zdjęcie i zobacz tylko zdjęcia, na których jesteś. Twoja twarz jest sprawdzana tylko na tym telefonie: nic nie jest wysyłane.', 'Take a selfie': 'Zrób selfie', 'Choose a photo of me': 'Wybierz moje zdjęcie', 'Getting ready… (first time: about 12 MB)': 'Przygotowanie… (za pierwszym razem: około 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Na tym zdjęciu nie znaleziono twarzy. Spróbuj innego, patrząc w aparat.', 'Looking at photo {i} of {n}…': 'Sprawdzanie zdjęcia {i} z {n}…', 'Stop': 'Zatrzymaj', 'You are in {n} photos.': 'Jesteś na {n} zdjęciach.', 'You are in 1 photo.': 'Jesteś na 1 zdjęciu.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Nie znaleziono cię na żadnym zdjęciu. Spróbuj wyraźniejszego selfie przy dobrym świetle.', 'Show all photos': 'Pokaż wszystkie zdjęcia', 'Save my photos': 'Zapisz moje zdjęcia', 'Try another selfie': 'Spróbuj innego selfie', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Ta przeglądarka tego nie potrafi. Spróbuj Chrome, Safari lub Firefox.' },
    pt: { 'Find me': 'Encontrar-me', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Tire uma selfie ou escolha uma foto sua e veja só as fotos em que você aparece. Seu rosto é analisado só neste celular: nada é enviado.', 'Take a selfie': 'Tirar uma selfie', 'Choose a photo of me': 'Escolher uma foto minha', 'Getting ready… (first time: about 12 MB)': 'Preparando… (na primeira vez: cerca de 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Nenhum rosto foi encontrado nesta foto. Tente outra, olhando para a câmera.', 'Looking at photo {i} of {n}…': 'Analisando a foto {i} de {n}…', 'Stop': 'Parar', 'You are in {n} photos.': 'Você aparece em {n} fotos.', 'You are in 1 photo.': 'Você aparece em 1 foto.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Você não foi encontrado em nenhuma foto. Tente uma selfie mais nítida, com boa luz.', 'Show all photos': 'Mostrar todas as fotos', 'Save my photos': 'Salvar minhas fotos', 'Try another selfie': 'Tentar outra selfie', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Este navegador não consegue fazer isso. Tente o Chrome, o Safari ou o Firefox.' },
    ru: { 'Find me': 'Найти меня', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Сделайте селфи или выберите своё фото и смотрите только снимки, где есть вы. Лицо проверяется только на этом телефоне: ничего не загружается.', 'Take a selfie': 'Сделать селфи', 'Choose a photo of me': 'Выбрать своё фото', 'Getting ready… (first time: about 12 MB)': 'Подготовка… (в первый раз: около 12 МБ)', 'No face was found in this photo. Try another one, looking at the camera.': 'На этом фото не найдено лицо. Попробуйте другое, где вы смотрите в камеру.', 'Looking at photo {i} of {n}…': 'Проверка фото {i} из {n}…', 'Stop': 'Остановить', 'You are in {n} photos.': 'Вы есть на {n} фото.', 'You are in 1 photo.': 'Вы есть на 1 фото.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Вас не нашли ни на одном фото. Попробуйте более чёткое селфи при хорошем свете.', 'Show all photos': 'Показать все фото', 'Save my photos': 'Сохранить мои фото', 'Try another selfie': 'Попробовать другое селфи', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Этот браузер так не умеет. Попробуйте Chrome, Safari или Firefox.' },
    th: { 'Find me': 'หาฉัน', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'ถ่ายเซลฟี่หรือเลือกรูปของคุณ แล้วดูเฉพาะรูปที่มีคุณอยู่ ใบหน้าของคุณถูกตรวจบนโทรศัพท์เครื่องนี้เท่านั้น: ไม่มีอะไรถูกอัปโหลด', 'Take a selfie': 'ถ่ายเซลฟี่', 'Choose a photo of me': 'เลือกรูปของฉัน', 'Getting ready… (first time: about 12 MB)': 'กำลังเตรียม… (ครั้งแรก: ประมาณ 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'ไม่พบใบหน้าในรูปนี้ ลองรูปอื่นที่มองกล้อง', 'Looking at photo {i} of {n}…': 'กำลังดูรูปที่ {i} จาก {n}…', 'Stop': 'หยุด', 'You are in {n} photos.': 'คุณอยู่ใน {n} รูป', 'You are in 1 photo.': 'คุณอยู่ใน 1 รูป', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'ไม่พบคุณในรูปใดเลย ลองเซลฟี่ที่ชัดขึ้นในที่แสงดี', 'Show all photos': 'แสดงรูปทั้งหมด', 'Save my photos': 'บันทึกรูปของฉัน', 'Try another selfie': 'ลองเซลฟี่อื่น', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'เบราว์เซอร์นี้ทำไม่ได้ ลอง Chrome, Safari หรือ Firefox' },
    tr: { 'Find me': 'Beni bul', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Bir selfie çekin ya da kendi fotoğrafınızı seçin, yalnızca içinde olduğunuz fotoğrafları görün. Yüzünüz yalnızca bu telefonda incelenir: hiçbir şey yüklenmez.', 'Take a selfie': 'Selfie çek', 'Choose a photo of me': 'Benim bir fotoğrafımı seç', 'Getting ready… (first time: about 12 MB)': 'Hazırlanıyor… (ilk sefer: yaklaşık 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Bu fotoğrafta yüz bulunamadı. Kameraya bakarak başka bir tane deneyin.', 'Looking at photo {i} of {n}…': '{n} fotoğraftan {i}. inceleniyor…', 'Stop': 'Durdur', 'You are in {n} photos.': '{n} fotoğrafta varsınız.', 'You are in 1 photo.': '1 fotoğrafta varsınız.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Hiçbir fotoğrafta bulunamadınız. İyi ışıkta daha net bir selfie deneyin.', 'Show all photos': 'Tüm fotoğrafları göster', 'Save my photos': 'Fotoğraflarımı kaydet', 'Try another selfie': 'Başka bir selfie dene', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Bu tarayıcı bunu yapamıyor. Chrome, Safari veya Firefox deneyin.' },
    ur: { 'Find me': 'مجھے ڈھونڈیں', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'سیلفی لیں یا اپنی کوئی تصویر چنیں، اور صرف وہ تصویریں دیکھیں جن میں آپ ہیں۔ آپ کا چہرہ صرف اسی فون پر دیکھا جاتا ہے: کچھ بھی اپ لوڈ نہیں ہوتا۔', 'Take a selfie': 'سیلفی لیں', 'Choose a photo of me': 'میری ایک تصویر چنیں', 'Getting ready… (first time: about 12 MB)': 'تیاری ہو رہی ہے… (پہلی بار: تقریباً 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'اس تصویر میں کوئی چہرہ نہیں ملا۔ کیمرے کی طرف دیکھتے ہوئے کوئی اور آزمائیں۔', 'Looking at photo {i} of {n}…': '{n} میں سے تصویر {i} دیکھی جا رہی ہے…', 'Stop': 'روکیں', 'You are in {n} photos.': 'آپ {n} تصویروں میں ہیں۔', 'You are in 1 photo.': 'آپ 1 تصویر میں ہیں۔', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'آپ کسی تصویر میں نہیں ملے۔ اچھی روشنی میں زیادہ صاف سیلفی آزمائیں۔', 'Show all photos': 'سب تصویریں دکھائیں', 'Save my photos': 'میری تصویریں محفوظ کریں', 'Try another selfie': 'کوئی اور سیلفی آزمائیں', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'یہ براؤزر یہ نہیں کر سکتا۔ Chrome، Safari یا Firefox آزمائیں۔' },
    vi: { 'Find me': 'Tìm tôi', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': 'Chụp ảnh selfie hoặc chọn một ảnh của bạn, rồi chỉ xem những ảnh có bạn. Khuôn mặt của bạn chỉ được xem trên điện thoại này: không có gì được tải lên.', 'Take a selfie': 'Chụp selfie', 'Choose a photo of me': 'Chọn ảnh của tôi', 'Getting ready… (first time: about 12 MB)': 'Đang chuẩn bị… (lần đầu: khoảng 12 MB)', 'No face was found in this photo. Try another one, looking at the camera.': 'Không tìm thấy khuôn mặt trong ảnh này. Hãy thử ảnh khác, nhìn vào máy ảnh.', 'Looking at photo {i} of {n}…': 'Đang xem ảnh {i} / {n}…', 'Stop': 'Dừng', 'You are in {n} photos.': 'Bạn có trong {n} ảnh.', 'You are in 1 photo.': 'Bạn có trong 1 ảnh.', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': 'Không tìm thấy bạn trong ảnh nào. Hãy thử selfie rõ hơn, đủ sáng.', 'Show all photos': 'Hiện tất cả ảnh', 'Save my photos': 'Lưu ảnh của tôi', 'Try another selfie': 'Thử selfie khác', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': 'Trình duyệt này không làm được. Hãy thử Chrome, Safari hoặc Firefox.' },
    zh: { 'Find me': '找到我', 'Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.': '拍一张自拍或选一张你自己的照片，只看有你的照片。你的脸只在这部手机上识别：不会上传任何东西。', 'Take a selfie': '拍自拍', 'Choose a photo of me': '选一张我的照片', 'Getting ready… (first time: about 12 MB)': '正在准备…（第一次：约 12 MB）', 'No face was found in this photo. Try another one, looking at the camera.': '这张照片里没有找到人脸。换一张看着镜头的照片试试。', 'Looking at photo {i} of {n}…': '正在查看第 {i} 张，共 {n} 张…', 'Stop': '停止', 'You are in {n} photos.': '有你的照片：{n} 张。', 'You are in 1 photo.': '有你的照片：1 张。', 'You weren\'t found in any photo. Try a clearer selfie, in good light.': '没有在任何照片中找到你。请在光线好的地方拍一张更清楚的自拍。', 'Show all photos': '显示全部照片', 'Save my photos': '保存我的照片', 'Try another selfie': '换一张自拍', 'This browser can\'t do that. Try Chrome, Safari or Firefox.': '这个浏览器做不到。请试试 Chrome、Safari 或 Firefox。' },
  };
  let lang = 'en';
  const t = (s, vars) => {
    let out = (TEXT[lang] && TEXT[lang][s]) || s;
    for (const [k, v] of Object.entries(vars || {})) out = out.split(`{${k}}`).join(v);
    return out;
  };

  // ---------- The models ----------
  let ortP = null;
  const sessions = {};
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(src));
      document.head.appendChild(s);
    });
  }
  function ortReady() {
    if (!ortP) {
      ortP = (window.ort ? Promise.resolve() : loadScript(ORT)).then(() => {
        const ort = window.ort;
        if (!ort || typeof WebAssembly !== 'object') throw new Error(t('This browser can\'t do that. Try Chrome, Safari or Firefox.'));
        if (!ort.env.wasm.wasmPaths) ort.env.wasm.wasmPaths = { mjs: `${location.origin}/bg/ort-wasm-simd-threaded.mjs?v=1.31.1`, wasm: `${location.origin}/bg/ort-wasm-simd-threaded.wasm?v=1.31.1` };
        ort.env.wasm.numThreads = 1;
        ort.env.logLevel = 'error';
        return ort;
      });
      ortP.catch(() => { ortP = null; });
    }
    return ortP;
  }
  async function session(name) {
    if (sessions[name]) return sessions[name];
    const ort = await ortReady();
    const res = await fetch(MODEL[name]);
    if (!res.ok) throw new Error('model ' + res.status);
    sessions[name] = await ort.InferenceSession.create(new Uint8Array(await res.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    return sessions[name];
  }

  // ---------- Faces: where (RetinaFace, as in super3.js) ----------
  function iou(a, b) {
    const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y), x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
    const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
    return inter / (a.w * a.h + b.w * b.h - inter || 1);
  }
  function priors(ih, iw) {
    const out = [];
    const steps = [8, 16, 32], sizes = [[16, 32], [64, 128], [256, 512]];
    steps.forEach((step, k) => {
      const fh = Math.ceil(ih / step), fw = Math.ceil(iw / step);
      for (let i = 0; i < fh; i++) for (let j = 0; j < fw; j++) for (const m of sizes[k]) out.push([(j + 0.5) * step / iw, (i + 0.5) * step / ih, m / iw, m / ih]);
    });
    return out;
  }
  async function findFaces(src, side = 960) {
    const s = await session('faces');
    const ort = window.ort;
    const W = src.width || src.naturalWidth, H = src.height || src.naturalHeight;
    const k = Math.min(1, side / Math.max(W, H));
    const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
    const iw = Math.ceil(w / 32) * 32, ih = Math.ceil(h / 32) * 32;
    const c = Object.assign(document.createElement('canvas'), { width: iw, height: ih });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000';
    g.fillRect(0, 0, iw, ih);
    g.drawImage(src, 0, 0, w, h);
    const px = g.getImageData(0, 0, iw, ih).data;
    const N = iw * ih;
    const data = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) { data[i] = px[i * 4 + 2] - 104; data[N + i] = px[i * 4 + 1] - 117; data[2 * N + i] = px[i * 4] - 123; }
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, ih, iw]) });
    const loc = out.loc?.data || out[s.outputNames[0]].data;
    const conf = out.conf?.data || out[s.outputNames[1]].data;
    const lms = out.landmarks?.data || out[s.outputNames[2]].data;
    const pr = priors(ih, iw);
    const found = [];
    for (let p = 0; p < pr.length; p++) {
      const score = conf[p * 2 + 1];
      if (!(score > 0.6)) continue;
      const [cx, cy, sw, sh] = pr[p];
      const x = cx + loc[p * 4] * 0.1 * sw, y = cy + loc[p * 4 + 1] * 0.1 * sh;
      const bw = sw * Math.exp(loc[p * 4 + 2] * 0.2), bh = sh * Math.exp(loc[p * 4 + 3] * 0.2);
      found.push({ x: (x - bw / 2) * iw / k, y: (y - bh / 2) * ih / k, w: bw * iw / k, h: bh * ih / k, s: score,
        pts: [0, 1, 2, 3, 4].map((q) => [(cx + lms[p * 10 + q * 2] * 0.1 * sw) * iw / k, (cy + lms[p * 10 + q * 2 + 1] * 0.1 * sh) * ih / k]) });
    }
    c.width = c.height = 0;
    found.sort((a, b) => b.s - a.s);
    const keep = [];
    for (const b of found) if (keep.every((x) => iou(x, b) < 0.4)) keep.push(b);
    return keep;
  }

  // ---------- Faces: who (SFace) ----------
  // Where the five points go on the 112 x 112 face (ArcFace's standard place)
  const TEMPLATE = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
  // The turn, size and shift that best move the points onto the template: x' = a x - b y + tx, y' = b x + a y + ty
  function similarity(src, dst) {
    const n = src.length;
    let sx = 0, sy = 0, dx = 0, dy = 0;
    for (let i = 0; i < n; i++) { sx += src[i][0]; sy += src[i][1]; dx += dst[i][0]; dy += dst[i][1]; }
    sx /= n; sy /= n; dx /= n; dy /= n;
    let num1 = 0, num2 = 0, den = 0;
    for (let i = 0; i < n; i++) {
      const x = src[i][0] - sx, y = src[i][1] - sy, u = dst[i][0] - dx, v = dst[i][1] - dy;
      num1 += x * u + y * v;
      num2 += x * v - y * u;
      den += x * x + y * y;
    }
    const a = num1 / (den || 1), b = num2 / (den || 1);
    return { a, b, tx: dx - (a * sx - b * sy), ty: dy - (b * sx + a * sy) };
  }
  async function describe(src, face) {
    const s = await session('id');
    const ort = window.ort;
    const m = similarity(face.pts, TEMPLATE);
    const c = Object.assign(document.createElement('canvas'), { width: 112, height: 112 });
    const g = c.getContext('2d', { willReadFrequently: true });
    g.setTransform(m.a, m.b, -m.b, m.a, m.tx, m.ty);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, 0, 0);
    const px = g.getImageData(0, 0, 112, 112).data;
    const N = 112 * 112;
    const data = new Float32Array(3 * N);
    for (let i = 0; i < N; i++) { data[i] = px[i * 4]; data[N + i] = px[i * 4 + 1]; data[2 * N + i] = px[i * 4 + 2]; } // RGB, 0..255
    const out = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, 112, 112]) });
    const v = out[s.outputNames[0]].data;
    let len = 0;
    for (let i = 0; i < v.length; i++) len += v[i] * v[i];
    len = Math.sqrt(len) || 1;
    return Float32Array.from(v, (x) => x / len);
  }
  const same = (a, b) => { let d = 0; for (let i = 0; i < a.length; i++) d += a[i] * b[i]; return d; };
  async function bitmap(blob) {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch {}
    const url = URL.createObjectURL(blob);
    try { return await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; }); } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  // The face numbers of every face in a photo (the biggest faces first)
  async function facesIn(blob, side) {
    const bmp = await bitmap(blob);
    try {
      const faces = (await findFaces(bmp, side)).sort((a, b) => b.w * b.h - a.w * a.h).slice(0, 30);
      const out = [];
      for (const f of faces) out.push({ w: f.w, v: await describe(bmp, f) });
      return out;
    } finally { bmp.close?.(); }
  }

  // ---------- The album ----------
  const known = new Map(); // photo n -> [{ w, v }] (kept while the page is open, for a second try)
  async function photoFaces(api, n) {
    if (known.has(n)) return known.get(n);
    // The small picture (480 px) first: no face, or big enough faces, and the photo needn't be fetched
    const small = await facesIn(await api.thumb(n), 480);
    let faces = small;
    if (small.length && small.some((f) => f.w < 90)) {
      try { faces = await facesIn(await api.full(n), 1600); } catch {}
    }
    known.set(n, faces);
    return faces;
  }
  let running = null;
  function open(api) {
    lang = api.lang || 'en';
    const box = api.panel;
    box.hidden = false;
    box.innerHTML = `<p class="fm-about"></p><div class="ev-tools fm-pick"><label class="ev-btn primary fm-btn"><input type="file" accept="image/*" capture="user" hidden data-fm="selfie"><span></span></label>
      <label class="ev-btn fm-btn"><input type="file" accept="image/*" hidden data-fm="photo"><span></span></label></div>
      <p class="fm-state" role="status"></p><div class="ev-tools fm-done" hidden><button type="button" class="ev-btn" data-fm="all"></button>
      <button type="button" class="ev-btn primary" data-fm="save"></button><button type="button" class="ev-btn" data-fm="stop" hidden></button></div>`;
    box.querySelector('.fm-about').textContent = t('Take a selfie or choose a photo of you, and see only the photos you are in. Your face is looked at on this phone only: nothing is uploaded.');
    box.querySelector('[data-fm=selfie] + span').textContent = '🤳 ' + t('Take a selfie');
    box.querySelector('[data-fm=photo] + span').textContent = t('Choose a photo of me');
    box.querySelector('[data-fm=all]').textContent = t('Show all photos');
    box.querySelector('[data-fm=save]').textContent = t('Save my photos');
    box.querySelector('[data-fm=stop]').textContent = t('Stop');
    const state = box.querySelector('.fm-state');
    const done = box.querySelector('.fm-done');
    let found = new Set();
    for (const input of box.querySelectorAll('input[type=file]')) {
      input.onchange = () => {
        const f = input.files[0];
        input.value = '';
        if (f) run(f);
      };
    }
    box.querySelector('[data-fm=all]').onclick = () => { if (running) running.stop = true; api.show(null); box.hidden = true; };
    box.querySelector('[data-fm=save]').onclick = () => { if (found.size) api.save(found); };
    box.querySelector('[data-fm=stop]').onclick = () => { if (running) running.stop = true; };
    async function run(file) {
      if (running) running.stop = true;
      const job = running = { stop: false };
      found = new Set();
      done.hidden = true;
      box.querySelector('[data-fm=stop]').hidden = false;
      state.textContent = t('Getting ready… (first time: about 12 MB)');
      let me;
      try {
        const faces = await facesIn(file, 960);
        if (!faces.length) { state.textContent = t('No face was found in this photo. Try another one, looking at the camera.'); return; }
        me = faces[0].v; // the biggest face: the selfie's own
      } catch (err) {
        state.textContent = err.message && !/^model|\.js/.test(err.message) ? err.message : t('This browser can\'t do that. Try Chrome, Safari or Firefox.');
        return;
      }
      const list = api.list().filter((x) => !x.video);
      done.hidden = false;
      api.show(found);
      for (let i = 0; i < list.length; i++) {
        if (job.stop) break;
        state.textContent = t('Looking at photo {i} of {n}…', { i: i + 1, n: list.length });
        try {
          const faces = await photoFaces(api, list[i].n);
          if (faces.some((f) => same(f.v, me) >= SAME)) { found.add(list[i].n); api.show(found); }
        } catch {}
      }
      if (running === job) running = null;
      box.querySelector('[data-fm=stop]').hidden = true;
      box.querySelector('[data-fm=save]').hidden = !found.size;
      state.textContent = found.size ? (found.size === 1 ? t('You are in 1 photo.') : t('You are in {n} photos.', { n: found.size }))
        : t('You weren\'t found in any photo. Try a clearer selfie, in good light.');
      if (!found.size) box.querySelector('[data-fm=selfie] + span').textContent = '🤳 ' + t('Try another selfie');
    }
  }
  window.FindMe = { open, t, facesIn, findFaces, describe, same, similarity, SAME };
})();
