/* InkWave · site copy (Dec 2026 refresh).
 * The admin "Content" tab stores headings in Firestore. Values that still equal an
 * older default are swapped for the new copy below, so the refresh shows up without
 * retyping anything. Text you type yourself in the admin panel always wins.
 */
(function () {
  const NEW = {
    heroKicker: '✦ INDEPENDENT POSTER STUDIO · BORN AT NITK',
    heroTitle: 'YOUR WALL.',
    heroAccent: 'YOUR OBSESSION.',
    heroDescription: 'Anime. Music. Motorsport. Cinema. Everything you’re obsessed with, now on your wall.',
    categoriesTitle: 'PICK YOUR OBSESSION.',
    shopTitle: 'THE FAN FAVOURITES.',
    customTitle: 'YOU IMAGINE IT. WE PRINT IT.'
  };
  const OLD = {
    heroKicker: ['POSTERS THAT INSPIRE · STUDENT-BUILT AT NITK SURATHKAL', 'STUDENT-BUILT POSTER STUDIO · NITK SURATHKAL'],
    heroTitle: ['MAKE YOUR WALL'],
    heroAccent: ['IMPOSSIBLE TO IGNORE.'],
    heroDescription: ['EXPLORE HUNDREDS OF POSTERS ACROSS MUSIC, ANIME, SPORT, CINEMA, CARS, SPACE, MOTIVATION AND MORE — OR BUILD A CUSTOM PRINT OF YOUR OWN.'],
    categoriesTitle: ['SHOP BY CATEGORIES', 'SHOP BY CATEGORY'],
    shopTitle: ['INKWAVES STUDIO PICKS', 'SHOP BESTSELLERS', 'BEST SELLERS'],
    customTitle: ['BUILD A POSTER THAT IS COMPLETELY YOURS.']
  };
  const norm = v => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().toUpperCase();
  // Returns a copy of settings with old defaults (or blanks) replaced by the new copy.
  window.inkwaveFreshCopy = function (settings) {
    const out = Object.assign({}, settings || {});
    Object.keys(NEW).forEach(k => {
      const v = norm(out[k]);
      if (!v || OLD[k].includes(v)) out[k] = NEW[k];
    });
    return out;
  };
  window.INKWAVE_NEW_COPY = NEW;
})();
