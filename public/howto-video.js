// How to Use: every feature has its own short video (public/media/how/<feature>.mp4: the real app doing it, with an
// English voice). It shows as a picture with a play button, so nothing is downloaded until it is pressed. Pressing it
// plays the video in the same place, with sound and captions in the page's language (public/media/how/cc-<lang>.json:
// {feature: [[start, end, text], ...]}, made from this page's own text). Without this script (or on the AMP copy) the
// picture is a link to the video file. The in-app How to Use window uses window.HowVideo.play() for its ▶ buttons.
(() => {
  const CC_V = 1;
  const langOf = () => ((document.documentElement.lang || 'en').toLowerCase().split('-')[0]) || 'en';
  const caps = {};
  const loadCaps = (lang) => caps[lang] || (caps[lang] = fetch(`/media/how/cc-${lang}.json?v=${CC_V}`)
    .then((r) => (r.ok ? r.json() : (lang === 'en' ? {} : loadCaps('en'))))
    .catch(() => ({})));

  function addCaptions(video, feature, lang) {
    if (!feature || typeof VTTCue === 'undefined' || !video.addTextTrack) return;
    loadCaps(lang).then((all) => {
      const cues = all && all[feature];
      if (!cues || !cues.length) return;
      const track = video.addTextTrack('captions', lang.toUpperCase(), lang);
      for (const [a, b, text] of cues) { try { track.addCue(new VTTCue(a, b, text)); } catch {} }
      track.mode = 'showing';
    });
  }

  // A <video> in place of `el`, playing now
  function play(el, src, { feature, poster, label, lang } = {}) {
    const video = document.createElement('video');
    video.controls = true;
    video.playsInline = true;
    video.preload = 'auto';
    if (poster) video.poster = poster;
    if (label) video.setAttribute('aria-label', label);
    video.src = src;
    const box = document.createElement('div');
    box.className = 'howto-video';
    box.appendChild(video);
    el.replaceWith(box);
    addCaptions(video, feature, lang || langOf());
    video.play().catch(() => {});
    video.focus();
    return video;
  }
  window.HowVideo = { play, addCaptions };

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a.howto-video');
    if (!link || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    const img = link.querySelector('img');
    play(link, link.href, { feature: link.dataset.f, poster: img ? img.currentSrc || img.src : '', label: img && img.alt });
  });
})();
