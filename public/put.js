// OmniBeam upload page for request links (/r/<id>#<key>), made in the app's ⋯ menu, Request files (request.js).
// The key comes from the part of the address after #, which never reaches the server. Each upload is encrypted
// with its own new key; that key and the file names are sealed with the link's key, so only the device that made
// the link can open them. Format of the file data: the same as share by link (see drop.js).
// The same page runs in the "Send me files" box on other websites (embed-box.html, /embed/r/<id>#<key>.<public key>).
// That code is on a public page, so the link's key there is public too: it only opens what the person asks for.
// Each upload's own key and names are then sealed to the requesting device's public key instead (ECDH P-256: a new
// key pair for every upload, SHA-256 of "omnibeam-x1:" + the shared secret is the AES-GCM key, the box is
// "x1.<this upload's public key>.<box>"), so only that device, which keeps the private key, can open them.
'use strict';
(function () {
  // Keep the phone's screen on while this page uploads or downloads: a phone that locks its screen stops it. The Wake
  // Lock API where there is one (asked for again when the page is back in front or the phone let it go), and on
  // iPhones, or without it, a tiny muted video playing in a corner of the page, as on the main page (app.js:
  // KeepAwakeVideo). Awake.on() when the work starts, Awake.off() when it ends.
  const Awake = (() => {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let n = 0;
    let lock = null;
    let asking = false;
    let video = null;
    function play() {
      if (!video) {
        video = document.createElement('video');
        video.muted = video.loop = video.playsInline = true;
        for (const a of ['muted', 'playsinline', 'loop']) video.setAttribute(a, '');
        video.setAttribute('aria-hidden', 'true');
        video.tabIndex = -1;
        video.style.cssText = 'position:fixed;left:0;bottom:0;width:1px;height:1px;opacity:.01;pointer-events:none;z-index:-1';
        video.src = 'data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAK4bW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAkR0cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAHgbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAD6AAAB9BVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABi21pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAUtzdGJsAAAAg3N0c2QAAAAAAAAAAQAAAHNhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGP//AAAAHWF2Y0MBQsAK/+EABmdCwAraeQEABGjOPIAAAAAYc3R0cwAAAAAAAAABAAAAFAAAAGQAAAAUc3RzcwAAAAAAAAABAAAAAQAAABxzdHNjAAAAAAAAAAEAAAABAAAAFAAAAAEAAABkc3RzegAAAAAAAAAAAAAAFAAAAYoAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAACAAAAAgAAAAIAAAAFHN0Y28AAAAAAAAAAQAAAuAAAAIqbWRhdAAAAYZliISg0BAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBCAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgIAAAAAEQZoilAAAAARBmkKUAAAABEGaYpQAAAAEQZqClAAAAARBmqKUAAAABEGawpQAAAAEQZrilAAAAARBmwKUAAAABEGbIpQAAAAEQZtClAAAAARBm2KUAAAABEGbgpQAAAAEQZuilAAAAARBm8KUAAAABEGb4pQAAAAEQZoClAAAAARBmiKUAAAABEGaQpQAAAAEQZpilA==';
      }
      if (!video.isConnected) document.body.appendChild(video);
      if (video.paused) video.play().catch(() => {});
    }
    async function grab() {
      if (!n || document.visibilityState !== 'visible') return;
      if (ios || !navigator.wakeLock) play(); // first, while still in the tap that started it
      if (lock || asking || !navigator.wakeLock) return;
      asking = true;
      try {
        const got = await navigator.wakeLock.request('screen');
        got.addEventListener('release', () => { if (lock === got) lock = null; });
        lock = got;
        if (!n) { lock = null; got.release().catch(() => {}); }
      } catch {
        if (n) play();
      } finally {
        asking = false;
      }
    }
    document.addEventListener('visibilitychange', grab);
    setInterval(() => { if (n && !lock) grab(); }, 5000);
    return {
      on() { n++; grab(); },
      off() {
        n = Math.max(0, n - 1);
        if (n) return;
        const had = lock;
        lock = null;
        had?.release().catch(() => {});
        video?.pause();
      },
    };
  })();
  const TEXT = {
    ar: {
      "Powered by OmniBeam": "مدعوم من OmniBeam",
      "Send files": "أرسل الملفات",
      "Send files to {name}": "أرسل الملفات إلى {name}",
      "Loading…": "جارٍ التحميل…",
      "This link needs a PIN. Ask the person who sent it.": "هذا الرابط يحتاج إلى رمز PIN. اطلبه من الشخص الذي أرسله.",
      "Open": "فتح",
      "The PIN has 4 to 8 digits.": "رمز PIN يتكون من 4 إلى 8 أرقام.",
      "Wrong PIN. {n} tries left.": "رمز PIN خاطئ. بقيت {n} محاولات.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "محاولات خاطئة كثيرة: هذا الرابط مقفل. اطلب من المرسل رابطًا جديدًا.",
      "Your name (optional)": "اسمك (اختياري)",
      "Choose files": "اختر الملفات",
      "or drop them here": "أو أفلتها هنا",
      "Send": "إرسال",
      "Send more files": "أرسل ملفات أخرى",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "مشفّرة من طرف إلى طرف: تُشفَّر الملفات على هذا الجهاز ولا يفتحها إلا الشخص الذي طلبها. خادم OmniBeam لا يستطيع قراءتها.",
      "Send your own files with OmniBeam: free, no app": "أرسل ملفاتك أنت مع OmniBeam: مجانًا ودون تطبيق",
      "Open OmniBeam": "افتح OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "اختر الملفات التي تريد إرسالها. حتى {size} في كل مرة. يعمل هذا الرابط لمدة {time}.",
      "This request link has ended or was deleted.": "انتهى رابط الطلب هذا أو تم حذفه.",
      "This link is incomplete. Copy the whole link, including the part after #.": "هذا الرابط غير مكتمل. انسخ الرابط كاملًا، بما في ذلك الجزء بعد #.",
      "This request link already got all the files it allows.": "رابط الطلب هذا استلم كل الملفات المسموح بها.",
      "{n} files · {size}": "{n} ملفات · {size}",
      "1 file · {size}": "ملف واحد · {size}",
      "Too large: up to {size} at a time.": "كبير جدًا: حتى {size} في كل مرة.",
      "Encrypting and sending… {pct}%": "جارٍ التشفير والإرسال… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "تم الإرسال ✓ سيستلم {name} الملفات على جهازه.",
      "The person who asked": "الشخص الذي طلبها",
      "Could not send. Check the connection and try again.": "تعذّر الإرسال. تحقق من الاتصال وحاول مجددًا.",
      "Too many uploads from your network. Try again later.": "عمليات رفع كثيرة من شبكتك. حاول لاحقًا.",
      "The server is full right now. Try again later.": "الخادم ممتلئ الآن. حاول لاحقًا.",
      "Remove": "إزالة",
      "{n} h": "{n} ساعة",
      "{n} min": "{n} دقيقة",
    },
    fr: {
      "Powered by OmniBeam": "Propulsé par OmniBeam",
      "Send files": "Envoyer des fichiers",
      "Send files to {name}": "Envoyer des fichiers à {name}",
      "Loading…": "Chargement…",
      "This link needs a PIN. Ask the person who sent it.": "Ce lien demande un code PIN. Demandez-le à la personne qui l'a envoyé.",
      "Open": "Ouvrir",
      "The PIN has 4 to 8 digits.": "Le code PIN compte 4 à 8 chiffres.",
      "Wrong PIN. {n} tries left.": "Code PIN incorrect. Encore {n} essais.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Trop de codes PIN incorrects : ce lien est bloqué. Demandez un nouveau lien à l'expéditeur.",
      "Your name (optional)": "Votre nom (facultatif)",
      "Choose files": "Choisir des fichiers",
      "or drop them here": "ou déposez-les ici",
      "Send": "Envoyer",
      "Send more files": "Envoyer d'autres fichiers",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Chiffré de bout en bout : les fichiers sont chiffrés sur cet appareil et seule la personne qui les a demandés peut les ouvrir. Le serveur OmniBeam ne peut pas les lire.",
      "Send your own files with OmniBeam: free, no app": "Envoyez vos propres fichiers avec OmniBeam : gratuit, sans application",
      "Open OmniBeam": "Ouvrir OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Choisissez les fichiers à envoyer. Jusqu'à {size} à la fois. Ce lien fonctionne encore {time}.",
      "This request link has ended or was deleted.": "Ce lien de demande a expiré ou a été supprimé.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Ce lien est incomplet. Copiez le lien en entier, y compris la partie après #.",
      "This request link already got all the files it allows.": "Ce lien de demande a déjà reçu tous les fichiers prévus.",
      "{n} files · {size}": "{n} fichiers · {size}",
      "1 file · {size}": "1 fichier · {size}",
      "Too large: up to {size} at a time.": "Trop volumineux : jusqu'à {size} à la fois.",
      "Encrypting and sending… {pct}%": "Chiffrement et envoi… {pct} %",
      "Sent ✓ {name} gets the files on their device.": "Envoyé ✓ {name} reçoit les fichiers sur son appareil.",
      "The person who asked": "La personne qui les a demandés",
      "Could not send. Check the connection and try again.": "Envoi impossible. Vérifiez la connexion et réessayez.",
      "Too many uploads from your network. Try again later.": "Trop d'envois depuis votre réseau. Réessayez plus tard.",
      "The server is full right now. Try again later.": "Le serveur est plein pour le moment. Réessayez plus tard.",
      "Remove": "Retirer",
      "{n} h": "{n} h",
      "{n} min": "{n} min",
    },
    es: {
      "Powered by OmniBeam": "Con la tecnología de OmniBeam",
      "Send files": "Enviar archivos",
      "Send files to {name}": "Enviar archivos a {name}",
      "Loading…": "Cargando…",
      "This link needs a PIN. Ask the person who sent it.": "Este enlace necesita un PIN. Pídeselo a quien te lo envió.",
      "Open": "Abrir",
      "The PIN has 4 to 8 digits.": "El PIN tiene de 4 a 8 dígitos.",
      "Wrong PIN. {n} tries left.": "PIN incorrecto. Quedan {n} intentos.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Demasiados PIN incorrectos: este enlace está bloqueado. Pide un enlace nuevo a quien lo envió.",
      "Your name (optional)": "Tu nombre (opcional)",
      "Choose files": "Elegir archivos",
      "or drop them here": "o suéltalos aquí",
      "Send": "Enviar",
      "Send more files": "Enviar más archivos",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Cifrado de extremo a extremo: los archivos se cifran en este dispositivo y solo la persona que los pidió puede abrirlos. El servidor de OmniBeam no puede leerlos.",
      "Send your own files with OmniBeam: free, no app": "Envía tus propios archivos con OmniBeam: gratis y sin app",
      "Open OmniBeam": "Abrir OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Elige los archivos que quieres enviar. Hasta {size} cada vez. Este enlace funciona durante {time}.",
      "This request link has ended or was deleted.": "Este enlace de solicitud ha caducado o se ha borrado.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Este enlace está incompleto. Copia el enlace entero, incluida la parte después de #.",
      "This request link already got all the files it allows.": "Este enlace de solicitud ya recibió todos los archivos que permite.",
      "{n} files · {size}": "{n} archivos · {size}",
      "1 file · {size}": "1 archivo · {size}",
      "Too large: up to {size} at a time.": "Demasiado grande: hasta {size} cada vez.",
      "Encrypting and sending… {pct}%": "Cifrando y enviando… {pct} %",
      "Sent ✓ {name} gets the files on their device.": "Enviado ✓ {name} recibe los archivos en su dispositivo.",
      "The person who asked": "La persona que los pidió",
      "Could not send. Check the connection and try again.": "No se pudo enviar. Revisa la conexión y vuelve a intentarlo.",
      "Too many uploads from your network. Try again later.": "Demasiadas subidas desde tu red. Inténtalo más tarde.",
      "The server is full right now. Try again later.": "El servidor está lleno ahora mismo. Inténtalo más tarde.",
      "Remove": "Quitar",
      "{n} h": "{n} h",
      "{n} min": "{n} min",
    },
    tr: {
      "Powered by OmniBeam": "OmniBeam ile çalışır",
      "Send files": "Dosya gönder",
      "Send files to {name}": "{name} adlı kişiye dosya gönder",
      "Loading…": "Yükleniyor…",
      "This link needs a PIN. Ask the person who sent it.": "Bu bağlantı bir PIN istiyor. Gönderen kişiye sorun.",
      "Open": "Aç",
      "The PIN has 4 to 8 digits.": "PIN 4 ile 8 rakamdan oluşur.",
      "Wrong PIN. {n} tries left.": "Yanlış PIN. {n} deneme hakkı kaldı.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Çok fazla yanlış PIN: bu bağlantı kilitlendi. Gönderenden yeni bir bağlantı isteyin.",
      "Your name (optional)": "Adınız (isteğe bağlı)",
      "Choose files": "Dosya seç",
      "or drop them here": "ya da buraya bırakın",
      "Send": "Gönder",
      "Send more files": "Başka dosya gönder",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Uçtan uca şifreli: dosyalar bu cihazda şifrelenir ve yalnızca isteyen kişi açabilir. OmniBeam sunucusu onları okuyamaz.",
      "Send your own files with OmniBeam: free, no app": "Kendi dosyalarınızı OmniBeam ile gönderin: ücretsiz, uygulama gerekmez",
      "Open OmniBeam": "OmniBeam'i aç",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Göndermek istediğiniz dosyaları seçin. Her seferde en fazla {size}. Bu bağlantı {time} daha çalışır.",
      "This request link has ended or was deleted.": "Bu istek bağlantısının süresi dolmuş ya da silinmiş.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Bu bağlantı eksik. # işaretinden sonraki kısım dahil bağlantının tamamını kopyalayın.",
      "This request link already got all the files it allows.": "Bu istek bağlantısı izin verdiği tüm dosyaları zaten aldı.",
      "{n} files · {size}": "{n} dosya · {size}",
      "1 file · {size}": "1 dosya · {size}",
      "Too large: up to {size} at a time.": "Çok büyük: her seferde en fazla {size}.",
      "Encrypting and sending… {pct}%": "Şifreleniyor ve gönderiliyor… %{pct}",
      "Sent ✓ {name} gets the files on their device.": "Gönderildi ✓ {name} dosyaları kendi cihazında alır.",
      "The person who asked": "İsteyen kişi",
      "Could not send. Check the connection and try again.": "Gönderilemedi. Bağlantıyı kontrol edip tekrar deneyin.",
      "Too many uploads from your network. Try again later.": "Ağınızdan çok fazla yükleme yapıldı. Daha sonra tekrar deneyin.",
      "The server is full right now. Try again later.": "Sunucu şu anda dolu. Daha sonra tekrar deneyin.",
      "Remove": "Kaldır",
      "{n} h": "{n} sa",
      "{n} min": "{n} dk",
    },
    de: {
      "Powered by OmniBeam": "Bereitgestellt von OmniBeam",
      "Send files": "Dateien senden",
      "Send files to {name}": "Dateien an {name} senden",
      "Loading…": "Lädt…",
      "This link needs a PIN. Ask the person who sent it.": "Dieser Link braucht eine PIN. Frag die Person, die ihn geschickt hat.",
      "Open": "Öffnen",
      "The PIN has 4 to 8 digits.": "Die PIN hat 4 bis 8 Ziffern.",
      "Wrong PIN. {n} tries left.": "Falsche PIN. Noch {n} Versuche.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Zu viele falsche PINs: Dieser Link ist gesperrt. Bitte den Absender um einen neuen Link.",
      "Your name (optional)": "Dein Name (optional)",
      "Choose files": "Dateien auswählen",
      "or drop them here": "oder hier ablegen",
      "Send": "Senden",
      "Send more files": "Weitere Dateien senden",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Ende-zu-Ende verschlüsselt: Die Dateien werden auf diesem Gerät verschlüsselt, und nur die Person, die sie angefragt hat, kann sie öffnen. Der OmniBeam-Server kann sie nicht lesen.",
      "Send your own files with OmniBeam: free, no app": "Sende deine eigenen Dateien mit OmniBeam: kostenlos, ohne App",
      "Open OmniBeam": "OmniBeam öffnen",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Wähle die Dateien aus, die du senden willst. Bis zu {size} auf einmal. Dieser Link funktioniert noch {time}.",
      "This request link has ended or was deleted.": "Dieser Anfrage-Link ist abgelaufen oder wurde gelöscht.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Dieser Link ist unvollständig. Kopiere den ganzen Link, auch den Teil nach #.",
      "This request link already got all the files it allows.": "Dieser Anfrage-Link hat schon alle erlaubten Dateien bekommen.",
      "{n} files · {size}": "{n} Dateien · {size}",
      "1 file · {size}": "1 Datei · {size}",
      "Too large: up to {size} at a time.": "Zu groß: bis zu {size} auf einmal.",
      "Encrypting and sending… {pct}%": "Verschlüsseln und senden… {pct} %",
      "Sent ✓ {name} gets the files on their device.": "Gesendet ✓ {name} bekommt die Dateien auf das eigene Gerät.",
      "The person who asked": "Die Person, die gefragt hat",
      "Could not send. Check the connection and try again.": "Senden fehlgeschlagen. Prüfe die Verbindung und versuche es erneut.",
      "Too many uploads from your network. Try again later.": "Zu viele Uploads aus deinem Netzwerk. Versuche es später erneut.",
      "The server is full right now. Try again later.": "Der Server ist gerade voll. Versuche es später erneut.",
      "Remove": "Entfernen",
      "{n} h": "{n} Std.",
      "{n} min": "{n} Min.",
    },
    pt: {
      "Powered by OmniBeam": "Com tecnologia OmniBeam",
      "Send files": "Enviar arquivos",
      "Send files to {name}": "Enviar arquivos para {name}",
      "Loading…": "Carregando…",
      "This link needs a PIN. Ask the person who sent it.": "Este link precisa de um PIN. Peça a quem enviou.",
      "Open": "Abrir",
      "The PIN has 4 to 8 digits.": "O PIN tem de 4 a 8 dígitos.",
      "Wrong PIN. {n} tries left.": "PIN errado. Restam {n} tentativas.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PINs errados demais: este link foi bloqueado. Peça um novo link a quem enviou.",
      "Your name (optional)": "Seu nome (opcional)",
      "Choose files": "Escolher arquivos",
      "or drop them here": "ou solte-os aqui",
      "Send": "Enviar",
      "Send more files": "Enviar mais arquivos",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Criptografia de ponta a ponta: os arquivos são criptografados neste aparelho e só quem pediu consegue abri-los. O servidor do OmniBeam não consegue lê-los.",
      "Send your own files with OmniBeam: free, no app": "Envie seus próprios arquivos com o OmniBeam: grátis, sem app",
      "Open OmniBeam": "Abrir o OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Escolha os arquivos para enviar. Até {size} por vez. Este link funciona por {time}.",
      "This request link has ended or was deleted.": "Este link de pedido expirou ou foi excluído.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Este link está incompleto. Copie o link inteiro, incluindo a parte depois do #.",
      "This request link already got all the files it allows.": "Este link de pedido já recebeu todos os arquivos permitidos.",
      "{n} files · {size}": "{n} arquivos · {size}",
      "1 file · {size}": "1 arquivo · {size}",
      "Too large: up to {size} at a time.": "Grande demais: até {size} por vez.",
      "Encrypting and sending… {pct}%": "Criptografando e enviando… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Enviado ✓ {name} recebe os arquivos no aparelho dele.",
      "The person who asked": "A pessoa que pediu",
      "Could not send. Check the connection and try again.": "Não foi possível enviar. Verifique a conexão e tente de novo.",
      "Too many uploads from your network. Try again later.": "Envios demais da sua rede. Tente mais tarde.",
      "The server is full right now. Try again later.": "O servidor está cheio agora. Tente mais tarde.",
      "Remove": "Remover",
      "{n} h": "{n} h",
      "{n} min": "{n} min",
    },
    hi: {
      "Powered by OmniBeam": "OmniBeam द्वारा संचालित",
      "Send files": "फ़ाइलें भेजें",
      "Send files to {name}": "{name} को फ़ाइलें भेजें",
      "Loading…": "लोड हो रहा है…",
      "This link needs a PIN. Ask the person who sent it.": "इस लिंक के लिए PIN चाहिए। भेजने वाले से पूछें।",
      "Open": "खोलें",
      "The PIN has 4 to 8 digits.": "PIN में 4 से 8 अंक होते हैं।",
      "Wrong PIN. {n} tries left.": "गलत PIN। {n} कोशिशें बाकी हैं।",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "बहुत बार गलत PIN: यह लिंक लॉक हो गया है। भेजने वाले से नया लिंक माँगें।",
      "Your name (optional)": "आपका नाम (वैकल्पिक)",
      "Choose files": "फ़ाइलें चुनें",
      "or drop them here": "या उन्हें यहाँ छोड़ें",
      "Send": "भेजें",
      "Send more files": "और फ़ाइलें भेजें",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "एंड-टू-एंड एन्क्रिप्टेड: फ़ाइलें इसी डिवाइस पर एन्क्रिप्ट होती हैं और सिर्फ़ माँगने वाला ही उन्हें खोल सकता है। OmniBeam सर्वर उन्हें पढ़ नहीं सकता।",
      "Send your own files with OmniBeam: free, no app": "OmniBeam से अपनी फ़ाइलें भेजें: मुफ़्त, बिना ऐप",
      "Open OmniBeam": "OmniBeam खोलें",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "भेजने के लिए फ़ाइलें चुनें। एक बार में {size} तक। यह लिंक {time} तक चलेगा।",
      "This request link has ended or was deleted.": "यह अनुरोध लिंक खत्म हो गया है या हटा दिया गया है।",
      "This link is incomplete. Copy the whole link, including the part after #.": "यह लिंक अधूरा है। # के बाद वाले हिस्से समेत पूरा लिंक कॉपी करें।",
      "This request link already got all the files it allows.": "इस अनुरोध लिंक पर जितनी फ़ाइलें आ सकती थीं, सब आ चुकी हैं।",
      "{n} files · {size}": "{n} फ़ाइलें · {size}",
      "1 file · {size}": "1 फ़ाइल · {size}",
      "Too large: up to {size} at a time.": "बहुत बड़ी: एक बार में {size} तक।",
      "Encrypting and sending… {pct}%": "एन्क्रिप्ट करके भेजा जा रहा है… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "भेज दिया ✓ {name} को फ़ाइलें अपने डिवाइस पर मिलेंगी।",
      "The person who asked": "माँगने वाला व्यक्ति",
      "Could not send. Check the connection and try again.": "भेजा नहीं जा सका। कनेक्शन जाँचें और फिर कोशिश करें।",
      "Too many uploads from your network. Try again later.": "आपके नेटवर्क से बहुत ज़्यादा अपलोड हुए। बाद में कोशिश करें।",
      "The server is full right now. Try again later.": "सर्वर अभी भरा हुआ है। बाद में कोशिश करें।",
      "Remove": "हटाएँ",
      "{n} h": "{n} घंटे",
      "{n} min": "{n} मिनट",
    },
    id: {
      "Powered by OmniBeam": "Didukung oleh OmniBeam",
      "Send files": "Kirim file",
      "Send files to {name}": "Kirim file ke {name}",
      "Loading…": "Memuat…",
      "This link needs a PIN. Ask the person who sent it.": "Tautan ini memerlukan PIN. Tanyakan kepada pengirimnya.",
      "Open": "Buka",
      "The PIN has 4 to 8 digits.": "PIN terdiri dari 4 sampai 8 angka.",
      "Wrong PIN. {n} tries left.": "PIN salah. Sisa {n} percobaan.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Terlalu banyak PIN salah: tautan ini terkunci. Minta tautan baru kepada pengirim.",
      "Your name (optional)": "Nama Anda (opsional)",
      "Choose files": "Pilih file",
      "or drop them here": "atau letakkan di sini",
      "Send": "Kirim",
      "Send more files": "Kirim file lain",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Terenkripsi ujung ke ujung: file dienkripsi di perangkat ini dan hanya orang yang meminta yang bisa membukanya. Server OmniBeam tidak bisa membacanya.",
      "Send your own files with OmniBeam: free, no app": "Kirim file Anda sendiri dengan OmniBeam: gratis, tanpa aplikasi",
      "Open OmniBeam": "Buka OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Pilih file yang akan dikirim. Hingga {size} sekali kirim. Tautan ini berlaku selama {time}.",
      "This request link has ended or was deleted.": "Tautan permintaan ini sudah berakhir atau dihapus.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Tautan ini tidak lengkap. Salin seluruh tautan, termasuk bagian setelah #.",
      "This request link already got all the files it allows.": "Tautan permintaan ini sudah menerima semua file yang diizinkan.",
      "{n} files · {size}": "{n} file · {size}",
      "1 file · {size}": "1 file · {size}",
      "Too large: up to {size} at a time.": "Terlalu besar: hingga {size} sekali kirim.",
      "Encrypting and sending… {pct}%": "Mengenkripsi dan mengirim… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Terkirim ✓ {name} menerima file di perangkatnya.",
      "The person who asked": "Orang yang meminta",
      "Could not send. Check the connection and try again.": "Tidak bisa mengirim. Periksa koneksi dan coba lagi.",
      "Too many uploads from your network. Try again later.": "Terlalu banyak unggahan dari jaringan Anda. Coba lagi nanti.",
      "The server is full right now. Try again later.": "Server sedang penuh. Coba lagi nanti.",
      "Remove": "Hapus",
      "{n} h": "{n} jam",
      "{n} min": "{n} mnt",
    },
    ru: {
      "Powered by OmniBeam": "Работает на OmniBeam",
      "Send files": "Отправить файлы",
      "Send files to {name}": "Отправить файлы для {name}",
      "Loading…": "Загрузка…",
      "This link needs a PIN. Ask the person who sent it.": "Для этой ссылки нужен PIN. Спросите у того, кто её прислал.",
      "Open": "Открыть",
      "The PIN has 4 to 8 digits.": "В PIN от 4 до 8 цифр.",
      "Wrong PIN. {n} tries left.": "Неверный PIN. Осталось попыток: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Слишком много неверных PIN: ссылка заблокирована. Попросите отправителя прислать новую.",
      "Your name (optional)": "Ваше имя (необязательно)",
      "Choose files": "Выбрать файлы",
      "or drop them here": "или перетащите их сюда",
      "Send": "Отправить",
      "Send more files": "Отправить ещё файлы",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Сквозное шифрование: файлы шифруются на этом устройстве, и открыть их сможет только тот, кто их запросил. Сервер OmniBeam не может их прочитать.",
      "Send your own files with OmniBeam: free, no app": "Отправляйте свои файлы через OmniBeam: бесплатно и без приложения",
      "Open OmniBeam": "Открыть OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Выберите файлы для отправки. До {size} за раз. Ссылка действует ещё {time}.",
      "This request link has ended or was deleted.": "Срок действия этой ссылки-запроса истёк, или её удалили.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Ссылка неполная. Скопируйте её целиком, включая часть после #.",
      "This request link already got all the files it allows.": "По этой ссылке-запросу уже получено столько файлов, сколько разрешено.",
      "{n} files · {size}": "Файлов: {n} · {size}",
      "1 file · {size}": "1 файл · {size}",
      "Too large: up to {size} at a time.": "Слишком большой объём: до {size} за раз.",
      "Encrypting and sending… {pct}%": "Шифрование и отправка… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Отправлено ✓ {name} получит файлы на своё устройство.",
      "The person who asked": "Тот, кто запросил",
      "Could not send. Check the connection and try again.": "Не удалось отправить. Проверьте соединение и попробуйте снова.",
      "Too many uploads from your network. Try again later.": "Слишком много загрузок из вашей сети. Попробуйте позже.",
      "The server is full right now. Try again later.": "Сервер сейчас заполнен. Попробуйте позже.",
      "Remove": "Убрать",
      "{n} h": "{n} ч",
      "{n} min": "{n} мин",
    },
    ja: {
      "Powered by OmniBeam": "Powered by OmniBeam",
      "Send files": "ファイルを送る",
      "Send files to {name}": "{name} にファイルを送る",
      "Loading…": "読み込み中…",
      "This link needs a PIN. Ask the person who sent it.": "このリンクにはPINが必要です。送ってくれた人に聞いてください。",
      "Open": "開く",
      "The PIN has 4 to 8 digits.": "PINは4〜8桁の数字です。",
      "Wrong PIN. {n} tries left.": "PINが違います。残り{n}回。",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PINの入力ミスが多すぎるため、このリンクはロックされました。送信者に新しいリンクを頼んでください。",
      "Your name (optional)": "お名前(任意)",
      "Choose files": "ファイルを選ぶ",
      "or drop them here": "またはここにドロップ",
      "Send": "送信",
      "Send more files": "ほかのファイルも送る",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "エンドツーエンド暗号化:ファイルはこのデバイスで暗号化され、依頼した人だけが開けます。OmniBeamのサーバーは読めません。",
      "Send your own files with OmniBeam: free, no app": "OmniBeamで自分のファイルも送れます:無料、アプリ不要",
      "Open OmniBeam": "OmniBeamを開く",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "送るファイルを選んでください。一度に{size}まで。このリンクはあと{time}有効です。",
      "This request link has ended or was deleted.": "このリクエストリンクは終了したか、削除されました。",
      "This link is incomplete. Copy the whole link, including the part after #.": "このリンクは不完全です。#以降も含めてリンク全体をコピーしてください。",
      "This request link already got all the files it allows.": "このリクエストリンクは、受け取れる数のファイルをすべて受け取りました。",
      "{n} files · {size}": "{n}件のファイル · {size}",
      "1 file · {size}": "1件のファイル · {size}",
      "Too large: up to {size} at a time.": "大きすぎます:一度に{size}までです。",
      "Encrypting and sending… {pct}%": "暗号化して送信中… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "送信しました ✓ {name} のデバイスにファイルが届きます。",
      "The person who asked": "依頼した人",
      "Could not send. Check the connection and try again.": "送信できませんでした。接続を確認してもう一度お試しください。",
      "Too many uploads from your network. Try again later.": "あなたのネットワークからのアップロードが多すぎます。あとでもう一度お試しください。",
      "The server is full right now. Try again later.": "サーバーが混み合っています。あとでもう一度お試しください。",
      "Remove": "削除",
      "{n} h": "{n}時間",
      "{n} min": "{n}分",
    },
    zh: {
      "Powered by OmniBeam": "由 OmniBeam 提供支持",
      "Send files": "发送文件",
      "Send files to {name}": "发送文件给 {name}",
      "Loading…": "正在加载…",
      "This link needs a PIN. Ask the person who sent it.": "此链接需要 PIN。请向发送者索取。",
      "Open": "打开",
      "The PIN has 4 to 8 digits.": "PIN 为 4 到 8 位数字。",
      "Wrong PIN. {n} tries left.": "PIN 错误。还剩 {n} 次机会。",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PIN 错误次数过多：此链接已锁定。请向发送者索取新链接。",
      "Your name (optional)": "你的名字(可选)",
      "Choose files": "选择文件",
      "or drop them here": "或拖放到这里",
      "Send": "发送",
      "Send more files": "发送更多文件",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "端到端加密：文件在此设备上加密，只有请求的人才能打开。OmniBeam 服务器无法读取。",
      "Send your own files with OmniBeam: free, no app": "用 OmniBeam 发送你自己的文件：免费，无需应用",
      "Open OmniBeam": "打开 OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "选择要发送的文件。每次最多 {size}。此链接还有效 {time}。",
      "This request link has ended or was deleted.": "此请求链接已结束或已被删除。",
      "This link is incomplete. Copy the whole link, including the part after #.": "此链接不完整。请复制完整链接，包括 # 后面的部分。",
      "This request link already got all the files it allows.": "此请求链接已收到允许的全部文件。",
      "{n} files · {size}": "{n} 个文件 · {size}",
      "1 file · {size}": "1 个文件 · {size}",
      "Too large: up to {size} at a time.": "太大了：每次最多 {size}。",
      "Encrypting and sending… {pct}%": "正在加密并发送… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "已发送 ✓ {name} 会在自己的设备上收到文件。",
      "The person who asked": "请求者",
      "Could not send. Check the connection and try again.": "无法发送。请检查连接后重试。",
      "Too many uploads from your network. Try again later.": "你的网络上传次数过多。请稍后再试。",
      "The server is full right now. Try again later.": "服务器暂时已满。请稍后再试。",
      "Remove": "移除",
      "{n} h": "{n} 小时",
      "{n} min": "{n} 分钟",
    },
    ko: {
      "Powered by OmniBeam": "Powered by OmniBeam",
      "Send files": "파일 보내기",
      "Send files to {name}": "{name}에게 파일 보내기",
      "Loading…": "불러오는 중…",
      "This link needs a PIN. Ask the person who sent it.": "이 링크에는 PIN이 필요합니다. 보낸 사람에게 물어보세요.",
      "Open": "열기",
      "The PIN has 4 to 8 digits.": "PIN은 4~8자리 숫자입니다.",
      "Wrong PIN. {n} tries left.": "PIN이 틀렸습니다. {n}번 남았습니다.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "잘못된 PIN 입력이 너무 많아 링크가 잠겼습니다. 보낸 사람에게 새 링크를 요청하세요.",
      "Your name (optional)": "이름(선택)",
      "Choose files": "파일 선택",
      "or drop them here": "또는 여기에 끌어다 놓기",
      "Send": "보내기",
      "Send more files": "파일 더 보내기",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "종단 간 암호화: 파일은 이 기기에서 암호화되며 요청한 사람만 열 수 있습니다. OmniBeam 서버는 읽을 수 없습니다.",
      "Send your own files with OmniBeam: free, no app": "OmniBeam으로 내 파일도 보내세요: 무료, 앱 필요 없음",
      "Open OmniBeam": "OmniBeam 열기",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "보낼 파일을 고르세요. 한 번에 {size}까지. 이 링크는 {time} 동안 작동합니다.",
      "This request link has ended or was deleted.": "이 요청 링크는 끝났거나 삭제되었습니다.",
      "This link is incomplete. Copy the whole link, including the part after #.": "이 링크는 완전하지 않습니다. # 뒤 부분까지 링크 전체를 복사하세요.",
      "This request link already got all the files it allows.": "이 요청 링크는 허용된 파일을 이미 모두 받았습니다.",
      "{n} files · {size}": "파일 {n}개 · {size}",
      "1 file · {size}": "파일 1개 · {size}",
      "Too large: up to {size} at a time.": "너무 큽니다: 한 번에 {size}까지.",
      "Encrypting and sending… {pct}%": "암호화해서 보내는 중… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "보냈습니다 ✓ {name}의 기기로 파일이 도착합니다.",
      "The person who asked": "요청한 사람",
      "Could not send. Check the connection and try again.": "보낼 수 없습니다. 연결을 확인하고 다시 시도하세요.",
      "Too many uploads from your network. Try again later.": "내 네트워크에서 업로드가 너무 많습니다. 나중에 다시 시도하세요.",
      "The server is full right now. Try again later.": "지금은 서버가 가득 찼습니다. 나중에 다시 시도하세요.",
      "Remove": "빼기",
      "{n} h": "{n}시간",
      "{n} min": "{n}분",
    },
    it: {
      "Powered by OmniBeam": "Funziona con OmniBeam",
      "Send files": "Invia file",
      "Send files to {name}": "Invia file a {name}",
      "Loading…": "Caricamento…",
      "This link needs a PIN. Ask the person who sent it.": "Questo link richiede un PIN. Chiedilo a chi te l'ha inviato.",
      "Open": "Apri",
      "The PIN has 4 to 8 digits.": "Il PIN ha da 4 a 8 cifre.",
      "Wrong PIN. {n} tries left.": "PIN errato. Tentativi rimasti: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Troppi PIN errati: questo link è bloccato. Chiedi al mittente un nuovo link.",
      "Your name (optional)": "Il tuo nome (facoltativo)",
      "Choose files": "Scegli i file",
      "or drop them here": "o trascinali qui",
      "Send": "Invia",
      "Send more files": "Invia altri file",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Crittografia end-to-end: i file vengono crittografati su questo dispositivo e solo chi li ha chiesti può aprirli. Il server di OmniBeam non può leggerli.",
      "Send your own files with OmniBeam: free, no app": "Invia i tuoi file con OmniBeam: gratis, senza app",
      "Open OmniBeam": "Apri OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Scegli i file da inviare. Fino a {size} alla volta. Questo link funziona per {time}.",
      "This request link has ended or was deleted.": "Questo link di richiesta è scaduto o è stato eliminato.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Questo link è incompleto. Copia tutto il link, compresa la parte dopo #.",
      "This request link already got all the files it allows.": "Questo link di richiesta ha già ricevuto tutti i file consentiti.",
      "{n} files · {size}": "{n} file · {size}",
      "1 file · {size}": "1 file · {size}",
      "Too large: up to {size} at a time.": "Troppo grande: fino a {size} alla volta.",
      "Encrypting and sending… {pct}%": "Crittografia e invio… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Inviato ✓ {name} riceve i file sul suo dispositivo.",
      "The person who asked": "La persona che li ha chiesti",
      "Could not send. Check the connection and try again.": "Impossibile inviare. Controlla la connessione e riprova.",
      "Too many uploads from your network. Try again later.": "Troppi caricamenti dalla tua rete. Riprova più tardi.",
      "The server is full right now. Try again later.": "Il server è pieno in questo momento. Riprova più tardi.",
      "Remove": "Rimuovi",
      "{n} h": "{n} h",
      "{n} min": "{n} min",
    },
    ur: {
      "Powered by OmniBeam": "OmniBeam کے ذریعے",
      "Send files": "فائلیں بھیجیں",
      "Send files to {name}": "{name} کو فائلیں بھیجیں",
      "Loading…": "لوڈ ہو رہا ہے…",
      "This link needs a PIN. Ask the person who sent it.": "اس لنک کے لیے PIN چاہیے۔ بھیجنے والے سے پوچھیں۔",
      "Open": "کھولیں",
      "The PIN has 4 to 8 digits.": "PIN میں 4 سے 8 ہندسے ہوتے ہیں۔",
      "Wrong PIN. {n} tries left.": "غلط PIN۔ {n} کوششیں باقی ہیں۔",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "بہت بار غلط PIN: یہ لنک لاک ہو گیا ہے۔ بھیجنے والے سے نیا لنک مانگیں۔",
      "Your name (optional)": "آپ کا نام (اختیاری)",
      "Choose files": "فائلیں چنیں",
      "or drop them here": "یا انہیں یہاں چھوڑیں",
      "Send": "بھیجیں",
      "Send more files": "مزید فائلیں بھیجیں",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "اینڈ ٹو اینڈ انکرپٹڈ: فائلیں اسی ڈیوائس پر انکرپٹ ہوتی ہیں اور صرف مانگنے والا انہیں کھول سکتا ہے۔ OmniBeam سرور انہیں پڑھ نہیں سکتا۔",
      "Send your own files with OmniBeam: free, no app": "OmniBeam سے اپنی فائلیں بھیجیں: مفت، بغیر ایپ",
      "Open OmniBeam": "OmniBeam کھولیں",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "بھیجنے کے لیے فائلیں چنیں۔ ایک بار میں {size} تک۔ یہ لنک {time} تک کام کرے گا۔",
      "This request link has ended or was deleted.": "یہ درخواست کا لنک ختم ہو گیا ہے یا حذف کر دیا گیا ہے۔",
      "This link is incomplete. Copy the whole link, including the part after #.": "یہ لنک نامکمل ہے۔ # کے بعد والے حصے سمیت پورا لنک کاپی کریں۔",
      "This request link already got all the files it allows.": "اس درخواست کے لنک پر جتنی فائلیں آ سکتی تھیں سب آ چکی ہیں۔",
      "{n} files · {size}": "{n} فائلیں · {size}",
      "1 file · {size}": "1 فائل · {size}",
      "Too large: up to {size} at a time.": "بہت بڑا: ایک بار میں {size} تک۔",
      "Encrypting and sending… {pct}%": "انکرپٹ کر کے بھیجا جا رہا ہے… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "بھیج دیا ✓ {name} کو فائلیں اپنی ڈیوائس پر ملیں گی۔",
      "The person who asked": "مانگنے والا شخص",
      "Could not send. Check the connection and try again.": "بھیجا نہیں جا سکا۔ کنکشن چیک کر کے دوبارہ کوشش کریں۔",
      "Too many uploads from your network. Try again later.": "آپ کے نیٹ ورک سے بہت زیادہ اپ لوڈز۔ بعد میں کوشش کریں۔",
      "The server is full right now. Try again later.": "سرور ابھی بھرا ہوا ہے۔ بعد میں کوشش کریں۔",
      "Remove": "ہٹائیں",
      "{n} h": "{n} گھنٹے",
      "{n} min": "{n} منٹ",
    },
    pl: {
      "Powered by OmniBeam": "Działa dzięki OmniBeam",
      "Send files": "Wyślij pliki",
      "Send files to {name}": "Wyślij pliki do {name}",
      "Loading…": "Wczytywanie…",
      "This link needs a PIN. Ask the person who sent it.": "Ten link wymaga PIN-u. Zapytaj osobę, która go wysłała.",
      "Open": "Otwórz",
      "The PIN has 4 to 8 digits.": "PIN ma od 4 do 8 cyfr.",
      "Wrong PIN. {n} tries left.": "Błędny PIN. Pozostałe próby: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Zbyt wiele błędnych PIN-ów: ten link jest zablokowany. Poproś nadawcę o nowy link.",
      "Your name (optional)": "Twoje imię (opcjonalnie)",
      "Choose files": "Wybierz pliki",
      "or drop them here": "lub upuść je tutaj",
      "Send": "Wyślij",
      "Send more files": "Wyślij więcej plików",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Szyfrowanie end-to-end: pliki są szyfrowane na tym urządzeniu i tylko osoba, która o nie prosiła, może je otworzyć. Serwer OmniBeam nie może ich odczytać.",
      "Send your own files with OmniBeam: free, no app": "Wysyłaj własne pliki przez OmniBeam: za darmo, bez aplikacji",
      "Open OmniBeam": "Otwórz OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Wybierz pliki do wysłania. Do {size} naraz. Ten link działa przez {time}.",
      "This request link has ended or was deleted.": "Ten link do prośby wygasł lub został usunięty.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Ten link jest niepełny. Skopiuj cały link, łącznie z częścią po #.",
      "This request link already got all the files it allows.": "Ten link do prośby otrzymał już wszystkie pliki, na które pozwala.",
      "{n} files · {size}": "Pliki: {n} · {size}",
      "1 file · {size}": "1 plik · {size}",
      "Too large: up to {size} at a time.": "Za duże: do {size} naraz.",
      "Encrypting and sending… {pct}%": "Szyfrowanie i wysyłanie… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Wysłano ✓ {name} dostanie pliki na swoim urządzeniu.",
      "The person who asked": "Osoba, która prosiła",
      "Could not send. Check the connection and try again.": "Nie udało się wysłać. Sprawdź połączenie i spróbuj ponownie.",
      "Too many uploads from your network. Try again later.": "Zbyt wiele wysyłek z twojej sieci. Spróbuj ponownie później.",
      "The server is full right now. Try again later.": "Serwer jest teraz pełny. Spróbuj ponownie później.",
      "Remove": "Usuń",
      "{n} h": "{n} godz.",
      "{n} min": "{n} min",
    },
    vi: {
      "Powered by OmniBeam": "Được hỗ trợ bởi OmniBeam",
      "Send files": "Gửi tệp",
      "Send files to {name}": "Gửi tệp cho {name}",
      "Loading…": "Đang tải…",
      "This link needs a PIN. Ask the person who sent it.": "Liên kết này cần mã PIN. Hãy hỏi người đã gửi.",
      "Open": "Mở",
      "The PIN has 4 to 8 digits.": "Mã PIN gồm 4 đến 8 chữ số.",
      "Wrong PIN. {n} tries left.": "Sai mã PIN. Còn {n} lần thử.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Sai mã PIN quá nhiều lần: liên kết này đã bị khóa. Hãy xin người gửi một liên kết mới.",
      "Your name (optional)": "Tên của bạn (tùy chọn)",
      "Choose files": "Chọn tệp",
      "or drop them here": "hoặc thả tệp vào đây",
      "Send": "Gửi",
      "Send more files": "Gửi thêm tệp",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "Mã hóa đầu cuối: tệp được mã hóa trên thiết bị này và chỉ người yêu cầu mới mở được. Máy chủ OmniBeam không đọc được.",
      "Send your own files with OmniBeam: free, no app": "Gửi tệp của riêng bạn với OmniBeam: miễn phí, không cần ứng dụng",
      "Open OmniBeam": "Mở OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "Chọn tệp để gửi. Tối đa {size} mỗi lần. Liên kết này có hiệu lực trong {time}.",
      "This request link has ended or was deleted.": "Liên kết yêu cầu này đã kết thúc hoặc đã bị xóa.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Liên kết này chưa đầy đủ. Hãy sao chép toàn bộ liên kết, kể cả phần sau dấu #.",
      "This request link already got all the files it allows.": "Liên kết yêu cầu này đã nhận đủ số tệp cho phép.",
      "{n} files · {size}": "{n} tệp · {size}",
      "1 file · {size}": "1 tệp · {size}",
      "Too large: up to {size} at a time.": "Quá lớn: tối đa {size} mỗi lần.",
      "Encrypting and sending… {pct}%": "Đang mã hóa và gửi… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "Đã gửi ✓ {name} sẽ nhận tệp trên thiết bị của họ.",
      "The person who asked": "Người yêu cầu",
      "Could not send. Check the connection and try again.": "Không thể gửi. Hãy kiểm tra kết nối và thử lại.",
      "Too many uploads from your network. Try again later.": "Mạng của bạn đã tải lên quá nhiều. Hãy thử lại sau.",
      "The server is full right now. Try again later.": "Máy chủ hiện đang quá tải. Hãy thử lại sau.",
      "Remove": "Gỡ",
      "{n} h": "{n} giờ",
      "{n} min": "{n} phút",
    },
    fa: {
      "Powered by OmniBeam": "قدرت‌گرفته از OmniBeam",
      "Send files": "ارسال فایل",
      "Send files to {name}": "ارسال فایل به {name}",
      "Loading…": "در حال بارگیری…",
      "This link needs a PIN. Ask the person who sent it.": "این لینک PIN لازم دارد. از کسی که آن را فرستاده بپرسید.",
      "Open": "باز کردن",
      "The PIN has 4 to 8 digits.": "PIN بین 4 تا 8 رقم است.",
      "Wrong PIN. {n} tries left.": "PIN اشتباه است. {n} بار دیگر می‌توانید امتحان کنید.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PIN اشتباه زیاد وارد شد: این لینک قفل شد. از فرستنده یک لینک تازه بخواهید.",
      "Your name (optional)": "نام شما (اختیاری)",
      "Choose files": "انتخاب فایل‌ها",
      "or drop them here": "یا آن‌ها را اینجا رها کنید",
      "Send": "ارسال",
      "Send more files": "ارسال فایل‌های بیشتر",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "با رمزنگاری سرتاسری: فایل‌ها روی همین دستگاه رمزنگاری می‌شوند و فقط کسی که درخواست کرده می‌تواند بازشان کند. سرور OmniBeam نمی‌تواند آن‌ها را بخواند.",
      "Send your own files with OmniBeam: free, no app": "فایل‌های خودتان را با OmniBeam بفرستید: رایگان، بدون برنامه",
      "Open OmniBeam": "باز کردن OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "فایل‌هایی را که می‌خواهید بفرستید انتخاب کنید. هر بار تا {size}. این لینک به مدت {time} کار می‌کند.",
      "This request link has ended or was deleted.": "این لینک درخواست پایان یافته یا حذف شده است.",
      "This link is incomplete. Copy the whole link, including the part after #.": "این لینک ناقص است. کل لینک را کپی کنید، از جمله بخش بعد از #.",
      "This request link already got all the files it allows.": "این لینک درخواست همه‌ی فایل‌های مجازش را گرفته است.",
      "{n} files · {size}": "{n} فایل · {size}",
      "1 file · {size}": "1 فایل · {size}",
      "Too large: up to {size} at a time.": "خیلی بزرگ است: هر بار تا {size}.",
      "Encrypting and sending… {pct}%": "در حال رمزنگاری و ارسال… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "فرستاده شد ✓ {name} فایل‌ها را روی دستگاهش می‌گیرد.",
      "The person who asked": "کسی که درخواست کرده",
      "Could not send. Check the connection and try again.": "ارسال ممکن نشد. اتصال را بررسی کنید و دوباره امتحان کنید.",
      "Too many uploads from your network. Try again later.": "بارگذاری‌های زیادی از شبکه‌ی شما انجام شده. بعداً دوباره امتحان کنید.",
      "The server is full right now. Try again later.": "سرور الان پر است. بعداً دوباره امتحان کنید.",
      "Remove": "حذف",
      "{n} h": "{n} ساعت",
      "{n} min": "{n} دقیقه",
    },
    th: {
      "Powered by OmniBeam": "ขับเคลื่อนโดย OmniBeam",
      "Send files": "ส่งไฟล์",
      "Send files to {name}": "ส่งไฟล์ถึง {name}",
      "Loading…": "กำลังโหลด…",
      "This link needs a PIN. Ask the person who sent it.": "ลิงก์นี้ต้องใช้ PIN ถามคนที่ส่งมาให้",
      "Open": "เปิด",
      "The PIN has 4 to 8 digits.": "PIN มี 4 ถึง 8 หลัก",
      "Wrong PIN. {n} tries left.": "PIN ไม่ถูกต้อง ลองได้อีก {n} ครั้ง",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "ใส่ PIN ผิดหลายครั้งเกินไป: ลิงก์นี้ถูกล็อกแล้ว ขอลิงก์ใหม่จากผู้ส่ง",
      "Your name (optional)": "ชื่อของคุณ (ไม่บังคับ)",
      "Choose files": "เลือกไฟล์",
      "or drop them here": "หรือลากมาวางที่นี่",
      "Send": "ส่ง",
      "Send more files": "ส่งไฟล์เพิ่ม",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "เข้ารหัสแบบ end-to-end: ไฟล์จะเข้ารหัสบนอุปกรณ์นี้ และมีแค่คนที่ขอเท่านั้นที่เปิดได้ เซิร์ฟเวอร์ OmniBeam อ่านไม่ได้",
      "Send your own files with OmniBeam: free, no app": "ส่งไฟล์ของคุณเองด้วย OmniBeam: ฟรี ไม่ต้องลงแอป",
      "Open OmniBeam": "เปิด OmniBeam",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "เลือกไฟล์ที่จะส่ง ได้ครั้งละไม่เกิน {size} ลิงก์นี้ใช้ได้อีก {time}",
      "This request link has ended or was deleted.": "ลิงก์ขอไฟล์นี้สิ้นสุดหรือถูกลบไปแล้ว",
      "This link is incomplete. Copy the whole link, including the part after #.": "ลิงก์นี้ไม่ครบ คัดลอกลิงก์ทั้งหมด รวมถึงส่วนหลังเครื่องหมาย #",
      "This request link already got all the files it allows.": "ลิงก์ขอไฟล์นี้ได้รับไฟล์ครบตามที่อนุญาตแล้ว",
      "{n} files · {size}": "{n} ไฟล์ · {size}",
      "1 file · {size}": "1 ไฟล์ · {size}",
      "Too large: up to {size} at a time.": "ใหญ่เกินไป: ได้ครั้งละไม่เกิน {size}",
      "Encrypting and sending… {pct}%": "กำลังเข้ารหัสและส่ง… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "ส่งแล้ว ✓ {name} จะได้รับไฟล์บนอุปกรณ์ของเขา",
      "The person who asked": "คนที่ขอไฟล์",
      "Could not send. Check the connection and try again.": "ส่งไม่ได้ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง",
      "Too many uploads from your network. Try again later.": "มีการอัปโหลดจากเครือข่ายของคุณมากเกินไป ลองใหม่ภายหลัง",
      "The server is full right now. Try again later.": "ตอนนี้เซิร์ฟเวอร์เต็ม ลองใหม่ภายหลัง",
      "Remove": "เอาออก",
      "{n} h": "{n} ชม.",
      "{n} min": "{n} นาที",
    },
    bn: {
      "Powered by OmniBeam": "OmniBeam দিয়ে চালিত",
      "Send files": "ফাইল পাঠান",
      "Send files to {name}": "{name}-কে ফাইল পাঠান",
      "Loading…": "লোড হচ্ছে…",
      "This link needs a PIN. Ask the person who sent it.": "এই লিংকে PIN লাগবে। যিনি পাঠিয়েছেন তাকে জিজ্ঞেস করুন।",
      "Open": "খুলুন",
      "The PIN has 4 to 8 digits.": "PIN-এ 4 থেকে 8টি সংখ্যা থাকে।",
      "Wrong PIN. {n} tries left.": "ভুল PIN। আর {n}বার চেষ্টা করা যাবে।",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "অনেকবার ভুল PIN: এই লিংকটি লক হয়ে গেছে। প্রেরকের কাছে নতুন লিংক চেয়ে নিন।",
      "Your name (optional)": "আপনার নাম (ঐচ্ছিক)",
      "Choose files": "ফাইল বেছে নিন",
      "or drop them here": "অথবা এখানে টেনে এনে ছাড়ুন",
      "Send": "পাঠান",
      "Send more files": "আরও ফাইল পাঠান",
      "End-to-end encrypted: the files are encrypted on this device and only the person who asked can open them. The OmniBeam server can't read them.": "এন্ড-টু-এন্ড এনক্রিপ্টেড: ফাইলগুলো এই ডিভাইসেই এনক্রিপ্ট হয়, আর শুধু যিনি চেয়েছেন তিনিই খুলতে পারবেন। OmniBeam সার্ভার এগুলো পড়তে পারে না।",
      "Send your own files with OmniBeam: free, no app": "OmniBeam দিয়ে নিজের ফাইল পাঠান: ফ্রি, কোনো অ্যাপ ছাড়াই",
      "Open OmniBeam": "OmniBeam খুলুন",
      "Pick the files to send. Up to {size} at a time. This link works for {time}.": "যে ফাইলগুলো পাঠাবেন সেগুলো বেছে নিন। একবারে সর্বোচ্চ {size}। এই লিংকটি {time} কাজ করবে।",
      "This request link has ended or was deleted.": "এই রিকোয়েস্ট লিংকের মেয়াদ শেষ হয়ে গেছে বা মুছে ফেলা হয়েছে।",
      "This link is incomplete. Copy the whole link, including the part after #.": "এই লিংকটি অসম্পূর্ণ। # চিহ্নের পরের অংশসহ পুরো লিংকটি কপি করুন।",
      "This request link already got all the files it allows.": "এই রিকোয়েস্ট লিংক ইতিমধ্যে যত ফাইলের অনুমতি আছে সব পেয়ে গেছে।",
      "{n} files · {size}": "{n}টি ফাইল · {size}",
      "1 file · {size}": "1টি ফাইল · {size}",
      "Too large: up to {size} at a time.": "খুব বড়: একবারে সর্বোচ্চ {size}।",
      "Encrypting and sending… {pct}%": "এনক্রিপ্ট করে পাঠানো হচ্ছে… {pct}%",
      "Sent ✓ {name} gets the files on their device.": "পাঠানো হয়েছে ✓ {name} তাদের ডিভাইসে ফাইলগুলো পাবেন।",
      "The person who asked": "যিনি চেয়েছেন",
      "Could not send. Check the connection and try again.": "পাঠানো যায়নি। সংযোগ দেখে আবার চেষ্টা করুন।",
      "Too many uploads from your network. Try again later.": "আপনার নেটওয়ার্ক থেকে অনেক বেশি আপলোড হয়েছে। পরে আবার চেষ্টা করুন।",
      "The server is full right now. Try again later.": "সার্ভার এখন পূর্ণ। পরে আবার চেষ্টা করুন।",
      "Remove": "সরান",
      "{n} h": "{n} ঘণ্টা",
      "{n} min": "{n} মিনিট",
    },
  };
  // A deadline on the request link (2026-12-10)
  const DEADLINE = {
    ar: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "اختر الملفات لإرسالها. حتى {size} في كل مرة. أرسلها قبل {date} (بقي {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "أُغلق هذا الطلب في {date}. اطلب من الشخص رابطًا جديدًا إن كنت ما زلت تريد إرسال ملفات.", "{n} days": "{n} أيام" },
    bn: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "পাঠানোর ফাইল বেছে নাও। একবারে {size} পর্যন্ত। {date}-এর মধ্যে পাঠাও ({time} বাকি)।", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "এই অনুরোধ {date}-এ বন্ধ হয়ে গেছে। এখনও ফাইল পাঠাতে চাইলে ব্যক্তির কাছে নতুন লিংক চাও।", "{n} days": "{n} দিন" },
    de: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Wähle die Dateien zum Senden. Bis zu {size} auf einmal. Schick sie bis {date} (noch {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Diese Anfrage endete am {date}. Bitte die Person um einen neuen Link, wenn du noch Dateien senden willst.", "{n} days": "{n} Tage" },
    es: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Elige los archivos que enviar. Hasta {size} cada vez. Envíalos antes del {date} (quedan {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Esta solicitud cerró el {date}. Pide a la persona un enlace nuevo si aún necesitas enviar archivos.", "{n} days": "{n} días" },
    fa: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "فایل‌هایی را که می‌خواهی بفرستی انتخاب کن. هر بار تا {size}. تا {date} بفرست ({time} مانده).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "این درخواست در {date} بسته شد. اگر هنوز باید فایل بفرستی، از آن شخص لینک تازه بخواه.", "{n} days": "{n} روز" },
    fr: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Choisissez les fichiers à envoyer. Jusqu’à {size} à la fois. Envoyez-les avant le {date} (encore {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Cette demande a fermé le {date}. Demandez un nouveau lien à la personne si vous devez encore envoyer des fichiers.", "{n} days": "{n} jours" },
    hi: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "भेजने के लिए फ़ाइलें चुनें। एक बार में {size} तक। {date} तक भेजें ({time} बाकी)।", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "यह अनुरोध {date} को बंद हो गया। अगर अब भी फ़ाइलें भेजनी हैं तो उस व्यक्ति से नया लिंक माँगें।", "{n} days": "{n} दिन" },
    id: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Pilih file yang akan dikirim. Hingga {size} sekali kirim. Kirim sebelum {date} (sisa {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Permintaan ini ditutup pada {date}. Minta tautan baru ke orangnya jika Anda masih perlu mengirim file.", "{n} days": "{n} hari" },
    it: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Scegli i file da inviare. Fino a {size} alla volta. Inviali entro il {date} (mancano {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Questa richiesta è chiusa dal {date}. Chiedi un nuovo link alla persona se devi ancora inviare file.", "{n} days": "{n} giorni" },
    ja: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "送るファイルを選んでください。一度に {size} まで。{date} までに送ってください(残り {time})。", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "このリクエストは {date} に締め切られました。まだファイルを送る必要がある場合は、新しいリンクを頼んでください。", "{n} days": "{n} 日" },
    ko: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "보낼 파일을 고르세요. 한 번에 {size}까지. {date}까지 보내 주세요({time} 남음).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "이 요청은 {date}에 마감되었습니다. 아직 파일을 보내야 한다면 새 링크를 요청하세요.", "{n} days": "{n}일" },
    pl: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Wybierz pliki do wysłania. Do {size} naraz. Wyślij je do {date} (zostało {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Ta prośba zamknęła się {date}. Poproś o nowy link, jeśli nadal chcesz wysłać pliki.", "{n} days": "{n} dni" },
    pt: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Escolha os arquivos para enviar. Até {size} por vez. Envie até {date} (faltam {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Este pedido fechou em {date}. Peça um novo link à pessoa se ainda precisar enviar arquivos.", "{n} days": "{n} dias" },
    ru: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Выберите файлы для отправки. До {size} за раз. Отправьте до {date} (осталось {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Этот запрос закрылся {date}. Попросите новую ссылку, если ещё нужно отправить файлы.", "{n} days": "{n} дн." },
    th: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "เลือกไฟล์ที่จะส่ง ครั้งละไม่เกิน {size} ส่งภายใน {date} (เหลือ {time})", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "คำขอนี้ปิดไปเมื่อ {date} ถ้ายังต้องส่งไฟล์ ให้ขอลิงก์ใหม่จากเจ้าของคำขอ", "{n} days": "{n} วัน" },
    tr: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Gönderilecek dosyaları seçin. Bir seferde en fazla {size}. {date} tarihine kadar gönderin ({time} kaldı).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Bu istek {date} tarihinde kapandı. Hâlâ dosya göndermeniz gerekiyorsa kişiden yeni bir bağlantı isteyin.", "{n} days": "{n} gün" },
    ur: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "بھیجنے کے لیے فائلیں چنیں۔ ایک بار میں {size} تک۔ {date} تک بھیجیں ({time} باقی)۔", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "یہ درخواست {date} کو بند ہو گئی۔ اگر اب بھی فائلیں بھیجنی ہیں تو اس شخص سے نیا لنک مانگیں۔", "{n} days": "{n} دن" },
    vi: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "Chọn tệp để gửi. Tối đa {size} mỗi lần. Gửi trước {date} (còn {time}).", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "Yêu cầu này đã đóng vào {date}. Nếu vẫn cần gửi tệp, hãy xin người đó một liên kết mới.", "{n} days": "{n} ngày" },
    zh: { "Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).": "选择要发送的文件。每次最多 {size}。请在 {date} 前发送(还剩 {time})。", "This request closed on {date}. Ask the person for a new link if you still need to send files.": "此请求已于 {date} 截止。如果还需要发送文件,请向对方要一个新链接。", "{n} days": "{n} 天" },
  };
  for (const [code, strings] of Object.entries(DEADLINE)) Object.assign(TEXT[code], strings);
  // A message with the files, or a message alone (2026-12-11, LocalSend #3652): its words
  const MESSAGE = {
    ar: { 'A message (optional)': 'رسالة (اختياري)', 'Send message': 'إرسال الرسالة', 'Sent ✓ {name} gets your message on their device.': 'أُرسلت ✓ سيصل {name} رسالتك على جهازه.' },
    bn: { 'A message (optional)': 'একটি বার্তা (ঐচ্ছিক)', 'Send message': 'বার্তা পাঠাও', 'Sent ✓ {name} gets your message on their device.': 'পাঠানো হয়েছে ✓ {name} তাদের ডিভাইসে তোমার বার্তা পাবে।' },
    de: { 'A message (optional)': 'Eine Nachricht (optional)', 'Send message': 'Nachricht senden', 'Sent ✓ {name} gets your message on their device.': 'Gesendet ✓ {name} bekommt deine Nachricht auf dem eigenen Gerät.' },
    es: { 'A message (optional)': 'Un mensaje (opcional)', 'Send message': 'Enviar mensaje', 'Sent ✓ {name} gets your message on their device.': 'Enviado ✓ {name} recibe tu mensaje en su dispositivo.' },
    fa: { 'A message (optional)': 'یک پیام (اختیاری)', 'Send message': 'ارسال پیام', 'Sent ✓ {name} gets your message on their device.': 'فرستاده شد ✓ {name} پیامت را روی دستگاهش می‌گیرد.' },
    fr: { 'A message (optional)': 'Un message (facultatif)', 'Send message': 'Envoyer le message', 'Sent ✓ {name} gets your message on their device.': 'Envoyé ✓ {name} reçoit votre message sur son appareil.' },
    hi: { 'A message (optional)': 'एक संदेश (वैकल्पिक)', 'Send message': 'संदेश भेजें', 'Sent ✓ {name} gets your message on their device.': 'भेज दिया ✓ {name} को अपने डिवाइस पर आपका संदेश मिलेगा।' },
    id: { 'A message (optional)': 'Pesan (opsional)', 'Send message': 'Kirim pesan', 'Sent ✓ {name} gets your message on their device.': 'Terkirim ✓ {name} menerima pesanmu di perangkatnya.' },
    it: { 'A message (optional)': 'Un messaggio (facoltativo)', 'Send message': 'Invia messaggio', 'Sent ✓ {name} gets your message on their device.': 'Inviato ✓ {name} riceve il tuo messaggio sul suo dispositivo.' },
    ja: { 'A message (optional)': 'メッセージ（任意）', 'Send message': 'メッセージを送信', 'Sent ✓ {name} gets your message on their device.': '送信しました ✓ {name} さんのデバイスにメッセージが届きます。' },
    ko: { 'A message (optional)': '메시지 (선택)', 'Send message': '메시지 보내기', 'Sent ✓ {name} gets your message on their device.': '보냈습니다 ✓ {name} 님의 기기로 메시지가 갑니다.' },
    pl: { 'A message (optional)': 'Wiadomość (opcjonalnie)', 'Send message': 'Wyślij wiadomość', 'Sent ✓ {name} gets your message on their device.': 'Wysłano ✓ {name} dostanie Twoją wiadomość na swoim urządzeniu.' },
    pt: { 'A message (optional)': 'Uma mensagem (opcional)', 'Send message': 'Enviar mensagem', 'Sent ✓ {name} gets your message on their device.': 'Enviado ✓ {name} recebe sua mensagem no dispositivo.' },
    ru: { 'A message (optional)': 'Сообщение (необязательно)', 'Send message': 'Отправить сообщение', 'Sent ✓ {name} gets your message on their device.': 'Отправлено ✓ {name} получит ваше сообщение на своём устройстве.' },
    th: { 'A message (optional)': 'ข้อความ (ไม่บังคับ)', 'Send message': 'ส่งข้อความ', 'Sent ✓ {name} gets your message on their device.': 'ส่งแล้ว ✓ {name} จะได้รับข้อความของคุณบนอุปกรณ์' },
    tr: { 'A message (optional)': 'Bir mesaj (isteğe bağlı)', 'Send message': 'Mesajı gönder', 'Sent ✓ {name} gets your message on their device.': 'Gönderildi ✓ {name} mesajını kendi cihazında alır.' },
    ur: { 'A message (optional)': 'ایک پیغام (اختیاری)', 'Send message': 'پیغام بھیجیں', 'Sent ✓ {name} gets your message on their device.': 'بھیج دیا ✓ {name} کو اپنے ڈیوائس پر آپ کا پیغام ملے گا۔' },
    vi: { 'A message (optional)': 'Lời nhắn (không bắt buộc)', 'Send message': 'Gửi lời nhắn', 'Sent ✓ {name} gets your message on their device.': 'Đã gửi ✓ {name} nhận lời nhắn của bạn trên thiết bị của họ.' },
    zh: { 'A message (optional)': '留言（可选）', 'Send message': '发送留言', 'Sent ✓ {name} gets your message on their device.': '已发送 ✓ {name} 会在其设备上收到你的留言。' },
  };
  for (const [code, strings] of Object.entries(MESSAGE)) Object.assign(TEXT[code], strings);
  let lang = 'en';
  try { lang = localStorage.getItem('omnibeam-lang') || ''; } catch {}
  // The website box says its language in the address (?lang=ar)
  const askedLang = new URLSearchParams(location.search).get('lang');
  if (askedLang && (TEXT[askedLang] || askedLang === 'en')) lang = askedLang;
  const EMBED = document.body.classList.contains('embed');
  if (!TEXT[lang] && lang !== 'en') lang = (navigator.languages || [navigator.language || 'en']).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => TEXT[l]) || 'en';
  const t = (s, vars) => {
    let out = (TEXT[lang] && TEXT[lang][s]) || s;
    for (const [k, v] of Object.entries(vars || {})) out = out.split(`{${k}}`).join(v);
    return out;
  };
  if (lang !== 'en') {
    document.documentElement.lang = lang;
    document.documentElement.dir = ['ar', 'ur', 'fa'].includes(lang) ? 'rtl' : 'ltr';
    for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
    document.title = `${t('Send files')} | OmniBeam`;
    for (const a of document.querySelectorAll('a[href="/"]')) a.href = `/${lang}/`;
  }

  const $ = (s) => document.querySelector(s);
  const status = (text) => { $('#drop-status').textContent = text; };
  const whenText = (at) => new Date(at).toLocaleString(lang === 'en' ? undefined : lang, { dateStyle: 'full', timeStyle: 'short' });
  const formatSize = (n) => {
    if (n < 1024) return n + ' B';
    const u = ['KB', 'MB', 'GB'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
  };
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const b64u = (buf) => {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  const ivFor = (n) => {
    const v = new Uint8Array(12);
    new DataView(v.buffer).setUint32(8, n);
    return v;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // A personal link (omnibeam.site/@name, 2026-12-13): the server puts the link's id and key in a <meta>
  const atMeta = /^\/@/.test(location.pathname) ? document.querySelector('meta[name="omnibeam-at"]')?.content || '' : '';
  const id = atMeta ? atMeta.split('#')[0] : location.pathname.split('/').pop();
  const [keyText = '', pubText = ''] = (atMeta ? atMeta.split('#')[1] || '' : location.hash.slice(1)).split('.');
  let key, info, asker = '', devicePub = null;
  let pinHeader = {};
  let picked = [];
  let busy = false;
  const pinProof = async (pin) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-pin:${pin}:${keyText}`)));

  function askPin(first) {
    const form = $('#drop-pin');
    const input = $('#drop-pin-input');
    if (first.status === 423) { status(t('Too many wrong PINs: this link is locked. Ask the sender for a new link.')); return Promise.resolve(null); }
    form.hidden = false;
    status('');
    input.focus();
    return new Promise((resolve) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const pin = input.value.replace(/\D/g, '');
        if (pin.length < 4) return status(t('The PIN has 4 to 8 digits.'));
        const header = { 'X-Drop-Pin': await pinProof(pin) };
        const r = await fetch(`/api/request/${id}`, { cache: 'no-store', headers: header }).catch(() => null);
        if (!r) return status(t('Could not send. Check the connection and try again.'));
        if (r.ok) { pinHeader = header; form.hidden = true; return resolve(r); }
        const body = await r.json().catch(() => ({}));
        if (r.status === 423) { form.hidden = true; status(t('Too many wrong PINs: this link is locked. Ask the sender for a new link.')); return resolve(null); }
        if (r.status === 403) { input.value = ''; input.focus(); return status(t('Wrong PIN. {n} tries left.', { n: body.left ?? '?' })); }
        form.hidden = true;
        status(t('This request link has ended or was deleted.'));
        resolve(null);
      };
    });
  }

  // The request: { v, name (the asking device), ask (what they asked for) }, encrypted with the key in the link
  async function openBox(text) {
    const all = fromB64u(text);
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: all.subarray(0, 12) }, key, all.subarray(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async function sealBox(obj, boxKey = key) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, boxKey, new TextEncoder().encode(JSON.stringify(obj)));
    const out = new Uint8Array(12 + ct.byteLength);
    out.set(iv);
    out.set(new Uint8Array(ct), 12);
    return b64u(out);
  }
  // Sealed to the requesting device's public key (see the top of this file)
  async function sealToDevice(obj) {
    const mine = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: devicePub }, mine.privateKey, 256));
    const label = new TextEncoder().encode('omnibeam-x1:');
    const both = new Uint8Array(label.length + shared.length);
    both.set(label);
    both.set(shared, label.length);
    const boxKey = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', both), 'AES-GCM', false, ['encrypt']);
    return `x1.${b64u(await crypto.subtle.exportKey('raw', mine.publicKey))}.${await sealBox(obj, boxKey)}`;
  }

  function ready() {
    const left = info.expires - Date.now();
    const time = left >= 172800000 ? t('{n} days', { n: Math.round(left / 86400000) }) : left >= 3600000 ? t('{n} h', { n: Math.round(left / 3600000) }) : t('{n} min', { n: Math.max(1, Math.round(left / 60000)) });
    if (info.max && info.left === 0) return status(t('This request link already got all the files it allows.'));
    // A deadline (2026-12-10): the date and time it closes, and how long is left
    if (info.deadline) status(t('Pick the files to send. Up to {size} at a time. Send them by {date} ({time} left).', { size: formatSize(info.maxMb * 1048576), date: whenText(info.expires), time }));
    else status(t('Pick the files to send. Up to {size} at a time. This link works for {time}.', { size: formatSize(info.maxMb * 1048576), time }));
    $('#req-form').hidden = false;
  }

  async function init() {
    if (!/^[A-Za-z0-9_-]{20,24}$/.test(keyText) || !window.crypto?.subtle) return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    try {
      key = await crypto.subtle.importKey('raw', fromB64u(keyText), 'AES-GCM', false, ['encrypt', 'decrypt']);
      if (pubText) devicePub = await crypto.subtle.importKey('raw', fromB64u(pubText), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    } catch {
      return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    }
    let r = await fetch(`/api/request/${id}`, { cache: 'no-store' }).catch(() => null);
    if (r && (r.status === 401 || r.status === 423)) {
      r = await askPin(r);
      if (!r) return;
    }
    if (r && r.status === 410) {
      const j = await r.json().catch(() => ({}));
      if (j.deadline && j.expires) return status(t('This request closed on {date}. Ask the person for a new link if you still need to send files.', { date: whenText(j.expires) }));
    }
    if (!r || !r.ok) return status(r ? t('This request link has ended or was deleted.') : t('Could not send. Check the connection and try again.'));
    info = await r.json();
    try {
      const meta = await openBox(info.meta);
      asker = String(meta.name || '').slice(0, 60);
      const ask = String(meta.ask || '').slice(0, 300);
      if (asker) {
        $('#req-title').textContent = t('Send files to {name}', { name: asker });
        document.title = `${t('Send files to {name}', { name: asker })} | OmniBeam`;
      }
      if (ask) { $('#req-ask').textContent = ask; $('#req-ask').hidden = false; }
      // A personal link (2026-12-13): "@name" under the title, and the person's brand colour (super2.js Brand)
      if (typeof meta.at === 'string' && /^[a-z0-9][a-z0-9_.-]{2,29}$/.test(meta.at)) {
        const at = document.createElement('p');
        at.className = 'muted';
        at.textContent = '@' + meta.at;
        $('#req-title').after(at);
      }
      const c = meta.brand && /^#[0-9a-f]{6}$/i.test(meta.brand.c || '') ? meta.brand.c : '';
      if (c) { document.documentElement.style.setProperty('--accent', c); document.documentElement.style.setProperty('--accent-2', c); }
    } catch {
      return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    }
    try { $('#req-from').value = localStorage.getItem('omnibeam-req-from') || ''; } catch {}
    addMessageBox();
    ready();
  }

  // A message for the person who asked (2026-12-11): sent with the files, or alone. It goes inside the sealed box
  // with the file names, so the server never sees it. Made here, so request.html and the website box both get it.
  const MSG_MAX = 2000;
  const msgText = () => ($('#req-msg')?.value || '').replace(/\r\n/g, '\n').trim().slice(0, MSG_MAX);
  function addMessageBox() {
    if ($('#req-msg')) return;
    const label = document.createElement('label');
    label.className = 'req-field req-msg-field';
    label.innerHTML = '<span></span><textarea id="req-msg" rows="3"></textarea>';
    label.firstChild.textContent = t('A message (optional)');
    const box = label.querySelector('textarea');
    box.maxLength = MSG_MAX;
    $('#drop-files').after(label);
    box.addEventListener('input', render);
    const st = document.createElement('style');
    st.textContent = '.req-msg-field textarea{padding:10px 14px;border:1px solid currentColor;border-radius:16px;background:transparent;color:inherit;font:inherit;font-weight:400;resize:vertical;min-height:64px}';
    document.head.appendChild(st);
  }

  // A small preview of each picked file before it is sent (2026-12-14): the photo itself, a frame of a video, or an
  // icon for the kind of file. Made here from the file on this device; nothing is uploaded for it.
  const KIND_ICON = { image: '🖼️', video: '🎬', audio: '🎵', pdf: '📕', text: '📝', archive: '🗜️', app: '📦', sheet: '📊', slides: '📽️', doc: '📄', file: '📁' };
  function kindOf(f) {
    const type = f.type || '';
    const e = (/\.([^.]+)$/.exec(f.name || '') || [])[1]?.toLowerCase() || '';
    if (/^image\//.test(type) || /^(jpe?g|png|gif|webp|avif|bmp|heic|heif|svg)$/.test(e)) return 'image';
    if (/^video\//.test(type) || /^(mp4|m4v|mov|webm|mkv|avi|3gp)$/.test(e)) return 'video';
    if (/^audio\//.test(type) || /^(mp3|m4a|aac|wav|ogg|opus|flac)$/.test(e)) return 'audio';
    if (e === 'pdf' || /pdf/.test(type)) return 'pdf';
    if (/^(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(e) || /zip|compressed|tar/.test(type)) return 'archive';
    if (/^(apk|exe|msi|dmg|pkg|deb|rpm|appimage|ipa)$/.test(e)) return 'app';
    if (/^(xlsx?|ods|numbers|csv)$/.test(e) || /sheet|excel/.test(type)) return 'sheet';
    if (/^(pptx?|odp|key)$/.test(e) || /presentation|powerpoint/.test(type)) return 'slides';
    if (/^(docx?|odt|rtf|pages)$/.test(e) || /word|opendocument\.text/.test(type)) return 'doc';
    if (/^text\//.test(type) || /^(txt|md|json|log|xml|html?)$/.test(e)) return 'text';
    return 'file';
  }
  const thumbs = new Map(); // File -> object URL (photos) or JPEG data URL (a video frame) or '' (none)
  const THUMB_IMAGE_MAX = 40 * 1048576;
  function videoFrame(f) {
    return new Promise((done) => {
      const url = URL.createObjectURL(f);
      const v = document.createElement('video');
      let over = false;
      const end = (out) => { if (over) return; over = true; clearTimeout(timer); v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url); done(out); };
      const timer = setTimeout(() => end(''), 8000);
      v.muted = v.playsInline = true;
      v.setAttribute('muted', '');
      v.setAttribute('playsinline', '');
      v.preload = 'auto';
      v.onerror = () => end('');
      v.onloadedmetadata = () => { try { v.currentTime = Math.min(1, (v.duration || 0) / 3); } catch { end(''); } };
      v.onseeked = () => {
        try {
          const w = v.videoWidth;
          const h = v.videoHeight;
          if (!w || !h) return end('');
          const k = Math.min(1, 240 / Math.max(w, h));
          const c = document.createElement('canvas');
          c.width = Math.round(w * k);
          c.height = Math.round(h * k);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          end(c.toDataURL('image/jpeg', 0.75));
        } catch { end(''); }
      };
      v.src = url;
      // iPhones load nothing of a video until it plays: a muted play, stopped at once
      const pl = v.play?.();
      if (pl && pl.then) pl.then(() => v.pause()).catch(() => {});
    });
  }
  function showThumb(li, src) {
    const ic = li.querySelector('.ic');
    if (!ic || !src) return;
    const img = new Image();
    img.alt = '';
    img.decoding = 'async';
    img.onerror = () => { img.remove(); li.classList.remove('has-pic'); ic.textContent = KIND_ICON[kindOf(li._file)]; };
    img.src = src;
    ic.textContent = '';
    ic.appendChild(img);
    li.classList.add('has-pic');
  }
  function thumbFor(li, f) {
    const kind = kindOf(f);
    if (thumbs.has(f)) {
      const v = thumbs.get(f);
      if (typeof v === 'string') showThumb(li, v);
      else v.then((src) => { if (li.isConnected) showThumb(li, src); });
      return;
    }
    if (kind === 'image' && f.size <= THUMB_IMAGE_MAX) {
      const url = URL.createObjectURL(f);
      thumbs.set(f, url);
      showThumb(li, url);
    } else if (kind === 'video') {
      const p = videoFrame(f).then((src) => { if (thumbs.get(f) === p) thumbs.set(f, src); return src; });
      thumbs.set(f, p);
      p.then((src) => { if (li.isConnected) showThumb(li, src); });
    }
  }
  function dropThumbs() {
    for (const [f, v] of thumbs) {
      if (picked.includes(f)) continue;
      if (typeof v === 'string' && v.startsWith('blob:')) URL.revokeObjectURL(v);
      thumbs.delete(f);
    }
  }
  function addThumbStyle() {
    if ($('#put-thumb-style')) return;
    const st = document.createElement('style');
    st.id = 'put-thumb-style';
    st.textContent = '#drop-files li.f{flex-wrap:nowrap;justify-content:flex-start;padding:8px 10px 8px 8px}'
      + '#drop-files li.f .ic{flex:none;display:grid;place-items:center;width:56px;height:56px;border-radius:12px;box-shadow:var(--inset-sm);font-size:1.7rem;line-height:1;overflow:hidden}'
      + '#drop-files li.f .ic img{width:100%;height:100%;object-fit:cover;display:block}'
      + '#drop-files li.f .tx{flex:1 1 auto;min-width:0;display:grid;gap:2px}'
      + '#drop-files li.f .tx .n{font-weight:700;line-height:1.3;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'
      + '#drop-files li.f .x{flex:none;margin-inline-start:auto}';
    document.head.appendChild(st);
  }

  function render() {
    const list = $('#drop-files');
    list.innerHTML = '';
    addThumbStyle();
    dropThumbs();
    picked.forEach((f, i) => {
      const li = document.createElement('li');
      const kind = kindOf(f);
      li.className = `f k-${kind}`;
      li._file = f;
      li.innerHTML = '<span class="ic" aria-hidden="true"></span><span class="tx"><span class="n"></span><span class="s"></span></span><button type="button" class="x">×</button>';
      li.querySelector('.ic').textContent = KIND_ICON[kind];
      li.querySelector('.n').textContent = f.name;
      li.querySelector('.n').title = f.name;
      const e = (/\.([^.]+)$/.exec(f.name) || [])[1] || '';
      li.querySelector('.s').textContent = `${formatSize(f.size)}${e && e.length <= 5 ? ' · ' + e.toUpperCase() : ''}`;
      const x = li.querySelector('.x');
      x.title = x.ariaLabel = t('Remove');
      x.onclick = () => { picked.splice(i, 1); render(); };
      list.appendChild(li);
      thumbFor(li, f);
    });
    const size = picked.reduce((s, f) => s + f.size, 0);
    $('#req-send').hidden = !picked.length && !msgText();
    if (!picked.length) $('#req-send').textContent = t('Send message');
    if (picked.length) {
      $('#req-send').textContent = `${t('Send')} · ${picked.length > 1 ? t('{n} files · {size}', { n: picked.length, size: formatSize(size) }) : t('1 file · {size}', { size: formatSize(size) })}`;
    }
  }
  function add(files) {
    if (busy) return;
    for (const f of files) if (f.size > 0 && !picked.some((p) => p.name === f.name && p.size === f.size)) picked.push(f);
    const size = picked.reduce((s, f) => s + f.size, 0);
    if (size > info.maxMb * 1048576) status(t('Too large: up to {size} at a time.', { size: formatSize(info.maxMb * 1048576) }));
    render();
  }
  $('#req-input').onchange = (e) => { add([...e.target.files]); e.target.value = ''; };
  const zone = $('#req-zone');
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); add([...(e.dataTransfer?.files || [])]); });
  // Dropped anywhere on the page: the same
  document.addEventListener('dragover', (e) => { if (!$('#req-form').hidden) e.preventDefault(); });
  document.addEventListener('drop', (e) => { if (!$('#req-form').hidden) { e.preventDefault(); add([...(e.dataTransfer?.files || [])]); } });

  // The same upload as share by link (drop.js): parts a few at a time, with upload progress.
  // One part by PUT, with how many bytes went so far (onSent). XMLHttpRequest, not fetch: only it tells upload progress,
  // so the bar moves smoothly on a slow line instead of jumping once per part
  const STALL_MS = window.omnibeamStallMs || 20000;
  function sendPart(url, token, body, onSent) {
    return new Promise((resolve, reject) => {
      const x = new XMLHttpRequest();
      x.open('PUT', url);
      x.setRequestHeader('X-Drop-Token', token);
      x.setRequestHeader('Content-Type', 'application/octet-stream');
      // A part that stops moving (a lost connection the browser doesn't notice, a hiccup on the way to the server)
      // is given up after STALL_MS without progress and sent again, instead of freezing the bar for minutes
      let timer = 0;
      const watch = (ms) => { clearTimeout(timer); timer = setTimeout(() => x.abort(), ms); };
      x.upload.onprogress = (e) => { watch(STALL_MS); onSent(e.loaded); };
      x.upload.onload = () => watch(STALL_MS * 2); // all sent: the server writes it and answers
      x.onload = () => {
        clearTimeout(timer);
        let j = {};
        try { j = JSON.parse(x.responseText); } catch {}
        resolve({ status: x.status, json: j });
      };
      x.onerror = x.ontimeout = x.onabort = () => { clearTimeout(timer); reject(new TypeError('')); };
      watch(STALL_MS);
      x.send(body);
    });
  }
  async function put(url, token, body, onSent = () => {}) {
    // A few tries per part: phones switch networks, and shared hosting has hiccups. 409: that part is still
    // arriving from a try that seemed lost; asking again later answers OK once it's there
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await sendPart(url, token, body, onSent);
        if (r.status >= 200 && r.status < 300) return r.json;
        if (r.status < 500 && r.status !== 409) throw Object.assign(new Error(''), { fatal: true });
      } catch (err) {
        if (err.fatal || attempt >= 6) throw err;
      }
      onSent(0);
      await sleep(1000 * Math.min(attempt + 1, 5));
    }
  }
  // Encrypt and upload all parts, UP_PARALLEL at a time. One at a time left the line idle while each part went
  // through Cloudflare to the server and back (about half the time); a few at once keeps it busy.
  // onProgress(bytes sent, all bytes); stop() true: give up (Cancel)
  const UP_PARALLEL = 4;
  async function uploadParts(all, size, part, key, base, token, onProgress, stop) {
    const parts = Math.max(1, Math.ceil(size / part));
    const total = size + parts * 16;
    const sent = new Array(parts).fill(0);
    let sum = 0;
    let next = 0;
    let failed = false;
    const worker = async () => {
      while (next < parts && !failed) {
        if (stop()) throw new Error('cancelled');
        const n = next++;
        const plain = await all.slice(n * part, Math.min(size, (n + 1) * part)).arrayBuffer();
        const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: ivFor(n) }, key, plain);
        const mark = (b) => {
          sum += b - sent[n];
          sent[n] = b;
          onProgress(Math.min(sum, total), total);
        };
        await put(`${base}/${n}`, token, sealed, mark);
        mark(sealed.byteLength);
      }
    };
    await Promise.all(Array.from({ length: Math.min(UP_PARALLEL, parts) }, () => worker().catch((err) => { failed = true; throw err; })));
  }

  // Upload progress of each file (2026-12-20): a row per file under the bar; paint(bytes) marks the ones done (✓),
  // the one going (its own bar and %) and the ones waiting; the list stays after sending as a receipt
  function upRows(files, after) {
    $('#up-files')?.remove();
    if (!files.length) return { paint() {}, remove() {} };
    if (!document.getElementById('up-style')) {
      const st = document.createElement('style');
      st.id = 'up-style';
      st.textContent = '#up-files{list-style:none;margin:10px 0 0;padding:0;display:grid;gap:6px;text-align:start}#up-files li{display:grid;grid-template-columns:auto 1fr auto;align-items:center;gap:4px 8px;padding:8px 10px;border-radius:12px;background:rgba(127,127,127,.08)}#up-files .n{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600;font-size:.9rem}#up-files .st{font-size:.8rem;opacity:.75;white-space:nowrap;font-variant-numeric:tabular-nums}#up-files li.done .st{color:#1f9d55;opacity:1;font-weight:700}#up-files .b{grid-column:1/-1;height:4px;border-radius:4px;background:rgba(127,127,127,.2);overflow:hidden}#up-files .b span{display:block;height:100%;width:0;background:var(--accent,#5248e8);transition:width .2s}';
      document.head.appendChild(st);
    }
    const ul = document.createElement('ul');
    ul.id = 'up-files';
    ul.setAttribute('aria-live', 'polite');
    const ends = [];
    let sum = 0;
    for (const f of files) {
      sum += f.size;
      ends.push(sum);
      const li = document.createElement('li');
      li.innerHTML = '<span aria-hidden="true"></span><span class="n"></span><span class="st"></span><div class="b"><span></span></div>';
      li.firstChild.textContent = KIND_ICON[kindOf(f)] || '📄';
      li.querySelector('.n').textContent = f.name;
      li.querySelector('.n').title = f.name;
      ul.appendChild(li);
    }
    after.after(ul);
    const paint = (bytes) => {
      [...ul.children].forEach((li, i) => {
        const start = i ? ends[i - 1] : 0;
        const size = ends[i] - start;
        const frac = bytes >= ends[i] ? 1 : bytes <= start ? 0 : (bytes - start) / Math.max(1, size);
        li.className = frac >= 1 ? 'done' : frac > 0 ? 'now' : '';
        li.querySelector('.st').textContent = frac >= 1 ? '✓ ' + formatSize(size) : frac > 0 ? `${Math.floor(frac * 100)}%` : formatSize(size);
        li.querySelector('.b span').style.width = `${(frac * 100).toFixed(1)}%`;
      });
    };
    paint(0);
    return { paint, remove: () => ul.remove() };
  }

  async function send() {
    const text = msgText();
    if (busy || (!picked.length && !text)) return;
    const files = picked.slice();
    // A message alone: its words are the data (the server needs something to keep), and also in the sealed box
    const body = files.length ? new Blob(files) : new Blob([new TextEncoder().encode(text)]);
    const size = body.size;
    if (size > info.maxMb * 1048576) return status(t('Too large: up to {size} at a time.', { size: formatSize(info.maxMb * 1048576) }));
    busy = true;
    Awake.on();
    const from = $('#req-from').value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40);
    try { localStorage.setItem('omnibeam-req-from', from); } catch {}
    $('#req-form').hidden = true;
    const bar = $('#drop-bar');
    bar.hidden = false;
    // 2026-12-20: each file with its own bar, and a ✓ once it is in (the files go as one sealed stream, in order)
    const rows = upRows(files, bar);
    let t0 = 0;
    const setBar = (frac) => {
      bar.firstElementChild.style.width = `${(frac * 100).toFixed(1)}%`;
      const now = Date.now();
      if (!t0 && frac > 0) t0 = now;
      const speed = t0 && now - t0 > 1000 ? (frac * size) / ((now - t0) / 1000) : 0;
      status(t('Encrypting and sending… {pct}%', { pct: Math.floor(frac * 100) }) + (speed ? ` · ${formatSize(speed)}/s` : ''));
      rows.paint(frac * size);
    };
    setBar(0);
    let up = null;
    try {
      // Each upload gets its own key; the link's key only seals that key with the names
      const raw = crypto.getRandomValues(new Uint8Array(16));
      const fileKey = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
      const box = { v: 1, k: b64u(raw), from, files: files.map((f) => ({ name: f.name, size: f.size, type: f.type || '' })), ...(text ? { text } : {}) };
      const meta = devicePub ? await sealToDevice(box) : await sealBox(box);
      const r = await fetch(`/api/request/${id}/upload`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...pinHeader }, body: JSON.stringify({ size, meta, embed: EMBED }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) {
        throw new Error(j.error === 'full-link' ? t('This request link already got all the files it allows.')
          : j.error === 'ended' || r.status === 404 ? t('This request link has ended or was deleted.')
          : j.error === 'too-many' ? t('Too many uploads from your network. Try again later.')
          : j.error === 'full' ? t('The server is full right now. Try again later.')
          : j.error === 'too-large' ? t('Too large: up to {size} at a time.', { size: formatSize(info.maxMb * 1048576) })
          : '');
      }
      up = j;
      let shown = 0;
      await uploadParts(body, size, j.part, fileKey, `/api/drop/${j.id}`, j.token, (done, total) => {
        const now = Date.now();
        if (now - shown < 200 && done < total) return; // at most 5 updates a second
        shown = now;
        setBar(done / total);
      }, () => false);
      up = null;
      rows.paint(Infinity);
      picked = [];
      if ($('#req-msg')) $('#req-msg').value = '';
      render();
      bar.hidden = true;
      status(files.length ? t('Sent ✓ {name} gets the files on their device.', { name: asker || t('The person who asked') }) : t('Sent ✓ {name} gets your message on their device.', { name: asker || t('The person who asked') }));
      if (info.max) info.left = Math.max(0, (info.left ?? info.max) - 1);
      $('#req-more').hidden = !!info.max && info.left === 0;
    } catch (err) {
      if (up) fetch(`/api/drop/${up.id}`, { method: 'DELETE', headers: { 'X-Drop-Token': up.token } }).catch(() => {});
      bar.hidden = true;
      rows.remove();
      window.omniReport?.('link', 'Request upload failed: ' + (err.message || err.name || 'unknown'), { size });
      status(err.message || t('Could not send. Check the connection and try again.'));
      if (!err.message) $('#req-form').hidden = false;
    } finally {
      busy = false;
      Awake.off();
    }
  }
  $('#req-send').onclick = send;
  $('#req-more').onclick = () => { $('#req-more').hidden = true; $('#up-files')?.remove(); ready(); };
  init().catch((err) => {
    window.omniReport?.('link', 'Could not open the request link: ' + ((err && err.message) || 'unknown'));
    status(t('Could not send. Check the connection and try again.'));
  });
})();
