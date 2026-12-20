// OmniBeam download page for files shared by link (/d/<id>#<key>). See drop.js for the format.
// The key comes from the part of the address after #, which never reaches the server. Nothing is downloaded until
// the visitor presses Download, so link previews in chat apps don't use up a one-time link.
// The page shows a row per file (icon or small picture, size, type), when it was shared and how many times it was
// opened and downloaded. On a link without a download limit, one file can be fetched on its own (Range, not counted)
// for a preview or a small picture, and the download fetches several parts at once (see fastDownload); after the
// download every file can be previewed, saved, or saved all as one ZIP. A shared folder (meta.folder) keeps its
// folders: each row shows where the file is in it, and the ZIP has the same folders inside, named after the folder.
// 2026-12-10: the sender's message and cover (meta.msg, meta.cover); comments and approvals (info.talk: each one
// encrypted here with the link's key, IV [2, 11 random bytes]); view only (info.view: previews, no Download); and a
// video plays with its subtitles when an .srt or .vtt file of the same name is in the link.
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
      "A secret note for you": "ملاحظة سرية لك",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "مشفّرة من طرف إلى طرف: تُفك الملاحظة على هذا الجهاز، وخادم OmniBeam لا يستطيع قراءتها.",
      "This note was already read, or someone is reading it now.": "هذه الملاحظة قُرئت بالفعل، أو أن أحدًا يقرؤها الآن.",
      "This note can be read once. When you open it, it is deleted from the server.": "يمكن قراءة هذه الملاحظة مرة واحدة. عندما تفتحها تُحذف من الخادم.",
      "Show the note": "اعرض الملاحظة",
      "Copy": "نسخ",
      "Copied": "تم النسخ",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "حُذفت الملاحظة الآن من الخادم ولن تُفتح مرة أخرى. انسخها إن كنت تحتاجها.",
      "This link needs a PIN. Ask the person who sent it.": "هذا الرابط يحتاج إلى رمز PIN. اطلبه من الشخص الذي أرسله.",
      "Open": "فتح",
      "The PIN has 4 to 8 digits.": "رمز PIN يتكون من 4 إلى 8 أرقام.",
      "Wrong PIN. {n} tries left.": "رمز PIN خاطئ. بقيت {n} محاولات.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "محاولات خاطئة كثيرة: هذا الرابط مقفل. اطلب من المرسل رابطًا جديدًا.",
      "Downloads left: {n} of {max}.": "التنزيلات المتبقية: {n} من {max}.",
      'Open OmniBeam': 'افتح OmniBeam', 'Files shared with you': 'ملفات تمت مشاركتها معك', 'Loading…': 'جارٍ التحميل…', 'Download': 'تنزيل',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'مشفّرة من طرف إلى طرف: تُفك الملفات على هذا الجهاز، وخادم OmniBeam لا يستطيع قراءتها.',
      'Send your own files with OmniBeam: free, no app': 'أرسل ملفاتك أنت مع OmniBeam: مجانًا ودون تطبيق',
      '{n} files · {size}': '{n} ملفات · {size}', '1 file · {size}': 'ملف واحد · {size}', 'Available for {time}.': 'متاح لمدة {time}.',
      'This link works for one download only.': 'هذا الرابط يعمل لتنزيل واحد فقط.', 'Downloading… {pct}%': 'جارٍ التنزيل… {pct}%',
      'Done. Tap a file to save it.': 'تم. اضغط على ملف لحفظه.', 'Save': 'حفظ',
      'This link has expired or was deleted.': 'انتهت صلاحية هذا الرابط أو تم حذفه.', 'This link is incomplete. Copy the whole link, including the part after #.': 'هذا الرابط غير مكتمل. انسخ الرابط كاملًا، بما في ذلك الجزء بعد #.',
      'Someone is already downloading these files, or the one download was used.': 'هناك من ينزّل هذه الملفات الآن، أو تم استخدام التنزيل الوحيد.',
      'Download failed. Check the connection and try again.': 'فشل التنزيل. تحقق من الاتصال وحاول مجددًا.', '{n} h': '{n} ساعة', '{n} min': '{n} دقيقة',
    },
    fr: {
      "A secret note for you": "Une note secrète pour vous",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Chiffrée de bout en bout : la note est déchiffrée sur cet appareil. Le serveur OmniBeam ne peut pas la lire.",
      "This note was already read, or someone is reading it now.": "Cette note a déjà été lue, ou quelqu'un la lit en ce moment.",
      "This note can be read once. When you open it, it is deleted from the server.": "Cette note ne peut être lue qu'une fois. Quand vous l'ouvrez, elle est supprimée du serveur.",
      "Show the note": "Afficher la note",
      "Copy": "Copier",
      "Copied": "Copié",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "La note est maintenant supprimée du serveur et ne s'ouvrira plus. Copiez-la si vous en avez besoin.",
      "This link needs a PIN. Ask the person who sent it.": "Ce lien demande un code PIN. Demandez-le à la personne qui l'a envoyé.",
      "Open": "Ouvrir",
      "The PIN has 4 to 8 digits.": "Le code PIN compte 4 à 8 chiffres.",
      "Wrong PIN. {n} tries left.": "Code PIN incorrect. Encore {n} essais.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Trop de codes PIN incorrects : ce lien est bloqué. Demandez un nouveau lien à l'expéditeur.",
      "Downloads left: {n} of {max}.": "Téléchargements restants : {n} sur {max}.",
      'Open OmniBeam': 'Ouvrir OmniBeam', 'Files shared with you': 'Fichiers partagés avec vous', 'Loading…': 'Chargement…', 'Download': 'Télécharger',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Chiffré de bout en bout : les fichiers sont déchiffrés sur cet appareil. Le serveur OmniBeam ne peut pas les lire.',
      'Send your own files with OmniBeam: free, no app': 'Envoyez vos propres fichiers avec OmniBeam : gratuit, sans application',
      '{n} files · {size}': '{n} fichiers · {size}', '1 file · {size}': '1 fichier · {size}', 'Available for {time}.': 'Disponible encore {time}.',
      'This link works for one download only.': 'Ce lien ne permet qu\'un seul téléchargement.', 'Downloading… {pct}%': 'Téléchargement… {pct} %',
      'Done. Tap a file to save it.': 'Terminé. Touchez un fichier pour l\'enregistrer.', 'Save': 'Enregistrer',
      'This link has expired or was deleted.': 'Ce lien a expiré ou a été supprimé.', 'This link is incomplete. Copy the whole link, including the part after #.': 'Ce lien est incomplet. Copiez le lien en entier, y compris la partie après #.',
      'Someone is already downloading these files, or the one download was used.': 'Quelqu\'un télécharge déjà ces fichiers, ou l\'unique téléchargement a été utilisé.',
      'Download failed. Check the connection and try again.': 'Échec du téléchargement. Vérifiez la connexion et réessayez.', '{n} h': '{n} h', '{n} min': '{n} min',
    },
    es: {
      "A secret note for you": "Una nota secreta para ti",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Cifrada de extremo a extremo: la nota se descifra en este dispositivo. El servidor de OmniBeam no puede leerla.",
      "This note was already read, or someone is reading it now.": "Esta nota ya se leyó, o alguien la está leyendo ahora.",
      "This note can be read once. When you open it, it is deleted from the server.": "Esta nota solo se puede leer una vez. Al abrirla, se borra del servidor.",
      "Show the note": "Mostrar la nota",
      "Copy": "Copiar",
      "Copied": "Copiado",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "La nota ya se borró del servidor y no se volverá a abrir. Cópiala si la necesitas.",
      "This link needs a PIN. Ask the person who sent it.": "Este enlace necesita un PIN. Pídeselo a quien te lo envió.",
      "Open": "Abrir",
      "The PIN has 4 to 8 digits.": "El PIN tiene de 4 a 8 dígitos.",
      "Wrong PIN. {n} tries left.": "PIN incorrecto. Quedan {n} intentos.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Demasiados PIN incorrectos: este enlace está bloqueado. Pide un enlace nuevo a quien lo envió.",
      "Downloads left: {n} of {max}.": "Descargas restantes: {n} de {max}.",
      'Open OmniBeam': 'Abrir OmniBeam', 'Files shared with you': 'Archivos compartidos contigo', 'Loading…': 'Cargando…', 'Download': 'Descargar',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Cifrado de extremo a extremo: los archivos se descifran en este dispositivo. El servidor de OmniBeam no puede leerlos.',
      'Send your own files with OmniBeam: free, no app': 'Envía tus propios archivos con OmniBeam: gratis y sin app',
      '{n} files · {size}': '{n} archivos · {size}', '1 file · {size}': '1 archivo · {size}', 'Available for {time}.': 'Disponible durante {time}.',
      'This link works for one download only.': 'Este enlace solo permite una descarga.', 'Downloading… {pct}%': 'Descargando… {pct} %',
      'Done. Tap a file to save it.': 'Listo. Toca un archivo para guardarlo.', 'Save': 'Guardar',
      'This link has expired or was deleted.': 'Este enlace ha caducado o se ha borrado.', 'This link is incomplete. Copy the whole link, including the part after #.': 'Este enlace está incompleto. Copia el enlace entero, incluida la parte después de #.',
      'Someone is already downloading these files, or the one download was used.': 'Alguien ya está descargando estos archivos, o ya se usó la única descarga.',
      'Download failed. Check the connection and try again.': 'La descarga ha fallado. Revisa la conexión y vuelve a intentarlo.', '{n} h': '{n} h', '{n} min': '{n} min',
    },
    tr: {
      "A secret note for you": "Size gizli bir not",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Uçtan uca şifreli: not bu cihazda çözülür. OmniBeam sunucusu onu okuyamaz.",
      "This note was already read, or someone is reading it now.": "Bu not zaten okundu ya da şu anda biri okuyor.",
      "This note can be read once. When you open it, it is deleted from the server.": "Bu not yalnızca bir kez okunabilir. Açtığınızda sunucudan silinir.",
      "Show the note": "Notu göster",
      "Copy": "Kopyala",
      "Copied": "Kopyalandı",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Not artık sunucudan silindi ve bir daha açılmayacak. Gerekirse kopyalayın.",
      "This link needs a PIN. Ask the person who sent it.": "Bu bağlantı bir PIN istiyor. Gönderen kişiye sorun.",
      "Open": "Aç",
      "The PIN has 4 to 8 digits.": "PIN 4 ile 8 rakamdan oluşur.",
      "Wrong PIN. {n} tries left.": "Yanlış PIN. {n} deneme hakkı kaldı.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Çok fazla yanlış PIN: bu bağlantı kilitlendi. Gönderenden yeni bir bağlantı isteyin.",
      "Downloads left: {n} of {max}.": "Kalan indirme: {n} / {max}.",
      'Open OmniBeam': 'OmniBeam\'i aç', 'Files shared with you': 'Sizinle paylaşılan dosyalar', 'Loading…': 'Yükleniyor…', 'Download': 'İndir',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Uçtan uca şifreli: dosyaların şifresi bu cihazda çözülür. OmniBeam sunucusu onları okuyamaz.',
      'Send your own files with OmniBeam: free, no app': 'Kendi dosyalarınızı OmniBeam ile gönderin: ücretsiz, uygulama gerekmez',
      '{n} files · {size}': '{n} dosya · {size}', '1 file · {size}': '1 dosya · {size}', 'Available for {time}.': '{time} daha kullanılabilir.',
      'This link works for one download only.': 'Bu bağlantı yalnızca bir kez indirilebilir.', 'Downloading… {pct}%': 'İndiriliyor… %{pct}',
      'Done. Tap a file to save it.': 'Bitti. Kaydetmek için bir dosyaya dokunun.', 'Save': 'Kaydet',
      'This link has expired or was deleted.': 'Bu bağlantının süresi dolmuş ya da silinmiş.', 'This link is incomplete. Copy the whole link, including the part after #.': 'Bu bağlantı eksik. # işaretinden sonraki kısım dahil bağlantının tamamını kopyalayın.',
      'Someone is already downloading these files, or the one download was used.': 'Bu dosyaları şu anda başka biri indiriyor ya da tek indirme hakkı kullanıldı.',
      'Download failed. Check the connection and try again.': 'İndirme başarısız oldu. Bağlantıyı kontrol edip tekrar deneyin.', '{n} h': '{n} sa', '{n} min': '{n} dk',
    },
    de: {
      "A secret note for you": "Eine geheime Notiz für dich",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Ende-zu-Ende-verschlüsselt: Die Notiz wird auf diesem Gerät entschlüsselt. Der OmniBeam-Server kann sie nicht lesen.",
      "This note was already read, or someone is reading it now.": "Diese Notiz wurde schon gelesen, oder jemand liest sie gerade.",
      "This note can be read once. When you open it, it is deleted from the server.": "Diese Notiz kann einmal gelesen werden. Wenn du sie öffnest, wird sie vom Server gelöscht.",
      "Show the note": "Notiz anzeigen",
      "Copy": "Kopieren",
      "Copied": "Kopiert",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Die Notiz ist jetzt vom Server gelöscht und öffnet sich nicht noch einmal. Kopiere sie, wenn du sie brauchst.",
      "This link needs a PIN. Ask the person who sent it.": "Dieser Link braucht eine PIN. Frag die Person, die ihn geschickt hat.",
      "Open": "Öffnen",
      "The PIN has 4 to 8 digits.": "Die PIN hat 4 bis 8 Ziffern.",
      "Wrong PIN. {n} tries left.": "Falsche PIN. Noch {n} Versuche.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Zu viele falsche PINs: Dieser Link ist gesperrt. Bitte den Absender um einen neuen Link.",
      "Downloads left: {n} of {max}.": "Verbleibende Downloads: {n} von {max}.",
      'Open OmniBeam': 'OmniBeam öffnen', 'Files shared with you': 'Mit dir geteilte Dateien', 'Loading…': 'Lädt…', 'Download': 'Herunterladen',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Ende-zu-Ende verschlüsselt: Die Dateien werden auf diesem Gerät entschlüsselt. Der OmniBeam-Server kann sie nicht lesen.',
      'Send your own files with OmniBeam: free, no app': 'Sende deine eigenen Dateien mit OmniBeam: kostenlos, ohne App',
      '{n} files · {size}': '{n} Dateien · {size}', '1 file · {size}': '1 Datei · {size}', 'Available for {time}.': 'Verfügbar für {time}.',
      'This link works for one download only.': 'Dieser Link funktioniert nur für einen Download.', 'Downloading… {pct}%': 'Lädt herunter… {pct} %',
      'Done. Tap a file to save it.': 'Fertig. Tippe auf eine Datei, um sie zu speichern.', 'Save': 'Speichern',
      'This link has expired or was deleted.': 'Dieser Link ist abgelaufen oder wurde gelöscht.',
      'This link is incomplete. Copy the whole link, including the part after #.': 'Dieser Link ist unvollständig. Kopiere den ganzen Link, auch den Teil nach #.',
      'Someone is already downloading these files, or the one download was used.': 'Jemand lädt diese Dateien gerade herunter, oder der eine Download wurde schon genutzt.',
      'Download failed. Check the connection and try again.': 'Download fehlgeschlagen. Prüfe die Verbindung und versuche es erneut.',
      '{n} h': '{n} Std.', '{n} min': '{n} Min.',
    },
    pt: {
      "A secret note for you": "Uma nota secreta para você",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Criptografada de ponta a ponta: a nota é descriptografada neste aparelho. O servidor do OmniBeam não consegue lê-la.",
      "This note was already read, or someone is reading it now.": "Esta nota já foi lida, ou alguém está lendo agora.",
      "This note can be read once. When you open it, it is deleted from the server.": "Esta nota pode ser lida uma vez. Quando você a abre, ela é apagada do servidor.",
      "Show the note": "Mostrar a nota",
      "Copy": "Copiar",
      "Copied": "Copiado",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "A nota foi apagada do servidor e não vai abrir de novo. Copie se precisar.",
      "This link needs a PIN. Ask the person who sent it.": "Este link precisa de um PIN. Peça a quem enviou.",
      "Open": "Abrir",
      "The PIN has 4 to 8 digits.": "O PIN tem de 4 a 8 dígitos.",
      "Wrong PIN. {n} tries left.": "PIN errado. Restam {n} tentativas.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PINs errados demais: este link foi bloqueado. Peça um novo link a quem enviou.",
      "Downloads left: {n} of {max}.": "Downloads restantes: {n} de {max}.",
      'Open OmniBeam': 'Abrir o OmniBeam', 'Files shared with you': 'Arquivos compartilhados com você', 'Loading…': 'Carregando…', 'Download': 'Baixar',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Criptografia de ponta a ponta: os arquivos são descriptografados neste dispositivo. O servidor do OmniBeam não consegue lê-los.',
      'Send your own files with OmniBeam: free, no app': 'Envie seus próprios arquivos com o OmniBeam: grátis, sem app',
      '{n} files · {size}': '{n} arquivos · {size}', '1 file · {size}': '1 arquivo · {size}', 'Available for {time}.': 'Disponível por {time}.',
      'This link works for one download only.': 'Este link funciona para um único download.', 'Downloading… {pct}%': 'Baixando… {pct}%',
      'Done. Tap a file to save it.': 'Pronto. Toque em um arquivo para salvar.', 'Save': 'Salvar',
      'This link has expired or was deleted.': 'Este link expirou ou foi excluído.',
      'This link is incomplete. Copy the whole link, including the part after #.': 'Este link está incompleto. Copie o link inteiro, incluindo a parte depois do #.',
      'Someone is already downloading these files, or the one download was used.': 'Alguém já está baixando estes arquivos, ou o único download já foi usado.',
      'Download failed. Check the connection and try again.': 'O download falhou. Verifique a conexão e tente de novo.', '{n} h': '{n} h',
      '{n} min': '{n} min',
    },
    hi: {
      "A secret note for you": "आपके लिए एक गुप्त नोट",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "एंड-टू-एंड एन्क्रिप्टेड: नोट इसी डिवाइस पर डिक्रिप्ट होता है। OmniBeam सर्वर इसे पढ़ नहीं सकता।",
      "This note was already read, or someone is reading it now.": "यह नोट पहले ही पढ़ा जा चुका है, या कोई इसे अभी पढ़ रहा है।",
      "This note can be read once. When you open it, it is deleted from the server.": "यह नोट सिर्फ़ एक बार पढ़ा जा सकता है। खोलते ही यह सर्वर से हट जाता है।",
      "Show the note": "नोट दिखाएँ",
      "Copy": "कॉपी करें",
      "Copied": "कॉपी हो गया",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "नोट अब सर्वर से हट गया है और दोबारा नहीं खुलेगा। ज़रूरत हो तो इसे कॉपी कर लें।",
      "This link needs a PIN. Ask the person who sent it.": "इस लिंक के लिए PIN चाहिए। भेजने वाले से पूछें।",
      "Open": "खोलें",
      "The PIN has 4 to 8 digits.": "PIN में 4 से 8 अंक होते हैं।",
      "Wrong PIN. {n} tries left.": "गलत PIN। {n} कोशिशें बाकी हैं।",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "बहुत बार गलत PIN: यह लिंक लॉक हो गया है। भेजने वाले से नया लिंक माँगें।",
      "Downloads left: {n} of {max}.": "बाकी डाउनलोड: {max} में से {n}।",
      'Open OmniBeam': 'OmniBeam खोलें', 'Files shared with you': 'आपके साथ शेयर की गई फ़ाइलें', 'Loading…': 'लोड हो रहा है…',
      'Download': 'डाउनलोड करें',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'एंड-टू-एंड एन्क्रिप्टेड: फ़ाइलें इसी डिवाइस पर डिक्रिप्ट होती हैं। OmniBeam सर्वर उन्हें पढ़ नहीं सकता।',
      'Send your own files with OmniBeam: free, no app': 'OmniBeam से अपनी फ़ाइलें भेजें: मुफ़्त, बिना ऐप',
      '{n} files · {size}': '{n} फ़ाइलें · {size}', '1 file · {size}': '1 फ़ाइल · {size}', 'Available for {time}.': '{time} तक उपलब्ध।',
      'This link works for one download only.': 'यह लिंक सिर्फ़ एक डाउनलोड के लिए है।', 'Downloading… {pct}%': 'डाउनलोड हो रहा है… {pct}%',
      'Done. Tap a file to save it.': 'हो गया। सेव करने के लिए किसी फ़ाइल पर टैप करें।', 'Save': 'सेव करें',
      'This link has expired or was deleted.': 'इस लिंक की अवधि खत्म हो गई है या इसे हटा दिया गया है।',
      'This link is incomplete. Copy the whole link, including the part after #.': 'यह लिंक अधूरा है। # के बाद वाले हिस्से समेत पूरा लिंक कॉपी करें।',
      'Someone is already downloading these files, or the one download was used.': 'कोई और ये फ़ाइलें अभी डाउनलोड कर रहा है, या एक डाउनलोड पहले ही हो चुका है।',
      'Download failed. Check the connection and try again.': 'डाउनलोड नहीं हो सका। कनेक्शन जाँचें और फिर कोशिश करें।', '{n} h': '{n} घंटे',
      '{n} min': '{n} मिनट',
    },
    id: {
      "A secret note for you": "Catatan rahasia untuk Anda",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Terenkripsi ujung ke ujung: catatan didekripsi di perangkat ini. Server OmniBeam tidak bisa membacanya.",
      "This note was already read, or someone is reading it now.": "Catatan ini sudah dibaca, atau seseorang sedang membacanya.",
      "This note can be read once. When you open it, it is deleted from the server.": "Catatan ini hanya bisa dibaca sekali. Saat Anda membukanya, catatan dihapus dari server.",
      "Show the note": "Tampilkan catatan",
      "Copy": "Salin",
      "Copied": "Tersalin",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Catatan kini sudah dihapus dari server dan tidak akan terbuka lagi. Salin jika Anda memerlukannya.",
      "This link needs a PIN. Ask the person who sent it.": "Tautan ini memerlukan PIN. Tanyakan kepada pengirimnya.",
      "Open": "Buka",
      "The PIN has 4 to 8 digits.": "PIN terdiri dari 4 sampai 8 angka.",
      "Wrong PIN. {n} tries left.": "PIN salah. Sisa {n} percobaan.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Terlalu banyak PIN salah: tautan ini dikunci. Minta tautan baru kepada pengirim.",
      "Downloads left: {n} of {max}.": "Sisa unduhan: {n} dari {max}.",
      'Open OmniBeam': 'Buka OmniBeam', 'Files shared with you': 'File yang dibagikan dengan Anda', 'Loading…': 'Memuat…', 'Download': 'Unduh',
      'End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can\'t read them.': 'Terenkripsi end-to-end: file didekripsi di perangkat ini. Server OmniBeam tidak bisa membacanya.',
      'Send your own files with OmniBeam: free, no app': 'Kirim file Anda sendiri dengan OmniBeam: gratis, tanpa aplikasi',
      '{n} files · {size}': '{n} file · {size}', '1 file · {size}': '1 file · {size}', 'Available for {time}.': 'Tersedia selama {time}.',
      'This link works for one download only.': 'Tautan ini hanya untuk satu kali unduh.', 'Downloading… {pct}%': 'Mengunduh… {pct}%',
      'Done. Tap a file to save it.': 'Selesai. Ketuk file untuk menyimpannya.', 'Save': 'Simpan',
      'This link has expired or was deleted.': 'Tautan ini sudah kedaluwarsa atau dihapus.',
      'This link is incomplete. Copy the whole link, including the part after #.': 'Tautan ini tidak lengkap. Salin seluruh tautan, termasuk bagian setelah #.',
      'Someone is already downloading these files, or the one download was used.': 'Seseorang sedang mengunduh file ini, atau satu-satunya unduhan sudah dipakai.',
      'Download failed. Check the connection and try again.': 'Unduhan gagal. Periksa koneksi lalu coba lagi.', '{n} h': '{n} jam',
      '{n} min': '{n} menit',
    },
    ru: {
      "A secret note for you": "Секретная заметка для вас",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Сквозное шифрование: заметка расшифровывается на этом устройстве. Сервер OmniBeam не может её прочитать.",
      "This note was already read, or someone is reading it now.": "Эту заметку уже прочитали, или кто-то читает её сейчас.",
      "This note can be read once. When you open it, it is deleted from the server.": "Эту заметку можно прочитать один раз. Когда вы её откроете, она удалится с сервера.",
      "Show the note": "Показать заметку",
      "Copy": "Копировать",
      "Copied": "Скопировано",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Заметка удалена с сервера и больше не откроется. Скопируйте её, если она вам нужна.",
      "This link needs a PIN. Ask the person who sent it.": "Для этой ссылки нужен PIN. Спросите у того, кто её прислал.",
      "Open": "Открыть",
      "The PIN has 4 to 8 digits.": "В PIN от 4 до 8 цифр.",
      "Wrong PIN. {n} tries left.": "Неверный PIN. Осталось попыток: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Слишком много неверных PIN: ссылка заблокирована. Попросите отправителя прислать новую.",
      "Downloads left: {n} of {max}.": "Осталось скачиваний: {n} из {max}.",
      "Open OmniBeam": "Открыть OmniBeam",
      "Files shared with you": "Файлы для вас",
      "Loading…": "Загрузка…",
      "Download": "Скачать",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "Сквозное шифрование: файлы расшифровываются на этом устройстве. Сервер OmniBeam не может их прочитать.",
      "Send your own files with OmniBeam: free, no app": "Отправляйте свои файлы через OmniBeam: бесплатно и без приложения",
      "{n} files · {size}": "Файлов: {n} · {size}",
      "1 file · {size}": "1 файл · {size}",
      "Available for {time}.": "Доступно ещё {time}.",
      "This link works for one download only.": "Эта ссылка работает только для одного скачивания.",
      "Downloading… {pct}%": "Скачивание… {pct}%",
      "Done. Tap a file to save it.": "Готово. Нажмите на файл, чтобы сохранить его.",
      "Save": "Сохранить",
      "This link has expired or was deleted.": "Срок действия ссылки истёк, или её удалили.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Ссылка неполная. Скопируйте её целиком, включая часть после #.",
      "Someone is already downloading these files, or the one download was used.": "Кто-то уже скачивает эти файлы, или единственное скачивание уже использовано.",
      "Download failed. Check the connection and try again.": "Скачивание не удалось. Проверьте соединение и попробуйте снова.",
      "{n} h": "{n} ч",
      "{n} min": "{n} мин",
    },
    ja: {
      "A secret note for you": "あなたへのシークレットメモ",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "エンドツーエンド暗号化:メモはこのデバイスで復号されます。OmniBeamのサーバーは読めません。",
      "This note was already read, or someone is reading it now.": "このメモはすでに読まれたか、今誰かが読んでいます。",
      "This note can be read once. When you open it, it is deleted from the server.": "このメモは一度だけ読めます。開くとサーバーから削除されます。",
      "Show the note": "メモを表示",
      "Copy": "コピー",
      "Copied": "コピーしました",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "メモはサーバーから削除され、もう開けません。必要ならコピーしてください。",
      "This link needs a PIN. Ask the person who sent it.": "このリンクにはPINが必要です。送ってくれた人に聞いてください。",
      "Open": "開く",
      "The PIN has 4 to 8 digits.": "PINは4〜8桁の数字です。",
      "Wrong PIN. {n} tries left.": "PINが違います。残り{n}回。",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PINの入力ミスが多すぎるため、このリンクはロックされました。送信者に新しいリンクを頼んでください。",
      "Downloads left: {n} of {max}.": "残りのダウンロード:{max}回中{n}回。",
      "Open OmniBeam": "OmniBeamを開く",
      "Files shared with you": "あなたに共有されたファイル",
      "Loading…": "読み込み中…",
      "Download": "ダウンロード",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "エンドツーエンド暗号化:ファイルはこのデバイスで復号されます。OmniBeamのサーバーは読めません。",
      "Send your own files with OmniBeam: free, no app": "OmniBeamで自分のファイルも送れます:無料、アプリ不要",
      "{n} files · {size}": "{n}件のファイル · {size}",
      "1 file · {size}": "1件のファイル · {size}",
      "Available for {time}.": "あと{time}利用できます。",
      "This link works for one download only.": "このリンクは1回だけダウンロードできます。",
      "Downloading… {pct}%": "ダウンロード中… {pct}%",
      "Done. Tap a file to save it.": "完了。ファイルをタップして保存してください。",
      "Save": "保存",
      "This link has expired or was deleted.": "このリンクは期限切れか、削除されました。",
      "This link is incomplete. Copy the whole link, including the part after #.": "このリンクは不完全です。#以降も含めてリンク全体をコピーしてください。",
      "Someone is already downloading these files, or the one download was used.": "誰かがすでにこのファイルをダウンロード中か、1回分のダウンロードが使われました。",
      "Download failed. Check the connection and try again.": "ダウンロードに失敗しました。接続を確認してもう一度お試しください。",
      "{n} h": "{n}時間",
      "{n} min": "{n}分",
    },
    zh: {
      "A secret note for you": "给你的秘密便签",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "端到端加密：便签在此设备上解密。OmniBeam 服务器无法读取。",
      "This note was already read, or someone is reading it now.": "这条便签已经被读过，或者有人正在读。",
      "This note can be read once. When you open it, it is deleted from the server.": "这条便签只能读一次。打开后它会从服务器删除。",
      "Show the note": "显示便签",
      "Copy": "复制",
      "Copied": "已复制",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "便签已从服务器删除，不能再次打开。如有需要请复制下来。",
      "This link needs a PIN. Ask the person who sent it.": "此链接需要 PIN。请向发送者索取。",
      "Open": "打开",
      "The PIN has 4 to 8 digits.": "PIN 为 4 到 8 位数字。",
      "Wrong PIN. {n} tries left.": "PIN 错误。还剩 {n} 次机会。",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PIN 错误次数过多：此链接已锁定。请向发送者索取新链接。",
      "Downloads left: {n} of {max}.": "剩余下载次数：{n}/{max}。",
      "Open OmniBeam": "打开 OmniBeam",
      "Files shared with you": "分享给你的文件",
      "Loading…": "正在加载…",
      "Download": "下载",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "端到端加密：文件在此设备上解密。OmniBeam 服务器无法读取。",
      "Send your own files with OmniBeam: free, no app": "用 OmniBeam 发送你自己的文件：免费，无需应用",
      "{n} files · {size}": "{n} 个文件 · {size}",
      "1 file · {size}": "1 个文件 · {size}",
      "Available for {time}.": "还可下载 {time}。",
      "This link works for one download only.": "此链接只能下载一次。",
      "Downloading… {pct}%": "正在下载… {pct}%",
      "Done. Tap a file to save it.": "完成。点按文件即可保存。",
      "Save": "保存",
      "This link has expired or was deleted.": "此链接已过期或已被删除。",
      "This link is incomplete. Copy the whole link, including the part after #.": "此链接不完整。请复制完整链接，包括 # 后面的部分。",
      "Someone is already downloading these files, or the one download was used.": "有人正在下载这些文件，或者唯一的一次下载已被使用。",
      "Download failed. Check the connection and try again.": "下载失败。请检查连接后重试。",
      "{n} h": "{n} 小时",
      "{n} min": "{n} 分钟",
    },
    ko: {
      "A secret note for you": "나에게 온 비밀 메모",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "종단 간 암호화: 메모는 이 기기에서 복호화됩니다. OmniBeam 서버는 읽을 수 없습니다.",
      "This note was already read, or someone is reading it now.": "이 메모는 이미 읽혔거나 지금 누군가 읽고 있습니다.",
      "This note can be read once. When you open it, it is deleted from the server.": "이 메모는 한 번만 읽을 수 있습니다. 열면 서버에서 삭제됩니다.",
      "Show the note": "메모 보기",
      "Copy": "복사",
      "Copied": "복사됨",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "메모가 서버에서 삭제되어 다시 열리지 않습니다. 필요하면 복사해 두세요.",
      "This link needs a PIN. Ask the person who sent it.": "이 링크에는 PIN이 필요합니다. 보낸 사람에게 물어보세요.",
      "Open": "열기",
      "The PIN has 4 to 8 digits.": "PIN은 4~8자리 숫자입니다.",
      "Wrong PIN. {n} tries left.": "PIN이 틀렸습니다. {n}번 남았습니다.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "잘못된 PIN 입력이 너무 많아 링크가 잠겼습니다. 보낸 사람에게 새 링크를 요청하세요.",
      "Downloads left: {n} of {max}.": "남은 다운로드: {max}회 중 {n}회.",
      "Open OmniBeam": "OmniBeam 열기",
      "Files shared with you": "나에게 공유된 파일",
      "Loading…": "불러오는 중…",
      "Download": "다운로드",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "종단 간 암호화: 파일은 이 기기에서 복호화됩니다. OmniBeam 서버는 읽을 수 없습니다.",
      "Send your own files with OmniBeam: free, no app": "OmniBeam으로 내 파일도 보내세요: 무료, 앱 필요 없음",
      "{n} files · {size}": "파일 {n}개 · {size}",
      "1 file · {size}": "파일 1개 · {size}",
      "Available for {time}.": "{time} 동안 받을 수 있습니다.",
      "This link works for one download only.": "이 링크는 한 번만 다운로드할 수 있습니다.",
      "Downloading… {pct}%": "다운로드 중… {pct}%",
      "Done. Tap a file to save it.": "완료. 파일을 탭해 저장하세요.",
      "Save": "저장",
      "This link has expired or was deleted.": "이 링크는 만료되었거나 삭제되었습니다.",
      "This link is incomplete. Copy the whole link, including the part after #.": "이 링크는 완전하지 않습니다. # 뒤 부분까지 링크 전체를 복사하세요.",
      "Someone is already downloading these files, or the one download was used.": "누군가 이미 이 파일을 내려받고 있거나, 한 번뿐인 다운로드가 이미 사용되었습니다.",
      "Download failed. Check the connection and try again.": "다운로드에 실패했습니다. 연결을 확인하고 다시 시도하세요.",
      "{n} h": "{n}시간",
      "{n} min": "{n}분",
    },
    it: {
      "A secret note for you": "Una nota segreta per te",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Crittografia end-to-end: la nota viene decrittata su questo dispositivo. Il server di OmniBeam non può leggerla.",
      "This note was already read, or someone is reading it now.": "Questa nota è già stata letta, oppure qualcuno la sta leggendo ora.",
      "This note can be read once. When you open it, it is deleted from the server.": "Questa nota si può leggere una sola volta. Quando la apri, viene eliminata dal server.",
      "Show the note": "Mostra la nota",
      "Copy": "Copia",
      "Copied": "Copiato",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "La nota ora è eliminata dal server e non si aprirà più. Copiala se ti serve.",
      "This link needs a PIN. Ask the person who sent it.": "Questo link richiede un PIN. Chiedilo a chi te l'ha inviato.",
      "Open": "Apri",
      "The PIN has 4 to 8 digits.": "Il PIN ha da 4 a 8 cifre.",
      "Wrong PIN. {n} tries left.": "PIN errato. Tentativi rimasti: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Troppi PIN errati: questo link è bloccato. Chiedi al mittente un nuovo link.",
      "Downloads left: {n} of {max}.": "Download rimasti: {n} di {max}.",
      "Open OmniBeam": "Apri OmniBeam",
      "Files shared with you": "File condivisi con te",
      "Loading…": "Caricamento…",
      "Download": "Scarica",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "Crittografia end-to-end: i file vengono decrittati su questo dispositivo. Il server di OmniBeam non può leggerli.",
      "Send your own files with OmniBeam: free, no app": "Invia i tuoi file con OmniBeam: gratis, senza app",
      "{n} files · {size}": "{n} file · {size}",
      "1 file · {size}": "1 file · {size}",
      "Available for {time}.": "Disponibile per {time}.",
      "This link works for one download only.": "Questo link funziona per un solo download.",
      "Downloading… {pct}%": "Download… {pct}%",
      "Done. Tap a file to save it.": "Fatto. Tocca un file per salvarlo.",
      "Save": "Salva",
      "This link has expired or was deleted.": "Questo link è scaduto o è stato eliminato.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Questo link è incompleto. Copia tutto il link, compresa la parte dopo #.",
      "Someone is already downloading these files, or the one download was used.": "Qualcuno sta già scaricando questi file, oppure l'unico download è già stato usato.",
      "Download failed. Check the connection and try again.": "Download non riuscito. Controlla la connessione e riprova.",
      "{n} h": "{n} h",
      "{n} min": "{n} min",
    },
    ur: {
      "A secret note for you": "آپ کے لیے ایک خفیہ نوٹ",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "اینڈ ٹو اینڈ انکرپٹڈ: نوٹ اسی ڈیوائس پر کھولا جاتا ہے۔ OmniBeam سرور اسے پڑھ نہیں سکتا۔",
      "This note was already read, or someone is reading it now.": "یہ نوٹ پہلے ہی پڑھا جا چکا ہے، یا کوئی ابھی اسے پڑھ رہا ہے۔",
      "This note can be read once. When you open it, it is deleted from the server.": "یہ نوٹ ایک بار پڑھا جا سکتا ہے۔ کھولنے پر یہ سرور سے حذف ہو جاتا ہے۔",
      "Show the note": "نوٹ دکھائیں",
      "Copy": "کاپی کریں",
      "Copied": "کاپی ہو گیا",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "نوٹ اب سرور سے حذف ہو چکا ہے اور دوبارہ نہیں کھلے گا۔ ضرورت ہو تو اسے کاپی کر لیں۔",
      "This link needs a PIN. Ask the person who sent it.": "اس لنک کے لیے PIN چاہیے۔ بھیجنے والے سے پوچھیں۔",
      "Open": "کھولیں",
      "The PIN has 4 to 8 digits.": "PIN میں 4 سے 8 ہندسے ہوتے ہیں۔",
      "Wrong PIN. {n} tries left.": "غلط PIN۔ {n} کوششیں باقی ہیں۔",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "بہت بار غلط PIN: یہ لنک لاک ہو گیا ہے۔ بھیجنے والے سے نیا لنک مانگیں۔",
      "Downloads left: {n} of {max}.": "باقی ڈاؤن لوڈز: {max} میں سے {n}۔",
      "Open OmniBeam": "OmniBeam کھولیں",
      "Files shared with you": "آپ کے ساتھ شیئر کی گئی فائلیں",
      "Loading…": "لوڈ ہو رہا ہے…",
      "Download": "ڈاؤن لوڈ کریں",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "اینڈ ٹو اینڈ انکرپٹڈ: فائلیں اسی ڈیوائس پر کھولی جاتی ہیں۔ OmniBeam سرور انہیں پڑھ نہیں سکتا۔",
      "Send your own files with OmniBeam: free, no app": "OmniBeam سے اپنی فائلیں بھیجیں: مفت، بغیر ایپ",
      "{n} files · {size}": "{n} فائلیں · {size}",
      "1 file · {size}": "1 فائل · {size}",
      "Available for {time}.": "{time} تک دستیاب۔",
      "This link works for one download only.": "یہ لنک صرف ایک ڈاؤن لوڈ کے لیے ہے۔",
      "Downloading… {pct}%": "ڈاؤن لوڈ ہو رہا ہے… {pct}%",
      "Done. Tap a file to save it.": "ہو گیا۔ محفوظ کرنے کے لیے کسی فائل پر ٹیپ کریں۔",
      "Save": "محفوظ کریں",
      "This link has expired or was deleted.": "یہ لنک ختم ہو گیا ہے یا حذف کر دیا گیا ہے۔",
      "This link is incomplete. Copy the whole link, including the part after #.": "یہ لنک نامکمل ہے۔ # کے بعد والے حصے سمیت پورا لنک کاپی کریں۔",
      "Someone is already downloading these files, or the one download was used.": "کوئی پہلے ہی یہ فائلیں ڈاؤن لوڈ کر رہا ہے، یا واحد ڈاؤن لوڈ استعمال ہو چکا ہے۔",
      "Download failed. Check the connection and try again.": "ڈاؤن لوڈ ناکام ہو گیا۔ کنکشن چیک کر کے دوبارہ کوشش کریں۔",
      "{n} h": "{n} گھنٹے",
      "{n} min": "{n} منٹ",
    },
    pl: {
      "A secret note for you": "Tajna notatka dla ciebie",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Szyfrowanie end-to-end: notatka jest odszyfrowywana na tym urządzeniu. Serwer OmniBeam nie może jej odczytać.",
      "This note was already read, or someone is reading it now.": "Ta notatka została już przeczytana albo ktoś właśnie ją czyta.",
      "This note can be read once. When you open it, it is deleted from the server.": "Tę notatkę można przeczytać raz. Gdy ją otworzysz, zostanie usunięta z serwera.",
      "Show the note": "Pokaż notatkę",
      "Copy": "Kopiuj",
      "Copied": "Skopiowano",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Notatka została usunięta z serwera i już się nie otworzy. Skopiuj ją, jeśli jej potrzebujesz.",
      "This link needs a PIN. Ask the person who sent it.": "Ten link wymaga PIN-u. Zapytaj osobę, która go wysłała.",
      "Open": "Otwórz",
      "The PIN has 4 to 8 digits.": "PIN ma od 4 do 8 cyfr.",
      "Wrong PIN. {n} tries left.": "Błędny PIN. Pozostałe próby: {n}.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Zbyt wiele błędnych PIN-ów: ten link jest zablokowany. Poproś nadawcę o nowy link.",
      "Downloads left: {n} of {max}.": "Pozostałe pobrania: {n} z {max}.",
      "Open OmniBeam": "Otwórz OmniBeam",
      "Files shared with you": "Pliki udostępnione dla ciebie",
      "Loading…": "Wczytywanie…",
      "Download": "Pobierz",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "Szyfrowanie end-to-end: pliki są odszyfrowywane na tym urządzeniu. Serwer OmniBeam nie może ich odczytać.",
      "Send your own files with OmniBeam: free, no app": "Wysyłaj własne pliki przez OmniBeam: za darmo, bez aplikacji",
      "{n} files · {size}": "Pliki: {n} · {size}",
      "1 file · {size}": "1 plik · {size}",
      "Available for {time}.": "Dostępne przez {time}.",
      "This link works for one download only.": "Ten link działa tylko na jedno pobranie.",
      "Downloading… {pct}%": "Pobieranie… {pct}%",
      "Done. Tap a file to save it.": "Gotowe. Stuknij plik, aby go zapisać.",
      "Save": "Zapisz",
      "This link has expired or was deleted.": "Ten link wygasł lub został usunięty.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Ten link jest niepełny. Skopiuj cały link, łącznie z częścią po #.",
      "Someone is already downloading these files, or the one download was used.": "Ktoś już pobiera te pliki albo jedyne pobranie zostało wykorzystane.",
      "Download failed. Check the connection and try again.": "Pobieranie nie powiodło się. Sprawdź połączenie i spróbuj ponownie.",
      "{n} h": "{n} godz.",
      "{n} min": "{n} min",
    },
    vi: {
      "A secret note for you": "Một ghi chú bí mật cho bạn",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "Mã hóa đầu cuối: ghi chú được giải mã trên thiết bị này. Máy chủ OmniBeam không đọc được.",
      "This note was already read, or someone is reading it now.": "Ghi chú này đã được đọc, hoặc có người đang đọc nó.",
      "This note can be read once. When you open it, it is deleted from the server.": "Ghi chú này chỉ đọc được một lần. Khi bạn mở, nó sẽ bị xóa khỏi máy chủ.",
      "Show the note": "Hiện ghi chú",
      "Copy": "Sao chép",
      "Copied": "Đã sao chép",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "Ghi chú giờ đã bị xóa khỏi máy chủ và sẽ không mở lại được. Hãy sao chép nếu bạn cần.",
      "This link needs a PIN. Ask the person who sent it.": "Liên kết này cần mã PIN. Hãy hỏi người đã gửi.",
      "Open": "Mở",
      "The PIN has 4 to 8 digits.": "Mã PIN gồm 4 đến 8 chữ số.",
      "Wrong PIN. {n} tries left.": "Sai mã PIN. Còn {n} lần thử.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "Sai mã PIN quá nhiều lần: liên kết này đã bị khóa. Hãy xin người gửi một liên kết mới.",
      "Downloads left: {n} of {max}.": "Lượt tải còn lại: {n}/{max}.",
      "Open OmniBeam": "Mở OmniBeam",
      "Files shared with you": "Tệp được chia sẻ với bạn",
      "Loading…": "Đang tải…",
      "Download": "Tải xuống",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "Mã hóa đầu cuối: tệp được giải mã trên thiết bị này. Máy chủ OmniBeam không đọc được.",
      "Send your own files with OmniBeam: free, no app": "Gửi tệp của riêng bạn với OmniBeam: miễn phí, không cần ứng dụng",
      "{n} files · {size}": "{n} tệp · {size}",
      "1 file · {size}": "1 tệp · {size}",
      "Available for {time}.": "Còn khả dụng trong {time}.",
      "This link works for one download only.": "Liên kết này chỉ dùng được cho một lượt tải.",
      "Downloading… {pct}%": "Đang tải xuống… {pct}%",
      "Done. Tap a file to save it.": "Xong. Nhấn vào một tệp để lưu.",
      "Save": "Lưu",
      "This link has expired or was deleted.": "Liên kết này đã hết hạn hoặc đã bị xóa.",
      "This link is incomplete. Copy the whole link, including the part after #.": "Liên kết này chưa đầy đủ. Hãy sao chép toàn bộ liên kết, kể cả phần sau dấu #.",
      "Someone is already downloading these files, or the one download was used.": "Có người đang tải các tệp này, hoặc lượt tải duy nhất đã được dùng.",
      "Download failed. Check the connection and try again.": "Tải xuống thất bại. Hãy kiểm tra kết nối và thử lại.",
      "{n} h": "{n} giờ",
      "{n} min": "{n} phút",
    },
    fa: {
      "A secret note for you": "یک یادداشت محرمانه برای شما",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "با رمزنگاری سرتاسری: یادداشت روی همین دستگاه رمزگشایی می‌شود. سرور OmniBeam نمی‌تواند آن را بخواند.",
      "This note was already read, or someone is reading it now.": "این یادداشت قبلاً خوانده شده، یا کسی همین حالا در حال خواندن آن است.",
      "This note can be read once. When you open it, it is deleted from the server.": "این یادداشت فقط یک بار خوانده می‌شود. وقتی بازش کنید، از سرور حذف می‌شود.",
      "Show the note": "نمایش یادداشت",
      "Copy": "کپی",
      "Copied": "کپی شد",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "یادداشت اکنون از سرور حذف شده و دیگر باز نمی‌شود. اگر لازمش دارید کپی‌اش کنید.",
      "This link needs a PIN. Ask the person who sent it.": "این لینک PIN لازم دارد. از کسی که آن را فرستاده بپرسید.",
      "Open": "باز کردن",
      "The PIN has 4 to 8 digits.": "PIN بین 4 تا 8 رقم است.",
      "Wrong PIN. {n} tries left.": "PIN اشتباه است. {n} بار دیگر می‌توانید امتحان کنید.",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "PIN اشتباه زیاد وارد شد: این لینک قفل شد. از فرستنده یک لینک تازه بخواهید.",
      "Downloads left: {n} of {max}.": "دانلودهای باقی‌مانده: {n} از {max}.",
      "Open OmniBeam": "باز کردن OmniBeam",
      "Files shared with you": "فایل‌هایی که با شما به اشتراک گذاشته شده",
      "Loading…": "در حال بارگیری…",
      "Download": "دانلود",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "با رمزنگاری سرتاسری: فایل‌ها روی همین دستگاه رمزگشایی می‌شوند. سرور OmniBeam نمی‌تواند آن‌ها را بخواند.",
      "Send your own files with OmniBeam: free, no app": "فایل‌های خودتان را با OmniBeam بفرستید: رایگان، بدون برنامه",
      "{n} files · {size}": "{n} فایل · {size}",
      "1 file · {size}": "1 فایل · {size}",
      "Available for {time}.": "به مدت {time} در دسترس است.",
      "This link works for one download only.": "این لینک فقط برای یک بار دانلود کار می‌کند.",
      "Downloading… {pct}%": "در حال دانلود… {pct}%",
      "Done. Tap a file to save it.": "انجام شد. برای ذخیره روی یک فایل بزنید.",
      "Save": "ذخیره",
      "This link has expired or was deleted.": "این لینک منقضی یا حذف شده است.",
      "This link is incomplete. Copy the whole link, including the part after #.": "این لینک ناقص است. کل لینک را کپی کنید، از جمله بخش بعد از #.",
      "Someone is already downloading these files, or the one download was used.": "کسی همین حالا در حال دانلود این فایل‌هاست، یا تنها دانلود مجاز استفاده شده است.",
      "Download failed. Check the connection and try again.": "دانلود ناموفق بود. اتصال را بررسی کنید و دوباره امتحان کنید.",
      "{n} h": "{n} ساعت",
      "{n} min": "{n} دقیقه",
    },
    th: {
      "A secret note for you": "โน้ตลับสำหรับคุณ",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "เข้ารหัสแบบ end-to-end: โน้ตจะถอดรหัสบนอุปกรณ์นี้ เซิร์ฟเวอร์ OmniBeam อ่านไม่ได้",
      "This note was already read, or someone is reading it now.": "โน้ตนี้ถูกอ่านไปแล้ว หรือมีคนกำลังอ่านอยู่",
      "This note can be read once. When you open it, it is deleted from the server.": "โน้ตนี้อ่านได้ครั้งเดียว เมื่อคุณเปิด โน้ตจะถูกลบจากเซิร์ฟเวอร์",
      "Show the note": "แสดงโน้ต",
      "Copy": "คัดลอก",
      "Copied": "คัดลอกแล้ว",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "ตอนนี้โน้ตถูกลบจากเซิร์ฟเวอร์แล้วและจะเปิดไม่ได้อีก คัดลอกไว้ถ้าต้องการใช้",
      "This link needs a PIN. Ask the person who sent it.": "ลิงก์นี้ต้องใช้ PIN ถามคนที่ส่งมาให้",
      "Open": "เปิด",
      "The PIN has 4 to 8 digits.": "PIN มี 4 ถึง 8 หลัก",
      "Wrong PIN. {n} tries left.": "PIN ไม่ถูกต้อง ลองได้อีก {n} ครั้ง",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "ใส่ PIN ผิดหลายครั้งเกินไป: ลิงก์นี้ถูกล็อกแล้ว ขอลิงก์ใหม่จากผู้ส่ง",
      "Downloads left: {n} of {max}.": "ดาวน์โหลดได้อีก: {n} จาก {max} ครั้ง",
      "Open OmniBeam": "เปิด OmniBeam",
      "Files shared with you": "ไฟล์ที่แชร์ให้คุณ",
      "Loading…": "กำลังโหลด…",
      "Download": "ดาวน์โหลด",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "เข้ารหัสแบบ end-to-end: ไฟล์จะถอดรหัสบนอุปกรณ์นี้ เซิร์ฟเวอร์ OmniBeam อ่านไม่ได้",
      "Send your own files with OmniBeam: free, no app": "ส่งไฟล์ของคุณเองด้วย OmniBeam: ฟรี ไม่ต้องลงแอป",
      "{n} files · {size}": "{n} ไฟล์ · {size}",
      "1 file · {size}": "1 ไฟล์ · {size}",
      "Available for {time}.": "ใช้ได้อีก {time}",
      "This link works for one download only.": "ลิงก์นี้ดาวน์โหลดได้ครั้งเดียวเท่านั้น",
      "Downloading… {pct}%": "กำลังดาวน์โหลด… {pct}%",
      "Done. Tap a file to save it.": "เสร็จแล้ว แตะไฟล์เพื่อบันทึก",
      "Save": "บันทึก",
      "This link has expired or was deleted.": "ลิงก์นี้หมดอายุหรือถูกลบไปแล้ว",
      "This link is incomplete. Copy the whole link, including the part after #.": "ลิงก์นี้ไม่ครบ คัดลอกลิงก์ทั้งหมด รวมถึงส่วนหลังเครื่องหมาย #",
      "Someone is already downloading these files, or the one download was used.": "มีคนกำลังดาวน์โหลดไฟล์เหล่านี้อยู่ หรือใช้สิทธิ์ดาวน์โหลดครั้งเดียวไปแล้ว",
      "Download failed. Check the connection and try again.": "ดาวน์โหลดไม่สำเร็จ ตรวจสอบการเชื่อมต่อแล้วลองอีกครั้ง",
      "{n} h": "{n} ชม.",
      "{n} min": "{n} นาที",
    },
    bn: {
      "A secret note for you": "আপনার জন্য একটি গোপন নোট",
      "End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can't read it.": "এন্ড-টু-এন্ড এনক্রিপ্টেড: নোটটি এই ডিভাইসেই ডিক্রিপ্ট হয়। OmniBeam সার্ভার এটি পড়তে পারে না।",
      "This note was already read, or someone is reading it now.": "এই নোটটি ইতিমধ্যে পড়া হয়েছে, অথবা কেউ এখন পড়ছে।",
      "This note can be read once. When you open it, it is deleted from the server.": "এই নোটটি একবারই পড়া যায়। খুললেই এটি সার্ভার থেকে মুছে যায়।",
      "Show the note": "নোটটি দেখান",
      "Copy": "কপি",
      "Copied": "কপি হয়েছে",
      "The note is now deleted from the server and won't open again. Copy it if you need it.": "নোটটি এখন সার্ভার থেকে মুছে গেছে এবং আর খুলবে না। দরকার হলে কপি করে রাখুন।",
      "This link needs a PIN. Ask the person who sent it.": "এই লিংকে PIN লাগবে। যিনি পাঠিয়েছেন তাকে জিজ্ঞেস করুন।",
      "Open": "খুলুন",
      "The PIN has 4 to 8 digits.": "PIN-এ 4 থেকে 8টি সংখ্যা থাকে।",
      "Wrong PIN. {n} tries left.": "ভুল PIN। আর {n}বার চেষ্টা করা যাবে।",
      "Too many wrong PINs: this link is locked. Ask the sender for a new link.": "অনেকবার ভুল PIN: এই লিংকটি লক হয়ে গেছে। প্রেরকের কাছে নতুন লিংক চেয়ে নিন।",
      "Downloads left: {n} of {max}.": "ডাউনলোড বাকি: {max}টির মধ্যে {n}টি।",
      "Open OmniBeam": "OmniBeam খুলুন",
      "Files shared with you": "আপনার সাথে শেয়ার করা ফাইল",
      "Loading…": "লোড হচ্ছে…",
      "Download": "ডাউনলোড",
      "End-to-end encrypted: the files are decrypted on this device. The OmniBeam server can't read them.": "এন্ড-টু-এন্ড এনক্রিপ্টেড: ফাইলগুলো এই ডিভাইসেই ডিক্রিপ্ট হয়। OmniBeam সার্ভার এগুলো পড়তে পারে না।",
      "Send your own files with OmniBeam: free, no app": "OmniBeam দিয়ে নিজের ফাইল পাঠান: ফ্রি, কোনো অ্যাপ ছাড়াই",
      "{n} files · {size}": "{n}টি ফাইল · {size}",
      "1 file · {size}": "1টি ফাইল · {size}",
      "Available for {time}.": "{time} পাওয়া যাবে।",
      "This link works for one download only.": "এই লিংকে মাত্র একবার ডাউনলোড করা যায়।",
      "Downloading… {pct}%": "ডাউনলোড হচ্ছে… {pct}%",
      "Done. Tap a file to save it.": "সম্পন্ন। সেভ করতে কোনো ফাইলে ট্যাপ করুন।",
      "Save": "সেভ করুন",
      "This link has expired or was deleted.": "এই লিংকের মেয়াদ শেষ হয়ে গেছে বা মুছে ফেলা হয়েছে।",
      "This link is incomplete. Copy the whole link, including the part after #.": "এই লিংকটি অসম্পূর্ণ। # চিহ্নের পরের অংশসহ পুরো লিংকটি কপি করুন।",
      "Someone is already downloading these files, or the one download was used.": "কেউ ইতিমধ্যে এই ফাইলগুলো ডাউনলোড করছে, অথবা একমাত্র ডাউনলোডটি ব্যবহার হয়ে গেছে।",
      "Download failed. Check the connection and try again.": "ডাউনলোড ব্যর্থ হয়েছে। সংযোগ দেখে আবার চেষ্টা করুন।",
      "{n} h": "{n} ঘণ্টা",
      "{n} min": "{n} মিনিট",
    },
  };
  // Added with the file page (previews, ZIP, counts, share buttons; 2026-11-24)
  const MORE = {
    ar: {
      'This link needs a PIN or password. Ask the person who sent it.': 'هذا الرابط يحتاج إلى رمز PIN أو كلمة مرور. اطلبها من الشخص الذي أرسله.',
      'The PIN or password has 4 to 32 characters.': 'رمز PIN أو كلمة المرور من 4 إلى 32 حرفًا.',
      'Shared {date}': 'تمت المشاركة {date}', 'Downloads: {n}': 'التنزيلات: {n}', 'Views: {n}': 'المشاهدات: {n}',
      'Preview': 'معاينة', 'Close': 'إغلاق', 'Save all as ZIP': 'حفظ الكل كملف ZIP', 'Making the ZIP…': 'جارٍ إنشاء ملف ZIP…',
      'No preview for this file. Download it to open it.': 'لا توجد معاينة لهذا الملف. نزّله لفتحه.', 'Loading preview…': 'جارٍ تحميل المعاينة…',
      'Copy link': 'نسخ الرابط', 'Link copied': 'تم نسخ الرابط', 'Share': 'مشاركة',
      'No sign-up. End-to-end encrypted. Any device.': 'دون تسجيل. مشفّر من طرف إلى طرف. على أي جهاز.',
      'Done. Save all as ZIP, or tap a file to save it.': 'تم. احفظ الكل كملف ZIP، أو اضغط على ملف لحفظه.',
    },
    fr: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Ce lien demande un code PIN ou un mot de passe. Demandez-le à la personne qui l\'a envoyé.',
      'The PIN or password has 4 to 32 characters.': 'Le code PIN ou le mot de passe contient 4 à 32 caractères.',
      'Shared {date}': 'Partagé le {date}', 'Downloads: {n}': 'Téléchargements : {n}', 'Views: {n}': 'Vues : {n}',
      'Preview': 'Aperçu', 'Close': 'Fermer', 'Save all as ZIP': 'Tout enregistrer en ZIP', 'Making the ZIP…': 'Création du ZIP…',
      'No preview for this file. Download it to open it.': 'Pas d\'aperçu pour ce fichier. Téléchargez-le pour l\'ouvrir.', 'Loading preview…': 'Chargement de l\'aperçu…',
      'Copy link': 'Copier le lien', 'Link copied': 'Lien copié', 'Share': 'Partager',
      'No sign-up. End-to-end encrypted. Any device.': 'Sans inscription. Chiffré de bout en bout. Sur tout appareil.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Terminé. Enregistrez tout en ZIP, ou touchez un fichier pour l\'enregistrer.',
    },
    es: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Este enlace necesita un PIN o una contraseña. Pídesela a quien lo envió.',
      'The PIN or password has 4 to 32 characters.': 'El PIN o la contraseña tiene de 4 a 32 caracteres.',
      'Shared {date}': 'Compartido el {date}', 'Downloads: {n}': 'Descargas: {n}', 'Views: {n}': 'Visitas: {n}',
      'Preview': 'Vista previa', 'Close': 'Cerrar', 'Save all as ZIP': 'Guardar todo como ZIP', 'Making the ZIP…': 'Creando el ZIP…',
      'No preview for this file. Download it to open it.': 'No hay vista previa de este archivo. Descárgalo para abrirlo.', 'Loading preview…': 'Cargando vista previa…',
      'Copy link': 'Copiar enlace', 'Link copied': 'Enlace copiado', 'Share': 'Compartir',
      'No sign-up. End-to-end encrypted. Any device.': 'Sin registro. Cifrado de extremo a extremo. En cualquier dispositivo.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Listo. Guarda todo como ZIP o toca un archivo para guardarlo.',
    },
    tr: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Bu bağlantı bir PIN veya parola istiyor. Gönderen kişiye sorun.',
      'The PIN or password has 4 to 32 characters.': 'PIN veya parola 4 ile 32 karakterdir.',
      'Shared {date}': 'Paylaşıldı: {date}', 'Downloads: {n}': 'İndirme: {n}', 'Views: {n}': 'Görüntülenme: {n}',
      'Preview': 'Önizleme', 'Close': 'Kapat', 'Save all as ZIP': 'Tümünü ZIP olarak kaydet', 'Making the ZIP…': 'ZIP hazırlanıyor…',
      'No preview for this file. Download it to open it.': 'Bu dosya için önizleme yok. Açmak için indirin.', 'Loading preview…': 'Önizleme yükleniyor…',
      'Copy link': 'Bağlantıyı kopyala', 'Link copied': 'Bağlantı kopyalandı', 'Share': 'Paylaş',
      'No sign-up. End-to-end encrypted. Any device.': 'Kayıt yok. Uçtan uca şifreli. Her cihazda.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Bitti. Tümünü ZIP olarak kaydedin veya kaydetmek için bir dosyaya dokunun.',
    },
    de: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Dieser Link braucht eine PIN oder ein Passwort. Frag die Person, die ihn geschickt hat.',
      'The PIN or password has 4 to 32 characters.': 'Die PIN oder das Passwort hat 4 bis 32 Zeichen.',
      'Shared {date}': 'Geteilt am {date}', 'Downloads: {n}': 'Downloads: {n}', 'Views: {n}': 'Aufrufe: {n}',
      'Preview': 'Vorschau', 'Close': 'Schließen', 'Save all as ZIP': 'Alle als ZIP speichern', 'Making the ZIP…': 'ZIP wird erstellt…',
      'No preview for this file. Download it to open it.': 'Keine Vorschau für diese Datei. Lade sie herunter, um sie zu öffnen.', 'Loading preview…': 'Vorschau wird geladen…',
      'Copy link': 'Link kopieren', 'Link copied': 'Link kopiert', 'Share': 'Teilen',
      'No sign-up. End-to-end encrypted. Any device.': 'Ohne Anmeldung. Ende-zu-Ende-verschlüsselt. Auf jedem Gerät.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Fertig. Speichere alle als ZIP oder tippe auf eine Datei, um sie zu speichern.',
    },
    pt: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Este link precisa de um PIN ou senha. Peça à pessoa que o enviou.',
      'The PIN or password has 4 to 32 characters.': 'O PIN ou a senha tem de 4 a 32 caracteres.',
      'Shared {date}': 'Compartilhado em {date}', 'Downloads: {n}': 'Downloads: {n}', 'Views: {n}': 'Visualizações: {n}',
      'Preview': 'Pré-visualizar', 'Close': 'Fechar', 'Save all as ZIP': 'Salvar tudo em ZIP', 'Making the ZIP…': 'Criando o ZIP…',
      'No preview for this file. Download it to open it.': 'Sem pré-visualização para este arquivo. Baixe-o para abrir.', 'Loading preview…': 'Carregando pré-visualização…',
      'Copy link': 'Copiar link', 'Link copied': 'Link copiado', 'Share': 'Compartilhar',
      'No sign-up. End-to-end encrypted. Any device.': 'Sem cadastro. Criptografia de ponta a ponta. Em qualquer aparelho.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Pronto. Salve tudo em ZIP ou toque em um arquivo para salvá-lo.',
    },
    hi: {
      'This link needs a PIN or password. Ask the person who sent it.': 'इस लिंक के लिए PIN या पासवर्ड चाहिए। भेजने वाले से पूछें।',
      'The PIN or password has 4 to 32 characters.': 'PIN या पासवर्ड 4 से 32 अक्षरों का होता है।',
      'Shared {date}': '{date} को शेयर किया', 'Downloads: {n}': 'डाउनलोड: {n}', 'Views: {n}': 'व्यू: {n}',
      'Preview': 'प्रीव्यू', 'Close': 'बंद करें', 'Save all as ZIP': 'सब ZIP में सेव करें', 'Making the ZIP…': 'ZIP बन रहा है…',
      'No preview for this file. Download it to open it.': 'इस फ़ाइल का प्रीव्यू नहीं है। खोलने के लिए डाउनलोड करें।', 'Loading preview…': 'प्रीव्यू लोड हो रहा है…',
      'Copy link': 'लिंक कॉपी करें', 'Link copied': 'लिंक कॉपी हुआ', 'Share': 'शेयर करें',
      'No sign-up. End-to-end encrypted. Any device.': 'साइन-अप नहीं। एंड-टू-एंड एन्क्रिप्टेड। किसी भी डिवाइस पर।',
      'Done. Save all as ZIP, or tap a file to save it.': 'हो गया। सब ZIP में सेव करें, या सेव करने के लिए किसी फ़ाइल पर टैप करें।',
    },
    id: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Tautan ini memerlukan PIN atau kata sandi. Tanyakan kepada pengirimnya.',
      'The PIN or password has 4 to 32 characters.': 'PIN atau kata sandi terdiri dari 4 sampai 32 karakter.',
      'Shared {date}': 'Dibagikan {date}', 'Downloads: {n}': 'Unduhan: {n}', 'Views: {n}': 'Dilihat: {n}',
      'Preview': 'Pratinjau', 'Close': 'Tutup', 'Save all as ZIP': 'Simpan semua sebagai ZIP', 'Making the ZIP…': 'Membuat ZIP…',
      'No preview for this file. Download it to open it.': 'Tidak ada pratinjau untuk file ini. Unduh untuk membukanya.', 'Loading preview…': 'Memuat pratinjau…',
      'Copy link': 'Salin tautan', 'Link copied': 'Tautan disalin', 'Share': 'Bagikan',
      'No sign-up. End-to-end encrypted. Any device.': 'Tanpa daftar. Terenkripsi end-to-end. Di perangkat apa pun.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Selesai. Simpan semua sebagai ZIP, atau ketuk file untuk menyimpannya.',
    },
    ru: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Для этой ссылки нужен PIN-код или пароль. Спросите у отправителя.',
      'The PIN or password has 4 to 32 characters.': 'PIN-код или пароль — от 4 до 32 символов.',
      'Shared {date}': 'Отправлено {date}', 'Downloads: {n}': 'Скачиваний: {n}', 'Views: {n}': 'Просмотров: {n}',
      'Preview': 'Просмотр', 'Close': 'Закрыть', 'Save all as ZIP': 'Сохранить всё в ZIP', 'Making the ZIP…': 'Создаём ZIP…',
      'No preview for this file. Download it to open it.': 'Для этого файла нет просмотра. Скачайте его, чтобы открыть.', 'Loading preview…': 'Загружаем просмотр…',
      'Copy link': 'Копировать ссылку', 'Link copied': 'Ссылка скопирована', 'Share': 'Поделиться',
      'No sign-up. End-to-end encrypted. Any device.': 'Без регистрации. Сквозное шифрование. На любом устройстве.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Готово. Сохраните всё в ZIP или нажмите на файл, чтобы сохранить его.',
    },
    ja: {
      'This link needs a PIN or password. Ask the person who sent it.': 'このリンクには PIN またはパスワードが必要です。送った人に聞いてください。',
      'The PIN or password has 4 to 32 characters.': 'PIN またはパスワードは 4〜32 文字です。',
      'Shared {date}': '{date} に共有', 'Downloads: {n}': 'ダウンロード: {n}', 'Views: {n}': '閲覧: {n}',
      'Preview': 'プレビュー', 'Close': '閉じる', 'Save all as ZIP': 'すべて ZIP で保存', 'Making the ZIP…': 'ZIP を作成中…',
      'No preview for this file. Download it to open it.': 'このファイルはプレビューできません。ダウンロードして開いてください。', 'Loading preview…': 'プレビューを読み込み中…',
      'Copy link': 'リンクをコピー', 'Link copied': 'リンクをコピーしました', 'Share': '共有',
      'No sign-up. End-to-end encrypted. Any device.': '登録不要。エンドツーエンド暗号化。どのデバイスでも。',
      'Done. Save all as ZIP, or tap a file to save it.': '完了。すべて ZIP で保存するか、ファイルをタップして保存してください。',
    },
    zh: {
      'This link needs a PIN or password. Ask the person who sent it.': '此链接需要 PIN 码或密码。请向发送者询问。',
      'The PIN or password has 4 to 32 characters.': 'PIN 码或密码为 4 到 32 个字符。',
      'Shared {date}': '分享于 {date}', 'Downloads: {n}': '下载：{n}', 'Views: {n}': '浏览：{n}',
      'Preview': '预览', 'Close': '关闭', 'Save all as ZIP': '全部保存为 ZIP', 'Making the ZIP…': '正在生成 ZIP…',
      'No preview for this file. Download it to open it.': '此文件无法预览。请下载后打开。', 'Loading preview…': '正在加载预览…',
      'Copy link': '复制链接', 'Link copied': '链接已复制', 'Share': '分享',
      'No sign-up. End-to-end encrypted. Any device.': '无需注册。端到端加密。任何设备可用。',
      'Done. Save all as ZIP, or tap a file to save it.': '完成。全部保存为 ZIP，或点按文件单独保存。',
    },
    ko: {
      'This link needs a PIN or password. Ask the person who sent it.': '이 링크에는 PIN 또는 비밀번호가 필요합니다. 보낸 사람에게 물어보세요.',
      'The PIN or password has 4 to 32 characters.': 'PIN 또는 비밀번호는 4~32자입니다.',
      'Shared {date}': '{date} 공유됨', 'Downloads: {n}': '다운로드: {n}', 'Views: {n}': '조회: {n}',
      'Preview': '미리 보기', 'Close': '닫기', 'Save all as ZIP': '모두 ZIP으로 저장', 'Making the ZIP…': 'ZIP 만드는 중…',
      'No preview for this file. Download it to open it.': '이 파일은 미리 볼 수 없습니다. 다운로드해서 여세요.', 'Loading preview…': '미리 보기 불러오는 중…',
      'Copy link': '링크 복사', 'Link copied': '링크 복사됨', 'Share': '공유',
      'No sign-up. End-to-end encrypted. Any device.': '가입 없음. 종단 간 암호화. 모든 기기에서.',
      'Done. Save all as ZIP, or tap a file to save it.': '완료. 모두 ZIP으로 저장하거나 파일을 탭해 저장하세요.',
    },
    it: {
      'This link needs a PIN or password. Ask the person who sent it.': 'Questo link richiede un PIN o una password. Chiedila a chi l\'ha inviato.',
      'The PIN or password has 4 to 32 characters.': 'Il PIN o la password ha da 4 a 32 caratteri.',
      'Shared {date}': 'Condiviso il {date}', 'Downloads: {n}': 'Download: {n}', 'Views: {n}': 'Visualizzazioni: {n}',
      'Preview': 'Anteprima', 'Close': 'Chiudi', 'Save all as ZIP': 'Salva tutto come ZIP', 'Making the ZIP…': 'Creazione dello ZIP…',
      'No preview for this file. Download it to open it.': 'Nessuna anteprima per questo file. Scaricalo per aprirlo.', 'Loading preview…': 'Caricamento anteprima…',
      'Copy link': 'Copia link', 'Link copied': 'Link copiato', 'Share': 'Condividi',
      'No sign-up. End-to-end encrypted. Any device.': 'Senza registrazione. Crittografia end-to-end. Su qualsiasi dispositivo.',
      'Done. Save all as ZIP, or tap a file to save it.': 'Fatto. Salva tutto come ZIP o tocca un file per salvarlo.',
    },
    ur: {
      'This link needs a PIN or password. Ask the person who sent it.': 'اس لنک کے لیے PIN یا پاس ورڈ چاہیے۔ بھیجنے والے سے پوچھیں۔',
      'The PIN or password has 4 to 32 characters.': 'PIN یا پاس ورڈ 4 سے 32 حروف کا ہوتا ہے۔',
      'Shared {date}': '{date} کو شیئر کیا گیا', 'Downloads: {n}': 'ڈاؤن لوڈ: {n}', 'Views: {n}': 'ویوز: {n}',
      'Preview': 'پیش نظارہ', 'Close': 'بند کریں', 'Save all as ZIP': 'سب ZIP میں محفوظ کریں', 'Making the ZIP…': 'ZIP بن رہی ہے…',
      'No preview for this file. Download it to open it.': 'اس فائل کا پیش نظارہ نہیں ہے۔ کھولنے کے لیے ڈاؤن لوڈ کریں۔', 'Loading preview…': 'پیش نظارہ لوڈ ہو رہا ہے…',
      'Copy link': 'لنک کاپی کریں', 'Link copied': 'لنک کاپی ہو گیا', 'Share': 'شیئر کریں',
      'No sign-up. End-to-end encrypted. Any device.': 'سائن اپ نہیں۔ اینڈ ٹو اینڈ انکرپٹڈ۔ کسی بھی ڈیوائس پر۔',
      'Done. Save all as ZIP, or tap a file to save it.': 'ہو گیا۔ سب ZIP میں محفوظ کریں، یا محفوظ کرنے کے لیے کسی فائل پر ٹیپ کریں۔',
    },
    pl: {
      "This link needs a PIN or password. Ask the person who sent it.": "Ten link wymaga PIN-u lub hasła. Zapytaj osobę, która go wysłała.",
      "The PIN or password has 4 to 32 characters.": "PIN lub hasło ma od 4 do 32 znaków.",
      "Shared {date}": "Udostępniono {date}",
      "Downloads: {n}": "Pobrania: {n}",
      "Views: {n}": "Wyświetlenia: {n}",
      "Preview": "Podgląd",
      "Close": "Zamknij",
      "Save all as ZIP": "Zapisz wszystko jako ZIP",
      "Making the ZIP…": "Tworzenie ZIP…",
      "No preview for this file. Download it to open it.": "Brak podglądu tego pliku. Pobierz go, aby go otworzyć.",
      "Loading preview…": "Wczytywanie podglądu…",
      "Copy link": "Kopiuj link",
      "Link copied": "Skopiowano link",
      "Share": "Udostępnij",
      "No sign-up. End-to-end encrypted. Any device.": "Bez rejestracji. Szyfrowanie end-to-end. Każde urządzenie.",
      "Done. Save all as ZIP, or tap a file to save it.": "Gotowe. Zapisz wszystko jako ZIP albo stuknij plik, aby go zapisać.",
    },
    vi: {
      "This link needs a PIN or password. Ask the person who sent it.": "Liên kết này cần mã PIN hoặc mật khẩu. Hãy hỏi người đã gửi.",
      "The PIN or password has 4 to 32 characters.": "Mã PIN hoặc mật khẩu gồm 4 đến 32 ký tự.",
      "Shared {date}": "Chia sẻ ngày {date}",
      "Downloads: {n}": "Lượt tải: {n}",
      "Views: {n}": "Lượt xem: {n}",
      "Preview": "Xem trước",
      "Close": "Đóng",
      "Save all as ZIP": "Lưu tất cả dạng ZIP",
      "Making the ZIP…": "Đang tạo ZIP…",
      "No preview for this file. Download it to open it.": "Không có bản xem trước cho tệp này. Hãy tải xuống để mở.",
      "Loading preview…": "Đang tải bản xem trước…",
      "Copy link": "Sao chép liên kết",
      "Link copied": "Đã sao chép liên kết",
      "Share": "Chia sẻ",
      "No sign-up. End-to-end encrypted. Any device.": "Không cần đăng ký. Mã hóa đầu cuối. Mọi thiết bị.",
      "Done. Save all as ZIP, or tap a file to save it.": "Xong. Lưu tất cả dạng ZIP, hoặc nhấn vào một tệp để lưu.",
    },
    fa: {
      "This link needs a PIN or password. Ask the person who sent it.": "این لینک PIN یا رمز لازم دارد. از کسی که آن را فرستاده بپرسید.",
      "The PIN or password has 4 to 32 characters.": "PIN یا رمز بین 4 تا 32 نویسه است.",
      "Shared {date}": "به اشتراک گذاشته‌شده در {date}",
      "Downloads: {n}": "دانلودها: {n}",
      "Views: {n}": "بازدیدها: {n}",
      "Preview": "پیش‌نمایش",
      "Close": "بستن",
      "Save all as ZIP": "ذخیره‌ی همه به‌صورت ZIP",
      "Making the ZIP…": "در حال ساخت ZIP…",
      "No preview for this file. Download it to open it.": "این فایل پیش‌نمایش ندارد. برای باز کردن، دانلودش کنید.",
      "Loading preview…": "در حال بارگیری پیش‌نمایش…",
      "Copy link": "کپی لینک",
      "Link copied": "لینک کپی شد",
      "Share": "اشتراک‌گذاری",
      "No sign-up. End-to-end encrypted. Any device.": "بدون ثبت‌نام. با رمزنگاری سرتاسری. روی هر دستگاهی.",
      "Done. Save all as ZIP, or tap a file to save it.": "انجام شد. همه را به‌صورت ZIP ذخیره کنید، یا برای ذخیره روی یک فایل بزنید.",
    },
    th: {
      "This link needs a PIN or password. Ask the person who sent it.": "ลิงก์นี้ต้องใช้ PIN หรือรหัสผ่าน ถามคนที่ส่งมาให้",
      "The PIN or password has 4 to 32 characters.": "PIN หรือรหัสผ่านมี 4 ถึง 32 ตัวอักษร",
      "Shared {date}": "แชร์เมื่อ {date}",
      "Downloads: {n}": "ดาวน์โหลด: {n}",
      "Views: {n}": "การดู: {n}",
      "Preview": "ดูตัวอย่าง",
      "Close": "ปิด",
      "Save all as ZIP": "บันทึกทั้งหมดเป็น ZIP",
      "Making the ZIP…": "กำลังสร้าง ZIP…",
      "No preview for this file. Download it to open it.": "ไฟล์นี้ไม่มีตัวอย่าง ดาวน์โหลดเพื่อเปิดดู",
      "Loading preview…": "กำลังโหลดตัวอย่าง…",
      "Copy link": "คัดลอกลิงก์",
      "Link copied": "คัดลอกลิงก์แล้ว",
      "Share": "แชร์",
      "No sign-up. End-to-end encrypted. Any device.": "ไม่ต้องสมัคร เข้ารหัสแบบ end-to-end ใช้ได้ทุกอุปกรณ์",
      "Done. Save all as ZIP, or tap a file to save it.": "เสร็จแล้ว บันทึกทั้งหมดเป็น ZIP หรือแตะไฟล์เพื่อบันทึก",
    },
    bn: {
      "This link needs a PIN or password. Ask the person who sent it.": "এই লিংকে PIN বা পাসওয়ার্ড লাগবে। যিনি পাঠিয়েছেন তাকে জিজ্ঞেস করুন।",
      "The PIN or password has 4 to 32 characters.": "PIN বা পাসওয়ার্ডে 4 থেকে 32টি অক্ষর থাকে।",
      "Shared {date}": "শেয়ার করা হয়েছে {date}",
      "Downloads: {n}": "ডাউনলোড: {n}",
      "Views: {n}": "দেখা হয়েছে: {n} বার",
      "Preview": "প্রিভিউ",
      "Close": "বন্ধ করুন",
      "Save all as ZIP": "সব ZIP হিসেবে সেভ করুন",
      "Making the ZIP…": "ZIP তৈরি হচ্ছে…",
      "No preview for this file. Download it to open it.": "এই ফাইলের কোনো প্রিভিউ নেই। খুলতে ডাউনলোড করুন।",
      "Loading preview…": "প্রিভিউ লোড হচ্ছে…",
      "Copy link": "লিংক কপি করুন",
      "Link copied": "লিংক কপি হয়েছে",
      "Share": "শেয়ার",
      "No sign-up. End-to-end encrypted. Any device.": "সাইন-আপ নেই। এন্ড-টু-এন্ড এনক্রিপ্টেড। যেকোনো ডিভাইস।",
      "Done. Save all as ZIP, or tap a file to save it.": "সম্পন্ন। সব ZIP হিসেবে সেভ করুন, অথবা সেভ করতে কোনো ফাইলে ট্যাপ করুন।",
    },
  };
  for (const [code, strings] of Object.entries(MORE)) Object.assign(TEXT[code], strings);
  // Added with fast downloads (several parts at once, resume, speed and time left; 2026-11-24)
  const FAST = {
    ar: {
      "{time} left": "{time} متبقية",
      "{n} s": "{n} ث",
      "Connection lost. Waiting for it to come back…": "انقطع الاتصال. بانتظار عودته…",
      "Resume download": "استئناف التنزيل",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "توقف التنزيل مؤقتًا لأن الاتصال انقطع. اضغط «استئناف التنزيل» للمتابعة من حيث توقف.",
    },
    fr: {
      "{time} left": "{time} restantes",
      "{n} s": "{n} s",
      "Connection lost. Waiting for it to come back…": "Connexion perdue. En attente de son retour…",
      "Resume download": "Reprendre le téléchargement",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Le téléchargement est en pause : la connexion a été perdue. Touchez Reprendre le téléchargement pour continuer là où il s'est arrêté.",
    },
    es: {
      "{time} left": "quedan {time}",
      "{n} s": "{n} s",
      "Connection lost. Waiting for it to come back…": "Se perdió la conexión. Esperando a que vuelva…",
      "Resume download": "Reanudar descarga",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "La descarga está en pausa: se perdió la conexión. Toca Reanudar descarga para seguir donde se quedó.",
    },
    tr: {
      "{time} left": "{time} kaldı",
      "{n} s": "{n} sn",
      "Connection lost. Waiting for it to come back…": "Bağlantı koptu. Geri gelmesi bekleniyor…",
      "Resume download": "İndirmeyi sürdür",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "İndirme duraklatıldı: bağlantı koptu. Kaldığı yerden devam etmek için İndirmeyi sürdür'e dokunun.",
    },
    de: {
      "{time} left": "noch {time}",
      "{n} s": "{n} Sek.",
      "Connection lost. Waiting for it to come back…": "Verbindung verloren. Warte, bis sie zurück ist…",
      "Resume download": "Download fortsetzen",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Der Download ist pausiert: Die Verbindung wurde unterbrochen. Tippe auf „Download fortsetzen“, um dort weiterzumachen, wo er aufgehört hat.",
    },
    pt: {
      "{time} left": "faltam {time}",
      "{n} s": "{n} s",
      "Connection lost. Waiting for it to come back…": "Conexão perdida. Aguardando ela voltar…",
      "Resume download": "Retomar download",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "O download foi pausado: a conexão caiu. Toque em Retomar download para continuar de onde parou.",
    },
    hi: {
      "{time} left": "{time} बाकी",
      "{n} s": "{n} सेकंड",
      "Connection lost. Waiting for it to come back…": "कनेक्शन टूट गया। उसके वापस आने का इंतज़ार…",
      "Resume download": "डाउनलोड फिर शुरू करें",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "डाउनलोड रुक गया: कनेक्शन टूट गया। जहाँ रुका था वहीं से जारी रखने के लिए \"डाउनलोड फिर शुरू करें\" पर टैप करें।",
    },
    id: {
      "{time} left": "sisa {time}",
      "{n} s": "{n} dtk",
      "Connection lost. Waiting for it to come back…": "Koneksi terputus. Menunggu tersambung lagi…",
      "Resume download": "Lanjutkan unduhan",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Unduhan dijeda: koneksi terputus. Ketuk Lanjutkan unduhan untuk melanjutkan dari titik terakhir.",
    },
    ru: {
      "{time} left": "осталось {time}",
      "{n} s": "{n} с",
      "Connection lost. Waiting for it to come back…": "Связь потеряна. Ждём, когда она вернётся…",
      "Resume download": "Продолжить загрузку",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Загрузка приостановлена: связь потеряна. Нажмите «Продолжить загрузку», чтобы продолжить с того же места.",
    },
    ja: {
      "{time} left": "残り {time}",
      "{n} s": "{n} 秒",
      "Connection lost. Waiting for it to come back…": "接続が切れました。復帰を待っています…",
      "Resume download": "ダウンロードを再開",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "接続が切れたため、ダウンロードを一時停止しました。「ダウンロードを再開」をタップすると、止まったところから続けます。",
    },
    zh: {
      "{time} left": "剩余 {time}",
      "{n} s": "{n} 秒",
      "Connection lost. Waiting for it to come back…": "连接已断开，正在等待恢复…",
      "Resume download": "继续下载",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "下载已暂停：连接已断开。点按“继续下载”，从中断处接着下载。",
    },
    ko: {
      "{time} left": "{time} 남음",
      "{n} s": "{n}초",
      "Connection lost. Waiting for it to come back…": "연결이 끊겼습니다. 다시 연결되기를 기다리는 중…",
      "Resume download": "다운로드 재개",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "연결이 끊겨 다운로드가 일시 중지되었습니다. 다운로드 재개를 탭하면 멈춘 곳부터 이어서 받습니다.",
    },
    it: {
      "{time} left": "{time} rimanenti",
      "{n} s": "{n} s",
      "Connection lost. Waiting for it to come back…": "Connessione persa. In attesa che torni…",
      "Resume download": "Riprendi download",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Download in pausa: la connessione si è interrotta. Tocca Riprendi download per continuare da dove si era fermato.",
    },
    ur: {
      "{time} left": "{time} باقی",
      "{n} s": "{n} سیکنڈ",
      "Connection lost. Waiting for it to come back…": "کنکشن ٹوٹ گیا۔ واپس آنے کا انتظار ہے…",
      "Resume download": "ڈاؤن لوڈ دوبارہ شروع کریں",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "ڈاؤن لوڈ رک گیا: کنکشن ٹوٹ گیا۔ جہاں رکا تھا وہیں سے جاری رکھنے کے لیے \"ڈاؤن لوڈ دوبارہ شروع کریں\" پر ٹیپ کریں۔",
    },
    pl: {
      "{time} left": "Zostało {time}",
      "{n} s": "{n} s",
      "Connection lost. Waiting for it to come back…": "Utracono połączenie. Czekam, aż wróci…",
      "Resume download": "Wznów pobieranie",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Pobieranie zostało wstrzymane: utracono połączenie. Stuknij Wznów pobieranie, aby kontynuować od miejsca, w którym się zatrzymało.",
    },
    vi: {
      "{time} left": "Còn {time}",
      "{n} s": "{n} giây",
      "Connection lost. Waiting for it to come back…": "Mất kết nối. Đang chờ kết nối trở lại…",
      "Resume download": "Tiếp tục tải xuống",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "Tải xuống đã tạm dừng: mất kết nối. Nhấn Tiếp tục tải xuống để tải tiếp từ chỗ đã dừng.",
    },
    fa: {
      "{time} left": "{time} مانده",
      "{n} s": "{n} ثانیه",
      "Connection lost. Waiting for it to come back…": "اتصال قطع شد. در انتظار برقراری دوباره…",
      "Resume download": "ادامه‌ی دانلود",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "دانلود متوقف شد: اتصال قطع شد. روی «ادامه‌ی دانلود» بزنید تا از جایی که متوقف شد ادامه پیدا کند.",
    },
    th: {
      "{time} left": "เหลืออีก {time}",
      "{n} s": "{n} วินาที",
      "Connection lost. Waiting for it to come back…": "การเชื่อมต่อขาดหาย กำลังรอให้กลับมา…",
      "Resume download": "ดาวน์โหลดต่อ",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "การดาวน์โหลดหยุดชั่วคราว: การเชื่อมต่อขาดหาย แตะ ดาวน์โหลดต่อ เพื่อโหลดต่อจากจุดที่หยุดไว้",
    },
    bn: {
      "{time} left": "আর {time} বাকি",
      "{n} s": "{n} সেকেন্ড",
      "Connection lost. Waiting for it to come back…": "সংযোগ বিচ্ছিন্ন হয়েছে। ফিরে আসার অপেক্ষা চলছে…",
      "Resume download": "ডাউনলোড আবার শুরু করুন",
      "The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.": "ডাউনলোড থেমে গেছে: সংযোগ বিচ্ছিন্ন হয়েছিল। যেখানে থেমেছিল সেখান থেকে চালাতে ডাউনলোড আবার শুরু করুন ট্যাপ করুন।",
    },
  };
  for (const [code, strings] of Object.entries(FAST)) Object.assign(TEXT[code], strings);
  // Links that open at a set time (2026-11-28)
  const OPENS = {
    ar: { "These files open on {date}.": "تُفتح هذه الملفات في {date}.", "Opens in {time}.": "يُفتح خلال {time}." },
    fr: { "These files open on {date}.": "Ces fichiers s'ouvrent le {date}.", "Opens in {time}.": "Ouverture dans {time}." },
    es: { "These files open on {date}.": "Estos archivos se abren el {date}.", "Opens in {time}.": "Se abre en {time}." },
    tr: { "These files open on {date}.": "Bu dosyalar {date} tarihinde açılır.", "Opens in {time}.": "{time} sonra açılır." },
    de: { "These files open on {date}.": "Diese Dateien öffnen am {date}.", "Opens in {time}.": "Öffnet in {time}." },
    pt: { "These files open on {date}.": "Estes arquivos abrem em {date}.", "Opens in {time}.": "Abre em {time}." },
    hi: { "These files open on {date}.": "ये फ़ाइलें {date} को खुलेंगी।", "Opens in {time}.": "{time} में खुलेगा।" },
    id: { "These files open on {date}.": "File ini terbuka pada {date}.", "Opens in {time}.": "Terbuka dalam {time}." },
    ru: { "These files open on {date}.": "Эти файлы откроются {date}.", "Opens in {time}.": "Откроется через {time}." },
    ja: { "These files open on {date}.": "これらのファイルは{date}に公開されます。", "Opens in {time}.": "あと{time}で公開されます。" },
    zh: { "These files open on {date}.": "这些文件将于 {date} 打开。", "Opens in {time}.": "{time}后打开。" },
    ko: { "These files open on {date}.": "이 파일은 {date}에 열립니다.", "Opens in {time}.": "{time} 후 열림." },
    it: { "These files open on {date}.": "Questi file si aprono il {date}.", "Opens in {time}.": "Si apre tra {time}." },
    ur: { "These files open on {date}.": "یہ فائلیں {date} کو کھلیں گی۔", "Opens in {time}.": "{time} میں کھلے گا۔" },
    fa: { "These files open on {date}.": "این فایل‌ها در {date} باز می‌شوند.", "Opens in {time}.": "{time} دیگر باز می‌شود." },
    bn: { "These files open on {date}.": "এই ফাইলগুলো {date} খুলবে।", "Opens in {time}.": "{time} পরে খুলবে।" },
    vi: { "These files open on {date}.": "Các file này mở vào {date}.", "Opens in {time}.": "Mở sau {time}." },
    th: { "These files open on {date}.": "ไฟล์เหล่านี้จะเปิดใน {date}", "Opens in {time}.": "จะเปิดในอีก {time}" },
    pl: { "These files open on {date}.": "Te pliki otworzą się {date}.", "Opens in {time}.": "Otworzy się za {time}." },
  };
  for (const [code, strings] of Object.entries(OPENS)) Object.assign(TEXT[code], strings);
  // Word and Excel previews (office.js)
  const OFFICE = {
    ar: { "This document has no text to show (only pictures or drawings).": "لا يحتوي هذا المستند على نص لعرضه (صور أو رسومات فقط).", "This sheet is empty.": "هذه الورقة فارغة.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "تظهر أول {rows} صف و{cols} عمود فقط. نزّل الملف لرؤيته كاملًا." },
    fr: { "This document has no text to show (only pictures or drawings).": "Ce document n'a pas de texte à afficher (seulement des images ou des dessins).", "This sheet is empty.": "Cette feuille est vide.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Seules les {rows} premières lignes et {cols} premières colonnes sont affichées. Téléchargez le fichier pour tout voir." },
    es: { "This document has no text to show (only pictures or drawings).": "Este documento no tiene texto que mostrar (solo imágenes o dibujos).", "This sheet is empty.": "Esta hoja está vacía.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Solo se muestran las primeras {rows} filas y {cols} columnas. Descarga el archivo para verlo todo." },
    tr: { "This document has no text to show (only pictures or drawings).": "Bu belgede gösterilecek metin yok (yalnızca resim veya çizim).", "This sheet is empty.": "Bu sayfa boş.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Yalnızca ilk {rows} satır ve {cols} sütun gösteriliyor. Tamamını görmek için dosyayı indirin." },
    de: { "This document has no text to show (only pictures or drawings).": "Dieses Dokument hat keinen Text zum Anzeigen (nur Bilder oder Zeichnungen).", "This sheet is empty.": "Dieses Blatt ist leer.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Nur die ersten {rows} Zeilen und {cols} Spalten werden gezeigt. Lade die Datei herunter, um alles zu sehen." },
    pt: { "This document has no text to show (only pictures or drawings).": "Este documento não tem texto para mostrar (só imagens ou desenhos).", "This sheet is empty.": "Esta planilha está vazia.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Só as primeiras {rows} linhas e {cols} colunas aparecem. Baixe o arquivo para ver tudo." },
    hi: { "This document has no text to show (only pictures or drawings).": "इस दस्तावेज़ में दिखाने के लिए टेक्स्ट नहीं है (सिर्फ़ तस्वीरें या चित्र)।", "This sheet is empty.": "यह शीट खाली है।", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "सिर्फ़ पहली {rows} पंक्तियाँ और {cols} कॉलम दिख रहे हैं। पूरा देखने के लिए फ़ाइल डाउनलोड करें।" },
    id: { "This document has no text to show (only pictures or drawings).": "Dokumen ini tidak punya teks untuk ditampilkan (hanya gambar).", "This sheet is empty.": "Lembar ini kosong.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Hanya {rows} baris dan {cols} kolom pertama yang ditampilkan. Unduh file untuk melihat semuanya." },
    ru: { "This document has no text to show (only pictures or drawings).": "В этом документе нет текста (только картинки или рисунки).", "This sheet is empty.": "Этот лист пуст.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Показаны только первые {rows} строк и {cols} столбцов. Скачайте файл, чтобы увидеть всё." },
    ja: { "This document has no text to show (only pictures or drawings).": "この文書には表示できるテキストがありません(画像や図だけです)。", "This sheet is empty.": "このシートは空です。", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "最初の {rows} 行と {cols} 列だけを表示しています。すべて見るにはファイルをダウンロードしてください。" },
    zh: { "This document has no text to show (only pictures or drawings).": "此文档没有可显示的文字(只有图片或绘图)。", "This sheet is empty.": "此工作表是空的。", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "只显示前 {rows} 行和 {cols} 列。下载文件可查看全部。" },
    ko: { "This document has no text to show (only pictures or drawings).": "이 문서에는 보여 줄 텍스트가 없습니다(그림만 있음).", "This sheet is empty.": "이 시트는 비어 있습니다.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "처음 {rows}행과 {cols}열만 보여 줍니다. 전체를 보려면 파일을 다운로드하세요." },
    it: { "This document has no text to show (only pictures or drawings).": "Questo documento non ha testo da mostrare (solo immagini o disegni).", "This sheet is empty.": "Questo foglio è vuoto.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Sono mostrate solo le prime {rows} righe e {cols} colonne. Scarica il file per vederlo tutto." },
    ur: { "This document has no text to show (only pictures or drawings).": "اس دستاویز میں دکھانے کے لیے متن نہیں ہے (صرف تصاویر یا خاکے)۔", "This sheet is empty.": "یہ شیٹ خالی ہے۔", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "صرف پہلی {rows} قطاریں اور {cols} کالم دکھائے گئے ہیں۔ پوری دیکھنے کے لیے فائل ڈاؤن لوڈ کریں۔" },
    fa: { "This document has no text to show (only pictures or drawings).": "این سند متنی برای نمایش ندارد (فقط تصویر یا طرح).", "This sheet is empty.": "این برگه خالی است.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "فقط {rows} ردیف و {cols} ستون اول نشان داده می‌شود. برای دیدن همه، فایل را دانلود کنید." },
    bn: { "This document has no text to show (only pictures or drawings).": "এই নথিতে দেখানোর মতো লেখা নেই (শুধু ছবি বা আঁকা)।", "This sheet is empty.": "এই শিটটি খালি।", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "শুধু প্রথম {rows}টি সারি ও {cols}টি কলাম দেখানো হচ্ছে। সবটা দেখতে ফাইলটি ডাউনলোড করুন।" },
    vi: { "This document has no text to show (only pictures or drawings).": "Tài liệu này không có chữ để hiển thị (chỉ có hình).", "This sheet is empty.": "Trang tính này trống.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Chỉ hiện {rows} hàng và {cols} cột đầu. Tải tệp về để xem toàn bộ." },
    th: { "This document has no text to show (only pictures or drawings).": "เอกสารนี้ไม่มีข้อความให้แสดง (มีแต่รูปหรือภาพวาด)", "This sheet is empty.": "ชีตนี้ว่างเปล่า", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "แสดงเฉพาะ {rows} แถวและ {cols} คอลัมน์แรก ดาวน์โหลดไฟล์เพื่อดูทั้งหมด" },
    pl: { "This document has no text to show (only pictures or drawings).": "Ten dokument nie ma tekstu do pokazania (tylko obrazy lub rysunki).", "This sheet is empty.": "Ten arkusz jest pusty.", "Only the first {rows} rows and {cols} columns are shown. Download the file to see it all.": "Pokazano tylko pierwsze {rows} wierszy i {cols} kolumn. Pobierz plik, aby zobaczyć całość." },
  };
  for (const [code, strings] of Object.entries(OFFICE)) Object.assign(TEXT[code], strings);
  // PowerPoint previews (2026-12-18)
  const SLIDES = {
    ar: { "This presentation has no slides to show.": "لا توجد شرائح لعرضها في هذا العرض التقديمي.", "Only the first {n} slides are shown. Download the file to see them all.": "تظهر أول {n} شريحة فقط. نزّل الملف لرؤيتها كلها." },
    bn: { "This presentation has no slides to show.": "এই প্রেজেন্টেশনে দেখানোর মতো কোনো স্লাইড নেই।", "Only the first {n} slides are shown. Download the file to see them all.": "শুধু প্রথম {n}টি স্লাইড দেখানো হয়েছে। সব দেখতে ফাইলটি ডাউনলোড করুন।" },
    de: { "This presentation has no slides to show.": "Diese Präsentation hat keine Folien zum Anzeigen.", "Only the first {n} slides are shown. Download the file to see them all.": "Nur die ersten {n} Folien werden gezeigt. Lade die Datei herunter, um alle zu sehen." },
    es: { "This presentation has no slides to show.": "Esta presentación no tiene diapositivas que mostrar.", "Only the first {n} slides are shown. Download the file to see them all.": "Solo se muestran las primeras {n} diapositivas. Descarga el archivo para verlas todas." },
    fa: { "This presentation has no slides to show.": "این ارائه اسلایدی برای نمایش ندارد.", "Only the first {n} slides are shown. Download the file to see them all.": "فقط {n} اسلاید اول نمایش داده شده. برای دیدن همه، فایل را دانلود کنید." },
    fr: { "This presentation has no slides to show.": "Cette présentation n'a aucune diapositive à afficher.", "Only the first {n} slides are shown. Download the file to see them all.": "Seules les {n} premières diapositives sont affichées. Téléchargez le fichier pour toutes les voir." },
    hi: { "This presentation has no slides to show.": "इस प्रेज़ेंटेशन में दिखाने के लिए कोई स्लाइड नहीं है।", "Only the first {n} slides are shown. Download the file to see them all.": "सिर्फ़ पहली {n} स्लाइड दिखाई गई हैं। सब देखने के लिए फ़ाइल डाउनलोड करें।" },
    id: { "This presentation has no slides to show.": "Presentasi ini tidak punya slide untuk ditampilkan.", "Only the first {n} slides are shown. Download the file to see them all.": "Hanya {n} slide pertama yang ditampilkan. Unduh file untuk melihat semuanya." },
    it: { "This presentation has no slides to show.": "Questa presentazione non ha diapositive da mostrare.", "Only the first {n} slides are shown. Download the file to see them all.": "Sono mostrate solo le prime {n} diapositive. Scarica il file per vederle tutte." },
    ja: { "This presentation has no slides to show.": "このプレゼンテーションには表示できるスライドがありません。", "Only the first {n} slides are shown. Download the file to see them all.": "最初の {n} 枚のスライドだけを表示しています。すべて見るにはファイルをダウンロードしてください。" },
    ko: { "This presentation has no slides to show.": "이 프레젠테이션에는 보여 줄 슬라이드가 없습니다.", "Only the first {n} slides are shown. Download the file to see them all.": "처음 {n}개 슬라이드만 표시됩니다. 모두 보려면 파일을 다운로드하세요." },
    pl: { "This presentation has no slides to show.": "Ta prezentacja nie ma slajdów do pokazania.", "Only the first {n} slides are shown. Download the file to see them all.": "Pokazano tylko pierwsze {n} slajdów. Pobierz plik, aby zobaczyć wszystkie." },
    pt: { "This presentation has no slides to show.": "Esta apresentação não tem slides para mostrar.", "Only the first {n} slides are shown. Download the file to see them all.": "Só os primeiros {n} slides são mostrados. Baixe o arquivo para ver todos." },
    ru: { "This presentation has no slides to show.": "В этой презентации нет слайдов для показа.", "Only the first {n} slides are shown. Download the file to see them all.": "Показаны только первые {n} слайдов. Скачайте файл, чтобы увидеть все." },
    th: { "This presentation has no slides to show.": "งานนำเสนอนี้ไม่มีสไลด์ให้แสดง", "Only the first {n} slides are shown. Download the file to see them all.": "แสดงเฉพาะ {n} สไลด์แรก ดาวน์โหลดไฟล์เพื่อดูทั้งหมด" },
    tr: { "This presentation has no slides to show.": "Bu sunuda gösterilecek slayt yok.", "Only the first {n} slides are shown. Download the file to see them all.": "Yalnızca ilk {n} slayt gösteriliyor. Hepsini görmek için dosyayı indirin." },
    ur: { "This presentation has no slides to show.": "اس پریزنٹیشن میں دکھانے کے لیے کوئی سلائیڈ نہیں۔", "Only the first {n} slides are shown. Download the file to see them all.": "صرف پہلی {n} سلائیڈز دکھائی گئی ہیں۔ سب دیکھنے کے لیے فائل ڈاؤن لوڈ کریں۔" },
    vi: { "This presentation has no slides to show.": "Bản trình bày này không có trang chiếu để hiển thị.", "Only the first {n} slides are shown. Download the file to see them all.": "Chỉ hiển thị {n} trang chiếu đầu tiên. Tải tệp về để xem tất cả." },
    zh: { "This presentation has no slides to show.": "此演示文稿没有可显示的幻灯片。", "Only the first {n} slides are shown. Download the file to see them all.": "只显示前 {n} 张幻灯片。下载文件即可查看全部。" },
  };
  for (const [code, strings] of Object.entries(SLIDES)) Object.assign(TEXT[code], strings);
  // Comments, view only and subtitles on the link's page (2026-12-10)
  const TALK = {
    ar: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "للعرض فقط: أوقف المُرسل التنزيل. اضغط «معاينة» لمشاهدة ملف.", "Someone": "أحدهم", "Type your name first.": "اكتب اسمك أولًا.", "Too many comments from your network. Try again later.": "تعليقات كثيرة جدًا من شبكتك. حاول لاحقًا.", "Thanks. The sender sees that you approved.": "شكرًا. سيرى المُرسل أنك وافقت.", "Comment sent.": "أُرسل التعليق.", "Could not send the comment. Try again.": "تعذّر إرسال التعليق. حاول مرة أخرى.", "Your name": "اسمك", "Write a comment": "اكتب تعليقًا", "About which file": "عن أي ملف", "Remove": "إزالة", "All files": "كل الملفات", "Comment": "تعليق", "Send": "إرسال", "✓ Approve": "✓ موافقة", "Subtitles": "الترجمة", "at {time}": "عند {time}", "{name} approved {file}.": "وافق {name} على {file}.", "{name} approved these files.": "وافق {name} على هذه الملفات.", "on {file}": "على {file}", "Comments": "التعليقات", "No comments yet.": "لا توجد تعليقات بعد." },
    bn: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "শুধু দেখার জন্য: প্রেরক ডাউনলোড বন্ধ রেখেছেন। কোনো ফাইল দেখতে প্রিভিউ চাপো।", "Someone": "কেউ একজন", "Type your name first.": "আগে তোমার নাম লেখো।", "Too many comments from your network. Try again later.": "তোমার নেটওয়ার্ক থেকে অনেক বেশি মন্তব্য হয়েছে। পরে আবার চেষ্টা করো।", "Thanks. The sender sees that you approved.": "ধন্যবাদ। প্রেরক দেখবেন যে তুমি অনুমোদন দিয়েছ।", "Comment sent.": "মন্তব্য পাঠানো হয়েছে।", "Could not send the comment. Try again.": "মন্তব্য পাঠানো যায়নি। আবার চেষ্টা করো।", "Your name": "তোমার নাম", "Write a comment": "একটি মন্তব্য লেখো", "About which file": "কোন ফাইল নিয়ে", "Remove": "সরাও", "All files": "সব ফাইল", "Comment": "মন্তব্য", "Send": "পাঠাও", "✓ Approve": "✓ অনুমোদন", "Subtitles": "সাবটাইটেল", "at {time}": "{time}-এ", "{name} approved {file}.": "{name} {file} অনুমোদন করেছেন।", "{name} approved these files.": "{name} এই ফাইলগুলো অনুমোদন করেছেন।", "on {file}": "{file}-এ", "Comments": "মন্তব্য", "No comments yet.": "এখনও কোনো মন্তব্য নেই।" },
    de: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Nur ansehen: Der Absender hat Downloads ausgeschaltet. Tippe auf Vorschau, um eine Datei anzusehen.", "Someone": "Jemand", "Type your name first.": "Gib zuerst deinen Namen ein.", "Too many comments from your network. Try again later.": "Zu viele Kommentare aus deinem Netzwerk. Versuch es später noch einmal.", "Thanks. The sender sees that you approved.": "Danke. Der Absender sieht, dass du freigegeben hast.", "Comment sent.": "Kommentar gesendet.", "Could not send the comment. Try again.": "Der Kommentar konnte nicht gesendet werden. Versuch es noch einmal.", "Your name": "Dein Name", "Write a comment": "Schreib einen Kommentar", "About which file": "Zu welcher Datei", "Remove": "Entfernen", "All files": "Alle Dateien", "Comment": "Kommentieren", "Send": "Senden", "✓ Approve": "✓ Freigeben", "Subtitles": "Untertitel", "at {time}": "bei {time}", "{name} approved {file}.": "{name} hat {file} freigegeben.", "{name} approved these files.": "{name} hat diese Dateien freigegeben.", "on {file}": "zu {file}", "Comments": "Kommentare", "No comments yet.": "Noch keine Kommentare." },
    es: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Solo ver: quien lo envió desactivó las descargas. Toca Vista previa para ver un archivo.", "Someone": "Alguien", "Type your name first.": "Escribe primero tu nombre.", "Too many comments from your network. Try again later.": "Demasiados comentarios desde tu red. Inténtalo más tarde.", "Thanks. The sender sees that you approved.": "Gracias. Quien lo envió verá que lo aprobaste.", "Comment sent.": "Comentario enviado.", "Could not send the comment. Try again.": "No se pudo enviar el comentario. Inténtalo de nuevo.", "Your name": "Tu nombre", "Write a comment": "Escribe un comentario", "About which file": "Sobre qué archivo", "Remove": "Quitar", "All files": "Todos los archivos", "Comment": "Comentar", "Send": "Enviar", "✓ Approve": "✓ Aprobar", "Subtitles": "Subtítulos", "at {time}": "en {time}", "{name} approved {file}.": "{name} aprobó {file}.", "{name} approved these files.": "{name} aprobó estos archivos.", "on {file}": "sobre {file}", "Comments": "Comentarios", "No comments yet.": "Aún no hay comentarios." },
    fa: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "فقط مشاهده: فرستنده دانلود را خاموش کرده است. برای دیدن فایل، «پیش‌نمایش» را بزن.", "Someone": "کسی", "Type your name first.": "اول نامت را بنویس.", "Too many comments from your network. Try again later.": "نظرهای زیادی از شبکهٔ تو آمده است. بعداً دوباره امتحان کن.", "Thanks. The sender sees that you approved.": "ممنون. فرستنده می‌بیند که تأیید کردی.", "Comment sent.": "نظر فرستاده شد.", "Could not send the comment. Try again.": "نظر فرستاده نشد. دوباره امتحان کن.", "Your name": "نام تو", "Write a comment": "نظری بنویس", "About which file": "دربارهٔ کدام فایل", "Remove": "حذف", "All files": "همهٔ فایل‌ها", "Comment": "نظر", "Send": "بفرست", "✓ Approve": "✓ تأیید", "Subtitles": "زیرنویس", "at {time}": "در {time}", "{name} approved {file}.": "{name} فایل {file} را تأیید کرد.", "{name} approved these files.": "{name} این فایل‌ها را تأیید کرد.", "on {file}": "روی {file}", "Comments": "نظرها", "No comments yet.": "هنوز نظری نیست." },
    fr: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Lecture seule : l’expéditeur a désactivé les téléchargements. Touchez Aperçu pour regarder un fichier.", "Someone": "Quelqu’un", "Type your name first.": "Écrivez d’abord votre nom.", "Too many comments from your network. Try again later.": "Trop de commentaires depuis votre réseau. Réessayez plus tard.", "Thanks. The sender sees that you approved.": "Merci. L’expéditeur voit que vous avez approuvé.", "Comment sent.": "Commentaire envoyé.", "Could not send the comment. Try again.": "Impossible d’envoyer le commentaire. Réessayez.", "Your name": "Votre nom", "Write a comment": "Écrivez un commentaire", "About which file": "À propos de quel fichier", "Remove": "Retirer", "All files": "Tous les fichiers", "Comment": "Commenter", "Send": "Envoyer", "✓ Approve": "✓ Approuver", "Subtitles": "Sous-titres", "at {time}": "à {time}", "{name} approved {file}.": "{name} a approuvé {file}.", "{name} approved these files.": "{name} a approuvé ces fichiers.", "on {file}": "sur {file}", "Comments": "Commentaires", "No comments yet.": "Pas encore de commentaires." },
    hi: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "सिर्फ़ देखने के लिए: भेजने वाले ने डाउनलोड बंद किए हैं। फ़ाइल देखने के लिए प्रीव्यू दबाएँ।", "Someone": "कोई", "Type your name first.": "पहले अपना नाम लिखें।", "Too many comments from your network. Try again later.": "आपके नेटवर्क से बहुत ज़्यादा टिप्पणियाँ हुईं। बाद में फिर कोशिश करें।", "Thanks. The sender sees that you approved.": "धन्यवाद। भेजने वाले को दिखेगा कि आपने मंज़ूरी दी।", "Comment sent.": "टिप्पणी भेज दी गई।", "Could not send the comment. Try again.": "टिप्पणी नहीं भेजी जा सकी। फिर कोशिश करें।", "Your name": "आपका नाम", "Write a comment": "टिप्पणी लिखें", "About which file": "किस फ़ाइल के बारे में", "Remove": "हटाएँ", "All files": "सभी फ़ाइलें", "Comment": "टिप्पणी", "Send": "भेजें", "✓ Approve": "✓ मंज़ूर करें", "Subtitles": "सबटाइटल", "at {time}": "{time} पर", "{name} approved {file}.": "{name} ने {file} मंज़ूर की।", "{name} approved these files.": "{name} ने ये फ़ाइलें मंज़ूर कीं।", "on {file}": "{file} पर", "Comments": "टिप्पणियाँ", "No comments yet.": "अभी कोई टिप्पणी नहीं।" },
    id: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Hanya lihat: pengirim mematikan unduhan. Ketuk Pratinjau untuk melihat file.", "Someone": "Seseorang", "Type your name first.": "Ketik nama Anda dulu.", "Too many comments from your network. Try again later.": "Terlalu banyak komentar dari jaringan Anda. Coba lagi nanti.", "Thanks. The sender sees that you approved.": "Terima kasih. Pengirim melihat bahwa Anda menyetujui.", "Comment sent.": "Komentar terkirim.", "Could not send the comment. Try again.": "Komentar tidak terkirim. Coba lagi.", "Your name": "Nama Anda", "Write a comment": "Tulis komentar", "About which file": "Tentang file yang mana", "Remove": "Hapus", "All files": "Semua file", "Comment": "Komentari", "Send": "Kirim", "✓ Approve": "✓ Setujui", "Subtitles": "Subtitel", "at {time}": "di {time}", "{name} approved {file}.": "{name} menyetujui {file}.", "{name} approved these files.": "{name} menyetujui file-file ini.", "on {file}": "pada {file}", "Comments": "Komentar", "No comments yet.": "Belum ada komentar." },
    it: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Solo visione: chi l’ha inviato ha disattivato i download. Tocca Anteprima per guardare un file.", "Someone": "Qualcuno", "Type your name first.": "Scrivi prima il tuo nome.", "Too many comments from your network. Try again later.": "Troppi commenti dalla tua rete. Riprova più tardi.", "Thanks. The sender sees that you approved.": "Grazie. Chi l’ha inviato vede che hai approvato.", "Comment sent.": "Commento inviato.", "Could not send the comment. Try again.": "Impossibile inviare il commento. Riprova.", "Your name": "Il tuo nome", "Write a comment": "Scrivi un commento", "About which file": "Su quale file", "Remove": "Rimuovi", "All files": "Tutti i file", "Comment": "Commenta", "Send": "Invia", "✓ Approve": "✓ Approva", "Subtitles": "Sottotitoli", "at {time}": "a {time}", "{name} approved {file}.": "{name} ha approvato {file}.", "{name} approved these files.": "{name} ha approvato questi file.", "on {file}": "su {file}", "Comments": "Commenti", "No comments yet.": "Ancora nessun commento." },
    ja: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "閲覧のみ:送信者がダウンロードをオフにしています。ファイルを見るにはプレビューをタップしてください。", "Someone": "誰か", "Type your name first.": "先に名前を入力してください。", "Too many comments from your network. Try again later.": "このネットワークからのコメントが多すぎます。しばらくしてからもう一度お試しください。", "Thanks. The sender sees that you approved.": "ありがとうございます。承認したことが送信者に伝わります。", "Comment sent.": "コメントを送信しました。", "Could not send the comment. Try again.": "コメントを送信できませんでした。もう一度お試しください。", "Your name": "お名前", "Write a comment": "コメントを書く", "About which file": "どのファイルについて", "Remove": "削除", "All files": "すべてのファイル", "Comment": "コメント", "Send": "送信", "✓ Approve": "✓ 承認", "Subtitles": "字幕", "at {time}": "{time} の場面", "{name} approved {file}.": "{name} さんが {file} を承認しました。", "{name} approved these files.": "{name} さんがこれらのファイルを承認しました。", "on {file}": "{file} について", "Comments": "コメント", "No comments yet.": "まだコメントはありません。" },
    ko: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "보기 전용: 보낸 사람이 다운로드를 꺼 두었습니다. 파일을 보려면 미리보기를 누르세요.", "Someone": "누군가", "Type your name first.": "먼저 이름을 입력하세요.", "Too many comments from your network. Try again later.": "네트워크에서 댓글이 너무 많습니다. 나중에 다시 시도하세요.", "Thanks. The sender sees that you approved.": "감사합니다. 보낸 사람이 승인한 것을 볼 수 있습니다.", "Comment sent.": "댓글을 보냈습니다.", "Could not send the comment. Try again.": "댓글을 보내지 못했습니다. 다시 시도하세요.", "Your name": "이름", "Write a comment": "댓글 쓰기", "About which file": "어떤 파일에 대해", "Remove": "제거", "All files": "모든 파일", "Comment": "댓글", "Send": "보내기", "✓ Approve": "✓ 승인", "Subtitles": "자막", "at {time}": "{time} 지점", "{name} approved {file}.": "{name} 님이 {file}을(를) 승인했습니다.", "{name} approved these files.": "{name} 님이 이 파일들을 승인했습니다.", "on {file}": "{file}에 대해", "Comments": "댓글", "No comments yet.": "아직 댓글이 없습니다." },
    pl: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Tylko do oglądania: nadawca wyłączył pobieranie. Dotknij Podgląd, aby obejrzeć plik.", "Someone": "Ktoś", "Type your name first.": "Najpierw wpisz swoje imię.", "Too many comments from your network. Try again later.": "Za dużo komentarzy z Twojej sieci. Spróbuj później.", "Thanks. The sender sees that you approved.": "Dziękujemy. Nadawca zobaczy, że zatwierdzasz.", "Comment sent.": "Komentarz wysłany.", "Could not send the comment. Try again.": "Nie udało się wysłać komentarza. Spróbuj ponownie.", "Your name": "Twoje imię", "Write a comment": "Napisz komentarz", "About which file": "Którego pliku dotyczy", "Remove": "Usuń", "All files": "Wszystkie pliki", "Comment": "Skomentuj", "Send": "Wyślij", "✓ Approve": "✓ Zatwierdź", "Subtitles": "Napisy", "at {time}": "w {time}", "{name} approved {file}.": "{name} zatwierdza {file}.", "{name} approved these files.": "{name} zatwierdza te pliki.", "on {file}": "do {file}", "Comments": "Komentarze", "No comments yet.": "Na razie brak komentarzy." },
    pt: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Só visualizar: quem enviou desligou os downloads. Toque em Pré-visualizar para ver um arquivo.", "Someone": "Alguém", "Type your name first.": "Digite seu nome primeiro.", "Too many comments from your network. Try again later.": "Comentários demais da sua rede. Tente mais tarde.", "Thanks. The sender sees that you approved.": "Obrigado. Quem enviou vê que você aprovou.", "Comment sent.": "Comentário enviado.", "Could not send the comment. Try again.": "Não foi possível enviar o comentário. Tente de novo.", "Your name": "Seu nome", "Write a comment": "Escreva um comentário", "About which file": "Sobre qual arquivo", "Remove": "Remover", "All files": "Todos os arquivos", "Comment": "Comentar", "Send": "Enviar", "✓ Approve": "✓ Aprovar", "Subtitles": "Legendas", "at {time}": "em {time}", "{name} approved {file}.": "{name} aprovou {file}.", "{name} approved these files.": "{name} aprovou estes arquivos.", "on {file}": "sobre {file}", "Comments": "Comentários", "No comments yet.": "Ainda não há comentários." },
    ru: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Только просмотр: отправитель отключил скачивание. Нажмите «Просмотр», чтобы посмотреть файл.", "Someone": "Кто-то", "Type your name first.": "Сначала введите имя.", "Too many comments from your network. Try again later.": "Слишком много комментариев из вашей сети. Попробуйте позже.", "Thanks. The sender sees that you approved.": "Спасибо. Отправитель увидит, что вы одобрили.", "Comment sent.": "Комментарий отправлен.", "Could not send the comment. Try again.": "Не удалось отправить комментарий. Попробуйте ещё раз.", "Your name": "Ваше имя", "Write a comment": "Напишите комментарий", "About which file": "К какому файлу", "Remove": "Убрать", "All files": "Все файлы", "Comment": "Комментарий", "Send": "Отправить", "✓ Approve": "✓ Одобрить", "Subtitles": "Субтитры", "at {time}": "на {time}", "{name} approved {file}.": "{name} одобряет {file}.", "{name} approved these files.": "{name} одобряет эти файлы.", "on {file}": "к {file}", "Comments": "Комментарии", "No comments yet.": "Комментариев пока нет." },
    th: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "ดูได้อย่างเดียว: ผู้ส่งปิดการดาวน์โหลดไว้ แตะ ดูตัวอย่าง เพื่อดูไฟล์", "Someone": "ใครบางคน", "Type your name first.": "พิมพ์ชื่อของคุณก่อน", "Too many comments from your network. Try again later.": "มีความคิดเห็นจากเครือข่ายของคุณมากเกินไป ลองอีกครั้งภายหลัง", "Thanks. The sender sees that you approved.": "ขอบคุณ ผู้ส่งจะเห็นว่าคุณอนุมัติแล้ว", "Comment sent.": "ส่งความคิดเห็นแล้ว", "Could not send the comment. Try again.": "ส่งความคิดเห็นไม่ได้ ลองอีกครั้ง", "Your name": "ชื่อของคุณ", "Write a comment": "เขียนความคิดเห็น", "About which file": "เกี่ยวกับไฟล์ไหน", "Remove": "เอาออก", "All files": "ไฟล์ทั้งหมด", "Comment": "แสดงความคิดเห็น", "Send": "ส่ง", "✓ Approve": "✓ อนุมัติ", "Subtitles": "คำบรรยาย", "at {time}": "ที่ {time}", "{name} approved {file}.": "{name} อนุมัติ {file} แล้ว", "{name} approved these files.": "{name} อนุมัติไฟล์เหล่านี้แล้ว", "on {file}": "ที่ {file}", "Comments": "ความคิดเห็น", "No comments yet.": "ยังไม่มีความคิดเห็น" },
    tr: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Yalnızca görüntüleme: gönderen indirmeyi kapattı. Bir dosyaya bakmak için Önizleme'ye dokunun.", "Someone": "Biri", "Type your name first.": "Önce adınızı yazın.", "Too many comments from your network. Try again later.": "Ağınızdan çok fazla yorum geldi. Daha sonra tekrar deneyin.", "Thanks. The sender sees that you approved.": "Teşekkürler. Gönderen onayladığınızı görür.", "Comment sent.": "Yorum gönderildi.", "Could not send the comment. Try again.": "Yorum gönderilemedi. Tekrar deneyin.", "Your name": "Adınız", "Write a comment": "Bir yorum yazın", "About which file": "Hangi dosya hakkında", "Remove": "Kaldır", "All files": "Tüm dosyalar", "Comment": "Yorum yap", "Send": "Gönder", "✓ Approve": "✓ Onayla", "Subtitles": "Altyazı", "at {time}": "{time} anında", "{name} approved {file}.": "{name}, {file} dosyasını onayladı.", "{name} approved these files.": "{name} bu dosyaları onayladı.", "on {file}": "{file} hakkında", "Comments": "Yorumlar", "No comments yet.": "Henüz yorum yok." },
    ur: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "صرف دیکھنے کے لیے: بھیجنے والے نے ڈاؤن لوڈ بند کیے ہیں۔ فائل دیکھنے کے لیے پیش نظارہ دبائیں۔", "Someone": "کوئی", "Type your name first.": "پہلے اپنا نام لکھیں۔", "Too many comments from your network. Try again later.": "آپ کے نیٹ ورک سے بہت زیادہ تبصرے ہوئے۔ بعد میں دوبارہ کوشش کریں۔", "Thanks. The sender sees that you approved.": "شکریہ۔ بھیجنے والا دیکھے گا کہ آپ نے منظوری دی۔", "Comment sent.": "تبصرہ بھیج دیا گیا۔", "Could not send the comment. Try again.": "تبصرہ نہیں بھیجا جا سکا۔ دوبارہ کوشش کریں۔", "Your name": "آپ کا نام", "Write a comment": "تبصرہ لکھیں", "About which file": "کس فائل کے بارے میں", "Remove": "ہٹائیں", "All files": "تمام فائلیں", "Comment": "تبصرہ", "Send": "بھیجیں", "✓ Approve": "✓ منظور کریں", "Subtitles": "سب ٹائٹلز", "at {time}": "{time} پر", "{name} approved {file}.": "{name} نے {file} منظور کی۔", "{name} approved these files.": "{name} نے یہ فائلیں منظور کیں۔", "on {file}": "{file} پر", "Comments": "تبصرے", "No comments yet.": "ابھی کوئی تبصرہ نہیں۔" },
    vi: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "Chỉ xem: người gửi đã tắt tải về. Chạm Xem trước để xem tệp.", "Someone": "Ai đó", "Type your name first.": "Hãy nhập tên trước.", "Too many comments from your network. Try again later.": "Có quá nhiều bình luận từ mạng của bạn. Hãy thử lại sau.", "Thanks. The sender sees that you approved.": "Cảm ơn. Người gửi sẽ thấy bạn đã duyệt.", "Comment sent.": "Đã gửi bình luận.", "Could not send the comment. Try again.": "Không gửi được bình luận. Hãy thử lại.", "Your name": "Tên của bạn", "Write a comment": "Viết bình luận", "About which file": "Về tệp nào", "Remove": "Xóa", "All files": "Tất cả tệp", "Comment": "Bình luận", "Send": "Gửi", "✓ Approve": "✓ Duyệt", "Subtitles": "Phụ đề", "at {time}": "lúc {time}", "{name} approved {file}.": "{name} đã duyệt {file}.", "{name} approved these files.": "{name} đã duyệt các tệp này.", "on {file}": "về {file}", "Comments": "Bình luận", "No comments yet.": "Chưa có bình luận." },
    zh: { "View only: the sender turned off downloads. Tap Preview to look at a file.": "仅查看:发送者关闭了下载。点“预览”查看文件。", "Someone": "某人", "Type your name first.": "请先输入你的名字。", "Too many comments from your network. Try again later.": "来自你网络的评论太多了。请稍后再试。", "Thanks. The sender sees that you approved.": "谢谢。发送者会看到你已批准。", "Comment sent.": "评论已发送。", "Could not send the comment. Try again.": "无法发送评论。请重试。", "Your name": "你的名字", "Write a comment": "写评论", "About which file": "关于哪个文件", "Remove": "移除", "All files": "所有文件", "Comment": "评论", "Send": "发送", "✓ Approve": "✓ 批准", "Subtitles": "字幕", "at {time}": "在 {time}", "{name} approved {file}.": "{name} 批准了 {file}。", "{name} approved these files.": "{name} 批准了这些文件。", "on {file}": "关于 {file}", "Comments": "评论", "No comments yet.": "还没有评论。" },
  };
  for (const [code, strings] of Object.entries(TALK)) Object.assign(TEXT[code], strings);
  // A video message (2026-12-13)
  const VMSG = {
    fa: { "A video message for you": "یک پیام ویدیویی برای شما" },
    ur: { "A video message for you": "آپ کے لیے ایک ویڈیو پیغام" },
    bn: { "A video message for you": "আপনার জন্য একটি ভিডিও বার্তা" },
    hi: { "A video message for you": "आपके लिए एक वीडियो संदेश" },
    th: { "A video message for you": "ข้อความวิดีโอสำหรับคุณ" },
    zh: { "A video message for you": "给你的视频留言" },
    ko: { "A video message for you": "영상 메시지가 도착했습니다" },
    ja: { "A video message for you": "あなたへのビデオメッセージ" },
    vi: { "A video message for you": "Tin nhắn video cho bạn" },
    id: { "A video message for you": "Pesan video untuk Anda" },
    pl: { "A video message for you": "Wiadomość wideo dla ciebie" },
    ru: { "A video message for you": "Видеосообщение для вас" },
    tr: { "A video message for you": "Sana bir video mesaj" },
    it: { "A video message for you": "Un videomessaggio per te" },
    pt: { "A video message for you": "Uma mensagem de vídeo para você" },
    es: { "A video message for you": "Un videomensaje para ti" },
    de: { "A video message for you": "Eine Videonachricht für dich" },
    fr: { "A video message for you": "Un message vidéo pour vous" },
    ar: { "A video message for you": "رسالة فيديو لك" },
  };
  for (const [code, strings] of Object.entries(VMSG)) Object.assign(TEXT[code], strings);
  // Links only one person can open (email code), e-books and Show on TV (2026-12-15); epub.js and cast.js use this t()
  const WHO = {
    ar: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "محاولات خاطئة كثيرة: هذا الرابط مقفل. اطلب من المرسل رابطًا جديدًا.", "This link is only for one person. Type your email address and a code will be sent to it.": "هذا الرابط لشخص واحد فقط. اكتب بريدك الإلكتروني وسيُرسل إليه رمز.", "Send me a code": "أرسل لي رمزًا", "Type the 6-digit code from the email.": "اكتب الرمز المكوّن من 6 أرقام من الرسالة.", "This link is for someone else. Check the address you typed.": "هذا الرابط لشخص آخر. تأكد من العنوان الذي كتبته.", "Too many codes asked for. Try again in an hour.": "طُلبت رموز كثيرة. حاول مرة أخرى بعد ساعة.", "The code could not be sent. Try again later.": "تعذّر إرسال الرمز. حاول مرة أخرى لاحقًا.", "Send a new code": "أرسل رمزًا جديدًا", "A code was sent to {email}. It works for 15 minutes.": "أُرسل رمز إلى {email}. صالح لمدة 15 دقيقة.", "This code has expired. Tap Send a new code.": "انتهت صلاحية هذا الرمز. اضغط أرسل رمزًا جديدًا.", "Wrong code. Check the email and try again.": "رمز خاطئ. راجع الرسالة وحاول مرة أخرى.", "Smaller text": "نص أصغر", "Bigger text": "نص أكبر", "Chapters": "الفصول", "Part {n}": "الجزء {n}", "Show on TV": "اعرض على التلفاز", "On the TV": "على التلفاز", "Stop showing on TV": "أوقف العرض على التلفاز", "No TV found. Check that it is on the same Wi-Fi.": "لم يُعثر على تلفاز. تأكد أنه على شبكة Wi-Fi نفسها.", "Previous page": "الصفحة السابقة", "Next page": "الصفحة التالية", "Previous": "السابق", "Next": "التالي", "Play or pause": "تشغيل أو إيقاف مؤقت", "Open": "افتح"},
    bn: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "অনেকবার ভুল চেষ্টা: এই লিংক লক হয়ে গেছে। প্রেরকের কাছে নতুন লিংক চান।", "This link is only for one person. Type your email address and a code will be sent to it.": "এই লিংক শুধু একজনের জন্য। আপনার ইমেল ঠিকানা লিখুন, সেখানে একটি কোড পাঠানো হবে।", "Send me a code": "আমাকে কোড পাঠান", "Type the 6-digit code from the email.": "ইমেলের 6 অঙ্কের কোডটি লিখুন।", "This link is for someone else. Check the address you typed.": "এই লিংক অন্য কারও জন্য। যে ঠিকানা লিখেছেন সেটি দেখে নিন।", "Too many codes asked for. Try again in an hour.": "অনেক বেশি কোড চাওয়া হয়েছে। এক ঘণ্টা পরে আবার চেষ্টা করুন।", "The code could not be sent. Try again later.": "কোড পাঠানো যায়নি। পরে আবার চেষ্টা করুন।", "Send a new code": "নতুন কোড পাঠান", "A code was sent to {email}. It works for 15 minutes.": "{email}-এ একটি কোড পাঠানো হয়েছে। এটি 15 মিনিট চলে।", "This code has expired. Tap Send a new code.": "এই কোডের মেয়াদ শেষ। নতুন কোড পাঠান-এ চাপুন।", "Wrong code. Check the email and try again.": "ভুল কোড। ইমেল দেখে আবার চেষ্টা করুন।", "Smaller text": "ছোট লেখা", "Bigger text": "বড় লেখা", "Chapters": "অধ্যায়", "Part {n}": "অংশ {n}", "Show on TV": "টিভিতে দেখান", "On the TV": "টিভিতে", "Stop showing on TV": "টিভিতে দেখানো বন্ধ করুন", "No TV found. Check that it is on the same Wi-Fi.": "কোনো টিভি পাওয়া যায়নি। দেখুন সেটি একই Wi-Fi-তে আছে কি না।", "Previous page": "আগের পৃষ্ঠা", "Next page": "পরের পৃষ্ঠা", "Previous": "আগের", "Next": "পরবর্তী", "Play or pause": "চালান বা থামান", "Open": "খুলুন"},
    de: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Zu viele falsche Versuche: Dieser Link ist gesperrt. Bitte den Absender um einen neuen Link.", "This link is only for one person. Type your email address and a code will be sent to it.": "Dieser Link ist nur für eine Person. Gib deine E-Mail-Adresse ein, dann wird ein Code an sie gesendet.", "Send me a code": "Code senden", "Type the 6-digit code from the email.": "Gib den 6-stelligen Code aus der E-Mail ein.", "This link is for someone else. Check the address you typed.": "Dieser Link ist für jemand anderen. Prüfe die eingegebene Adresse.", "Too many codes asked for. Try again in an hour.": "Zu viele Codes angefordert. Versuche es in einer Stunde noch einmal.", "The code could not be sent. Try again later.": "Der Code konnte nicht gesendet werden. Versuche es später noch einmal.", "Send a new code": "Neuen Code senden", "A code was sent to {email}. It works for 15 minutes.": "Ein Code wurde an {email} gesendet. Er gilt 15 Minuten.", "This code has expired. Tap Send a new code.": "Dieser Code ist abgelaufen. Tippe auf Neuen Code senden.", "Wrong code. Check the email and try again.": "Falscher Code. Prüfe die E-Mail und versuche es noch einmal.", "Smaller text": "Kleinerer Text", "Bigger text": "Größerer Text", "Chapters": "Kapitel", "Part {n}": "Teil {n}", "Show on TV": "Auf dem Fernseher zeigen", "On the TV": "Auf dem Fernseher", "Stop showing on TV": "Nicht mehr auf dem Fernseher zeigen", "No TV found. Check that it is on the same Wi-Fi.": "Kein Fernseher gefunden. Prüfe, ob er im selben WLAN ist.", "Previous page": "Vorherige Seite", "Next page": "Nächste Seite", "Previous": "Zurück", "Next": "Weiter", "Play or pause": "Abspielen oder Pause", "Open": "Öffne"},
    es: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Demasiados intentos fallidos: este enlace está bloqueado. Pide al remitente un enlace nuevo.", "This link is only for one person. Type your email address and a code will be sent to it.": "Este enlace es solo para una persona. Escribe tu correo electrónico y se te enviará un código.", "Send me a code": "Enviarme un código", "Type the 6-digit code from the email.": "Escribe el código de 6 dígitos del correo.", "This link is for someone else. Check the address you typed.": "Este enlace es para otra persona. Revisa la dirección que escribiste.", "Too many codes asked for. Try again in an hour.": "Se pidieron demasiados códigos. Vuelve a intentarlo en una hora.", "The code could not be sent. Try again later.": "No se pudo enviar el código. Vuelve a intentarlo más tarde.", "Send a new code": "Enviar un código nuevo", "A code was sent to {email}. It works for 15 minutes.": "Se envió un código a {email}. Sirve 15 minutos.", "This code has expired. Tap Send a new code.": "Este código caducó. Toca Enviar un código nuevo.", "Wrong code. Check the email and try again.": "Código incorrecto. Revisa el correo y vuelve a intentarlo.", "Smaller text": "Texto más pequeño", "Bigger text": "Texto más grande", "Chapters": "Capítulos", "Part {n}": "Parte {n}", "Show on TV": "Mostrar en la tele", "On the TV": "En la tele", "Stop showing on TV": "Dejar de mostrar en la tele", "No TV found. Check that it is on the same Wi-Fi.": "No se encontró ninguna tele. Comprueba que esté en la misma Wi-Fi.", "Previous page": "Página anterior", "Next page": "Página siguiente", "Previous": "Anterior", "Next": "Siguiente", "Play or pause": "Reproducir o pausar", "Open": "Abre"},
    fa: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "تلاش‌های اشتباه زیاد: این لینک قفل شد. از فرستنده لینک تازه بخواهید.", "This link is only for one person. Type your email address and a code will be sent to it.": "این لینک فقط برای یک نفر است. ایمیل خود را بنویسید تا یک کد به آن فرستاده شود.", "Send me a code": "برایم کد بفرست", "Type the 6-digit code from the email.": "کد ۶ رقمی ایمیل را بنویسید.", "This link is for someone else. Check the address you typed.": "این لینک برای کس دیگری است. نشانی‌ای را که نوشتید بررسی کنید.", "Too many codes asked for. Try again in an hour.": "کد زیادی درخواست شد. یک ساعت دیگر دوباره امتحان کنید.", "The code could not be sent. Try again later.": "کد فرستاده نشد. بعداً دوباره امتحان کنید.", "Send a new code": "فرستادن کد تازه", "A code was sent to {email}. It works for 15 minutes.": "کدی به {email} فرستاده شد. ۱۵ دقیقه اعتبار دارد.", "This code has expired. Tap Send a new code.": "این کد منقضی شده. روی فرستادن کد تازه بزنید.", "Wrong code. Check the email and try again.": "کد اشتباه است. ایمیل را بررسی کنید و دوباره امتحان کنید.", "Smaller text": "متن کوچک‌تر", "Bigger text": "متن بزرگ‌تر", "Chapters": "فصل‌ها", "Part {n}": "بخش {n}", "Show on TV": "نمایش روی تلویزیون", "On the TV": "روی تلویزیون", "Stop showing on TV": "توقف نمایش روی تلویزیون", "No TV found. Check that it is on the same Wi-Fi.": "تلویزیونی پیدا نشد. مطمئن شوید روی همان وای‌فای است.", "Previous page": "صفحه‌ی قبل", "Next page": "صفحه‌ی بعد", "Previous": "قبلی", "Next": "بعدی", "Play or pause": "پخش یا مکث", "Open": "باز کنید"},
    fr: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Trop d'essais erronés : ce lien est bloqué. Demandez un nouveau lien à l'expéditeur.", "This link is only for one person. Type your email address and a code will be sent to it.": "Ce lien est pour une seule personne. Tapez votre adresse e-mail et un code y sera envoyé.", "Send me a code": "M'envoyer un code", "Type the 6-digit code from the email.": "Tapez le code à 6 chiffres reçu par e-mail.", "This link is for someone else. Check the address you typed.": "Ce lien est pour quelqu'un d'autre. Vérifiez l'adresse tapée.", "Too many codes asked for. Try again in an hour.": "Trop de codes demandés. Réessayez dans une heure.", "The code could not be sent. Try again later.": "Le code n'a pas pu être envoyé. Réessayez plus tard.", "Send a new code": "Envoyer un nouveau code", "A code was sent to {email}. It works for 15 minutes.": "Un code a été envoyé à {email}. Il est valable 15 minutes.", "This code has expired. Tap Send a new code.": "Ce code a expiré. Touchez Envoyer un nouveau code.", "Wrong code. Check the email and try again.": "Code erroné. Vérifiez l'e-mail et réessayez.", "Smaller text": "Texte plus petit", "Bigger text": "Texte plus grand", "Chapters": "Chapitres", "Part {n}": "Partie {n}", "Show on TV": "Afficher sur la télé", "On the TV": "Sur la télé", "Stop showing on TV": "Arrêter l'affichage sur la télé", "No TV found. Check that it is on the same Wi-Fi.": "Aucune télé trouvée. Vérifiez qu'elle est sur le même Wi-Fi.", "Previous page": "Page précédente", "Next page": "Page suivante", "Previous": "Précédent", "Next": "Suivant", "Play or pause": "Lecture ou pause", "Open": "Ouvrez"},
    hi: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "बहुत सी गलत कोशिशें: यह लिंक बंद हो गया है। भेजने वाले से नया लिंक माँगें।", "This link is only for one person. Type your email address and a code will be sent to it.": "यह लिंक सिर्फ़ एक व्यक्ति के लिए है। अपना ईमेल पता लिखें, उस पर एक कोड भेजा जाएगा।", "Send me a code": "मुझे कोड भेजें", "Type the 6-digit code from the email.": "ईमेल में आया 6 अंकों का कोड लिखें।", "This link is for someone else. Check the address you typed.": "यह लिंक किसी और के लिए है। लिखा हुआ पता जाँचें।", "Too many codes asked for. Try again in an hour.": "बहुत ज़्यादा कोड माँगे गए। एक घंटे बाद फिर कोशिश करें।", "The code could not be sent. Try again later.": "कोड नहीं भेजा जा सका। बाद में फिर कोशिश करें।", "Send a new code": "नया कोड भेजें", "A code was sent to {email}. It works for 15 minutes.": "{email} पर कोड भेज दिया गया। यह 15 मिनट चलता है।", "This code has expired. Tap Send a new code.": "इस कोड की मियाद खत्म हो गई। नया कोड भेजें पर टैप करें।", "Wrong code. Check the email and try again.": "गलत कोड। ईमेल जाँचें और फिर कोशिश करें।", "Smaller text": "छोटा टेक्स्ट", "Bigger text": "बड़ा टेक्स्ट", "Chapters": "अध्याय", "Part {n}": "भाग {n}", "Show on TV": "टीवी पर दिखाएँ", "On the TV": "टीवी पर", "Stop showing on TV": "टीवी पर दिखाना बंद करें", "No TV found. Check that it is on the same Wi-Fi.": "कोई टीवी नहीं मिला। देखें कि वह उसी Wi-Fi पर है।", "Previous page": "पिछला पेज", "Next page": "अगला पेज", "Previous": "पिछला", "Next": "आगे", "Play or pause": "चलाएँ या रोकें", "Open": "खोलें"},
    id: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Terlalu banyak percobaan salah: link ini dikunci. Minta link baru kepada pengirim.", "This link is only for one person. Type your email address and a code will be sent to it.": "Link ini hanya untuk satu orang. Ketik alamat email Anda dan kode akan dikirim ke sana.", "Send me a code": "Kirimi saya kode", "Type the 6-digit code from the email.": "Ketik kode 6 digit dari email.", "This link is for someone else. Check the address you typed.": "Link ini untuk orang lain. Periksa alamat yang Anda ketik.", "Too many codes asked for. Try again in an hour.": "Terlalu banyak meminta kode. Coba lagi dalam satu jam.", "The code could not be sent. Try again later.": "Kode tidak bisa dikirim. Coba lagi nanti.", "Send a new code": "Kirim kode baru", "A code was sent to {email}. It works for 15 minutes.": "Kode telah dikirim ke {email}. Berlaku 15 menit.", "This code has expired. Tap Send a new code.": "Kode ini sudah kedaluwarsa. Ketuk Kirim kode baru.", "Wrong code. Check the email and try again.": "Kode salah. Periksa email dan coba lagi.", "Smaller text": "Teks lebih kecil", "Bigger text": "Teks lebih besar", "Chapters": "Bab", "Part {n}": "Bagian {n}", "Show on TV": "Tampilkan di TV", "On the TV": "Di TV", "Stop showing on TV": "Berhenti menampilkan di TV", "No TV found. Check that it is on the same Wi-Fi.": "TV tidak ditemukan. Pastikan TV ada di Wi-Fi yang sama.", "Previous page": "Halaman sebelumnya", "Next page": "Halaman berikutnya", "Previous": "Sebelumnya", "Next": "Berikutnya", "Play or pause": "Putar atau jeda", "Open": "Buka"},
    it: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Troppi tentativi sbagliati: questo link è bloccato. Chiedi un nuovo link a chi te l'ha mandato.", "This link is only for one person. Type your email address and a code will be sent to it.": "Questo link è per una sola persona. Scrivi il tuo indirizzo email e ti verrà inviato un codice.", "Send me a code": "Inviami un codice", "Type the 6-digit code from the email.": "Scrivi il codice di 6 cifre dell'email.", "This link is for someone else. Check the address you typed.": "Questo link è per un'altra persona. Controlla l'indirizzo che hai scritto.", "Too many codes asked for. Try again in an hour.": "Troppi codici richiesti. Riprova tra un'ora.", "The code could not be sent. Try again later.": "Non è stato possibile inviare il codice. Riprova più tardi.", "Send a new code": "Invia un nuovo codice", "A code was sent to {email}. It works for 15 minutes.": "È stato inviato un codice a {email}. È valido 15 minuti.", "This code has expired. Tap Send a new code.": "Questo codice è scaduto. Tocca Invia un nuovo codice.", "Wrong code. Check the email and try again.": "Codice sbagliato. Controlla l'email e riprova.", "Smaller text": "Testo più piccolo", "Bigger text": "Testo più grande", "Chapters": "Capitoli", "Part {n}": "Parte {n}", "Show on TV": "Mostra sulla TV", "On the TV": "Sulla TV", "Stop showing on TV": "Smetti di mostrare sulla TV", "No TV found. Check that it is on the same Wi-Fi.": "Nessuna TV trovata. Controlla che sia sulla stessa rete Wi-Fi.", "Previous page": "Pagina precedente", "Next page": "Pagina successiva", "Previous": "Precedente", "Next": "Avanti", "Play or pause": "Riproduci o pausa", "Open": "Apri"},
    ja: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "間違いが多すぎたため、このリンクはロックされました。送信者に新しいリンクを頼んでください。", "This link is only for one person. Type your email address and a code will be sent to it.": "このリンクは 1 人だけのものです。メールアドレスを入力すると、そこにコードが送られます。", "Send me a code": "コードを送ってもらう", "Type the 6-digit code from the email.": "メールに書かれた 6 桁のコードを入力してください。", "This link is for someone else. Check the address you typed.": "このリンクはほかの人宛てです。入力したアドレスを確認してください。", "Too many codes asked for. Try again in an hour.": "コードの請求が多すぎます。1 時間後にもう一度お試しください。", "The code could not be sent. Try again later.": "コードを送れませんでした。あとでもう一度お試しください。", "Send a new code": "新しいコードを送る", "A code was sent to {email}. It works for 15 minutes.": "{email} にコードを送りました。15 分間有効です。", "This code has expired. Tap Send a new code.": "このコードは期限切れです。「新しいコードを送る」をタップしてください。", "Wrong code. Check the email and try again.": "コードが違います。メールを確認して、もう一度お試しください。", "Smaller text": "文字を小さく", "Bigger text": "文字を大きく", "Chapters": "目次", "Part {n}": "パート {n}", "Show on TV": "テレビに表示", "On the TV": "テレビで表示中", "Stop showing on TV": "テレビへの表示をやめる", "No TV found. Check that it is on the same Wi-Fi.": "テレビが見つかりません。同じ Wi-Fi にあるか確認してください。", "Previous page": "前のページ", "Next page": "次のページ", "Previous": "前へ", "Next": "次へ", "Play or pause": "再生/一時停止", "Open": "ブラウザで"},
    ko: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "너무 많이 틀렸습니다. 이 링크는 잠겼습니다. 보낸 사람에게 새 링크를 요청하세요.", "This link is only for one person. Type your email address and a code will be sent to it.": "이 링크는 한 사람만 열 수 있습니다. 이메일 주소를 입력하면 그 주소로 코드가 전송됩니다.", "Send me a code": "코드 보내기", "Type the 6-digit code from the email.": "이메일에 있는 6자리 코드를 입력하세요.", "This link is for someone else. Check the address you typed.": "이 링크는 다른 사람을 위한 것입니다. 입력한 주소를 확인하세요.", "Too many codes asked for. Try again in an hour.": "코드를 너무 많이 요청했습니다. 한 시간 뒤에 다시 시도하세요.", "The code could not be sent. Try again later.": "코드를 보낼 수 없습니다. 나중에 다시 시도하세요.", "Send a new code": "새 코드 보내기", "A code was sent to {email}. It works for 15 minutes.": "{email}(으)로 코드를 보냈습니다. 15분 동안 유효합니다.", "This code has expired. Tap Send a new code.": "이 코드는 만료되었습니다. 새 코드 보내기를 누르세요.", "Wrong code. Check the email and try again.": "코드가 틀렸습니다. 이메일을 확인하고 다시 시도하세요.", "Smaller text": "글자 작게", "Bigger text": "글자 크게", "Chapters": "목차", "Part {n}": "{n}부", "Show on TV": "TV에 표시", "On the TV": "TV에서 재생 중", "Stop showing on TV": "TV 표시 중지", "No TV found. Check that it is on the same Wi-Fi.": "TV를 찾지 못했습니다. 같은 Wi-Fi에 연결되어 있는지 확인하세요.", "Previous page": "이전 페이지", "Next page": "다음 페이지", "Previous": "이전", "Next": "다음", "Play or pause": "재생 또는 일시정지", "Open": "브라우저에서"},
    pl: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Zbyt wiele błędnych prób: ten link jest zablokowany. Poproś nadawcę o nowy link.", "This link is only for one person. Type your email address and a code will be sent to it.": "Ten link jest tylko dla jednej osoby. Wpisz swój adres e-mail, a wyślemy na niego kod.", "Send me a code": "Wyślij mi kod", "Type the 6-digit code from the email.": "Wpisz 6-cyfrowy kod z e-maila.", "This link is for someone else. Check the address you typed.": "Ten link jest dla kogoś innego. Sprawdź wpisany adres.", "Too many codes asked for. Try again in an hour.": "Za dużo próśb o kod. Spróbuj za godzinę.", "The code could not be sent. Try again later.": "Nie udało się wysłać kodu. Spróbuj później.", "Send a new code": "Wyślij nowy kod", "A code was sent to {email}. It works for 15 minutes.": "Kod wysłano na {email}. Jest ważny 15 minut.", "This code has expired. Tap Send a new code.": "Ten kod wygasł. Stuknij Wyślij nowy kod.", "Wrong code. Check the email and try again.": "Zły kod. Sprawdź e-mail i spróbuj ponownie.", "Smaller text": "Mniejszy tekst", "Bigger text": "Większy tekst", "Chapters": "Rozdziały", "Part {n}": "Część {n}", "Show on TV": "Pokaż na telewizorze", "On the TV": "Na telewizorze", "Stop showing on TV": "Przestań pokazywać na telewizorze", "No TV found. Check that it is on the same Wi-Fi.": "Nie znaleziono telewizora. Sprawdź, czy jest w tej samej sieci Wi-Fi.", "Previous page": "Poprzednia strona", "Next page": "Następna strona", "Previous": "Poprzednie", "Next": "Dalej", "Play or pause": "Odtwórz lub wstrzymaj", "Open": "Otwórz"},
    pt: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Tentativas erradas demais: este link está bloqueado. Peça um novo link a quem enviou.", "This link is only for one person. Type your email address and a code will be sent to it.": "Este link é só para uma pessoa. Digite seu e-mail e um código será enviado para ele.", "Send me a code": "Enviar um código", "Type the 6-digit code from the email.": "Digite o código de 6 dígitos do e-mail.", "This link is for someone else. Check the address you typed.": "Este link é para outra pessoa. Confira o endereço que você digitou.", "Too many codes asked for. Try again in an hour.": "Códigos pedidos demais. Tente de novo daqui a uma hora.", "The code could not be sent. Try again later.": "Não foi possível enviar o código. Tente de novo mais tarde.", "Send a new code": "Enviar um novo código", "A code was sent to {email}. It works for 15 minutes.": "Um código foi enviado para {email}. Ele vale 15 minutos.", "This code has expired. Tap Send a new code.": "Este código expirou. Toque em Enviar um novo código.", "Wrong code. Check the email and try again.": "Código errado. Confira o e-mail e tente de novo.", "Smaller text": "Texto menor", "Bigger text": "Texto maior", "Chapters": "Capítulos", "Part {n}": "Parte {n}", "Show on TV": "Mostrar na TV", "On the TV": "Na TV", "Stop showing on TV": "Parar de mostrar na TV", "No TV found. Check that it is on the same Wi-Fi.": "Nenhuma TV encontrada. Confira se ela está no mesmo Wi-Fi.", "Previous page": "Página anterior", "Next page": "Próxima página", "Previous": "Anterior", "Next": "Próximo", "Play or pause": "Tocar ou pausar", "Open": "Abra"},
    ru: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Слишком много неверных попыток: ссылка заблокирована. Попросите отправителя прислать новую.", "This link is only for one person. Type your email address and a code will be sent to it.": "Эта ссылка только для одного человека. Введите адрес почты, и на него придёт код.", "Send me a code": "Прислать код", "Type the 6-digit code from the email.": "Введите 6-значный код из письма.", "This link is for someone else. Check the address you typed.": "Эта ссылка для другого человека. Проверьте введённый адрес.", "Too many codes asked for. Try again in an hour.": "Запрошено слишком много кодов. Попробуйте через час.", "The code could not be sent. Try again later.": "Не удалось отправить код. Попробуйте позже.", "Send a new code": "Прислать новый код", "A code was sent to {email}. It works for 15 minutes.": "Код отправлен на {email}. Он действует 15 минут.", "This code has expired. Tap Send a new code.": "Срок действия кода истёк. Нажмите «Прислать новый код».", "Wrong code. Check the email and try again.": "Неверный код. Проверьте письмо и попробуйте снова.", "Smaller text": "Мельче текст", "Bigger text": "Крупнее текст", "Chapters": "Главы", "Part {n}": "Часть {n}", "Show on TV": "Показать на телевизоре", "On the TV": "На телевизоре", "Stop showing on TV": "Перестать показывать на телевизоре", "No TV found. Check that it is on the same Wi-Fi.": "Телевизор не найден. Проверьте, что он в той же сети Wi-Fi.", "Previous page": "Предыдущая страница", "Next page": "Следующая страница", "Previous": "Назад", "Next": "Далее", "Play or pause": "Воспроизвести или пауза", "Open": "Откройте"},
    th: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "ลองผิดหลายครั้งเกินไป: ลิงก์นี้ถูกล็อกแล้ว ขอลิงก์ใหม่จากผู้ส่ง", "This link is only for one person. Type your email address and a code will be sent to it.": "ลิงก์นี้สำหรับคนเดียวเท่านั้น พิมพ์อีเมลของคุณ แล้วรหัสจะถูกส่งไปที่อีเมลนั้น", "Send me a code": "ส่งรหัสให้ฉัน", "Type the 6-digit code from the email.": "พิมพ์รหัส 6 หลักจากอีเมล", "This link is for someone else. Check the address you typed.": "ลิงก์นี้สำหรับคนอื่น ตรวจสอบอีเมลที่คุณพิมพ์", "Too many codes asked for. Try again in an hour.": "ขอรหัสบ่อยเกินไป ลองอีกครั้งในหนึ่งชั่วโมง", "The code could not be sent. Try again later.": "ส่งรหัสไม่ได้ ลองอีกครั้งภายหลัง", "Send a new code": "ส่งรหัสใหม่", "A code was sent to {email}. It works for 15 minutes.": "ส่งรหัสไปที่ {email} แล้ว ใช้ได้ 15 นาที", "This code has expired. Tap Send a new code.": "รหัสนี้หมดอายุแล้ว แตะ ส่งรหัสใหม่", "Wrong code. Check the email and try again.": "รหัสผิด ตรวจสอบอีเมลแล้วลองอีกครั้ง", "Smaller text": "ตัวอักษรเล็กลง", "Bigger text": "ตัวอักษรใหญ่ขึ้น", "Chapters": "สารบัญ", "Part {n}": "ส่วนที่ {n}", "Show on TV": "แสดงบนทีวี", "On the TV": "บนทีวี", "Stop showing on TV": "หยุดแสดงบนทีวี", "No TV found. Check that it is on the same Wi-Fi.": "ไม่พบทีวี ตรวจสอบว่าอยู่ใน Wi-Fi เดียวกัน", "Previous page": "หน้าก่อนหน้า", "Next page": "หน้าถัดไป", "Previous": "ก่อนหน้า", "Next": "ถัดไป", "Play or pause": "เล่นหรือหยุดชั่วคราว", "Open": "เปิด"},
    tr: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Çok fazla yanlış deneme: bu bağlantı kilitlendi. Gönderenden yeni bir bağlantı isteyin.", "This link is only for one person. Type your email address and a code will be sent to it.": "Bu bağlantı yalnızca bir kişi için. E-posta adresinizi yazın, ona bir kod gönderilecek.", "Send me a code": "Bana kod gönder", "Type the 6-digit code from the email.": "E-postadaki 6 haneli kodu yazın.", "This link is for someone else. Check the address you typed.": "Bu bağlantı başka biri için. Yazdığınız adresi kontrol edin.", "Too many codes asked for. Try again in an hour.": "Çok fazla kod istendi. Bir saat sonra tekrar deneyin.", "The code could not be sent. Try again later.": "Kod gönderilemedi. Daha sonra tekrar deneyin.", "Send a new code": "Yeni kod gönder", "A code was sent to {email}. It works for 15 minutes.": "{email} adresine bir kod gönderildi. 15 dakika geçerlidir.", "This code has expired. Tap Send a new code.": "Bu kodun süresi doldu. Yeni kod gönder'e dokunun.", "Wrong code. Check the email and try again.": "Yanlış kod. E-postayı kontrol edip tekrar deneyin.", "Smaller text": "Daha küçük yazı", "Bigger text": "Daha büyük yazı", "Chapters": "Bölümler", "Part {n}": "Parça {n}", "Show on TV": "TV'de göster", "On the TV": "TV'de", "Stop showing on TV": "TV'de göstermeyi durdur", "No TV found. Check that it is on the same Wi-Fi.": "TV bulunamadı. Aynı Wi-Fi'de olduğunu kontrol edin.", "Previous page": "Önceki sayfa", "Next page": "Sonraki sayfa", "Previous": "Önceki", "Next": "İleri", "Play or pause": "Oynat veya duraklat", "Open": "Açın:"},
    ur: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "بہت سی غلط کوششیں: یہ لنک بند ہو گیا ہے۔ بھیجنے والے سے نیا لنک مانگیں۔", "This link is only for one person. Type your email address and a code will be sent to it.": "یہ لنک صرف ایک شخص کے لیے ہے۔ اپنا ای میل پتا لکھیں، اس پر کوڈ بھیجا جائے گا۔", "Send me a code": "مجھے کوڈ بھیجیں", "Type the 6-digit code from the email.": "ای میل میں آیا 6 ہندسوں کا کوڈ لکھیں۔", "This link is for someone else. Check the address you typed.": "یہ لنک کسی اور کے لیے ہے۔ لکھا ہوا پتا چیک کریں۔", "Too many codes asked for. Try again in an hour.": "بہت زیادہ کوڈ مانگے گئے۔ ایک گھنٹے بعد دوبارہ کوشش کریں۔", "The code could not be sent. Try again later.": "کوڈ نہیں بھیجا جا سکا۔ بعد میں دوبارہ کوشش کریں۔", "Send a new code": "نیا کوڈ بھیجیں", "A code was sent to {email}. It works for 15 minutes.": "{email} پر کوڈ بھیج دیا گیا۔ یہ 15 منٹ چلتا ہے۔", "This code has expired. Tap Send a new code.": "اس کوڈ کی مدت ختم ہو گئی۔ نیا کوڈ بھیجیں پر ٹیپ کریں۔", "Wrong code. Check the email and try again.": "غلط کوڈ۔ ای میل چیک کر کے دوبارہ کوشش کریں۔", "Smaller text": "چھوٹا متن", "Bigger text": "بڑا متن", "Chapters": "ابواب", "Part {n}": "حصہ {n}", "Show on TV": "TV پر دکھائیں", "On the TV": "TV پر", "Stop showing on TV": "TV پر دکھانا بند کریں", "No TV found. Check that it is on the same Wi-Fi.": "کوئی TV نہیں ملا۔ دیکھیں کہ وہ اسی Wi-Fi پر ہے۔", "Previous page": "پچھلا صفحہ", "Next page": "اگلا صفحہ", "Previous": "پچھلی", "Next": "آگے", "Play or pause": "چلائیں یا روکیں", "Open": "براؤزر میں"},
    vi: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "Sai quá nhiều lần: liên kết này đã bị khóa. Hãy xin người gửi một liên kết mới.", "This link is only for one person. Type your email address and a code will be sent to it.": "Liên kết này chỉ dành cho một người. Nhập email của bạn và một mã sẽ được gửi tới đó.", "Send me a code": "Gửi mã cho tôi", "Type the 6-digit code from the email.": "Nhập mã 6 chữ số trong email.", "This link is for someone else. Check the address you typed.": "Liên kết này dành cho người khác. Kiểm tra địa chỉ bạn đã nhập.", "Too many codes asked for. Try again in an hour.": "Yêu cầu quá nhiều mã. Hãy thử lại sau một giờ.", "The code could not be sent. Try again later.": "Không gửi được mã. Hãy thử lại sau.", "Send a new code": "Gửi mã mới", "A code was sent to {email}. It works for 15 minutes.": "Đã gửi mã tới {email}. Mã có hiệu lực 15 phút.", "This code has expired. Tap Send a new code.": "Mã này đã hết hạn. Nhấn Gửi mã mới.", "Wrong code. Check the email and try again.": "Sai mã. Kiểm tra email và thử lại.", "Smaller text": "Chữ nhỏ hơn", "Bigger text": "Chữ to hơn", "Chapters": "Chương", "Part {n}": "Phần {n}", "Show on TV": "Hiện trên TV", "On the TV": "Trên TV", "Stop showing on TV": "Ngừng hiện trên TV", "No TV found. Check that it is on the same Wi-Fi.": "Không thấy TV nào. Kiểm tra xem TV có cùng Wi-Fi không.", "Previous page": "Trang trước", "Next page": "Trang sau", "Previous": "Trước", "Next": "Tiếp", "Play or pause": "Phát hoặc tạm dừng", "Open": "Mở"},
    zh: {"Too many wrong tries: this link is locked. Ask the sender for a new link.": "输错太多次：这个链接已被锁定。请让发送者给你一个新链接。", "This link is only for one person. Type your email address and a code will be sent to it.": "这个链接只给一个人。输入你的邮箱地址，验证码会发送到这个邮箱。", "Send me a code": "给我发验证码", "Type the 6-digit code from the email.": "输入邮件中的 6 位验证码。", "This link is for someone else. Check the address you typed.": "这个链接是给别人的。请检查你输入的地址。", "Too many codes asked for. Try again in an hour.": "请求验证码次数太多。请一小时后再试。", "The code could not be sent. Try again later.": "验证码发送失败。请稍后再试。", "Send a new code": "发送新验证码", "A code was sent to {email}. It works for 15 minutes.": "验证码已发送到 {email}，15 分钟内有效。", "This code has expired. Tap Send a new code.": "这个验证码已过期。请点“发送新验证码”。", "Wrong code. Check the email and try again.": "验证码错误。请检查邮件后再试。", "Smaller text": "字小一点", "Bigger text": "字大一点", "Chapters": "目录", "Part {n}": "第 {n} 部分", "Show on TV": "在电视上显示", "On the TV": "正在电视上播放", "Stop showing on TV": "停止在电视上显示", "No TV found. Check that it is on the same Wi-Fi.": "没找到电视。请确认它在同一个 Wi-Fi 上。", "Previous page": "上一页", "Next page": "下一页", "Previous": "上一张", "Next": "下一步", "Play or pause": "播放或暂停", "Open": "打开"},
  };
  for (const [code, strings] of Object.entries(WHO)) Object.assign(TEXT[code], strings);
  // Virus check, Play all, camera RAW and 3D previews (2026-12-17); m3d/m3d.js uses this t() too
  const X1217 = {
    ar: {"Virus check": "فحص الفيروسات", "Working out the fingerprint… {pct}%": "جارٍ حساب البصمة… {pct}%", "Download the files first, then check them here.": "نزّل الملفات أولًا، ثم افحصها هنا.", "Fingerprint (SHA-256):": "البصمة (SHA-256):", "Check on VirusTotal": "الفحص على VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "تُبحث هذه البصمة فقط على VirusTotal، وليس الملف أبدًا. \"غير موجود\" يعني أن أحدًا لم يفحص هذا الملف بالضبط هناك بعد: ولا يعني أنه آمن.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "صورة RAW من الكاميرا: هذه هي الصورة التي حفظتها الكاميرا داخلها. نزّل الملف للحصول على RAW الكامل.", "Shuffle": "عشوائي", "Play all ({n} songs)": "تشغيل الكل ({n} أغانٍ)", "Song {i} of {n}": "الأغنية {i} من {n}", "Pause": "إيقاف مؤقت", "Play": "تشغيل", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "نموذج ثلاثي الأبعاد: أدِره بإصبعك أو بالفأرة، وقرّب بإصبعين أو بعجلة الفأرة.", "Reset view": "إعادة العرض", "Turn by itself": "يدور وحده", "{n} triangles": "{n} مثلث"},
    bn: {"Virus check": "ভাইরাস চেক", "Working out the fingerprint… {pct}%": "ফিঙ্গারপ্রিন্ট বের করা হচ্ছে… {pct}%", "Download the files first, then check them here.": "আগে ফাইলগুলো ডাউনলোড করুন, তারপর এখানে চেক করুন।", "Fingerprint (SHA-256):": "ফিঙ্গারপ্রিন্ট (SHA-256):", "Check on VirusTotal": "VirusTotal-এ চেক করুন", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal-এ শুধু এই ফিঙ্গারপ্রিন্টটি খোঁজা হয়, ফাইলটি কখনো নয়। \"Not found\" মানে এই ঠিক ফাইলটি সেখানে এখনো কেউ চেক করেনি: এর মানে এই নয় যে এটি নিরাপদ।", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "ক্যামেরার RAW ছবি: এটি সেই ছবি যা ক্যামেরা এর ভেতরে সেভ করেছে। পুরো RAW পেতে ফাইলটি ডাউনলোড করুন।", "Shuffle": "এলোমেলো", "Play all ({n} songs)": "সব চালান ({n}টি গান)", "Song {i} of {n}": "গান {i} / {n}", "Pause": "বিরতি", "Play": "চালান", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D মডেল: আঙুল বা মাউস দিয়ে ঘোরান, দুই আঙুলে বা স্ক্রল করে জুম করুন।", "Reset view": "ভিউ রিসেট করুন", "Turn by itself": "নিজে নিজে ঘুরুক", "{n} triangles": "{n}টি ত্রিভুজ"},
    de: {"Virus check": "Virenprüfung", "Working out the fingerprint… {pct}%": "Fingerabdruck wird berechnet … {pct} %", "Download the files first, then check them here.": "Lade die Dateien zuerst herunter und prüfe sie dann hier.", "Fingerprint (SHA-256):": "Fingerabdruck (SHA-256):", "Check on VirusTotal": "Bei VirusTotal prüfen", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Nur dieser Fingerabdruck wird bei VirusTotal nachgeschlagen, nie die Datei. „Nicht gefunden“ heißt, dass diese genaue Datei dort noch niemand geprüft hat: Es heißt nicht, dass sie sicher ist.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Kamera-RAW-Foto: Das ist das Bild, das die Kamera darin gespeichert hat. Lade die Datei für das vollständige RAW herunter.", "Shuffle": "Zufällig", "Play all ({n} songs)": "Alle abspielen ({n} Songs)", "Song {i} of {n}": "Song {i} von {n}", "Pause": "Pause", "Play": "Abspielen", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D-Modell: Mit dem Finger oder der Maus drehen, mit zwei Fingern oder dem Mausrad zoomen.", "Reset view": "Ansicht zurücksetzen", "Turn by itself": "Von selbst drehen", "{n} triangles": "{n} Dreiecke"},
    es: {"Virus check": "Comprobar virus", "Working out the fingerprint… {pct}%": "Calculando la huella… {pct}%", "Download the files first, then check them here.": "Descarga primero los archivos y luego compruébalos aquí.", "Fingerprint (SHA-256):": "Huella (SHA-256):", "Check on VirusTotal": "Comprobar en VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Solo se busca esta huella en VirusTotal, nunca el archivo. \"No encontrado\" significa que nadie ha comprobado aún este archivo exacto allí: no significa que sea seguro.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Foto RAW de cámara: esta es la imagen que la cámara guardó dentro. Descarga el archivo para tener el RAW completo.", "Shuffle": "Aleatorio", "Play all ({n} songs)": "Reproducir todo ({n} canciones)", "Song {i} of {n}": "Canción {i} de {n}", "Pause": "Pausa", "Play": "Reproducir", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Modelo 3D: gíralo con el dedo o el ratón; pellizca o usa la rueda para hacer zoom.", "Reset view": "Restablecer vista", "Turn by itself": "Girar solo", "{n} triangles": "{n} triángulos"},
    fa: {"Virus check": "بررسی ویروس", "Working out the fingerprint… {pct}%": "در حال محاسبه اثر انگشت… {pct}٪", "Download the files first, then check them here.": "اول فایل‌ها را دانلود کنید، بعد اینجا بررسی‌شان کنید.", "Fingerprint (SHA-256):": "اثر انگشت (SHA-256):", "Check on VirusTotal": "بررسی در VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "فقط همین اثر انگشت در VirusTotal جستجو می‌شود، هرگز خود فایل. «پیدا نشد» یعنی هنوز کسی همین فایل را آنجا بررسی نکرده است: به معنای امن بودن آن نیست.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "عکس RAW دوربین: این تصویری است که دوربین درون آن ذخیره کرده است. برای RAW کامل، فایل را دانلود کنید.", "Shuffle": "درهم", "Play all ({n} songs)": "پخش همه ({n} آهنگ)", "Song {i} of {n}": "آهنگ {i} از {n}", "Pause": "مکث", "Play": "پخش", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "مدل سه‌بعدی: با انگشت یا ماوس بچرخانید، با دو انگشت یا چرخ ماوس بزرگ‌نمایی کنید.", "Reset view": "بازنشانی نما", "Turn by itself": "چرخش خودکار", "{n} triangles": "{n} مثلث"},
    fr: {"Virus check": "Analyse antivirus", "Working out the fingerprint… {pct}%": "Calcul de l'empreinte… {pct} %", "Download the files first, then check them here.": "Téléchargez d'abord les fichiers, puis vérifiez-les ici.", "Fingerprint (SHA-256):": "Empreinte (SHA-256) :", "Check on VirusTotal": "Vérifier sur VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Seule cette empreinte est recherchée sur VirusTotal, jamais le fichier. « Introuvable » veut dire que personne n'a encore vérifié ce fichier exact là-bas : cela ne veut pas dire qu'il est sûr.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Photo RAW d'appareil photo : voici l'image que l'appareil a enregistrée à l'intérieur. Téléchargez le fichier pour le RAW complet.", "Shuffle": "Aléatoire", "Play all ({n} songs)": "Tout lire ({n} morceaux)", "Song {i} of {n}": "Morceau {i} sur {n}", "Pause": "Pause", "Play": "Lecture", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Modèle 3D : tournez-le avec le doigt ou la souris, pincez ou utilisez la molette pour zoomer.", "Reset view": "Réinitialiser la vue", "Turn by itself": "Tourner tout seul", "{n} triangles": "{n} triangles"},
    hi: {"Virus check": "वायरस जाँच", "Working out the fingerprint… {pct}%": "फ़िंगरप्रिंट निकाला जा रहा है… {pct}%", "Download the files first, then check them here.": "पहले फ़ाइलें डाउनलोड करें, फिर यहाँ जाँचें।", "Fingerprint (SHA-256):": "फ़िंगरप्रिंट (SHA-256):", "Check on VirusTotal": "VirusTotal पर जाँचें", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal पर सिर्फ़ यह फ़िंगरप्रिंट खोजा जाता है, फ़ाइल कभी नहीं। \"Not found\" का मतलब है कि इस ठीक फ़ाइल को वहाँ अभी तक किसी ने नहीं जाँचा: इसका मतलब यह नहीं कि यह सुरक्षित है।", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "कैमरा RAW फ़ोटो: यह वह तस्वीर है जो कैमरे ने इसके अंदर सेव की थी। पूरी RAW के लिए फ़ाइल डाउनलोड करें।", "Shuffle": "शफ़ल", "Play all ({n} songs)": "सब चलाएँ ({n} गाने)", "Song {i} of {n}": "गाना {i} / {n}", "Pause": "रोकें", "Play": "चलाएँ", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D मॉडल: उंगली या माउस से घुमाएँ, दो उंगलियों या स्क्रॉल से ज़ूम करें।", "Reset view": "व्यू रीसेट करें", "Turn by itself": "अपने-आप घूमे", "{n} triangles": "{n} त्रिभुज"},
    id: {"Virus check": "Cek virus", "Working out the fingerprint… {pct}%": "Menghitung sidik jari… {pct}%", "Download the files first, then check them here.": "Unduh filenya dulu, lalu periksa di sini.", "Fingerprint (SHA-256):": "Sidik jari (SHA-256):", "Check on VirusTotal": "Periksa di VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Hanya sidik jari ini yang dicari di VirusTotal, tidak pernah filenya. \"Not found\" berarti belum ada yang memeriksa file persis ini di sana: bukan berarti file ini aman.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Foto RAW kamera: ini gambar yang disimpan kamera di dalamnya. Unduh file untuk RAW lengkapnya.", "Shuffle": "Acak", "Play all ({n} songs)": "Putar semua ({n} lagu)", "Song {i} of {n}": "Lagu {i} dari {n}", "Pause": "Jeda", "Play": "Putar", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Model 3D: putar dengan jari atau mouse, cubit atau gulir untuk zoom.", "Reset view": "Atur ulang tampilan", "Turn by itself": "Berputar sendiri", "{n} triangles": "{n} segitiga"},
    it: {"Virus check": "Controllo virus", "Working out the fingerprint… {pct}%": "Calcolo dell'impronta… {pct}%", "Download the files first, then check them here.": "Scarica prima i file, poi controllali qui.", "Fingerprint (SHA-256):": "Impronta (SHA-256):", "Check on VirusTotal": "Controlla su VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Su VirusTotal viene cercata solo questa impronta, mai il file. \"Non trovato\" significa che nessuno ha ancora controllato lì questo file esatto: non significa che sia sicuro.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Foto RAW della fotocamera: questa è l'immagine che la fotocamera ha salvato al suo interno. Scarica il file per il RAW completo.", "Shuffle": "Casuale", "Play all ({n} songs)": "Riproduci tutto ({n} brani)", "Song {i} of {n}": "Brano {i} di {n}", "Pause": "Pausa", "Play": "Riproduci", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Modello 3D: giralo con il dito o il mouse, pizzica o usa la rotellina per lo zoom.", "Reset view": "Ripristina vista", "Turn by itself": "Gira da solo", "{n} triangles": "{n} triangoli"},
    ja: {"Virus check": "ウイルスチェック", "Working out the fingerprint… {pct}%": "フィンガープリントを計算中… {pct}%", "Download the files first, then check them here.": "先にファイルをダウンロードしてから、ここでチェックしてください。", "Fingerprint (SHA-256):": "フィンガープリント (SHA-256):", "Check on VirusTotal": "VirusTotal でチェック", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal で調べるのはこのフィンガープリントだけで、ファイルそのものは送りません。「見つかりません」は、このファイルをまだ誰も調べていないという意味で、安全という意味ではありません。", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "カメラの RAW 写真: カメラが中に保存した画像です。RAW そのものはファイルをダウンロードしてください。", "Shuffle": "シャッフル", "Play all ({n} songs)": "すべて再生（{n} 曲）", "Song {i} of {n}": "{n} 曲中 {i} 曲目", "Pause": "一時停止", "Play": "再生", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D モデル: 指やマウスで回し、ピンチやスクロールで拡大縮小します。", "Reset view": "表示をリセット", "Turn by itself": "自動で回転", "{n} triangles": "{n} 個の三角形"},
    ko: {"Virus check": "바이러스 검사", "Working out the fingerprint… {pct}%": "지문 계산 중… {pct}%", "Download the files first, then check them here.": "먼저 파일을 다운로드한 다음 여기서 검사하세요.", "Fingerprint (SHA-256):": "지문 (SHA-256):", "Check on VirusTotal": "VirusTotal에서 검사", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal에서는 이 지문만 찾아보며 파일은 절대 보내지 않습니다. \"찾을 수 없음\"은 아직 아무도 이 파일을 그곳에서 검사하지 않았다는 뜻이며 안전하다는 뜻이 아닙니다.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "카메라 RAW 사진: 카메라가 안에 저장한 이미지입니다. RAW 전체는 파일을 다운로드하세요.", "Shuffle": "셔플", "Play all ({n} songs)": "모두 재생 ({n}곡)", "Song {i} of {n}": "{n}곡 중 {i}번째", "Pause": "일시정지", "Play": "재생", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D 모델: 손가락이나 마우스로 돌리고, 두 손가락이나 휠로 확대/축소하세요.", "Reset view": "보기 초기화", "Turn by itself": "자동 회전", "{n} triangles": "삼각형 {n}개"},
    pl: {"Virus check": "Sprawdź wirusy", "Working out the fingerprint… {pct}%": "Obliczanie odcisku… {pct}%", "Download the files first, then check them here.": "Najpierw pobierz pliki, potem sprawdź je tutaj.", "Fingerprint (SHA-256):": "Odcisk (SHA-256):", "Check on VirusTotal": "Sprawdź w VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "W VirusTotal wyszukiwany jest tylko ten odcisk, nigdy plik. „Nie znaleziono” oznacza, że nikt jeszcze nie sprawdził tam tego pliku: nie oznacza, że jest bezpieczny.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Zdjęcie RAW z aparatu: to obraz, który aparat zapisał w środku. Pobierz plik, aby mieć pełny RAW.", "Shuffle": "Losowo", "Play all ({n} songs)": "Odtwórz wszystko ({n} utworów)", "Song {i} of {n}": "Utwór {i} z {n}", "Pause": "Pauza", "Play": "Odtwórz", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Model 3D: obracaj palcem lub myszą, przybliżaj szczypaniem lub kółkiem.", "Reset view": "Resetuj widok", "Turn by itself": "Obracaj samo", "{n} triangles": "{n} trójkątów"},
    pt: {"Virus check": "Verificar vírus", "Working out the fingerprint… {pct}%": "Calculando a impressão digital… {pct}%", "Download the files first, then check them here.": "Baixe os arquivos primeiro e depois verifique-os aqui.", "Fingerprint (SHA-256):": "Impressão digital (SHA-256):", "Check on VirusTotal": "Verificar no VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Só esta impressão digital é procurada no VirusTotal, nunca o arquivo. \"Não encontrado\" quer dizer que ninguém verificou ainda este arquivo exato lá: não quer dizer que ele é seguro.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Foto RAW de câmera: esta é a imagem que a câmera guardou dentro dela. Baixe o arquivo para ter o RAW completo.", "Shuffle": "Aleatório", "Play all ({n} songs)": "Tocar tudo ({n} músicas)", "Song {i} of {n}": "Música {i} de {n}", "Pause": "Pausar", "Play": "Tocar", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Modelo 3D: gire com o dedo ou o mouse, faça pinça ou role para dar zoom.", "Reset view": "Redefinir vista", "Turn by itself": "Girar sozinho", "{n} triangles": "{n} triângulos"},
    ru: {"Virus check": "Проверка на вирусы", "Working out the fingerprint… {pct}%": "Вычисление отпечатка… {pct}%", "Download the files first, then check them here.": "Сначала скачайте файлы, затем проверьте их здесь.", "Fingerprint (SHA-256):": "Отпечаток (SHA-256):", "Check on VirusTotal": "Проверить на VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "На VirusTotal ищется только этот отпечаток, никогда сам файл. «Не найдено» значит, что этот файл там ещё никто не проверял: это не значит, что он безопасен.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "RAW-фото с камеры: это изображение, которое камера сохранила внутри. Скачайте файл, чтобы получить полный RAW.", "Shuffle": "Перемешать", "Play all ({n} songs)": "Воспроизвести всё ({n} песен)", "Song {i} of {n}": "Песня {i} из {n}", "Pause": "Пауза", "Play": "Воспроизвести", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D-модель: вращайте пальцем или мышью, масштабируйте щипком или колёсиком.", "Reset view": "Сбросить вид", "Turn by itself": "Вращать само", "{n} triangles": "{n} треугольников"},
    th: {"Virus check": "ตรวจไวรัส", "Working out the fingerprint… {pct}%": "กำลังคำนวณลายนิ้วมือ… {pct}%", "Download the files first, then check them here.": "ดาวน์โหลดไฟล์ก่อน แล้วค่อยตรวจที่นี่", "Fingerprint (SHA-256):": "ลายนิ้วมือ (SHA-256):", "Check on VirusTotal": "ตรวจบน VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal จะค้นหาเฉพาะลายนิ้วมือนี้ ไม่ใช่ตัวไฟล์ \"ไม่พบ\" หมายความว่ายังไม่มีใครตรวจไฟล์นี้ที่นั่น: ไม่ได้หมายความว่าปลอดภัย", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "รูป RAW จากกล้อง: นี่คือภาพที่กล้องบันทึกไว้ข้างใน ดาวน์โหลดไฟล์เพื่อได้ RAW เต็ม", "Shuffle": "สุ่ม", "Play all ({n} songs)": "เล่นทั้งหมด ({n} เพลง)", "Song {i} of {n}": "เพลงที่ {i} จาก {n}", "Pause": "หยุดชั่วคราว", "Play": "เล่น", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "โมเดล 3 มิติ: หมุนด้วยนิ้วหรือเมาส์ บีบนิ้วหรือเลื่อนลูกกลิ้งเพื่อซูม", "Reset view": "รีเซ็ตมุมมอง", "Turn by itself": "หมุนเอง", "{n} triangles": "{n} สามเหลี่ยม"},
    tr: {"Virus check": "Virüs kontrolü", "Working out the fingerprint… {pct}%": "Parmak izi hesaplanıyor… %{pct}", "Download the files first, then check them here.": "Önce dosyaları indirin, sonra burada kontrol edin.", "Fingerprint (SHA-256):": "Parmak izi (SHA-256):", "Check on VirusTotal": "VirusTotal'da kontrol et", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal'da yalnızca bu parmak izi aranır, dosya asla gönderilmez. \"Bulunamadı\", bu dosyayı orada henüz kimsenin kontrol etmediği anlamına gelir: güvenli olduğu anlamına gelmez.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Kamera RAW fotoğrafı: bu, kameranın içine kaydettiği resim. Tam RAW için dosyayı indirin.", "Shuffle": "Karıştır", "Play all ({n} songs)": "Hepsini çal ({n} şarkı)", "Song {i} of {n}": "Şarkı {i} / {n}", "Pause": "Duraklat", "Play": "Çal", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D model: parmağınızla veya fareyle çevirin, yakınlaştırmak için iki parmakla sıkıştırın ya da kaydırın.", "Reset view": "Görünümü sıfırla", "Turn by itself": "Kendi kendine dönsün", "{n} triangles": "{n} üçgen"},
    ur: {"Virus check": "وائرس کی جانچ", "Working out the fingerprint… {pct}%": "فنگر پرنٹ نکالا جا رہا ہے… {pct}%", "Download the files first, then check them here.": "پہلے فائلیں ڈاؤن لوڈ کریں، پھر یہاں جانچیں۔", "Fingerprint (SHA-256):": "فنگر پرنٹ (SHA-256):", "Check on VirusTotal": "VirusTotal پر جانچیں", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "VirusTotal پر صرف یہ فنگر پرنٹ تلاش کیا جاتا ہے، فائل کبھی نہیں۔ \"Not found\" کا مطلب ہے کہ اس بالکل اسی فائل کو وہاں ابھی تک کسی نے نہیں جانچا: اس کا مطلب یہ نہیں کہ یہ محفوظ ہے۔", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "کیمرے کی RAW تصویر: یہ وہ تصویر ہے جو کیمرے نے اس کے اندر محفوظ کی تھی۔ پوری RAW کے لیے فائل ڈاؤن لوڈ کریں۔", "Shuffle": "بے ترتیب", "Play all ({n} songs)": "سب چلائیں ({n} گانے)", "Song {i} of {n}": "گانا {i} از {n}", "Pause": "روکیں", "Play": "چلائیں", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D ماڈل: انگلی یا ماؤس سے گھمائیں، دو انگلیوں یا اسکرول سے زوم کریں۔", "Reset view": "منظر دوبارہ ترتیب دیں", "Turn by itself": "خود گھومے", "{n} triangles": "{n} مثلث"},
    vi: {"Virus check": "Kiểm tra virus", "Working out the fingerprint… {pct}%": "Đang tính dấu vân tay… {pct}%", "Download the files first, then check them here.": "Hãy tải tệp về trước, rồi kiểm tra ở đây.", "Fingerprint (SHA-256):": "Dấu vân tay (SHA-256):", "Check on VirusTotal": "Kiểm tra trên VirusTotal", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "Chỉ dấu vân tay này được tra trên VirusTotal, không bao giờ là tệp. \"Không tìm thấy\" nghĩa là chưa ai kiểm tra đúng tệp này ở đó: không có nghĩa là nó an toàn.", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "Ảnh RAW máy ảnh: đây là ảnh máy ảnh lưu bên trong. Tải tệp về để có RAW đầy đủ.", "Shuffle": "Trộn bài", "Play all ({n} songs)": "Phát tất cả ({n} bài)", "Song {i} of {n}": "Bài {i} / {n}", "Pause": "Tạm dừng", "Play": "Phát", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "Mô hình 3D: xoay bằng ngón tay hoặc chuột, chụm hai ngón hoặc cuộn để thu phóng.", "Reset view": "Đặt lại góc nhìn", "Turn by itself": "Tự xoay", "{n} triangles": "{n} tam giác"},
    zh: {"Virus check": "病毒检查", "Working out the fingerprint… {pct}%": "正在计算指纹… {pct}%", "Download the files first, then check them here.": "请先下载文件，再在这里检查。", "Fingerprint (SHA-256):": "指纹 (SHA-256)：", "Check on VirusTotal": "在 VirusTotal 检查", "Only this fingerprint is looked up on VirusTotal, never the file. \"Not found\" means nobody checked this exact file there yet: it doesn't mean it is safe.": "在 VirusTotal 上只查这个指纹，从不发送文件。“未找到”表示还没有人在那里检查过这个文件：不代表它是安全的。", "Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.": "相机 RAW 照片：这是相机存在文件里的图片。下载文件可获得完整的 RAW。", "Shuffle": "随机播放", "Play all ({n} songs)": "全部播放（{n} 首）", "Song {i} of {n}": "第 {i} 首，共 {n} 首", "Pause": "暂停", "Play": "播放", "3D model: turn it with your finger or the mouse, pinch or scroll to zoom.": "3D 模型：用手指或鼠标转动，双指捏合或滚轮缩放。", "Reset view": "重置视图", "Turn by itself": "自动旋转", "{n} triangles": "{n} 个三角形"},
  };
  for (const [code, strings] of Object.entries(X1217)) Object.assign(TEXT[code], strings);
  // 2026-12-19: a paused link, and Save to Photos on iPhone
  const X1219 = {
    ar: {"The sender paused this link for now. Try again later.": "أوقف المرسل هذا الرابط مؤقتًا. حاول لاحقًا.", "Save to Photos": "احفظ في الصور", "Save the next {n}": "احفظ الـ {n} التالية", "Saved to Photos ✓": "حُفظت في الصور ✓", "Tap a file to save it.": "اضغط على ملف لحفظه."},
    bn: {"The sender paused this link for now. Try again later.": "প্রেরক এই লিংকটি আপাতত থামিয়েছেন। পরে আবার চেষ্টা করুন।", "Save to Photos": "Photos-এ সেভ করুন", "Save the next {n}": "পরের {n}টি সেভ করুন", "Saved to Photos ✓": "Photos-এ সেভ হয়েছে ✓", "Tap a file to save it.": "সেভ করতে একটি ফাইলে ট্যাপ করুন।"},
    de: {"The sender paused this link for now. Try again later.": "Der Absender hat diesen Link pausiert. Versuche es später noch einmal.", "Save to Photos": "In Fotos sichern", "Save the next {n}": "Die nächsten {n} sichern", "Saved to Photos ✓": "In Fotos gesichert ✓", "Tap a file to save it.": "Tippe auf eine Datei, um sie zu speichern."},
    es: {"The sender paused this link for now. Try again later.": "Quien lo envió ha pausado este enlace. Vuelve a intentarlo más tarde.", "Save to Photos": "Guardar en Fotos", "Save the next {n}": "Guardar los {n} siguientes", "Saved to Photos ✓": "Guardado en Fotos ✓", "Tap a file to save it.": "Toca un archivo para guardarlo."},
    fa: {"The sender paused this link for now. Try again later.": "فرستنده این لینک را فعلاً متوقف کرده است. بعداً دوباره امتحان کنید.", "Save to Photos": "ذخیره در Photos", "Save the next {n}": "ذخیره‌ی {n} تای بعدی", "Saved to Photos ✓": "در Photos ذخیره شد ✓", "Tap a file to save it.": "برای ذخیره روی یک فایل بزنید."},
    fr: {"The sender paused this link for now. Try again later.": "L'expéditeur a mis ce lien en pause. Réessayez plus tard.", "Save to Photos": "Enregistrer dans Photos", "Save the next {n}": "Enregistrer les {n} suivants", "Saved to Photos ✓": "Enregistré dans Photos ✓", "Tap a file to save it.": "Touchez un fichier pour l'enregistrer."},
    hi: {"The sender paused this link for now. Try again later.": "भेजने वाले ने यह लिंक अभी रोक दिया है। बाद में फिर कोशिश करें।", "Save to Photos": "Photos में सेव करें", "Save the next {n}": "अगली {n} सेव करें", "Saved to Photos ✓": "Photos में सेव हो गईं ✓", "Tap a file to save it.": "सेव करने के लिए किसी फ़ाइल पर टैप करें।"},
    id: {"The sender paused this link for now. Try again later.": "Pengirim menjeda tautan ini untuk sementara. Coba lagi nanti.", "Save to Photos": "Simpan ke Foto", "Save the next {n}": "Simpan {n} berikutnya", "Saved to Photos ✓": "Tersimpan di Foto ✓", "Tap a file to save it.": "Ketuk file untuk menyimpannya."},
    it: {"The sender paused this link for now. Try again later.": "Il mittente ha messo in pausa questo link. Riprova più tardi.", "Save to Photos": "Salva in Foto", "Save the next {n}": "Salva i prossimi {n}", "Saved to Photos ✓": "Salvato in Foto ✓", "Tap a file to save it.": "Tocca un file per salvarlo."},
    ja: {"The sender paused this link for now. Try again later.": "送信者がこのリンクを一時停止しています。あとでもう一度お試しください。", "Save to Photos": "写真に保存", "Save the next {n}": "次の {n} 件を保存", "Saved to Photos ✓": "写真に保存しました ✓", "Tap a file to save it.": "ファイルをタップして保存します。"},
    ko: {"The sender paused this link for now. Try again later.": "보낸 사람이 이 링크를 잠시 중지했습니다. 나중에 다시 시도하세요.", "Save to Photos": "사진에 저장", "Save the next {n}": "다음 {n}개 저장", "Saved to Photos ✓": "사진에 저장됨 ✓", "Tap a file to save it.": "파일을 눌러 저장하세요."},
    pl: {"The sender paused this link for now. Try again later.": "Nadawca wstrzymał ten link. Spróbuj później.", "Save to Photos": "Zapisz w Zdjęciach", "Save the next {n}": "Zapisz następne {n}", "Saved to Photos ✓": "Zapisano w Zdjęciach ✓", "Tap a file to save it.": "Stuknij plik, aby go zapisać."},
    pt: {"The sender paused this link for now. Try again later.": "Quem enviou pausou este link por enquanto. Tente mais tarde.", "Save to Photos": "Salvar em Fotos", "Save the next {n}": "Salvar os próximos {n}", "Saved to Photos ✓": "Salvo em Fotos ✓", "Tap a file to save it.": "Toque em um arquivo para salvá-lo."},
    ru: {"The sender paused this link for now. Try again later.": "Отправитель приостановил эту ссылку. Попробуйте позже.", "Save to Photos": "Сохранить в Фото", "Save the next {n}": "Сохранить следующие {n}", "Saved to Photos ✓": "Сохранено в Фото ✓", "Tap a file to save it.": "Нажмите на файл, чтобы сохранить его."},
    th: {"The sender paused this link for now. Try again later.": "ผู้ส่งหยุดลิงก์นี้ไว้ชั่วคราว ลองใหม่ภายหลัง", "Save to Photos": "บันทึกลงรูปภาพ", "Save the next {n}": "บันทึก {n} รายการถัดไป", "Saved to Photos ✓": "บันทึกลงรูปภาพแล้ว ✓", "Tap a file to save it.": "แตะไฟล์เพื่อบันทึก"},
    tr: {"The sender paused this link for now. Try again later.": "Gönderen bu bağlantıyı şimdilik duraklattı. Daha sonra tekrar deneyin.", "Save to Photos": "Fotoğraflar'a kaydet", "Save the next {n}": "Sonraki {n} tanesini kaydet", "Saved to Photos ✓": "Fotoğraflar'a kaydedildi ✓", "Tap a file to save it.": "Kaydetmek için bir dosyaya dokunun."},
    ur: {"The sender paused this link for now. Try again later.": "بھیجنے والے نے یہ لنک فی الحال روک دیا ہے۔ بعد میں دوبارہ کوشش کریں۔", "Save to Photos": "Photos میں محفوظ کریں", "Save the next {n}": "اگلی {n} محفوظ کریں", "Saved to Photos ✓": "Photos میں محفوظ ہو گئیں ✓", "Tap a file to save it.": "محفوظ کرنے کے لیے کسی فائل پر ٹیپ کریں۔"},
    vi: {"The sender paused this link for now. Try again later.": "Người gửi đang tạm dừng liên kết này. Hãy thử lại sau.", "Save to Photos": "Lưu vào Ảnh", "Save the next {n}": "Lưu {n} tệp tiếp theo", "Saved to Photos ✓": "Đã lưu vào Ảnh ✓", "Tap a file to save it.": "Chạm vào một tệp để lưu."},
    zh: {"The sender paused this link for now. Try again later.": "发送者暂时暂停了此链接。请稍后再试。", "Save to Photos": "存储到照片", "Save the next {n}": "存储接下来的 {n} 个", "Saved to Photos ✓": "已存储到照片 ✓", "Tap a file to save it.": "点按文件即可保存。"},
  };
  for (const [code, strings] of Object.entries(X1219)) Object.assign(TEXT[code], strings);
  // Viewer next / previous (2026-12-20)
  const X1220 = {
    ar: {"Previous": "السابق", "Next": "التالي"},
    bn: {"Previous": "আগের", "Next": "পরের"},
    de: {"Previous": "Zurück", "Next": "Weiter"},
    es: {"Previous": "Anterior", "Next": "Siguiente"},
    fa: {"Previous": "قبلی", "Next": "بعدی"},
    fr: {"Previous": "Précédent", "Next": "Suivant"},
    hi: {"Previous": "पिछला", "Next": "अगला"},
    id: {"Previous": "Sebelumnya", "Next": "Berikutnya"},
    it: {"Previous": "Precedente", "Next": "Successivo"},
    ja: {"Previous": "前へ", "Next": "次へ"},
    ko: {"Previous": "이전", "Next": "다음"},
    pl: {"Previous": "Poprzedni", "Next": "Następny"},
    pt: {"Previous": "Anterior", "Next": "Seguinte"},
    ru: {"Previous": "Назад", "Next": "Далее"},
    th: {"Previous": "ก่อนหน้า", "Next": "ถัดไป"},
    tr: {"Previous": "Önceki", "Next": "Sonraki"},
    ur: {"Previous": "پچھلا", "Next": "اگلا"},
    vi: {"Previous": "Trước", "Next": "Tiếp"},
    zh: {"Previous": "上一个", "Next": "下一个"},
  };
  for (const [code, strings] of Object.entries(X1220)) Object.assign(TEXT[code], strings);
  let lang = 'en';
  try { lang = localStorage.getItem('omnibeam-lang') || ''; } catch {}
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
    document.title = `${t('Files shared with you')} | OmniBeam`;
    const home = `/${lang}/`;
    for (const a of document.querySelectorAll('a[href="/"]')) a.href = home;
  }

  const $ = (s) => document.querySelector(s);
  const status = (text) => { $('#drop-status').textContent = text; };
  const formatSize = (n) => {
    if (n < 1024) return n + ' B';
    const u = ['KB', 'MB', 'GB'];
    let i = -1;
    do { n /= 1024; i++; } while (n >= 1024 && i < u.length - 1);
    return n.toFixed(n < 10 ? 1 : 0) + ' ' + u[i];
  };
  const fromB64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const ivFor = (n, meta = false) => {
    const v = new Uint8Array(12);
    v[0] = meta ? 1 : 0;
    new DataView(v.buffer).setUint32(8, n);
    return v;
  };
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/i.test(navigator.userAgent);
  $('#drop-view-close').setAttribute('aria-label', t('Close'));

  const id = location.pathname.split('/').pop();
  const keyText = location.hash.slice(1);
  let key, info, files;
  let offsets = []; // where each file starts in the data (the files are one after the other)
  let saved = null; // after the download: one Blob per file
  let note = false; // a secret note (drop.js): text shown here once, then gone from the server
  let vmsg = false; // a video message with the sender's face (record.js, 2026-12-13): it plays at the top
  let folder = ''; // the name of a folder shared whole (drop.js), its files named "folder/sub/file"
  const baseName = (n) => String(n).split('/').pop() || 'file';
  let pinHeader = {}; // { 'X-Drop-Pin': proof } once the right PIN was typed (links with a PIN)
  const b64u = (buf) => {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  // Same as pinProof in drop.js: the server only ever sees this, never the PIN
  const pinProof = async (pin) => b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`omnibeam-pin:${pin}:${keyText}`)));
  // Ask for the PIN (or password: any 4 to 32 characters); resolves with the answer to the first request that it unlocked
  function askPin(first) {
    const form = $('#drop-pin');
    const input = $('#drop-pin-input');
    form.hidden = false;
    status(first.status === 423 ? t('Too many wrong PINs: this link is locked. Ask the sender for a new link.') : '');
    if (first.status === 423) { form.hidden = true; return Promise.resolve(null); }
    input.focus();
    return new Promise((resolve) => {
      form.onsubmit = async (e) => {
        e.preventDefault();
        const pin = input.value;
        if (pin.length < 4 || pin.length > 32) return status(t('The PIN or password has 4 to 32 characters.'));
        const header = { ...pinHeader, 'X-Drop-Pin': await pinProof(pin) };
        const r = await fetch(`/api/drop/${id}`, { cache: 'no-store', headers: header }).catch(() => null);
        if (!r) return status(t('Download failed. Check the connection and try again.'));
        if (r.ok) { pinHeader = header; form.hidden = true; return resolve(r); }
        const body = await r.json().catch(() => ({}));
        if (r.status === 423) { form.hidden = true; status(t('Too many wrong PINs: this link is locked. Ask the sender for a new link.')); return resolve(null); }
        if (r.status === 403) { input.value = ''; input.focus(); return status(t('Wrong PIN. {n} tries left.', { n: body.left ?? '?' })); }
        status(t('This link has expired or was deleted.'));
        form.hidden = true;
        resolve(null);
      };
    });
  }

  // Only one person can open it (2026-12-15): their email address, then the 6-digit code emailed to it. Resolves with
  // the answer to the first request that the code unlocked, or null.
  function askWho(first) {
    if (first.status === 423) { status(t('Too many wrong tries: this link is locked. Ask the sender for a new link.')); return Promise.resolve(null); }
    let form = $('#drop-who');
    if (!form) {
      form = document.createElement('form');
      form.className = 'drop-pin';
      form.id = 'drop-who';
      form.innerHTML = `<label for="drop-who-email"></label><input id="drop-who-email" type="email" autocomplete="email" maxlength="254" dir="ltr" required>
        <button type="submit" class="btn" data-who="send"></button>
        <label for="drop-who-code" hidden></label><input id="drop-who-code" type="text" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" hidden>
        <button type="button" class="btn" data-who="check" hidden></button>`;
      $('#drop-pin').after(form);
      $('label[for=drop-who-email]', form).textContent = t('This link is only for one person. Type your email address and a code will be sent to it.');
      $('[data-who=send]', form).textContent = t('Send me a code');
      $('label[for=drop-who-code]', form).textContent = t('Type the 6-digit code from the email.');
      $('[data-who=check]', form).textContent = t('Open');
    }
    form.hidden = false;
    status('');
    $('#drop-who-email', form).focus();
    const lock = () => { form.hidden = true; status(t('Too many wrong tries: this link is locked. Ask the sender for a new link.')); };
    return new Promise((resolve) => {
      const post = (body) => fetch(`/api/drop/${id}/who`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
      form.onsubmit = async (e) => {
        e.preventDefault();
        const email = $('#drop-who-email', form).value.trim();
        if (!email) return;
        $('[data-who=send]', form).disabled = true;
        const r = await post({ act: 'send', email, lang });
        $('[data-who=send]', form).disabled = false;
        if (!r) return status(t('Download failed. Check the connection and try again.'));
        if (r.status === 423) { lock(); return resolve(null); }
        if (r.status === 403) return status(t('This link is for someone else. Check the address you typed.'));
        if (r.status === 429) return status(t('Too many codes asked for. Try again in an hour.'));
        if (!r.ok) return status(t('The code could not be sent. Try again later.'));
        for (const el of form.querySelectorAll('[for=drop-who-code], #drop-who-code, [data-who=check]')) el.hidden = false;
        $('[data-who=send]', form).textContent = t('Send a new code');
        status(t('A code was sent to {email}. It works for 15 minutes.', { email }));
        $('#drop-who-code', form).focus();
      };
      const check = async () => {
        const code = $('#drop-who-code', form).value.replace(/\D/g, '');
        if (code.length !== 6) return status(t('Type the 6-digit code from the email.'));
        const r = await post({ act: 'check', code });
        if (!r) return status(t('Download failed. Check the connection and try again.'));
        if (r.status === 423) { lock(); return resolve(null); }
        if (r.status === 410) return status(t('This code has expired. Tap Send a new code.'));
        if (!r.ok) { $('#drop-who-code', form).value = ''; return status(t('Wrong code. Check the email and try again.')); }
        const { session } = await r.json().catch(() => ({}));
        if (!session) return status(t('Download failed. Check the connection and try again.'));
        pinHeader = { ...pinHeader, 'X-Drop-Who': session };
        form.hidden = true;
        status('');
        resolve(await fetch(`/api/drop/${id}`, { cache: 'no-store', headers: pinHeader }).catch(() => null));
      };
      $('[data-who=check]', form).onclick = check;
      $('#drop-who-code', form).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } };
    });
  }

  // ---- What each file is: an icon, a type label, and whether this browser can show it here ----
  const RAW_EXT = /^(cr2|cr3|crw|nef|nrw|arw|sr2|srf|dng|raf|orf|rw2|pef|srw|rwl|x3f|3fr|erf|kdc|mrw|mos|iiq)$/;
  const ext = (name) => (/\.([A-Za-z0-9]{1,8})$/.exec(name) || [])[1]?.toLowerCase() || '';
  function kindOf(f) {
    const type = (f.type || '').toLowerCase();
    const e = ext(f.name);
    // Camera RAW photos and 3D models (2026-12-17): raw.js and m3d/m3d.js show them
    if (RAW_EXT.test(e)) return 'raw';
    if (/^(stl|obj|glb|gltf|ply|3mf|fbx)$/.test(e)) return 'model';
    if (/^image\/(jpeg|png|gif|webp|avif|bmp|svg\+xml)$/.test(type) || /^(jpe?g|png|gif|webp|avif|bmp)$/.test(e)) return 'image';
    if ((type === 'image/heic' || type === 'image/heif' || /^hei[cf]$/.test(e)) && isIOS) return 'image'; // only Safari shows HEIC
    // iPhone photos on other browsers (2026-12-19): turned into a JPG on this device by heic.js to be shown
    if (type === 'image/heic' || type === 'image/heif' || /^hei[cf]$/.test(e)) return 'heic';
    if (type.startsWith('image/')) return 'photo';
    if (type.startsWith('video/') || /^(mp4|m4v|mov|webm|mkv|avi|3gp)$/.test(e)) return /^(mp4|m4v|mov|webm)$/.test(e) || /^video\/(mp4|webm|quicktime)$/.test(type) ? 'video' : 'movie';
    if (type.startsWith('audio/') || /^(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/.test(e)) return 'audio';
    if (type === 'application/pdf' || e === 'pdf') return 'pdf';
    if (type.startsWith('text/') || /^(txt|md|csv|json|log|xml|ya?ml|ini|js|ts|py|c|cpp|h|java|go|rs|rb|php|sh|css|html?|srt|vtt)$/.test(e) || type === 'application/json') return 'text';
    if (e === 'epub' || type === 'application/epub+zip') return 'epub';
    if (/^(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(e) || /zip|compressed|x-tar/.test(type)) return 'archive';
    if (/^(apk|exe|msi|dmg|pkg|deb|rpm|appimage|ipa)$/.test(e)) return 'app';
    // Word and Excel files (not the old .doc and .xls): a preview made here (office.js)
    if (e === 'xlsx' || /spreadsheetml\.sheet/.test(type)) return 'xlsx';
    if (e === 'docx' || /wordprocessingml\.document/.test(type)) return 'docx';
    if (e === 'pptx' || /presentationml\.presentation/.test(type)) return 'pptx'; // slides drawn by office.js (2026-12-18)
    if (/^(xlsx?|ods|numbers)$/.test(e) || /sheet|excel/.test(type)) return 'sheet';
    if (/^(pptx?|odp|key)$/.test(e) || /presentation|powerpoint/.test(type)) return 'slides';
    if (/^(docx?|odt|rtf|pages)$/.test(e) || /word|opendocument\.text/.test(type)) return 'doc';
    return 'file';
  }
  const ICON = { raw: '📷', heic: '🖼️', model: '🧊', epub: '📖', image: '🖼️', photo: '🖼️', video: '🎬', movie: '🎬', audio: '🎵', pdf: '📕', text: '📝', archive: '🗜️', app: '📦', sheet: '📊', slides: '📽️', doc: '📄', docx: '📄', xlsx: '📊', pptx: '📽️', file: '📁' };
  // The largest file each kind may be to preview before the whole download (it is fetched and decrypted in memory:
  // phones, iPhones above all, have little)
  const MB = 1048576;
  function previewMax(kind) {
    if (kind === 'image' || kind === 'heic') return 25 * MB;
    if (kind === 'raw') return (isIOS ? 60 : 160) * MB;
    if (kind === 'model') return typeof WebGLRenderingContext === 'function' ? (isIOS ? 60 : 150) * MB : 0;
    if (kind === 'video' || kind === 'audio') return (isIOS ? 60 : 150) * MB;
    if (kind === 'pdf') return isAndroid ? 0 : 30 * MB; // Chrome on Android can't show a PDF inside a page
    if (kind === 'text') return Infinity; // only its start is shown
    if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx') return typeof DecompressionStream === 'function' ? (kind === 'pptx' ? 60 : 25) * MB : 0;
    if (kind === 'epub') return typeof DecompressionStream === 'function' ? (isIOS ? 40 : 100) * MB : 0;
    return 0;
  }
  const canShow = (kind) => previewMax(kind) > 0;
  // Parts of a link without a download limit can be fetched one file at a time (not counted as a download)
  const partsOk = () => !info.max && !info.once;

  // ---- Reading the encrypted data: part by part as it arrives, so it never sits in memory twice ----
  const partLen = (k) => Math.min(info.part, info.size - k * info.part) + 16;
  // Decrypts the parts from `first` in the response body, in order; onPart(plain bytes, part number). Returns how many
  // plain bytes there were. onRead(bytes so far) for the progress bar.
  async function readParts(r, first, last, onPart, onRead) {
    const reader = r.body.getReader();
    let pending = new Uint8Array(0);
    let n = first;
    let done = 0;
    for (;;) {
      const { value, done: end } = await reader.read();
      if (value) {
        const merged = new Uint8Array(pending.length + value.length);
        merged.set(pending);
        merged.set(value, pending.length);
        pending = merged;
        while (n <= last && pending.length >= partLen(n)) {
          const len = partLen(n);
          const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivFor(n) }, key, pending.subarray(0, len)));
          onPart(plain, n);
          pending = pending.slice(len);
          done += len - 16;
          n++;
        }
        onRead?.(done + pending.length);
      }
      if (end) break;
    }
    return done;
  }
  // One file (or its first `limit` bytes) of a link without a download limit, before the whole download
  async function fetchOne(i, limit = Infinity) {
    const f = files[i];
    const start = offsets[i];
    const end = start + Math.max(1, Math.min(f.size, limit)); // plain bytes [start, end)
    const first = Math.floor(start / info.part);
    const last = Math.floor((end - 1) / info.part);
    const from = first * (info.part + 16);
    const to = last * (info.part + 16) + partLen(last) - 1;
    const r = await fetch(`/api/drop/${id}/data`, { cache: 'no-store', headers: { ...pinHeader, 'X-Range': `bytes=${from}-${to}` } }); // not Range: the live host answers that itself
    if (r.status !== 206 || !r.body) { r.body?.cancel().catch(() => {}); throw new Error('range'); }
    const out = [];
    await readParts(r, first, last, (plain, n) => {
      const a = Math.max(start, n * info.part) - n * info.part;
      const b = Math.min(end, n * info.part + plain.length) - n * info.part;
      if (b > a) out.push(plain.subarray(a, b));
    });
    return new Blob(out, { type: f.type || 'application/octet-stream' });
  }

  // ---- The preview window ----
  // office.js: Word and Excel previews (loaded the first time one is opened)
  let officeReady = null;
  function loadOffice() {
    if (window.OfficePreview) return Promise.resolve();
    officeReady = officeReady || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/office.js?v=2';
      s.onload = () => resolve();
      s.onerror = () => { officeReady = null; reject(new Error('office.js')); };
      document.head.appendChild(s);
    });
    return officeReady;
  }
  // epub.js (e-books, 2026-12-15) and cast.js (Show on TV, 2026-12-15): loaded the first time they are needed
  const scripts = {};
  function loadJs(src) {
    scripts[src] = scripts[src] || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => { delete scripts[src]; reject(new Error(src)); };
      document.head.appendChild(s);
    });
    return scripts[src];
  }
  const view = $('#drop-view');
  const viewBody = $('#drop-view-body');
  let viewUrl = '';
  function closeView() {
    if (view.open) view.close();
  }
  view.addEventListener('close', () => {
    viewBody.innerHTML = '';
    if (viewUrl) URL.revokeObjectURL(viewUrl);
    viewUrl = '';
  });
  view.addEventListener('click', (e) => { if (e.target === view) closeView(); });
  $('#drop-view-close').onclick = closeView;
  const viewMsg = (text) => {
    viewBody.innerHTML = '<p class="dv-msg"></p>';
    viewBody.firstChild.textContent = text;
  };
  async function preview(i, at) {
    const f = files[i];
    viewAt = i;
    navPaint();
    const kind = kindOf(f);
    $('#drop-view-name').textContent = f.name;
    Talk.viewing(i, kind);
    viewMsg(t('Loading preview…'));
    if (!view.open) view.showModal();
    try {
      const textMax = 256 * 1024;
      const blob = saved ? saved[i] : await fetchOne(i, kind === 'text' ? textMax : Infinity);
      if (!view.open) return;
      if (kind === 'docx' || kind === 'xlsx' || kind === 'pptx') {
        await loadOffice();
        window.OfficePreview.t = t;
        const el = await window.OfficePreview.render(blob, f.name, f.type);
        if (!view.open) return;
        viewBody.innerHTML = '';
        viewBody.appendChild(el);
        return;
      }
      if (kind === 'epub') {
        await loadJs('/epub.js?v=1');
        window.EpubView.t = t;
        const el = await window.EpubView.render(blob, f.name);
        if (!view.open) return el.epub?.close();
        viewBody.innerHTML = '';
        viewBody.appendChild(el);
        view.addEventListener('close', () => el.epub?.close(), { once: true });
        return;
      }
      if (kind === 'text') {
        const text = await blob.slice(0, textMax).text();
        viewBody.innerHTML = '<pre class="dv-text"></pre>';
        viewBody.firstChild.textContent = text + (f.size > textMax ? '\n…' : '');
        return;
      }
      if (kind === 'model') {
        await loadJs('/m3d/m3d.js?v=1');
        const m = await window.Model3D.render(blob, f.name, { t });
        if (!view.open) return m.dispose();
        viewBody.innerHTML = '<p class="dv-note"></p>';
        viewBody.firstChild.textContent = t('3D model: turn it with your finger or the mouse, pinch or scroll to zoom.');
        viewBody.prepend(m.el);
        view.addEventListener('close', () => m.dispose(), { once: true });
        return;
      }
      let shown = blob;
      if (kind === 'raw') {
        await loadJs('/raw.js?v=1');
        shown = await window.RawPreview.jpeg(blob);
        if (!view.open) return;
        if (!shown) return viewMsg(t('No preview for this file. Download it to open it.'));
      }
      if (kind === 'heic') {
        await loadJs('/heic.js?v=1');
        shown = await window.HeicJpg.toJpg(new File([blob], f.name, { type: 'image/heic' }));
        if (!view.open) return;
        if (!shown) return viewMsg(t('No preview for this file. Download it to open it.'));
      }
      if (viewUrl) URL.revokeObjectURL(viewUrl);
      viewUrl = URL.createObjectURL(shown);
      let el;
      if (kind === 'image' || kind === 'raw' || kind === 'heic') el = Object.assign(document.createElement('img'), { alt: f.name });
      else if (kind === 'video') {
        el = Object.assign(document.createElement('video'), { controls: true, playsInline: true, autoplay: true });
        if (info.view) { el.setAttribute('controlsList', 'nodownload'); el.disablePictureInPicture = true; }
        if (typeof at === 'number') el.addEventListener('loadedmetadata', () => { el.currentTime = Math.min(at, el.duration || at); }, { once: true });
        addSubtitles(el, i).catch(() => {});
      }
      else if (kind === 'audio') {
        el = Object.assign(document.createElement('audio'), { controls: true, autoplay: true });
        if (info.view) el.setAttribute('controlsList', 'nodownload');
        if (typeof at === 'number') el.addEventListener('loadedmetadata', () => { el.currentTime = Math.min(at, el.duration || at); }, { once: true });
      }
      else el = Object.assign(document.createElement('iframe'), { title: f.name });
      if (info.view && (kind === 'image' || kind === 'raw' || kind === 'heic')) el.draggable = false;
      el.className = `dv-${kind}`;
      el.onerror = () => viewMsg(t('No preview for this file. Download it to open it.'));
      el.src = viewUrl;
      viewBody.innerHTML = '';
      viewBody.appendChild(el);
      if (kind === 'raw') {
        const p = Object.assign(document.createElement('p'), { className: 'dv-note' });
        p.textContent = t('Camera RAW photo: this is the picture the camera saved inside it. Download the file for the full RAW.');
        viewBody.appendChild(p);
      }
      // Show on TV (cast.js, 2026-12-15): Chrome on a computer, a Chromecast or TV it can cast to; not for View only
      if (!info.view && (kind === 'image' || kind === 'video' || kind === 'audio') && typeof window.PresentationRequest === 'function') {
        loadJs('/cast.js?v=1').then(() => {
          if (!el.isConnected) return;
          window.Cast.t = t;
          const btn = window.Cast.button(() => {
            el.pause?.();
            return [{ blob, name: f.name, type: blob.type || f.type || (kind === 'image' ? 'image/jpeg' : kind + '/mp4') }];
          }, { className: 'drop-chip dv-cast' });
          $('#drop-view-close').before(btn);
          view.addEventListener('close', () => btn.remove(), { once: true });
        }).catch(() => {});
      }
    } catch (err) {
      if (view.open) viewMsg(t('No preview for this file. Download it to open it.'));
      if (err.message !== 'range') window.omniReport?.('link', 'Preview failed: ' + (err.message || err.name || 'unknown'));
    }
  }

  // ---- Next and previous in the viewer (2026-12-20): ‹ › buttons, the arrow keys and a swipe go through the photos,
  // videos and sounds of the link, with "3 / 12" at the top ----
  let viewAt = -1;
  const NAV_KINDS = ['image', 'video', 'audio', 'heic', 'raw'];
  const navList = () => files.map((f, i) => (NAV_KINDS.includes(kindOf(f)) ? i : -1)).filter((i) => i >= 0);
  const navBtn = (cls, label, txt) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', className: `dv-nav ${cls}`, textContent: txt });
    b.setAttribute('aria-label', label);
    view.appendChild(b);
    return b;
  };
  const prevBtn = navBtn('dv-prev', t('Previous'), '‹');
  const nextBtn = navBtn('dv-next', t('Next'), '›');
  const navCount = Object.assign(document.createElement('span'), { className: 'dv-count' });
  $('#drop-view-name').after(navCount);
  function navPaint() {
    const list = navList();
    const k = list.indexOf(viewAt);
    const on = k >= 0 && list.length > 1;
    prevBtn.hidden = nextBtn.hidden = !on;
    prevBtn.disabled = k <= 0;
    nextBtn.disabled = k < 0 || k >= list.length - 1;
    navCount.textContent = on ? `${k + 1} / ${list.length}` : '';
    view.classList.toggle('dv-navs', on);
  }
  function navGo(step) {
    const list = navList();
    const k = list.indexOf(viewAt);
    const j = list[k + step];
    if (k < 0 || j === undefined) return;
    viewBody.querySelectorAll('video, audio').forEach((m) => m.pause());
    preview(j);
  }
  prevBtn.onclick = () => navGo(-1);
  nextBtn.onclick = () => navGo(1);
  const rtl = () => document.documentElement.dir === 'rtl';
  // On the page, not the window: a button that just became disabled (the last one) leaves the focus on the page
  document.addEventListener('keydown', (e) => {
    if (!view.open || e.target.closest?.('input, textarea')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      navGo((e.key === 'ArrowRight') !== rtl() ? 1 : -1);
    }
  });
  let touch = null;
  viewBody.addEventListener('touchstart', (e) => { touch = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
  viewBody.addEventListener('touchend', (e) => {
    if (!touch || !e.changedTouches[0]) return;
    const dx = e.changedTouches[0].clientX - touch.x;
    const dy = e.changedTouches[0].clientY - touch.y;
    touch = null;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 50) navGo((dx < 0) !== rtl() ? 1 : -1);
  }, { passive: true });
  view.addEventListener('close', () => { viewAt = -1; navPaint(); });

  // ---- Subtitles (2026-12-10): an .srt or .vtt of the same name ("film.srt", "film.en.srt") plays with the video ----
  const subBase = (n) => baseName(n).replace(/\.[^.]+$/, '').toLowerCase();
  const isSub = (n) => /\.(srt|vtt)$/i.test(n || '');
  function subsFor(i) {
    const b = subBase(files[i].name);
    return files.map((f, j) => j).filter((j) => j !== i && isSub(files[j].name) && files[j].size <= 2 * MB
      && (subBase(files[j].name) === b || subBase(files[j].name).startsWith(b + '.')));
  }
  // SRT to WebVTT (what browsers play): the header, and a dot before the milliseconds. Not UTF-8: read as the
  // usual older encoding for the page's language.
  function toVtt(bytes) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch {
      text = new TextDecoder(['ar', 'fa', 'ur'].includes(lang) ? 'windows-1256' : lang === 'ru' ? 'windows-1251' : 'windows-1252').decode(bytes);
    }
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/^WEBVTT/.test(text)) return text;
    return 'WEBVTT\n\n' + text.replace(/(\d{1,2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  }
  async function addSubtitles(video, i) {
    const subs = subsFor(i);
    for (const [n, j] of subs.entries()) {
      const blob = saved ? saved[j] : await fetchOne(j);
      if (!video.isConnected && n) return;
      const url = URL.createObjectURL(new Blob([toVtt(new Uint8Array(await blob.arrayBuffer()))], { type: 'text/vtt' }));
      const code = (/\.([a-z]{2,3})\.(srt|vtt)$/i.exec(files[j].name) || [])[1]?.toLowerCase() || '';
      const track = Object.assign(document.createElement('track'), { kind: 'subtitles', src: url, label: code ? code.toUpperCase() : t('Subtitles'), srclang: code || lang });
      // The one in the page's language, or else the first, shows by itself
      if (code === lang || (!n && !subs.some((x) => (/\.([a-z]{2,3})\.(srt|vtt)$/i.exec(files[x].name) || [])[1]?.toLowerCase() === lang))) track.default = true;
      video.appendChild(track);
      if (track.default) track.addEventListener('load', () => { track.track.mode = 'showing'; });
    }
  }

  // ---- The sender's brand (2026-12-13, super2.js Brand): their logo and name above the files, their colour, and
  // their background picture. All inside the encrypted meta; checked here to be only a colour and pictures.
  function showBrand(b) {
    if (!b || typeof b !== 'object') return;
    const root = document.documentElement;
    if (/^#[0-9a-f]{6}$/i.test(b.c || '')) { root.style.setProperty('--accent', b.c); root.style.setProperty('--accent-2', b.c); }
    const name = typeof b.n === 'string' ? b.n.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 60) : '';
    const logo = typeof b.l === 'string' && b.l.length < 160000 && /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/.test(b.l) ? b.l : '';
    if (name || logo) {
      const head = document.createElement('div');
      head.className = 'drop-brand';
      head.style.cssText = 'display:flex;align-items:center;gap:12px;margin:0 0 14px;font-weight:700;font-size:20px';
      if (logo) {
        const img = document.createElement('img');
        img.alt = '';
        img.src = logo;
        img.style.cssText = 'max-height:56px;max-width:180px;border-radius:10px;object-fit:contain';
        head.appendChild(img);
      }
      if (name) { const sp = document.createElement('span'); sp.textContent = name; head.appendChild(sp); }
      $('.drop')?.prepend(head);
    }
    const bg = typeof b.b === 'string' && b.b.length < 400000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(b.b) ? b.b : '';
    if (bg) {
      document.body.style.backgroundImage = `linear-gradient(rgba(0,0,0,.35), rgba(0,0,0,.35)), url("${bg}")`;
      document.body.style.backgroundSize = 'cover';
      document.body.style.backgroundPosition = 'center';
      document.body.style.backgroundAttachment = 'fixed';
    }
  }

  // ---- The sender's message and cover (2026-12-10) ----
  function showSender(meta) {
    showBrand(meta.brand);
    const msg = typeof meta.msg === 'string' ? meta.msg.slice(0, 1000).trim() : '';
    if (msg) { $('#drop-msg').textContent = msg; $('#drop-msg').hidden = false; }
    if (typeof meta.cover === 'string' && /^\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(meta.cover)) {
      const img = $('#drop-cover');
      img.onerror = () => { img.hidden = true; };
      img.src = 'data:image/jpeg;base64,' + meta.cover;
      img.hidden = false;
    }
  }

  // ---- Comments and approvals (2026-12-10) ----
  const Talk = (() => {
    const NAME_KEY = 'omnibeam-talk-name';
    let on = false;
    let at = null; // { i, s }: the file (and the moment in a video) the comment is about
    let timer = 0;
    const clock = (sec) => {
      const v = Math.max(0, Math.floor(sec));
      const h = Math.floor(v / 3600);
      const mm = String(Math.floor((v % 3600) / 60));
      const ss = String(v % 60).padStart(2, '0');
      return h ? `${h}:${mm.padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
    };
    const say = (text) => { $('#talk-state').textContent = text; };
    async function seal(obj) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      iv[0] = 2; // never the same as a part's or the meta's IV
      const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(obj))));
      const all = new Uint8Array(12 + ct.length);
      all.set(iv);
      all.set(ct, 12);
      return b64u(all);
    }
    async function open(c) {
      const bytes = fromB64u(c);
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
      return JSON.parse(new TextDecoder().decode(plain));
    }
    function setAt(next) {
      at = next;
      const box = $('#talk-at');
      box.hidden = !at || typeof at.s !== 'number';
      if (!box.hidden) $('span', box).textContent = t('at {time}', { time: clock(at.s) });
      if (at) $('#talk-file').value = String(at.i);
    }
    async function load() {
      const r = await fetch(`/api/drop/${id}/c`, { cache: 'no-store', headers: pinHeader }).catch(() => null);
      if (!r || !r.ok) return;
      const { list = [] } = await r.json().catch(() => ({}));
      const box = $('#talk-list');
      box.innerHTML = '';
      for (const item of list) {
        let c;
        try { c = await open(item.c); } catch { continue; }
        const li = document.createElement('li');
        const name = String(c.n || '').slice(0, 40) || t('Someone');
        const fi = Number.isInteger(c.f) && c.f >= 0 && c.f < files.length ? c.f : -1;
        const file = fi >= 0 ? baseName(files[fi].name) : '';
        li.className = c.ok ? 'ok' : '';
        li.innerHTML = '<span class="who"></span><span class="when"></span><div class="x"></div>';
        li.querySelector('.who').textContent = c.ok ? '✓ ' + (file ? t('{name} approved {file}.', { name, file }) : t('{name} approved these files.', { name })) : name;
        li.querySelector('.when').textContent = new Date(item.at).toLocaleString(lang === 'en' ? undefined : lang, { dateStyle: 'medium', timeStyle: 'short' });
        const x = li.querySelector('.x');
        if (!c.ok && file) {
          // "on photo.jpg at 1:23": tap it to see that file (at that moment)
          const go = document.createElement('button');
          go.type = 'button';
          go.className = 'goto';
          const s = typeof c.s === 'number' && c.s >= 0 ? c.s : null;
          go.textContent = t('on {file}', { file }) + (s != null ? ' ' + t('at {time}', { time: clock(s) }) : '');
          if (canShow(kindOf(files[fi])) && files[fi].size <= previewMax(kindOf(files[fi])) && (partsOk() || saved)) go.onclick = () => preview(fi, s ?? undefined);
          else go.disabled = true;
          x.append(go, document.createElement('br'));
        }
        x.append(String(c.x || '').slice(0, 1000));
        box.appendChild(li);
      }
      $('#talk-empty').hidden = box.children.length > 0;
    }
    async function send(ok) {
      const name = $('#talk-name').value.replace(/\s+/g, ' ').trim().slice(0, 40);
      const text = $('#talk-text').value.replace(/\r\n?/g, '\n').trim().slice(0, 1000);
      if (!name) { $('#talk-name').focus(); return say(t('Type your name first.')); }
      if (!ok && !text) return $('#talk-text').focus();
      try { localStorage.setItem(NAME_KEY, name); } catch {}
      const f = Number($('#talk-file').value);
      const body = { n: name, x: text, f: Number.isInteger(f) ? f : -1, ...(at && typeof at.s === 'number' && at.i === f ? { s: Math.round(at.s * 10) / 10 } : {}), ...(ok ? { ok: true } : {}) };
      say('');
      $('#talk-send').disabled = $('#talk-ok').disabled = true;
      try {
        const r = await fetch(`/api/drop/${id}/c`, { method: 'POST', headers: { ...pinHeader, 'Content-Type': 'application/json' }, body: JSON.stringify({ c: await seal(body), ...(ok ? { ok: true } : {}) }) });
        if (r.status === 429) throw Object.assign(new Error(), { why: t('Too many comments from your network. Try again later.') });
        if (!r.ok) throw new Error();
        $('#talk-text').value = '';
        setAt(null);
        say(ok ? '✓ ' + t('Thanks. The sender sees that you approved.') : '✓ ' + t('Comment sent.'));
        await load();
      } catch (err) {
        say(err.why || t('Could not send the comment. Try again.'));
      } finally {
        $('#talk-send').disabled = $('#talk-ok').disabled = false;
      }
    }
    function start() {
      on = true;
      $('#drop-talk').hidden = false;
      $('#talk-name').placeholder = t('Your name');
      $('#talk-text').placeholder = t('Write a comment');
      $('#talk-name').setAttribute('aria-label', t('Your name'));
      $('#talk-text').setAttribute('aria-label', t('Write a comment'));
      $('#talk-file').setAttribute('aria-label', t('About which file'));
      $('#talk-at-x').setAttribute('aria-label', t('Remove'));
      const pick = $('#talk-file');
      pick.innerHTML = '';
      pick.append(new Option(t('All files'), '-1'));
      files.forEach((f, i) => { if (!isSub(f.name)) pick.append(new Option(baseName(f.name), String(i))); });
      pick.hidden = files.length < 2;
      if (files.length === 1) pick.value = '0';
      try { $('#talk-name').value = localStorage.getItem(NAME_KEY) || ''; } catch {}
      $('#talk-form').onsubmit = (e) => { e.preventDefault(); send(false); };
      $('#talk-ok').onclick = () => send(true);
      $('#talk-at-x').onclick = () => setAt(null);
      pick.onchange = () => { if (at && String(at.i) !== pick.value) setAt(null); };
      load();
      clearInterval(timer);
      timer = setInterval(() => { if (!document.hidden) load(); }, 30000);
    }
    // The preview window: "💬 Comment" (at this moment, in a video or a song) takes the comment to this file
    function viewing(i, kind) {
      const b = $('#drop-view-talk');
      b.hidden = !on;
      if (!on) return;
      b.textContent = '💬 ' + t('Comment');
      b.onclick = () => {
        const media = $('#drop-view-body video, #drop-view-body audio');
        const s = media && (kind === 'video' || kind === 'audio') && media.currentTime > 0 ? media.currentTime : null;
        if (media) media.pause();
        closeView();
        setAt({ i, s });
        $('#talk-file').value = String(i);
        $('#drop-talk').scrollIntoView({ behavior: 'smooth', block: 'center' });
        $('#talk-text').focus();
      };
    }
    return { start, viewing, load, clock };
  })();
  window.DropTalk = Talk; // for tests

  // ---- The file list ----
  function fileRow(f, i) {
    const kind = kindOf(f);
    const li = document.createElement('li');
    li.className = `f k-${kind}${files.length === 1 ? ' one' : ''}`;
    li.innerHTML = '<span class="ic" aria-hidden="true"></span><span class="tx"><span class="n"></span><span class="s"></span></span><span class="acts"></span>';
    li.querySelector('.ic').textContent = ICON[kind];
    li.querySelector('.n').textContent = f.name;
    const e = ext(f.name);
    li.querySelector('.s').textContent = `${formatSize(f.size)}${e ? ' · ' + e.toUpperCase() : ''}`;
    if (f.size && canShow(kind) && partsOk() && f.size <= previewMax(kind)) addPreview(li, i);
    if (f.size) addCheck(li, i);
    return li;
  }

  // ---- Virus check (2026-12-17): each file's fingerprint (SHA-256) and a button that opens VirusTotal's page for it ----
  // Worked out here from the file's own bytes (fetched on its own, or the downloaded copy), never taken from the
  // sender: a fingerprint the sender wrote could be another, clean file's. Only the fingerprint goes to VirusTotal,
  // when the person taps the button: never the file.
  const sums = {};
  const CHECK_MAX = (isIOS ? 100 : 300) * MB; // bigger files are checked after the download
  function addCheck(li, i) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vt';
    b.textContent = '🛡️ ' + t('Virus check');
    b.setAttribute('aria-label', `${t('Virus check')}: ${files[i].name}`);
    b.setAttribute('aria-expanded', 'false');
    b.onclick = () => toggleCheck(li, i, b);
    li.querySelector('.acts').appendChild(b);
  }
  async function toggleCheck(li, i, b) {
    let box = li.querySelector('.vt-box');
    if (box) { box.remove(); b.setAttribute('aria-expanded', 'false'); return; }
    box = document.createElement('div');
    box.className = 'vt-box';
    box.innerHTML = '<p class="vt-state" role="status"></p>';
    li.appendChild(box);
    b.setAttribute('aria-expanded', 'true');
    const state = box.firstChild;
    const f = files[i];
    let hex = sums[i];
    if (!hex) {
      if (!saved && (!partsOk() || f.size > CHECK_MAX)) { state.textContent = t('Download the files first, then check them here.'); return; }
      try {
        state.textContent = t('Working out the fingerprint… {pct}%', { pct: 0 });
        await loadJs('/sha256.js?v=1');
        const blob = saved ? saved[i] : await fetchOne(i);
        hex = sums[i] = await window.Sha256.file(blob, (d, all) => { state.textContent = t('Working out the fingerprint… {pct}%', { pct: Math.floor((d / all) * 100) }); });
      } catch {
        state.textContent = t('Download failed. Check the connection and try again.');
        return;
      }
    }
    if (!box.isConnected) return;
    state.innerHTML = '<span class="vt-k"></span> <code class="vt-hash"></code>';
    state.querySelector('.vt-k').textContent = t('Fingerprint (SHA-256):');
    state.querySelector('.vt-hash').textContent = hex;
    const row = document.createElement('p');
    row.className = 'vt-acts';
    const go = Object.assign(document.createElement('a'), { className: 'drop-chip vt-go', href: `https://www.virustotal.com/gui/file/${hex}`, target: '_blank', rel: 'noopener noreferrer' });
    go.textContent = t('Check on VirusTotal') + ' ↗';
    const copy = Object.assign(document.createElement('button'), { type: 'button', className: 'drop-chip vt-copy' });
    copy.textContent = t('Copy');
    copy.onclick = () => navigator.clipboard?.writeText(hex).then(() => { copy.textContent = '✓ ' + t('Copied'); }, () => {});
    row.append(go, copy);
    const note = Object.assign(document.createElement('p'), { className: 'vt-note' });
    note.textContent = t('Only this fingerprint is looked up on VirusTotal, never the file. "Not found" means nobody checked this exact file there yet: it doesn\'t mean it is safe.');
    box.append(row, note);
  }

  // ---- Play all (2026-12-17): a link with two or more songs plays them one after another, with the cover art ----
  // Each song is fetched on its own (or taken from the downloaded copy) when it is its turn; the next one is fetched
  // while this one plays. Next / previous / shuffle, and the phone's lock screen controls (Media Session).
  function playlist() {
    if ($('#drop-play')) return;
    const songs = files.map((f, i) => i).filter((i) => kindOf(files[i]) === 'audio' && files[i].size && files[i].size <= previewMax('audio'));
    if (songs.length < 2 || (!saved && !partsOk())) return;
    const box = document.createElement('section');
    box.id = 'drop-play';
    box.className = 'drop-play';
    box.innerHTML = `<div class="pl-top"><div class="pl-cover" aria-hidden="true"><span>🎵</span></div><div class="pl-main"><b class="pl-title"></b><small class="pl-pos"></small>
      <audio controls preload="none"></audio><div class="pl-btns"><button type="button" class="drop-chip" data-pl="prev">⏮</button><button type="button" class="drop-chip" data-pl="play"></button>
      <button type="button" class="drop-chip" data-pl="next">⏭</button><button type="button" class="drop-chip" data-pl="shuffle" aria-pressed="false">🔀</button></div></div></div><ol class="pl-list"></ol>`;
    const audio = box.querySelector('audio');
    if (info.view) audio.setAttribute('controlsList', 'nodownload');
    const btn = (k) => box.querySelector(`[data-pl=${k}]`);
    btn('prev').setAttribute('aria-label', t('Previous'));
    btn('next').setAttribute('aria-label', t('Next'));
    btn('shuffle').setAttribute('aria-label', t('Shuffle'));
    btn('play').textContent = '▶ ' + t('Play all ({n} songs)', { n: songs.length });
    const list = box.querySelector('.pl-list');
    songs.forEach((i, k) => {
      const li = document.createElement('li');
      const b = Object.assign(document.createElement('button'), { type: 'button' });
      b.textContent = baseName(files[i].name).replace(/\.[^.]+$/, '');
      b.onclick = () => play(k);
      li.appendChild(b);
      list.appendChild(li);
    });
    $('#drop-files').before(box);
    let order = songs.map((_, k) => k);
    let at = -1;
    let url = '', coverUrl = '';
    const blobs = new Map();
    const get = (k) => {
      const i = songs[k];
      if (!blobs.has(k)) { const p = saved ? Promise.resolve(saved[i]) : fetchOne(i); p.catch(() => blobs.delete(k)); blobs.set(k, p); }
      return blobs.get(k);
    };
    async function play(k) {
      at = k;
      const i = songs[k];
      const name = baseName(files[i].name).replace(/\.[^.]+$/, '');
      box.querySelector('.pl-title').textContent = name;
      box.querySelector('.pl-pos').textContent = t('Song {i} of {n}', { i: order.indexOf(k) + 1, n: songs.length });
      list.querySelectorAll('li').forEach((li, j) => li.classList.toggle('on', j === k));
      btn('play').textContent = '⏸ ' + t('Pause');
      let blob;
      try { blob = await get(k); } catch { box.querySelector('.pl-pos').textContent = t('Download failed. Check the connection and try again.'); return; }
      if (at !== k) return;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(blob);
      audio.src = url;
      audio.play().catch(() => { btn('play').textContent = '▶ ' + t('Play'); });
      const cover = await coverOf(blob).catch(() => null);
      if (at !== k) return;
      if (coverUrl) URL.revokeObjectURL(coverUrl);
      coverUrl = cover ? URL.createObjectURL(cover) : '';
      box.querySelector('.pl-cover').innerHTML = coverUrl ? `<img alt="" src="${coverUrl}">` : '<span>🎵</span>';
      if ('mediaSession' in navigator) {
        try {
          navigator.mediaSession.metadata = new MediaMetadata({ title: name, artist: folder || 'OmniBeam', artwork: coverUrl ? [{ src: coverUrl, sizes: '512x512', type: cover.type || 'image/jpeg' }] : [] });
          navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
          navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
        } catch {}
      }
      // The next one while this one plays
      const nx = order[order.indexOf(k) + 1];
      if (nx != null) get(nx).catch(() => {});
    }
    const step = (d) => {
      const pos = order.indexOf(at) + d;
      if (pos >= 0 && pos < order.length) play(order[pos]);
    };
    audio.addEventListener('ended', () => {
      if (order.indexOf(at) < order.length - 1) step(1);
      else btn('play').textContent = '▶ ' + t('Play all ({n} songs)', { n: songs.length });
    });
    audio.addEventListener('pause', () => { if (!audio.ended) btn('play').textContent = '▶ ' + t('Play'); });
    audio.addEventListener('play', () => { btn('play').textContent = '⏸ ' + t('Pause'); });
    btn('play').onclick = () => {
      if (at < 0) return play(order[0]);
      if (audio.paused) audio.play().catch(() => {}); else audio.pause();
    };
    btn('prev').onclick = () => (audio.currentTime > 3 ? (audio.currentTime = 0) : step(-1));
    btn('next').onclick = () => step(1);
    btn('shuffle').onclick = () => {
      const on = btn('shuffle').getAttribute('aria-pressed') !== 'true';
      btn('shuffle').setAttribute('aria-pressed', String(on));
      order = songs.map((_, k) => k);
      if (on) for (let j = order.length - 1; j > 0; j--) { const r = Math.floor(Math.random() * (j + 1)); [order[j], order[r]] = [order[r], order[j]]; }
      if (on && at >= 0) { order.splice(order.indexOf(at), 1); order.unshift(at); }
    };
  }
  // The cover picture inside a song: ID3v2 APIC (MP3), FLAC PICTURE, MP4 'covr' (M4A/AAC). Blob or null.
  async function coverOf(blob) {
    const b = new Uint8Array(await blob.slice(0, Math.min(blob.size, 16 * MB)).arrayBuffer());
    const str = (o, n) => String.fromCharCode(...b.subarray(o, o + n));
    const pic = (o, end) => {
      // the picture starts with the JPEG or PNG signature somewhere after the frame's small header
      for (let p = o; p < Math.min(end, o + 300); p++) {
        if (b[p] === 0xff && b[p + 1] === 0xd8 && b[p + 2] === 0xff) return new Blob([b.slice(p, end)], { type: 'image/jpeg' });
        if (b[p] === 0x89 && b[p + 1] === 0x50 && b[p + 2] === 0x4e && b[p + 3] === 0x47) return new Blob([b.slice(p, end)], { type: 'image/png' });
      }
      return null;
    };
    if (str(0, 3) === 'ID3') {
      const v = b[3];
      const tagEnd = 10 + ((b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9]);
      let p = 10;
      if (b[5] & 0x40) p += v === 4 ? ((b[10] << 21) | (b[11] << 14) | (b[12] << 7) | b[13]) : ((b[10] << 24) | (b[11] << 16) | (b[12] << 8) | b[13]) + 4;
      while (p + 10 < Math.min(tagEnd, b.length)) {
        const id = v === 2 ? str(p, 3) : str(p, 4);
        if (!/^[A-Z0-9]{3,4}$/.test(id)) break;
        const len = v === 2 ? (b[p + 3] << 16) | (b[p + 4] << 8) | b[p + 5]
          : v === 4 ? (b[p + 4] << 21) | (b[p + 5] << 14) | (b[p + 6] << 7) | b[p + 7] : ((b[p + 4] << 24) | (b[p + 5] << 16) | (b[p + 6] << 8) | b[p + 7]) >>> 0;
        const head = v === 2 ? 6 : 10;
        if (id === 'APIC' || id === 'PIC') return pic(p + head, Math.min(b.length, p + head + len));
        p += head + len;
      }
      return null;
    }
    if (str(0, 4) === 'fLaC') {
      let p = 4;
      for (;;) {
        if (p + 4 > b.length) return null;
        const last = b[p] & 0x80, type = b[p] & 0x7f, len = (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3];
        if (type === 6) return pic(p + 4, Math.min(b.length, p + 4 + len));
        if (last) return null;
        p += 4 + len;
      }
    }
    // MP4: the 'covr' box, then its 'data' box (8 bytes of type and locale before the picture)
    const at = new TextDecoder('latin1').decode(b).indexOf('covr');
    if (at > 4) {
      const len = ((b[at + 4] << 24) | (b[at + 5] << 16) | (b[at + 6] << 8) | b[at + 7]) >>> 0;
      if (str(at + 8, 4) === 'data') return pic(at + 12, Math.min(b.length, at + 4 + len));
    }
    return null;
  }
  function addPreview(li, i) {
    if (li.querySelector('.pv')) return;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'pv';
    b.textContent = t('Preview');
    b.setAttribute('aria-label', `${t('Preview')}: ${files[i].name}`);
    b.onclick = () => preview(i);
    li.querySelector('.acts').prepend(b);
  }
  // Small pictures of photos in the list (links without a download limit, small photos only, a few at a time)
  async function thumbnails() {
    const rows = [...$('#drop-files').children];
    const one = files.length === 1;
    let shown = 0;
    let raws = 0;
    for (let i = 0; i < files.length && shown < 24; i++) {
      const f = files[i];
      const raw = (kindOf(f) === 'raw' || kindOf(f) === 'heic') && f.size <= (one ? 60 : 30) * MB && raws < 8;
      if (!raw && (kindOf(f) !== 'image' || f.size > (one ? 12 : 4) * MB || /svg/.test(f.type))) continue;
      shown++;
      try {
        let blob = saved ? saved[i] : await fetchOne(i);
        if (raw) {
          raws++;
          if (kindOf(f) === 'heic') {
            await loadJs('/heic.js?v=1');
            blob = await window.HeicJpg.toJpg(new File([blob], f.name, { type: 'image/heic' }));
          } else {
            await loadJs('/raw.js?v=1');
            blob = await window.RawPreview.jpeg(blob);
          }
          if (!blob) continue;
        }
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.onerror = () => { URL.revokeObjectURL(img.src); img.remove(); rows[i].classList.remove('has-pic'); };
        img.src = URL.createObjectURL(blob);
        const ic = rows[i].querySelector('.ic');
        ic.textContent = '';
        ic.appendChild(img);
        rows[i].classList.add('has-pic');
        ic.onclick = () => preview(i);
      } catch { break; } // the server won't give parts (an old server, or a limit): no pictures
    }
  }
  function showStats() {
    const parts = [];
    if (info.created) parts.push(t('Shared {date}', { date: new Date(info.created).toLocaleDateString(document.documentElement.lang || undefined, { dateStyle: 'medium' }) }));
    if (info.downloads != null) parts.push(t('Downloads: {n}', { n: info.downloads }));
    if (info.views != null) parts.push(t('Views: {n}', { n: info.views }));
    $('#drop-stats').textContent = parts.join(' · ');
    $('#drop-stats').hidden = !parts.length;
  }
  // Copy or share this page's link (with the key: whoever gets it can open it too)
  function shareRow() {
    $('#drop-share').hidden = false;
    $('#drop-copy').onclick = async () => {
      try { await navigator.clipboard.writeText(location.href); } catch {
        const el = Object.assign(document.createElement('input'), { value: location.href });
        document.body.append(el);
        el.select();
        document.execCommand('copy');
        el.remove();
      }
      $('#drop-copy').textContent = '✓ ' + t('Link copied');
      setTimeout(() => { $('#drop-copy').textContent = t('Copy link'); }, 2500);
    };
    if (navigator.share) {
      $('#drop-sharebtn').hidden = false;
      $('#drop-sharebtn').onclick = () => navigator.share({ title: files.length === 1 ? files[0].name : 'OmniBeam', url: location.href }).catch(() => {});
    }
  }

  async function init() {
    if (!/^[A-Za-z0-9_-]{20,24}$/.test(keyText) || !window.crypto?.subtle) return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    try {
      key = await crypto.subtle.importKey('raw', fromB64u(keyText), 'AES-GCM', false, ['encrypt', 'decrypt']);
    } catch {
      return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    }
    let r = await fetch(`/api/drop/${id}`, { cache: 'no-store' }).catch(() => null);
    // Opens at a set time (drop.js): until then, when it opens and a countdown; the page opens it by itself then
    if (r && r.status === 425) {
      const opens = Number((await r.json().catch(() => ({}))).opens) || 0;
      const tick = () => {
        const left = opens - Date.now();
        if (left <= 0) return init();
        const when = new Date(opens).toLocaleString(lang === 'en' ? undefined : lang, { dateStyle: 'full', timeStyle: 'short' });
        const time = left >= 3600000 ? t('{n} h', { n: Math.floor(left / 3600000) }) + (left % 3600000 >= 60000 ? ' ' + t('{n} min', { n: Math.floor((left % 3600000) / 60000) }) : '')
          : t('{n} min', { n: Math.max(1, Math.ceil(left / 60000)) });
        status(`${t('These files open on {date}.', { date: when })} ${t('Opens in {time}.', { time })}`);
        setTimeout(tick, Math.min(30000, Math.max(1000, left % 60000 || 60000)));
      };
      return tick();
    }
    // The sender paused the link (2026-12-19, Your links > Manage)
    if (r && r.status === 423 && (await r.clone().json().catch(() => ({}))).error === 'paused') return status(t('The sender paused this link for now. Try again later.'));
    if (r && (r.status === 401 || r.status === 423) && (await r.clone().json().catch(() => ({}))).who) {
      r = await askWho(r);
      if (!r) return;
    }
    if (r && (r.status === 401 || r.status === 423)) {
      r = await askPin(r);
      if (!r) return;
    }
    if (!r || !r.ok) return status(r ? t('This link has expired or was deleted.') : t('Download failed. Check the connection and try again.'));
    info = await r.json();
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivFor(0, true) }, key, fromB64u(info.meta));
      const meta = JSON.parse(new TextDecoder().decode(plain));
      files = meta.files;
      note = meta.note === 1;
      vmsg = meta.vmsg === 1;
      folder = typeof meta.folder === 'string' ? meta.folder.slice(0, 120) : '';
      if (!note) showSender(meta);
    } catch {
      return status(t('This link is incomplete. Copy the whole link, including the part after #.'));
    }
    let at = 0;
    offsets = files.map((f) => { const o = at; at += f.size; return o; });
    const left = info.expires - Date.now();
    const time = left >= 3600000 ? t('{n} h', { n: Math.round(left / 3600000) }) : t('{n} min', { n: Math.max(1, Math.round(left / 60000)) });
    if (note) {
      // Nothing is fetched until "Show the note", so link previews in chat apps can't use it up
      $('h1').textContent = t('A secret note for you');
      document.title = `${t('A secret note for you')} | OmniBeam`;
      $('.drop-note').textContent = t('End-to-end encrypted: the note is decrypted on this device. The OmniBeam server can\'t read it.');
      if (info.left === 0) return status(t('This note was already read, or someone is reading it now.'));
      status(`${t('This note can be read once. When you open it, it is deleted from the server.')} ${t('Available for {time}.', { time })}`);
      $('#drop-get').textContent = t('Show the note');
      $('#drop-get').hidden = false;
      return;
    }
    if (files.length === 1) document.title = `${baseName(files[0].name)} | OmniBeam`;
    else if (folder) {
      document.title = `📁 ${folder} | OmniBeam`;
      $('h1').textContent = `📁 ${folder}`;
    }
    const list = $('#drop-files');
    files.forEach((f, i) => list.appendChild(fileRow(f, i)));
    status(`${files.length > 1 ? t('{n} files · {size}', { n: files.length, size: formatSize(info.size) }) : t('1 file · {size}', { size: formatSize(info.size) })}. ${t('Available for {time}.', { time })}${info.once ? ' ' + t('This link works for one download only.') : info.max ? ' ' + t('Downloads left: {n} of {max}.', { n: info.left, max: info.max }) : ''}${info.view ? ' ' + t('View only: the sender turned off downloads. Tap Preview to look at a file.') : ''}`);
    showStats();
    shareRow();
    if (info.talk) Talk.start();
    if (vmsg && files.length === 1 && kindOf(files[0]) === 'video') {
      $('h1').textContent = t('A video message for you');
      document.title = `${t('A video message for you')} | OmniBeam`;
      if (!info.max || info.view) preview(0);
    }
    if (info.view) {
      // View only: no Download button; the previews work (one file at a time), and the easy ways to save are off
      document.body.classList.add('view-only');
      for (const el of [list, view]) el.addEventListener('contextmenu', (e) => { if (e.target.closest('img, video, audio')) e.preventDefault(); });
      thumbnails();
      playlist();
      return;
    }
    if (info.max && info.left === 0) return status(t('Someone is already downloading these files, or the one download was used.'));
    $('#drop-get').textContent = `${t('Download')} · ${formatSize(info.size)}`;
    $('#drop-get').hidden = false;
    if (partsOk()) { thumbnails(); playlist(); }
  }

  // ---- ZIP of all the files (no compression: it's quick, and photos and videos are compressed already) ----
  const CRC = (() => {
    const tab = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; tab[n] = c >>> 0; }
    return tab;
  })();
  const crcUpdate = (c, bytes) => {
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return c;
  };
  let crcs = null; // each file's CRC-32, worked out while downloading
  function makeZip() {
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    const used = new Set();
    let offset = 0;
    const d = new Date(info.created || Date.now());
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach((f, i) => {
      // A folder's files keep their folders inside the ZIP (never "..": nothing can land outside it when unzipped)
      const clean = (x) => String(x).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
      const path = folder ? String(f.name).split('/').filter((seg) => seg && seg !== '.' && seg !== '..').map(clean).join('/') : '';
      let name = path || clean(f.name) || 'file';
      const plain = name;
      for (let n = 2; used.has(name.toLowerCase()); n++) name = plain.replace(/(\.[^./]*)?$/, ` (${n})$1`);
      used.add(name.toLowerCase());
      const nameBytes = enc.encode(name);
      const crc = (crcs[i] ^ 0xffffffff) >>> 0;
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true);
      local.setUint32(18, f.size, true); local.setUint32(22, f.size, true); local.setUint16(26, nameBytes.length, true);
      parts.push(local.buffer, nameBytes, saved[i]);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
      cen.setUint16(12, time, true); cen.setUint16(14, date, true); cen.setUint32(16, crc, true);
      cen.setUint32(20, f.size, true); cen.setUint32(24, f.size, true); cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(cen.buffer, nameBytes);
      offset += 30 + nameBytes.length + f.size;
    });
    const size = central.reduce((s, p) => s + p.byteLength, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
  }
  $('#drop-zip').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(makeZip());
    a.download = folder ? `${folder.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')}.zip` : `OmniBeam ${new Date(info.created || Date.now()).toISOString().slice(0, 10)}.zip`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };

  // ---- Downloading like a download manager (links without a download limit: the server gives info.k) ----
  // PARALLEL parts at once, each its own request (Cloudflare may answer it from near the visitor: see p/<k>/<n> on the
  // server), decrypted as each one arrives. A part that stops moving for 20 s is asked for again; after a dropped
  // connection it waits for it to come back and carries on. The parts it has stay in this page, so "Resume download"
  // doesn't start over. With several files, each one's CRC-32 is worked out in order (for the ZIP), and parts aren't
  // fetched far ahead of that, so phones never hold many parts twice.
  const PARALLEL = 6;
  const stallMs = () => window.omnibeamStallMs || 20000;
  const retryMs = (tries) => (window.omnibeamRetryMs || 1000) * 2 ** tries; // 1, 2, 4, 8, 16 s
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  let fast = null; // { parts: Blob per part, plain: parts waiting for the CRC, crcAt } between tries
  async function fetchPart(n, onBytes) {
    const ctl = new AbortController();
    let timer;
    const arm = () => { clearTimeout(timer); timer = setTimeout(() => ctl.abort(), stallMs()); };
    let got = 0;
    arm();
    try {
      const r = await fetch(`/api/drop/${id}/p/${info.k}/${n}`, { signal: ctl.signal });
      if (r.status === 404) throw Object.assign(new Error(t('This link has expired or was deleted.')), { stop: true });
      if (!r.ok || !r.body) throw new Error('part');
      const len = partLen(n);
      const buf = new Uint8Array(len);
      const reader = r.body.getReader();
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        arm();
        if (got + value.length > len) throw new Error('part');
        buf.set(value, got);
        got += value.length;
        onBytes(value.length);
      }
      if (got !== len) throw new Error('part');
      clearTimeout(timer);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ivFor(n) }, key, buf));
    } catch (err) {
      onBytes(-got); // these bytes are fetched again
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  async function fastDownload(show) {
    const count = Math.max(1, Math.ceil(info.size / info.part));
    const many = files.length > 1;
    if (!fast) fast = { parts: new Array(count), plain: new Map(), crcAt: 0 };
    if (many && !crcs) crcs = files.map(() => 0xffffffff);
    const queue = [];
    let done = 0;
    for (let n = 0; n < count; n++) {
      if (fast.parts[n]) done += partLen(n);
      else queue.push(n);
    }
    const total = info.size + count * 16;
    // Speed over the last few seconds, and the time left at that speed
    const samples = [[performance.now(), done]];
    let shown = 0;
    const onBytes = (k) => {
      done += k;
      const now = performance.now();
      if (now - shown < 250 && done < total) return;
      shown = now;
      samples.push([now, done]);
      while (samples.length > 2 && now - samples[1][0] > 4000) samples.shift();
      const [t0, b0] = samples[0];
      show(done / total, now - t0 > 700 ? ((done - b0) * 1000) / (now - t0) : 0, total - done);
    };
    const crcStep = () => {
      while (fast.plain.has(fast.crcAt)) {
        const plain = fast.plain.get(fast.crcAt);
        fast.plain.delete(fast.crcAt);
        const at = fast.crcAt * info.part;
        files.forEach((f, i) => {
          const a = Math.max(offsets[i], at);
          const b = Math.min(offsets[i] + f.size, at + plain.length);
          if (b > a) crcs[i] = crcUpdate(crcs[i], plain.subarray(a - at, b - at));
        });
        fast.crcAt++;
      }
    };
    let qi = 0;
    let failure = null;
    const worker = async () => {
      while (!failure && qi < queue.length) {
        if (many && queue[qi] >= fast.crcAt + 4 * PARALLEL) { await sleep(100); continue; }
        const n = queue[qi++];
        for (let tries = 0; ; tries++) {
          try {
            const plain = await fetchPart(n, onBytes);
            fast.parts[n] = new Blob([plain]);
            if (many) { fast.plain.set(n, plain); crcStep(); }
            break;
          } catch (err) {
            if (failure) return;
            if (err.stop) { failure = err; return; }
            if (navigator.onLine === false) {
              status(t('Connection lost. Waiting for it to come back…'));
              await new Promise((ok) => window.addEventListener('online', ok, { once: true }));
              tries = -1;
              continue;
            }
            if (tries >= 5) { failure = Object.assign(new Error(''), { paused: true }); return; }
            await sleep(retryMs(tries));
          }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, queue.length) }, worker));
    if (failure) throw failure;
    const all = new Blob(fast.parts);
    fast = null;
    // One more download (the server counts it; it doesn't see the parts Cloudflare sends)
    fetch(`/api/drop/${id}/done`, { method: 'POST', headers: { 'X-Drop-Key': info.k } }).catch(() => {});
    return all;
  }
  const timeLeft = (s) => t('{time} left', { time: s < 60 ? t('{n} s', { n: Math.max(1, Math.round(s)) }) : s < 3600 ? t('{n} min', { n: Math.round(s / 60) }) : t('{n} h', { n: Math.round(s / 3600) }) });

  async function download() {
    const button = $('#drop-get');
    button.hidden = true;
    const bar = $('#drop-bar');
    bar.hidden = false;
    Awake.on();
    const setBar = (frac, speed = 0, left = 0) => {
      bar.firstElementChild.style.width = `${(frac * 100).toFixed(1)}%`;
      const pct = t('Downloading… {pct}%', { pct: Math.floor(frac * 100) });
      status(speed > 0 ? `${pct} · ${formatSize(Math.round(speed))}/s · ${timeLeft(left / speed)}` : pct);
    };
    setBar(0);
    try {
      let all;
      if (info.k && !note) all = await fastDownload(setBar);
      else {
        const r = await fetch(`/api/drop/${id}/data`, { cache: 'no-store', headers: pinHeader });
        if (r.status === 410) throw new Error(note ? t('This note was already read, or someone is reading it now.') : t('Someone is already downloading these files, or the one download was used.'));
        if (r.status === 404) throw new Error(t('This link has expired or was deleted.'));
        if (r.status === 423 && (await r.clone().json().catch(() => ({}))).error === 'paused') throw new Error(t('The sender paused this link for now. Try again later.'));
        if (!r.ok || !r.body) throw new Error('');
        // Decrypt part by part as the data arrives; with several files, each one's CRC-32 too (for the ZIP)
        const out = [];
        const many = !note && files.length > 1;
        crcs = many ? files.map(() => 0xffffffff) : null;
        const total = await readParts(r, 0, Math.max(1, Math.ceil(info.size / info.part)) - 1, (plain, n) => {
          out.push(plain);
          if (!many) return;
          const at = n * info.part;
          files.forEach((f, i) => {
            const a = Math.max(offsets[i], at);
            const b = Math.min(offsets[i] + f.size, at + plain.length);
            if (b > a) crcs[i] = crcUpdate(crcs[i], plain.subarray(a - at, b - at));
          });
        }, (got) => setBar(got / info.size));
        if (total !== info.size) throw new Error('');
        all = new Blob(out);
        out.length = 0;
      }
      if (all.size !== info.size) throw new Error('');
      const many = !note && files.length > 1;
      if (note) {
        const text = await all.text();
        const box = document.createElement('div');
        box.className = 'secret-note';
        box.innerHTML = '<pre></pre><p class="cta"><button type="button" class="open-app"></button></p>';
        box.querySelector('pre').textContent = text;
        const copy = box.querySelector('button');
        copy.textContent = t('Copy');
        copy.onclick = () => navigator.clipboard?.writeText(text).then(() => { copy.textContent = t('Copied'); }, () => {});
        $('#drop-files').replaceWith(box);
        bar.hidden = true;
        status(t('The note is now deleted from the server and won\'t open again. Copy it if you need it.'));
        return;
      }
      saved = files.map((f, i) => new Blob([all.slice(offsets[i], offsets[i] + f.size)], { type: f.type || 'application/octet-stream' }));
      const rows = [...$('#drop-files').children];
      const saveButtons = [];
      files.forEach((f, i) => {
        const a = document.createElement('a');
        a.className = 'save';
        a.href = URL.createObjectURL(saved[i]);
        a.download = baseName(f.name);
        a.textContent = t('Save');
        a.setAttribute('aria-label', `${t('Save')}: ${f.name}`);
        rows[i].querySelector('.acts').appendChild(a);
        if (f.size && canShow(kindOf(f))) addPreview(rows[i], i);
        saveButtons.push(a);
      });
      bar.hidden = true;
      if (many) {
        $('#drop-zip').hidden = false;
        status(t('Done. Save all as ZIP, or tap a file to save it.'));
      } else status(t('Done. Tap a file to save it.'));
      info.downloads = (info.downloads || 0) + 1;
      showStats();
      if (!partsOk()) { thumbnails(); playlist(); } // the photos and songs are here now
      photosButton();
      if (saveButtons.length === 1 && !(isIOS && /^(image|video)\//.test(saved[0].type))) saveButtons[0].click();
    } catch (err) {
      bar.hidden = true;
      if (err.paused) {
        // The parts it has are kept: the button (or the connection coming back) carries on from there
        status(t('The download paused: the connection was lost. Tap Resume download to carry on from where it stopped.'));
        button.textContent = t('Resume download');
        button.hidden = false;
        window.addEventListener('online', () => { if (!button.hidden) download(); }, { once: true });
        return;
      }
      window.omniReport?.('link', 'Download failed: ' + (err.message || err.name || 'unknown'));
      status(err.message || t('Download failed. Check the connection and try again.'));
      if (!err.message) button.hidden = false;
    } finally {
      Awake.off();
    }
  }

  // ---- Save to Photos (2026-12-19): on iPhone and iPad, the photos and videos of the link go to the share sheet
  // (Save Image / Save Video puts them in Photos), 20 at a time like the album page. Elsewhere Save is enough.
  function photosButton() {
    if (!isIOS || !navigator.canShare || !saved) return;
    const list = files.map((f, i) => ({ f, blob: saved[i] })).filter(({ f, blob }) => /^(image|video)\//.test(blob.type || '') || /^(image|video)$/.test(kindOf(f)));
    if (!list.length) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'open-app drop-big';
    btn.id = 'drop-photos';
    btn.textContent = t('Save to Photos');
    let from = 0;
    btn.onclick = async () => {
      const batch = list.slice(from, from + 20).map(({ f, blob }) => new File([blob], baseName(f.name), { type: blob.type || 'image/jpeg' }));
      if (!navigator.canShare({ files: batch })) return status(t('Tap a file to save it.'));
      try { await navigator.share({ files: batch }); } catch (err) { if (err.name === 'AbortError') return; return status(t('Tap a file to save it.')); }
      from += batch.length;
      if (from < list.length) btn.textContent = t('Save the next {n}', { n: Math.min(20, list.length - from) });
      else { from = 0; btn.textContent = t('Save to Photos'); status(t('Saved to Photos ✓')); }
    };
    const zip = $('#drop-zip');
    zip.parentNode.insertBefore(btn, zip);
  }
  $('#drop-get').onclick = download;
  init().catch((err) => {
    window.omniReport?.('link', 'Could not open the link: ' + ((err && err.message) || 'unknown'));
    status(t('Download failed. Check the connection and try again.'));
  });
})();
