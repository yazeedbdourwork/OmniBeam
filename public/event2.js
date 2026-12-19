// OmniBeam event album extras (2026-12-19), on the album page after event.js (which gives window.EvAlbum):
// - Hearts: anyone can put a heart on a photo; the number shows on the photo. The server keeps only a hash of a
//   random id this browser keeps (omnibeam-album-g), once per photo.
// - Approve photos first (the host): guests' new photos wait, unseen by the others, until the host lets them in.
// - Keep longer (the host): 7 or 30 more days from now, up to the server's longest.
// - Slideshow: the photos big on a screen or a TV (or a projector at the party), one after the other, with the newest
//   ones first as they arrive and the QR code in a corner so more guests can add theirs. ?show=1 starts it.
// - Make a video: the album's photos as an MP4 (made on this device with Mediabunny, like File tools' Photos to a video).
'use strict';
(function () {
  const A = window.EvAlbum;
  if (!A) return;
  const $ = (s, el = document) => el.querySelector(s);
  const t = A.t;
  const X1219 = {
    ar: {"Heart": "قلب", "Waiting for you": "بانتظارك", "Let it in": "اسمح بها", "Approve photos before everyone sees them": "وافق على الصور قبل أن يراها الجميع", "Your photos show once the host lets them in.": "تظهر صورك بعد أن يسمح بها المضيف.", "{n} photos wait for you.": "{n} صور بانتظارك.", "Keep longer": "احتفظ به مدة أطول", "7 more days": "7 أيام أخرى", "30 more days": "30 يومًا أخرى", "The album now stays until {date}.": "سيبقى الألبوم الآن حتى {date}.", "Slideshow": "عرض شرائح", "Stop the slideshow": "أوقف عرض الشرائح", "Make a video": "اصنع فيديو", "Making the video… {pct}%": "جارٍ صنع الفيديو… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "هذا المتصفح لا يستطيع صنع فيديو. Chrome وEdge وSafari يستطيعون.", "Your video is ready ✓": "الفيديو جاهز ✓", "There are no photos for a video yet.": "لا توجد صور لفيديو بعد."},
    bn: {"Heart": "হার্ট", "Waiting for you": "আপনার অপেক্ষায়", "Let it in": "ঢুকতে দিন", "Approve photos before everyone sees them": "সবাই দেখার আগে ছবি অনুমোদন করুন", "Your photos show once the host lets them in.": "আয়োজক অনুমোদন দিলে আপনার ছবি দেখা যাবে।", "{n} photos wait for you.": "{n}টি ছবি আপনার অপেক্ষায়।", "Keep longer": "আরও বেশি দিন রাখুন", "7 more days": "আরও 7 দিন", "30 more days": "আরও 30 দিন", "The album now stays until {date}.": "অ্যালবাম এখন {date} পর্যন্ত থাকবে।", "Slideshow": "স্লাইডশো", "Stop the slideshow": "স্লাইডশো বন্ধ করুন", "Make a video": "ভিডিও বানান", "Making the video… {pct}%": "ভিডিও বানানো হচ্ছে… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "এই ব্রাউজার ভিডিও বানাতে পারে না। Chrome, Edge ও Safari পারে।", "Your video is ready ✓": "আপনার ভিডিও তৈরি ✓", "There are no photos for a video yet.": "ভিডিওর জন্য এখনও কোনো ছবি নেই।"},
    de: {"Heart": "Herz", "Waiting for you": "Wartet auf dich", "Let it in": "Reinlassen", "Approve photos before everyone sees them": "Fotos freigeben, bevor alle sie sehen", "Your photos show once the host lets them in.": "Deine Fotos erscheinen, sobald der Gastgeber sie freigibt.", "{n} photos wait for you.": "{n} Fotos warten auf dich.", "Keep longer": "Länger behalten", "7 more days": "7 Tage mehr", "30 more days": "30 Tage mehr", "The album now stays until {date}.": "Das Album bleibt jetzt bis {date}.", "Slideshow": "Diashow", "Stop the slideshow": "Diashow beenden", "Make a video": "Video machen", "Making the video… {pct}%": "Video wird erstellt … {pct} %", "This browser can't make videos. Chrome, Edge and Safari can.": "Dieser Browser kann keine Videos erstellen. Chrome, Edge und Safari können das.", "Your video is ready ✓": "Dein Video ist fertig ✓", "There are no photos for a video yet.": "Noch keine Fotos für ein Video."},
    es: {"Heart": "Me gusta", "Waiting for you": "Esperando tu aprobación", "Let it in": "Dejarla entrar", "Approve photos before everyone sees them": "Aprobar las fotos antes de que todos las vean", "Your photos show once the host lets them in.": "Tus fotos aparecerán cuando el anfitrión las apruebe.", "{n} photos wait for you.": "{n} fotos esperan tu aprobación.", "Keep longer": "Mantener más tiempo", "7 more days": "7 días más", "30 more days": "30 días más", "The album now stays until {date}.": "Ahora el álbum sigue hasta el {date}.", "Slideshow": "Presentación", "Stop the slideshow": "Detener la presentación", "Make a video": "Hacer un vídeo", "Making the video… {pct}%": "Haciendo el vídeo… {pct} %", "This browser can't make videos. Chrome, Edge and Safari can.": "Este navegador no puede hacer vídeos. Chrome, Edge y Safari sí pueden.", "Your video is ready ✓": "Tu vídeo está listo ✓", "There are no photos for a video yet.": "Aún no hay fotos para un vídeo."},
    fa: {"Heart": "قلب", "Waiting for you": "در انتظار شما", "Let it in": "راه بده", "Approve photos before everyone sees them": "تأیید عکس‌ها پیش از دیدن همه", "Your photos show once the host lets them in.": "عکس‌های شما پس از تأیید میزبان نشان داده می‌شوند.", "{n} photos wait for you.": "{n} عکس در انتظار شماست.", "Keep longer": "نگه‌داشتن طولانی‌تر", "7 more days": "۷ روز بیشتر", "30 more days": "۳۰ روز بیشتر", "The album now stays until {date}.": "آلبوم حالا تا {date} می‌ماند.", "Slideshow": "نمایش اسلاید", "Stop the slideshow": "توقف نمایش اسلاید", "Make a video": "ساختن ویدیو", "Making the video… {pct}%": "در حال ساختن ویدیو… {pct}٪", "This browser can't make videos. Chrome, Edge and Safari can.": "این مرورگر نمی‌تواند ویدیو بسازد. Chrome، Edge و Safari می‌توانند.", "Your video is ready ✓": "ویدیوی شما آماده است ✓", "There are no photos for a video yet.": "هنوز عکسی برای ویدیو نیست."},
    fr: {"Heart": "J'aime", "Waiting for you": "En attente de vous", "Let it in": "L'accepter", "Approve photos before everyone sees them": "Approuver les photos avant que tout le monde les voie", "Your photos show once the host lets them in.": "Vos photos apparaîtront quand l'organisateur les acceptera.", "{n} photos wait for you.": "{n} photos vous attendent.", "Keep longer": "Garder plus longtemps", "7 more days": "7 jours de plus", "30 more days": "30 jours de plus", "The album now stays until {date}.": "L'album reste maintenant jusqu'au {date}.", "Slideshow": "Diaporama", "Stop the slideshow": "Arrêter le diaporama", "Make a video": "Faire une vidéo", "Making the video… {pct}%": "Création de la vidéo… {pct} %", "This browser can't make videos. Chrome, Edge and Safari can.": "Ce navigateur ne peut pas créer de vidéos. Chrome, Edge et Safari le peuvent.", "Your video is ready ✓": "Votre vidéo est prête ✓", "There are no photos for a video yet.": "Il n'y a pas encore de photos pour une vidéo."},
    hi: {"Heart": "दिल", "Waiting for you": "आपका इंतज़ार", "Let it in": "अंदर आने दें", "Approve photos before everyone sees them": "सबके देखने से पहले फ़ोटो मंज़ूर करें", "Your photos show once the host lets them in.": "होस्ट के मंज़ूर करने पर आपकी फ़ोटो दिखेंगी।", "{n} photos wait for you.": "{n} फ़ोटो आपका इंतज़ार कर रही हैं।", "Keep longer": "और देर तक रखें", "7 more days": "7 दिन और", "30 more days": "30 दिन और", "The album now stays until {date}.": "एल्बम अब {date} तक रहेगा।", "Slideshow": "स्लाइडशो", "Stop the slideshow": "स्लाइडशो बंद करें", "Make a video": "वीडियो बनाएँ", "Making the video… {pct}%": "वीडियो बन रहा है… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "यह ब्राउज़र वीडियो नहीं बना सकता। Chrome, Edge और Safari बना सकते हैं।", "Your video is ready ✓": "आपका वीडियो तैयार है ✓", "There are no photos for a video yet.": "वीडियो के लिए अभी कोई फ़ोटो नहीं।"},
    id: {"Heart": "Hati", "Waiting for you": "Menunggu Anda", "Let it in": "Izinkan masuk", "Approve photos before everyone sees them": "Setujui foto sebelum semua orang melihatnya", "Your photos show once the host lets them in.": "Foto Anda muncul setelah tuan rumah mengizinkannya.", "{n} photos wait for you.": "{n} foto menunggu Anda.", "Keep longer": "Simpan lebih lama", "7 more days": "7 hari lagi", "30 more days": "30 hari lagi", "The album now stays until {date}.": "Album sekarang bertahan sampai {date}.", "Slideshow": "Tayangan slide", "Stop the slideshow": "Hentikan tayangan slide", "Make a video": "Buat video", "Making the video… {pct}%": "Membuat video… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Browser ini tidak bisa membuat video. Chrome, Edge, dan Safari bisa.", "Your video is ready ✓": "Video Anda siap ✓", "There are no photos for a video yet.": "Belum ada foto untuk video."},
    it: {"Heart": "Cuore", "Waiting for you": "In attesa di te", "Let it in": "Fallo entrare", "Approve photos before everyone sees them": "Approva le foto prima che tutti le vedano", "Your photos show once the host lets them in.": "Le tue foto appariranno quando l'organizzatore le approverà.", "{n} photos wait for you.": "{n} foto aspettano te.", "Keep longer": "Tieni più a lungo", "7 more days": "Altri 7 giorni", "30 more days": "Altri 30 giorni", "The album now stays until {date}.": "Ora l'album resta fino al {date}.", "Slideshow": "Presentazione", "Stop the slideshow": "Ferma la presentazione", "Make a video": "Fai un video", "Making the video… {pct}%": "Creazione del video… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Questo browser non può creare video. Chrome, Edge e Safari sì.", "Your video is ready ✓": "Il tuo video è pronto ✓", "There are no photos for a video yet.": "Non ci sono ancora foto per un video."},
    ja: {"Heart": "ハート", "Waiting for you": "承認待ち", "Let it in": "承認する", "Approve photos before everyone sees them": "みんなが見る前に写真を承認する", "Your photos show once the host lets them in.": "主催者が承認すると、あなたの写真が表示されます。", "{n} photos wait for you.": "{n} 枚の写真が承認を待っています。", "Keep longer": "期間を延ばす", "7 more days": "あと 7 日", "30 more days": "あと 30 日", "The album now stays until {date}.": "アルバムは {date} まで残ります。", "Slideshow": "スライドショー", "Stop the slideshow": "スライドショーを止める", "Make a video": "動画を作る", "Making the video… {pct}%": "動画を作成中… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "このブラウザでは動画を作れません。Chrome、Edge、Safari なら作れます。", "Your video is ready ✓": "動画ができました ✓", "There are no photos for a video yet.": "動画にする写真がまだありません。"},
    ko: {"Heart": "하트", "Waiting for you": "승인 대기", "Let it in": "들여보내기", "Approve photos before everyone sees them": "모두가 보기 전에 사진 승인하기", "Your photos show once the host lets them in.": "주최자가 승인하면 사진이 표시됩니다.", "{n} photos wait for you.": "사진 {n}장이 승인을 기다립니다.", "Keep longer": "더 오래 두기", "7 more days": "7일 더", "30 more days": "30일 더", "The album now stays until {date}.": "이제 앨범이 {date}까지 유지됩니다.", "Slideshow": "슬라이드쇼", "Stop the slideshow": "슬라이드쇼 멈추기", "Make a video": "동영상 만들기", "Making the video… {pct}%": "동영상 만드는 중… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "이 브라우저는 동영상을 만들 수 없습니다. Chrome, Edge, Safari는 가능합니다.", "Your video is ready ✓": "동영상이 준비되었습니다 ✓", "There are no photos for a video yet.": "아직 동영상으로 만들 사진이 없습니다."},
    pl: {"Heart": "Serduszko", "Waiting for you": "Czeka na ciebie", "Let it in": "Wpuść", "Approve photos before everyone sees them": "Zatwierdzaj zdjęcia, zanim wszyscy je zobaczą", "Your photos show once the host lets them in.": "Twoje zdjęcia pojawią się, gdy organizator je wpuści.", "{n} photos wait for you.": "Zdjęcia czekające na ciebie: {n}.", "Keep longer": "Zachowaj dłużej", "7 more days": "7 dni więcej", "30 more days": "30 dni więcej", "The album now stays until {date}.": "Album zostanie teraz do {date}.", "Slideshow": "Pokaz slajdów", "Stop the slideshow": "Zatrzymaj pokaz slajdów", "Make a video": "Zrób film", "Making the video… {pct}%": "Tworzenie filmu… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Ta przeglądarka nie umie tworzyć filmów. Chrome, Edge i Safari umieją.", "Your video is ready ✓": "Twój film jest gotowy ✓", "There are no photos for a video yet.": "Nie ma jeszcze zdjęć do filmu."},
    pt: {"Heart": "Curtir", "Waiting for you": "Aguardando você", "Let it in": "Deixar entrar", "Approve photos before everyone sees them": "Aprovar as fotos antes que todos vejam", "Your photos show once the host lets them in.": "Suas fotos aparecem quando o anfitrião aprovar.", "{n} photos wait for you.": "{n} fotos aguardam você.", "Keep longer": "Manter por mais tempo", "7 more days": "Mais 7 dias", "30 more days": "Mais 30 dias", "The album now stays until {date}.": "O álbum agora fica até {date}.", "Slideshow": "Apresentação", "Stop the slideshow": "Parar a apresentação", "Make a video": "Fazer um vídeo", "Making the video… {pct}%": "Fazendo o vídeo… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Este navegador não consegue fazer vídeos. Chrome, Edge e Safari conseguem.", "Your video is ready ✓": "Seu vídeo está pronto ✓", "There are no photos for a video yet.": "Ainda não há fotos para um vídeo."},
    ru: {"Heart": "Сердечко", "Waiting for you": "Ждёт вас", "Let it in": "Пропустить", "Approve photos before everyone sees them": "Одобрять фото, прежде чем их увидят все", "Your photos show once the host lets them in.": "Ваши фото появятся, когда организатор их пропустит.", "{n} photos wait for you.": "Фото ждут вас: {n}.", "Keep longer": "Продлить", "7 more days": "Ещё 7 дней", "30 more days": "Ещё 30 дней", "The album now stays until {date}.": "Теперь альбом будет доступен до {date}.", "Slideshow": "Слайд-шоу", "Stop the slideshow": "Остановить слайд-шоу", "Make a video": "Сделать видео", "Making the video… {pct}%": "Создание видео… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Этот браузер не умеет делать видео. Chrome, Edge и Safari умеют.", "Your video is ready ✓": "Ваше видео готово ✓", "There are no photos for a video yet.": "Для видео пока нет фото."},
    th: {"Heart": "หัวใจ", "Waiting for you": "รอคุณอนุมัติ", "Let it in": "ให้เข้า", "Approve photos before everyone sees them": "อนุมัติรูปก่อนให้ทุกคนเห็น", "Your photos show once the host lets them in.": "รูปของคุณจะแสดงเมื่อเจ้าภาพอนุมัติ", "{n} photos wait for you.": "มีรูป {n} รูปรอคุณอยู่", "Keep longer": "เก็บไว้นานขึ้น", "7 more days": "อีก 7 วัน", "30 more days": "อีก 30 วัน", "The album now stays until {date}.": "ตอนนี้อัลบั้มจะอยู่ถึง {date}", "Slideshow": "สไลด์โชว์", "Stop the slideshow": "หยุดสไลด์โชว์", "Make a video": "ทำวิดีโอ", "Making the video… {pct}%": "กำลังทำวิดีโอ… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "เบราว์เซอร์นี้ทำวิดีโอไม่ได้ Chrome, Edge และ Safari ทำได้", "Your video is ready ✓": "วิดีโอของคุณพร้อมแล้ว ✓", "There are no photos for a video yet.": "ยังไม่มีรูปสำหรับทำวิดีโอ"},
    tr: {"Heart": "Kalp", "Waiting for you": "Onayınızı bekliyor", "Let it in": "İçeri al", "Approve photos before everyone sees them": "Fotoğrafları herkes görmeden önce onayla", "Your photos show once the host lets them in.": "Fotoğraflarınız, düzenleyen onayladığında görünür.", "{n} photos wait for you.": "{n} fotoğraf onayınızı bekliyor.", "Keep longer": "Daha uzun tut", "7 more days": "7 gün daha", "30 more days": "30 gün daha", "The album now stays until {date}.": "Albüm artık {date} tarihine kadar kalacak.", "Slideshow": "Slayt gösterisi", "Stop the slideshow": "Slayt gösterisini durdur", "Make a video": "Video yap", "Making the video… {pct}%": "Video yapılıyor… %{pct}", "This browser can't make videos. Chrome, Edge and Safari can.": "Bu tarayıcı video yapamıyor. Chrome, Edge ve Safari yapabilir.", "Your video is ready ✓": "Videonuz hazır ✓", "There are no photos for a video yet.": "Video için henüz fotoğraf yok."},
    ur: {"Heart": "دل", "Waiting for you": "آپ کا انتظار", "Let it in": "اندر آنے دیں", "Approve photos before everyone sees them": "سب کے دیکھنے سے پہلے تصاویر منظور کریں", "Your photos show once the host lets them in.": "میزبان کی منظوری کے بعد آپ کی تصاویر نظر آئیں گی۔", "{n} photos wait for you.": "{n} تصاویر آپ کا انتظار کر رہی ہیں۔", "Keep longer": "زیادہ دیر رکھیں", "7 more days": "7 دن اور", "30 more days": "30 دن اور", "The album now stays until {date}.": "البم اب {date} تک رہے گا۔", "Slideshow": "سلائیڈ شو", "Stop the slideshow": "سلائیڈ شو بند کریں", "Make a video": "ویڈیو بنائیں", "Making the video… {pct}%": "ویڈیو بن رہی ہے… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "یہ براؤزر ویڈیو نہیں بنا سکتا۔ Chrome، Edge اور Safari بنا سکتے ہیں۔", "Your video is ready ✓": "آپ کی ویڈیو تیار ہے ✓", "There are no photos for a video yet.": "ویڈیو کے لیے ابھی کوئی تصویر نہیں۔"},
    vi: {"Heart": "Thả tim", "Waiting for you": "Đang chờ bạn", "Let it in": "Cho vào", "Approve photos before everyone sees them": "Duyệt ảnh trước khi mọi người thấy", "Your photos show once the host lets them in.": "Ảnh của bạn sẽ hiện khi chủ album cho vào.", "{n} photos wait for you.": "{n} ảnh đang chờ bạn.", "Keep longer": "Giữ lâu hơn", "7 more days": "Thêm 7 ngày", "30 more days": "Thêm 30 ngày", "The album now stays until {date}.": "Album giờ được giữ đến {date}.", "Slideshow": "Trình chiếu", "Stop the slideshow": "Dừng trình chiếu", "Make a video": "Làm video", "Making the video… {pct}%": "Đang làm video… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "Trình duyệt này không làm được video. Chrome, Edge và Safari làm được.", "Your video is ready ✓": "Video của bạn đã xong ✓", "There are no photos for a video yet.": "Chưa có ảnh nào để làm video."},
    zh: {"Heart": "爱心", "Waiting for you": "等待你批准", "Let it in": "允许", "Approve photos before everyone sees them": "先批准照片，再让所有人看到", "Your photos show once the host lets them in.": "主办人批准后，你的照片才会显示。", "{n} photos wait for you.": "{n} 张照片等待你批准。", "Keep longer": "延长保留", "7 more days": "再保留 7 天", "30 more days": "再保留 30 天", "The album now stays until {date}.": "相册现在保留到 {date}。", "Slideshow": "幻灯片", "Stop the slideshow": "停止幻灯片", "Make a video": "制作视频", "Making the video… {pct}%": "正在制作视频… {pct}%", "This browser can't make videos. Chrome, Edge and Safari can.": "此浏览器无法制作视频。Chrome、Edge 和 Safari 可以。", "Your video is ready ✓": "视频已制作好 ✓", "There are no photos for a video yet.": "还没有照片可以做成视频。"},
  };
  for (const [code, strings] of Object.entries(X1219)) if (A.TEXT[code]) Object.assign(A.TEXT[code], strings);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---- Hearts ----
  const G_KEY = 'omnibeam-album-g';
  const H_KEY = 'omnibeam-album-hearts'; // { "<album id>": [n, …] } hearts given from this browser
  function guestId() {
    let g = '';
    try { g = localStorage.getItem(G_KEY) || ''; } catch {}
    if (!/^[0-9a-f]{32}$/.test(g)) {
      g = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem(G_KEY, g); } catch {}
    }
    return g;
  }
  const hearted = () => { try { return new Set((JSON.parse(localStorage.getItem(H_KEY) || '{}')[A.id]) || []); } catch { return new Set(); } };
  function setHearted(n, on) {
    try {
      const all = JSON.parse(localStorage.getItem(H_KEY) || '{}');
      const set = new Set(all[A.id] || []);
      if (on) set.add(n); else set.delete(n);
      all[A.id] = [...set].slice(-3000);
      localStorage.setItem(H_KEY, JSON.stringify(all));
    } catch {}
  }
  async function heart(n) {
    const it = A.items.get(n);
    if (!it || it.wait) return;
    const on = !hearted().has(n);
    try {
      const r = await fetch(`/api/album/${A.id}/${n}/heart`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ g: guestId(), on }) });
      if (!r.ok) throw new Error();
      it.h = (await r.json()).h;
      setHearted(n, on);
      badge(it);
      if (A.viewing === n) viewed(n);
    } catch { A.status(t('Could not change it. Try again.')); }
  }
  function badge(it) {
    if (!it.el) return;
    let b = $('.hearts', it.el);
    if (it.h > 0) {
      if (!b) { b = document.createElement('span'); b.className = 'hearts'; it.el.append(b); }
      b.textContent = `♥ ${it.h}`;
      b.classList.toggle('mine-h', hearted().has(it.n));
    } else b?.remove();
    it.el.classList.toggle('wait', !!it.wait);
    let w = $('.wait-tag', it.el);
    if (it.wait && !w) { w = document.createElement('span'); w.className = 'wait-tag'; w.textContent = t('Waiting for you'); it.el.append(w); }
    if (!it.wait) w?.remove();
  }

  // ---- The viewer: a heart, and Let it in for the host ----
  const bar = $('#ev-view .ev-view-bar');
  const heartBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn heart' });
  heartBtn.dataset.act = 'heart';
  const okBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn primary', hidden: true });
  okBtn.dataset.act = 'ok';
  okBtn.textContent = t('Let it in');
  bar.prepend(heartBtn);
  bar.append(okBtn);
  heartBtn.onclick = (e) => { e.stopPropagation(); if (A.viewing != null) heart(A.viewing); };
  okBtn.onclick = async (e) => {
    e.stopPropagation();
    const n = A.viewing;
    try {
      const r = await fetch(`/api/album/${A.id}/${n}/ok`, { method: 'POST', headers: { 'X-Album-Token': A.token } });
      if (!r.ok) throw new Error();
      const it = A.items.get(n);
      if (it) { it.wait = 0; badge(it); }
      viewed(n);
      waitNotes();
    } catch { A.status(t('Could not change it. Try again.')); }
  };
  function viewed(n) {
    const it = A.items.get(n);
    if (!it) return;
    const mineH = hearted().has(n);
    heartBtn.hidden = !!it.wait;
    heartBtn.textContent = `${mineH ? '♥' : '♡'} ${it.h > 0 ? it.h : t('Heart')}`;
    heartBtn.setAttribute('aria-pressed', mineH ? 'true' : 'false');
    heartBtn.setAttribute('aria-label', t('Heart'));
    okBtn.hidden = !(A.info?.host && it.wait);
  }

  // ---- The host: approve first, keep longer ----
  const host = $('#ev-host');
  const approve = document.createElement('label');
  approve.className = 'ev-check';
  approve.innerHTML = '<input type="checkbox" id="ev-approve"> <span></span>';
  $('span', approve).textContent = t('Approve photos before everyone sees them');
  const waitP = Object.assign(document.createElement('p'), { className: 'ev-host-note ev-wait', hidden: true });
  const keepBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn', id: 'ev-keep' });
  keepBtn.textContent = t('Keep longer');
  keepBtn.setAttribute('aria-expanded', 'false');
  const keepBox = Object.assign(document.createElement('div'), { className: 'ev-keep', hidden: true });
  for (const days of [7, 30]) {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn' });
    b.dataset.days = String(days);
    b.textContent = days === 7 ? t('7 more days') : t('30 more days');
    b.onclick = () => settings({ days }).then((j) => {
      keepBox.hidden = true;
      keepBtn.setAttribute('aria-expanded', 'false');
      if (j) A.status(t('The album now stays until {date}.', { date: new Date(j.expires).toLocaleDateString(A.lang, { day: 'numeric', month: 'long' }) }));
    });
    keepBox.append(b);
  }
  keepBtn.onclick = () => { keepBox.hidden = !keepBox.hidden; keepBtn.setAttribute('aria-expanded', String(!keepBox.hidden)); };
  $('#ev-open').after(keepBtn);
  host.append(keepBox, approve, waitP);
  $('#ev-approve').addEventListener('change', (e) => settings({ approve: e.target.checked }).then((j) => { if (!j) e.target.checked = !e.target.checked; }));
  async function settings(body) {
    try {
      const r = await fetch(`/api/album/${A.id}/settings`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Album-Token': A.token }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error();
      const j = await r.json();
      Object.assign(A.info, { approve: j.approve, expires: j.expires, open: j.open });
      return j;
    } catch { A.status(t('Could not change it. Try again.')); return null; }
  }
  function waitNotes() {
    const n = [...A.items.values()].filter((it) => it.wait).length;
    waitP.hidden = !n;
    waitP.textContent = t('{n} photos wait for you.', { n });
  }

  // ---- Slideshow (also for a TV or a projector) ----
  const tools = $('#ev-tools');
  const showBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn', id: 'ev-show' });
  showBtn.textContent = t('Slideshow');
  const videoBtn = Object.assign(document.createElement('button'), { type: 'button', className: 'ev-btn', id: 'ev-video' });
  videoBtn.textContent = t('Make a video');
  $('#ev-save-all').after(showBtn, videoBtn);
  const SHOW_SEC = 6;
  let show = null; // { el, seen: Set, at, timer, url }
  function nextOf() {
    const order = A.order.filter((n) => { const it = A.items.get(n); return it && !it.wait; });
    if (!order.length) return null;
    // Photos that arrived since the slideshow started come first (newest first), then all again, oldest first
    const fresh = order.find((n) => !show.seen.has(n) && n > show.start);
    if (fresh != null) return fresh;
    const old = order.slice().reverse();
    const i = old.indexOf(show.last);
    return old[(i + 1) % old.length];
  }
  async function step() {
    if (!show) return;
    clearTimeout(show.timer);
    const n = nextOf();
    if (n == null) { show.timer = setTimeout(step, 3000); return; }
    show.seen.add(n);
    show.last = n;
    const it = A.items.get(n);
    let el;
    try {
      const blob = await A.fullBlob(it);
      if (!show) return;
      const url = URL.createObjectURL(blob);
      const video = /^video\//.test(blob.type);
      el = document.createElement(video ? 'video' : 'img');
      el.className = 'ev-show-pic';
      el.src = url;
      if (video) { el.muted = el.playsInline = el.autoplay = true; el.play?.().catch(() => {}); } else el.alt = it.meta.name || '';
      el.dataset.url = url;
      const wait = () => {
        if (!show) return;
        for (const old of show.el.querySelectorAll('.ev-show-pic')) if (old !== el) { URL.revokeObjectURL(old.dataset.url); old.remove(); }
        el.classList.add('on');
        $('.ev-show-who', show.el).textContent = [it.meta.from ? t('Added by {name}', { name: it.meta.from }) : '', it.h > 0 ? `♥ ${it.h}` : ''].filter(Boolean).join(' · ');
        // Videos play to the end (up to 30 s), photos stay SHOW_SEC
        if (video) { el.onended = step; show.timer = setTimeout(step, 30000); } else show.timer = setTimeout(step, SHOW_SEC * 1000);
      };
      if (video) el.onloadeddata = wait; else el.onload = wait;
      el.onerror = () => { if (show) show.timer = setTimeout(step, 500); };
      show.el.prepend(el);
    } catch { if (show) show.timer = setTimeout(step, 1500); }
  }
  async function startShow() {
    if (show) return;
    const el = document.createElement('div');
    el.className = 'ev-show';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', t('Slideshow'));
    el.innerHTML = '<p class="ev-show-who"></p><div class="ev-show-qr"><div></div><p></p></div><button type="button" class="ev-btn ev-show-stop"></button>';
    $('.ev-show-qr p', el).textContent = t('Scan to add your photos');
    $('.ev-show-stop', el).textContent = t('Stop the slideshow');
    $('.ev-show-stop', el).onclick = stopShow;
    document.body.append(el);
    show = { el, seen: new Set(), start: Math.max(0, ...A.order), last: null, timer: 0 };
    el.addEventListener('click', (e) => { if (!e.target.closest('button')) step(); });
    document.addEventListener('keydown', showKeys);
    try { $('.ev-show-qr div', el).innerHTML = await A.qrSvg(); } catch { $('.ev-show-qr', el).hidden = true; }
    if (!A.info?.open) $('.ev-show-qr', el).hidden = true;
    el.requestFullscreen?.().catch(() => {});
    A.Awake?.on();
    // Photos that arrive while it runs: the album page checks every 3 s anyway (event.js), only while visible
    show.poll = setInterval(() => { if (document.visibilityState === 'visible') A.refresh(false, true); }, 5000);
    step();
  }
  function showKeys(e) {
    if (e.key === 'Escape') stopShow();
    else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); step(); }
  }
  function stopShow() {
    if (!show) return;
    clearTimeout(show.timer);
    clearInterval(show.poll);
    for (const p of show.el.querySelectorAll('.ev-show-pic')) URL.revokeObjectURL(p.dataset.url);
    show.el.remove();
    show = null;
    document.removeEventListener('keydown', showKeys);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    A.Awake?.off();
  }
  showBtn.onclick = startShow;

  // ---- Make a video of the album's photos ----
  const MEDIABUNNY = '/mediabunny.js?v=1.63.0-4';
  const loadScript = (src) => new Promise((resolve, reject) => {
    if (window.Mediabunny) return resolve();
    const s = Object.assign(document.createElement('script'), { src, onload: resolve, onerror: () => reject(new Error('load')) });
    document.head.append(s);
  });
  let making = false;
  async function makeVideo() {
    if (making) return;
    const list = A.order.slice().reverse().map((n) => A.items.get(n))
      .filter((it) => it && !it.wait && !(it.el && it.el.hidden) && /^image\//.test(it.meta.type || 'image/jpeg')).slice(0, 80);
    if (!list.length) return A.status(t('There are no photos for a video yet.'));
    making = true;
    videoBtn.disabled = true;
    A.Awake?.on();
    const say = (pct) => { videoBtn.textContent = t('Making the video… {pct}%', { pct }); };
    say(0);
    const FPS = 30, SEC = 3, FADE = 0.6, STEP = 0.5;
    let prev = null;
    try {
      await loadScript(MEDIABUNNY);
      const M = window.Mediabunny;
      if (!M || !window.VideoEncoder) throw Object.assign(new Error(), { why: t('This browser can\'t make videos. Chrome, Edge and Safari can.') });
      // Mostly upright photos make a tall video
      let tall = 0;
      for (const it of list.slice(0, 12)) {
        try { const b = await createImageBitmap(await A.thumbBlob(it.n)); if (b.height > b.width * 1.1) tall++; b.close(); } catch {}
      }
      const output = new M.Output({ format: new M.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new M.BufferTarget() });
      let [W, H] = tall > Math.min(12, list.length) / 2 ? [1080, 1920] : [1920, 1080];
      let vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H });
      if (!vcodec) { W = W / 1.5; H = H / 1.5; vcodec = await M.getFirstEncodableVideoCodec(output.format.getSupportedVideoCodecs(), { width: W, height: H }); }
      if (!vcodec) throw Object.assign(new Error(), { why: t('This browser can\'t make videos. Chrome, Edge and Safari can.') });
      const canvas = Object.assign(document.createElement('canvas'), { width: W, height: H });
      const g = canvas.getContext('2d');
      g.imageSmoothingQuality = 'high';
      const vsrc = new M.CanvasSource(canvas, { codec: vcodec, bitrate: M.QUALITY_HIGH, keyFrameInterval: 2 });
      output.addVideoTrack(vsrc, { frameRate: FPS });
      await output.start();
      const draw = (bmp, alpha) => {
        const k = Math.min(W / bmp.width, H / bmp.height);
        const w = bmp.width * k, h = bmp.height * k;
        g.globalAlpha = alpha;
        g.drawImage(bmp, (W - w) / 2, (H - h) / 2, w, h);
        g.globalAlpha = 1;
      };
      const black = () => { g.fillStyle = '#000'; g.fillRect(0, 0, W, H); };
      let at = 0, used = 0;
      for (const [i, it] of list.entries()) {
        let cur;
        try { cur = await createImageBitmap(await A.fullBlob(it), { imageOrientation: 'from-image' }); } catch { continue; }
        let hold = SEC;
        if (prev) {
          const n = Math.round(FADE * FPS);
          for (let j = 1; j <= n; j++) { black(); draw(prev, 1); draw(cur, j / n); await vsrc.add(at, 1 / FPS); at += 1 / FPS; }
          hold -= FADE;
          prev.close?.();
        }
        black();
        draw(cur, 1);
        for (let x = 0; x < hold - 1e-6; x += STEP) { const len = Math.min(STEP, hold - x); await vsrc.add(at, len); at += len; }
        prev = cur;
        used++;
        say(Math.min(99, Math.round(((i + 1) / list.length) * 100)));
      }
      if (!used) throw new Error('none');
      vsrc.close();
      await output.finalize();
      const name = `${String(A.album?.name || 'OmniBeam album').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 60)}.mp4`;
      const file = new File([output.target.buffer], name, { type: 'video/mp4' });
      A.status(t('Your video is ready ✓'));
      if (A.isPhone && navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
      }
      A.download(file, name);
    } catch (err) {
      A.status(err.why || t('Could not load this photo. Check the connection and try again.'));
    } finally {
      prev?.close?.();
      making = false;
      videoBtn.disabled = false;
      videoBtn.textContent = t('Make a video');
      A.Awake?.off();
    }
  }
  videoBtn.onclick = makeVideo;

  // ---- Called by event.js ----
  function drew() {
    const info = A.info;
    if (!info) return;
    $('#ev-approve').checked = !!info.approve;
    for (const it of A.items.values()) badge(it);
    showBtn.hidden = videoBtn.hidden = !A.order.length;
    if (info.host) waitNotes();
    if (A.viewing != null) viewed(A.viewing);
  }
  window.EvX = { drew, viewed, waitNote: () => t('Your photos show once the host lets them in.') };
  if (A.info) drew();
  if (new URLSearchParams(location.search).get('show') === '1') {
    const go = () => (A.order.length ? startShow() : setTimeout(go, 1500));
    setTimeout(go, 800);
  }
})();
