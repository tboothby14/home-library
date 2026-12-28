/* Pages, links and events. Pages live in the part of the address after "#", so links and the back button work. */
(function () {
  'use strict';
  var L = window.LibraryLogic, R = window.LibraryRender;
  var main = document.getElementById('main'), header = document.getElementById('top');
  if (!window.LIBRARY_BOOKS || !L || !R || !window.LibraryStore || !window.LibraryPublish || !window.LibraryManage) {
    main.innerHTML = '<div class="wrap page"><h1>The catalog did not load</h1><p>Please reload the page. If that does not help, a file is missing from the site.</p></div>';
    return;
  }
  var P = window.LibraryPublish;
  var store = window.LibraryStore.createStore(function () { return window.localStorage; }, function () { return window.sessionStorage; }, window.LIBRARY_CHANGES);
  var lib;
  // The catalog on screen: the base list, then the changes on the website, then the ones on this device.
  function libraryWith(extra) {
    var result = L.applyChanges(window.LIBRARY_BOOKS, store.all().concat(extra || [])), made = L.createLibrary(result.books);
    made.removed = result.removed; made.log = result.log;
    return made;
  }
  function rebuild() { lib = libraryWith(); }
  rebuild();
  var esc = R.esc, link = R.link, plural = L.plural;
  var READERS = ['Adults', 'Teens', 'Kids'];
  var STATUS = { confirmed: 'Confirmed', check: 'Please verify', unidentified: 'Not identified' };
  var PAGE = 100;
  var genres = L.GENRES.filter(function (g) { return g !== 'Not yet identified'; }).sort();
  var DRAWN = 'The drawings show the order of the books, not their real colors or sizes.';

  /* ---------- Search box with suggestions ---------- */

  var finders = 0;
  function finderHTML(opts) {
    var id = 'finder-' + (++finders);
    return '<form class="finder ' + (opts.className || '') + '" role="' + (opts.pick ? 'group' : 'search') + '" autocomplete="off">' +
      '<label for="' + id + '"' + (opts.hideLabel ? ' class="unseen"' : '') + '>' + esc(opts.label) + '</label>' +
      '<div class="finder-box"><input id="' + id + '" type="search" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="' + id +
      '-list" placeholder="' + esc(opts.placeholder) + '" value="' + esc(opts.value || '') + '" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="search">' +
      (opts.pick ? '' : '<button type="submit">Search</button>') + '</div>' +
      '<div class="finder-list" hidden><p class="finder-note"></p><ul role="listbox" id="' + id + '-list" aria-label="Suggestions"></ul></div>' +
      '<p class="unseen" role="status"></p></form>';
  }

  // opts: max, inline (list stays open), usable(book), choose(book), onResults(query, books), onActive(book)
  function startFinder(form, opts) {
    var input = form.querySelector('input'), box = form.querySelector('.finder-list');
    var list = form.querySelector('ul'), note = form.querySelector('.finder-note'), status = form.querySelector('[role=status]');
    var shown = [], total = 0, active = -1, timer;
    var choose = opts.choose || function (b) { go(R.bookLink(b)); };

    function setActive(i) {
      active = i;
      Array.prototype.forEach.call(list.children, function (li, n) {
        li.setAttribute('aria-selected', n === i ? 'true' : 'false');
        if (n === i && li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
      });
      if (i >= 0) input.setAttribute('aria-activedescendant', list.children[i].id);
      else input.removeAttribute('aria-activedescendant');
      if (opts.onActive) opts.onActive(shown[i] || null);
    }
    function open(yes) {
      box.hidden = !yes;
      input.setAttribute('aria-expanded', yes && list.children.length ? 'true' : 'false');
      if (!yes) setActive(-1);
    }
    function update() {
      var q = input.value.trim();
      var found = lib.search(q), books = opts.usable ? found.books.filter(opts.usable) : found.books;
      total = books.length;
      shown = books.slice(0, opts.max);
      list.innerHTML = shown.map(function (b, i) {
        return '<li role="option" aria-selected="false" id="' + list.id + '-' + i + '" data-n="' + i + '"><span class="option-text"><span class="title">' + esc(b.title) + '</span>' +
          '<span class="by">' + esc([b.author, R.copyText(b), R.statusText(b)].filter(Boolean).join(' · ')) + '</span></span>' + R.place(b) + '</li>';
      }).join('') + (!opts.choose && total > shown.length ?
        '<li role="option" aria-selected="false" class="all" id="' + list.id + '-all" data-n="' + shown.length + '">See all ' + total + ' results</li>' : '');
      note.textContent = !q ? '' : !total ? 'Nothing found for “' + q + '”. Try fewer words, or just the author’s last name.' :
        found.close ? 'No exact match. These are close spellings.' : '';
      note.hidden = !note.textContent;
      active = -1;
      input.removeAttribute('aria-activedescendant');
      open(!!q);
      clearTimeout(timer);
      timer = setTimeout(function () { status.textContent = q ? plural(total, 'result') : ''; }, 500);
      if (opts.onResults) opts.onResults(q, books);
    }
    function take(i) {
      if (i < shown.length) { choose(shown[i]); if (!opts.inline) open(false); }
      else submit();
    }
    function submit() {
      var q = input.value.trim();
      if (opts.choose) { if (shown.length) take(0); return; }
      if (!q) return;
      open(false);
      go(link('catalog', { q: q }));
    }
    input.addEventListener('input', update);
    input.addEventListener('focus', function () { if (input.value.trim() && !opts.inline && !opts.quietFocus) update(); });
    input.addEventListener('keydown', function (e) {
      var n = list.children.length;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (box.hidden && input.value.trim()) update();
        n = list.children.length;
        if (!n) return;
        e.preventDefault();
        setActive(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1);
      } else if (e.key === 'Enter') {
        if (e.isComposing) return;
        e.preventDefault();
        if (active >= 0) take(active); else submit();
      } else if (e.key === 'Escape' && !box.hidden) {
        e.preventDefault();
        if (opts.inline) { input.value = ''; update(); } else open(false);
      }
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    list.addEventListener('mousedown', function (e) { e.preventDefault(); });
    list.addEventListener('click', function (e) {
      var li = e.target.closest('li');
      if (li) take(+li.dataset.n);
    });
    if (!opts.inline) form.addEventListener('focusout', function (e) { if (!form.contains(e.relatedTarget)) open(false); });
    return { update: update, input: input };
  }

  /* ---------- Lighting up books on a map that is already on the page ---------- */

  function mapLights(room) {
    var bars = [], shelves = {};
    room.querySelectorAll('rect[data-i]').forEach(function (r) { bars[r.dataset.i] = r; });
    room.querySelectorAll('.shelf').forEach(function (a) { shelves[a.dataset.code] = { el: a, num: a.querySelector('i'), was: a.querySelector('i').textContent, label: a.getAttribute('aria-label') }; });
    var on = [], picked = null;
    return {
      show: function (books) {
        on.forEach(function (r) { r.classList.remove('hit'); });
        on = [];
        var counts = {};
        (books || []).forEach(function (b) {
          var r = bars[lib.indexOf(b)], c = L.code(b);
          if (r) { r.classList.add('hit'); on.push(r); }
          counts[c] = (counts[c] || 0) + 1;
        });
        room.classList.toggle('searching', !!books);
        Object.keys(shelves).forEach(function (c) {
          var s = shelves[c], n = counts[c];
          s.el.classList.toggle('lit', !!n);
          s.num.textContent = books ? n || '' : s.was;
          s.el.setAttribute('aria-label', s.label + (n ? ', ' + n + ' found here' : ''));
        });
        return Object.keys(counts).length;
      },
      pick: function (book) {
        if (picked) picked.classList.remove('current');
        picked = book && shelves[L.code(book)] ? shelves[L.code(book)].el : null;
        if (picked) picked.classList.add('current');
      }
    };
  }

  function idSet(books) {
    var out = {};
    books.forEach(function (b) { out[b.id] = 1; });
    return out;
  }

  /* ---------- Pages ---------- */

  var pages = {};

  function picksList(picks, label) {
    return '<ul class="items" aria-label="' + esc(label) + '">' + picks.map(function (p) {
      return R.bookItem(lib, p.book, { reason: p.reason, reach: true, copy: false });
    }).join('') + '</ul>';
  }

  var HOW_TO = '<p><b>How to read a label</b></p><p>' + R.tag('B4') + ' means section B, 4th shelf from the top.</p>' +
    '<p>Each thin line is one book. Press a shelf to see what is on it.</p>';

  pages[''] = function (p) {
    var s = lib.stats, turn = Math.floor(Math.random() * 1e6);
    var counts = lib.tally(lib.books, 'genre'), readers = lib.tally(lib.books, 'audience');
    return {
      title: '', home: true,
      html: '<section class="hero dark"><div class="wrap hero-grid"><div class="hero-find"><h1 tabindex="-1">The Home Library</h1>' +
        '<p class="lead">Type a title or an author. The map lights up to show you where the book is.</p>' +
        finderHTML({ label: 'Find a book', placeholder: 'Title, author, series or shelf', value: p.q, className: 'big' }) +
        '<div class="hero-below"><p class="actions"><button type="button" class="button" data-do="surprise">Surprise me</button> ' +
        '<a class="button quiet" href="#/recommend">Help me choose</a></p>' +
        '<dl class="figures"><div><dt>Entries</dt><dd>' + s.entries + '</dd></div><div><dt>Different titles</dt><dd>' + s.titles + '</dd></div>' +
        '<div><dt>Series</dt><dd>' + s.series + '</dd></div><div><dt>Shelves with books</dt><dd>' + s.shelves + '</dd></div></dl></div></div>' +
        '<div class="hero-map"><h2 class="unseen">Map of the room</h2>' + R.roomMap(lib, { note: '<div id="map-note">' + HOW_TO + '</div>' }) + '</div></div></section>' +

        '<section class="wrap band"><div class="band-head"><h2>Browse by genre</h2><p><a href="#/catalog">See the full catalog</a></p></div>' +
        '<ul class="index">' + genres.map(function (g) {
          return '<li><a href="' + link('catalog', { genre: g }) + '"><span>' + esc(g) + '</span><i aria-hidden="true"></i><b>' + (counts[g] || 0) + '</b></a></li>';
        }).join('') + '</ul><p class="readers">By reader: ' + READERS.map(function (r) {
          return '<a href="' + link('catalog', { reader: r }) + '">' + r + ' <b>' + (readers[r] || 0) + '</b></a>';
        }).join(' ') + '</p></section>' +

        '<section class="wrap band"><div class="band-head"><h2>Something to read next</h2><p>' + READERS.map(function (r) {
          return '<a href="' + link('recommend', { by: 'genre', reader: r }) + '">For ' + r.toLowerCase() + '</a>';
        }).join(' ') + '</p></div><div id="home-picks">' + picksList(lib.recommendFor('', [], { limit: 6, turn: turn }), 'Suggestions') + '</div>' +
        '<p class="actions"><button type="button" class="button" data-do="more-picks">Show different ones</button> ' +
        '<a class="button quiet" href="' + link('recommend', { by: 'book' }) + '">Start from a book you liked</a></p></section>',
      ready: function () {
        var hero = main.querySelector('.hero'), note = document.getElementById('map-note'), timer;
        var lights = mapLights(main.querySelector('.room'));
        var f = startFinder(main.querySelector('.finder'), {
          max: window.matchMedia('(max-width: 43.99rem)').matches ? 4 : 6, inline: true,
          onActive: function (b) { lights.pick(b); },
          onResults: function (q, books) {
            var n = lights.show(q ? books : null);
            hero.classList.toggle('typing', !!q);
            note.innerHTML = !q ? HOW_TO : books.length ? '<p><b>' + plural(books.length, 'book') + ' on ' + plural(n, 'shelf', 'shelves') + '</b></p><p>The yellow lines are your books. The numbers show how many are on each shelf.</p>' :
              '<p><b>No books found</b></p><p>Try fewer words, or check the spelling.</p>';
            clearTimeout(timer);
            // Keep the words in the address, so the back button returns to this search.
            timer = setTimeout(function () { if (parse().path === '') quietReplace(link('', { q: q })); }, 400);
          }
        });
        if (p.q) f.update();
      }
    };
  };

  /* ----- Catalog and search results ----- */

  var SORTS = [['title', 'Title'], ['author', 'Author'], ['genre', 'Genre'], ['location', 'Location']];

  pages.catalog = pages.search = function (p) {
    var q = (p.q || '').trim();
    var values = { genre: p.genre, reader: p.reader, section: p.section, status: p.status, series: p.series, author: p.author };
    var found = q ? lib.search(q) : { books: lib.books, close: false };
    var list = lib.filter(found.books, values);
    var natural = q ? 'best' : p.series ? 'series' : 'title';
    var known = SORTS.map(function (s) { return s[0]; }).concat(natural);
    var sort = known.indexOf(p.sort) >= 0 ? p.sort : natural, down = p.dir === 'desc' && sort !== 'best' && sort !== 'series';
    if (sort !== 'best') list = lib.sort(list, sort, down);
    var pagesCount = Math.max(1, Math.ceil(list.length / PAGE));
    var page = Math.min(pagesCount, Math.max(1, parseInt(p.page, 10) || 1));
    var slice = list.slice((page - 1) * PAGE, page * PAGE);

    function url(change) {
      var next = { q: q, genre: p.genre, reader: p.reader, section: p.section, status: p.status, series: p.series, author: p.author,
        sort: sort === natural ? '' : sort, dir: down ? 'desc' : '' };
      Object.keys(change).forEach(function (k) { next[k] = change[k]; });
      return link('catalog', next);
    }
    function facet(key, title, options) {
      var counts = lib.tally(lib.filter(found.books, values, key), { reader: 'audience' }[key] || key);
      return '<div class="facet"><h3>' + title + '</h3><ul>' + options.filter(function (o) { return counts[o[0]] || p[key] === o[0]; }).map(function (o) {
        var on = p[key] === o[0], change = {};
        change[key] = on ? '' : o[0];
        return '<li><a data-k="' + key + '-' + esc(o[0]) + '" href="' + esc(url(change)) + '"' + (on ? ' aria-current="true"' : '') + '><span>' + esc(o[1]) +
          (on ? '<span class="unseen"> (on, press to remove)</span>' : '') + '</span><b>' + (counts[o[0]] || 0) + '</b></a></li>';
      }).join('') + '</ul></div>';
    }
    var names = { genre: 'Genre', reader: 'Reader', section: 'Section', status: 'Status', series: 'Series', author: 'Author' };
    var chips = Object.keys(names).filter(function (k) { return p[k]; }).map(function (k) {
      var change = {}; change[k] = '';
      return '<li><a data-k="chip-' + k + '" href="' + esc(url(change)) + '">' + names[k] + ': ' + esc(k === 'status' ? STATUS[p[k]] || p[k] : p[k]) + ' <span aria-hidden="true">×</span><span class="unseen">remove</span></a></li>';
    });
    if (q) chips.unshift('<li><a data-k="chip-q" href="' + esc(url({ q: '', sort: sort === 'best' ? '' : sort })) + '">Search: ' + esc(q) + ' <span aria-hidden="true">×</span><span class="unseen">remove</span></a></li>');

    function head(key, label) {
      var on = sort === key, next = on && !down ? 'desc' : '';
      return '<th scope="col" role="columnheader"' + (on ? ' aria-sort="' + (down ? 'descending' : 'ascending') + '"' : '') + '><a data-k="sort-' + key + '" href="' +
        esc(url({ sort: key === natural ? '' : key, dir: next })) + '">' + label + '<span class="arrow" aria-hidden="true">' + (on ? (down ? '↓' : '↑') : '') + '</span></a></th>';
    }
    var rows = slice.map(function (b) {
      var small = [R.seriesText(b), R.copyText(b)].filter(Boolean).join('. ');
      return '<tr role="row"><td role="cell" class="c-title"><a class="title" href="' + R.bookLink(b) + '">' + esc(b.title) + '</a>' + R.statusMark(b) +
        (small ? '<span class="reason">' + esc(small) + '</span>' : '') + '</td><td role="cell" class="c-author">' + esc(b.author) + '</td><td role="cell" class="c-genre">' + esc(b.genre) +
        '</td><td role="cell" class="c-reader">' + esc(b.audience) + '</td><td role="cell" class="c-place">' + R.place(b) + '</td></tr>';
    }).join('');

    var pager = pagesCount < 2 ? '' : '<nav class="pager" aria-label="Pages">' +
      (page > 1 ? '<a href="' + esc(url({ page: page - 1 > 1 ? page - 1 : '' })) + '">Previous</a>' : '') +
      Array.apply(null, Array(pagesCount)).map(function (_, i) {
        return '<a href="' + esc(url({ page: i ? i + 1 : '' })) + '"' + (i + 1 === page ? ' aria-current="page"' : '') + ' aria-label="Page ' + (i + 1) + '">' + (i + 1) + '</a>';
      }).join('') + (page < pagesCount ? '<a href="' + esc(url({ page: page + 1 })) + '">Next</a>' : '') + '</nav>';

    var heading = q ? 'Results for “' + q + '”' : p.series ? p.series : p.author ? 'Books by ' + p.author : 'Catalog';
    var sortOptions = (natural === 'best' ? [['best', 'Best match']] : natural === 'series' ? [['series', 'Series order']] : []).concat(SORTS);
    return {
      title: heading, q: q,
      html: '<div class="wrap page"><h1 tabindex="-1">' + esc(heading) + '</h1>' +
        (found.close ? '<p class="notice">No exact match for “' + esc(q) + '”. These are close spellings.</p>' : '') +
        '<div class="catalog"><details class="filters"' + (window.matchMedia('(min-width: 60rem)').matches || filtersOpen ? ' open' : '') + '><summary>Filter the list</summary><div class="facets">' +
        facet('reader', 'Reader', READERS.map(function (r) { return [r, r]; })) +
        facet('genre', 'Genre', genres.concat('Not yet identified').map(function (g) { return [g, g]; })) +
        facet('section', 'Section', Object.keys(L.SECTIONS).map(function (s) { return [s, s + ', ' + L.SECTIONS[s].wall.toLowerCase()]; })) +
        facet('status', 'Status', Object.keys(STATUS).map(function (s) { return [s, STATUS[s]]; })) + '</div></details>' +
        '<div class="results"><div class="bar"><p class="count" role="status"><b>' + list.length + '</b> ' + (list.length === 1 ? 'entry' : 'entries') +
        (pagesCount > 1 ? ', showing ' + ((page - 1) * PAGE + 1) + ' to ' + ((page - 1) * PAGE + slice.length) : '') + '</p>' +
        '<p class="sorter"><label for="sort">Sort by</label> <select id="sort" data-k="sort">' + sortOptions.map(function (s) {
          return '<option value="' + esc(url({ sort: s[0] === natural ? '' : s[0], dir: '' })) + '"' + (s[0] === sort ? ' selected' : '') + '>' + s[1] + '</option>';
        }).join('') + '</select></p></div>' +
        (chips.length ? '<ul class="chips" aria-label="Filters that are on">' + chips.join('') + (chips.length > 1 || !q ? '<li><a class="clear" data-k="clear" href="' + link('catalog', { q: '' }) + '">Clear all filters</a></li>' : '') + '</ul>' : '') +
        (list.length ? (chips.length ? '<p class="on-map"><a href="' + esc(url({}).replace('#/catalog', '#/room')) + '">Show these on the room map</a></p>' : '') +
          '<table role="table"><caption class="unseen">' + esc(heading) + '</caption><thead role="rowgroup"><tr role="row">' + head('title', 'Title') + head('author', 'Author') + head('genre', 'Genre') +
          '<th scope="col" role="columnheader">Reader</th>' + head('location', 'Location') + '</tr></thead><tbody role="rowgroup">' + rows + '</tbody></table>' + pager
          : '<div class="empty"><p>Nothing matches.</p><p>' + (q ? 'Try fewer words, or just the author’s last name. ' : '') + (chips.length ? 'You can also remove a filter above.' : '') + '</p></div>') +
        '</div></div></div>',
      ready: function () {
        main.querySelector('#sort').addEventListener('change', function (e) { go(e.target.value); });
        main.querySelector('.filters').addEventListener('toggle', function (e) { filtersOpen = e.target.open; });
      }
    };
  };
  var filtersOpen = false;

  /* ----- One book ----- */

  function listPart(books, book, moreHref, max, known) {
    var at = Math.max(0, books.indexOf(book)), from = 0;
    if (books.length > max) from = Math.min(Math.max(0, at - Math.floor(max / 2)), books.length - max);
    return '<ul class="items two">' + books.slice(from, from + max).map(function (b) { return R.bookItem(lib, b, { current: b === book, inSeries: !!book, sameAuthor: known }); }).join('') + '</ul>' +
      (books.length > max ? '<p><a href="' + moreHref + '">See all ' + books.length + ' in the catalog</a></p>' : '');
  }

  pages.book = function (p, id) {
    var b = lib.get(id);
    if (!b && lib.removed[id]) return manage.removedPage(id);
    if (!b) return missing('We can’t find that book', 'The link may be old, or the book may have moved to a new place in the catalog.');
    var code = L.code(b), near = lib.neighbors(b), info = L.rowInfo(b.row), copies = lib.copiesOf(b), reach = lib.reachNote(b);
    var unknown = b.status === 'unidentified';
    function named(x) { return '<a href="' + R.bookLink(x) + '">' + esc(x.title) + '</a>'; }
    var sides = [near.before && (info.stack ? 'Above it: ' : 'On its left: ') + named(near.before), near.after && (info.stack ? 'Below it: ' : 'On its right: ') + named(near.after)].filter(Boolean);
    var note = b.status === 'check' && lib.isDescribed(b) ? 'We could not read the title, so the name above only describes the book. Please check it when you are at the shelf.' :
      b.status === 'check' ? 'This is our best reading of the spine. Please verify it when you have the book in your hand.' :
      unknown ? 'We could not read this spine in the photo, so the name above only describes how it looks.' : '';
    var facts = [
      ['Location', R.place(b)],
      ['Author', lib.peopleOf(b).length ? '<a href="' + link('catalog', { author: lib.peopleOf(b)[0] }) + '">' + esc(b.author) + '</a>' : unknown ? '' : 'Not listed'],
      ['Series', b.series && '<a href="' + link('catalog', { series: b.series }) + '">' + esc(b.series) + '</a>' + (b.seriesNumber != null ? ', book ' + b.seriesNumber : '')],
      ['Genre', '<a href="' + link('catalog', { genre: b.genre }) + '">' + esc(b.genre) + '</a>'],
      ['Reader', b.audience && '<a href="' + link('catalog', { reader: b.audience }) + '">' + esc(b.audience) + '</a>'],
      ['Copies', copies.length > 1 && copies.map(function (c) {
        return '<span class="copy">' + (c === b ? 'This one, copy ' + c.copy + ': ' + R.place(c) : '<a href="' + R.bookLink(c) + '">Copy ' + c.copy + '</a>: ' + R.place(c)) + '</span>';
      }).join('')],
      ['Note', b.note && esc(b.note)],
      ['Status', STATUS[b.status]],
      ['Saved', manage.isLocal(b.id) && 'Changes to this book are on this device only. <a href="#/manage?do=save">Save them to the website</a>']
    ].filter(function (f) { return f[1]; });

    var seriesBooks = b.series ? lib.inSeries(b.series) : [];
    var unnumbered = seriesBooks.filter(function (x) { return x.seriesNumber == null; }).length;
    var authorBooks = lib.moreByAuthor(b).filter(function (x) { return !b.series || x.series !== b.series; });
    var similar = lib.isDescribed(b) ? [] : lib.recommendFrom(b, { limit: 6, othersOnly: true });
    var who = lib.peopleOf(b)[0];
    return {
      title: b.title,
      html: '<article class="wrap page book"><div class="record">' + R.plate(b) + '<div><h1 tabindex="-1" class="title">' + esc(b.title) + '</h1>' +
        (b.author ? '<p class="lead">' + esc(b.author) + '</p>' : '') + (note ? '<p class="notice ' + b.status + '">' + note + '</p>' : '') +
        '<dl class="facts">' + facts.map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + f[1] + '</dd></div>'; }).join('') + '</dl>' +
        '<p class="actions"><a class="button quiet" href="' + link('manage', { do: 'edit', id: b.id }) + '">' + (b.status === 'confirmed' ? 'Edit or move' : 'Correct this entry') + '</a> ' +
        '<a class="button quiet" href="' + link('manage', { do: 'remove', id: b.id }) + '">Remove</a></p></div></div></article>' +
        '<section class="dark locate"><div class="wrap"><div class="locate-grid"><div><h2>Where it is</h2><p class="where">' + R.tag(code) + ' <span>' + esc(L.locationText(b)) + '</span></p>' +
        (reach ? '<p class="reach">' + esc(reach) + '</p>' : '') + (sides.length ? '<ul class="sides"><li>' + sides.join('</li><li>') + '</li></ul>' : '') +
        R.rowDrawing(lib, near.row, b.id) + '<p class="fine">' + esc(info.label) + ', counted from the ' + (info.stack ? 'top' : 'left') + '. ' + DRAWN + '</p>' +
        '<p class="actions"><a class="button quiet" href="#/shelf/' + code + '">See all of shelf ' + code + '</a></p></div>' +
        '<div class="locate-map">' + R.roomMap(lib, { shelf: code, book: b.id, className: 'small' }) + '</div></div></div></section>' +
        '<div class="wrap related">' +
        (seriesBooks.length > 1 ? '<section class="band"><h2>' + esc(b.series) + ' in order</h2>' +
          (unnumbered ? '<p class="fine">' + (unnumbered === seriesBooks.length ? 'We don’t have book numbers for this series, so it is listed by title.' : 'We don’t have a number for every book. Those are listed last, by title.') + '</p>' : '') +
          listPart(seriesBooks, b, link('catalog', { series: b.series }), 12, b.author) + '</section>' : '') +
        (authorBooks.length ? '<section class="band"><h2>More by ' + esc(who) + '</h2>' + listPart(authorBooks, null, link('catalog', { author: who }), 8, who) + '</section>' : '') +
        (similar.length ? '<section class="band"><h2>Similar books</h2>' + picksList(similar, 'Similar books') + '<p><a href="' + link('recommend', { by: 'book', like: b.id }) + '">Get more suggestions from this book</a></p></section>' : '') +
        '</div>',
      ready: function () {
        var frame = main.querySelector('.drawing'), here = main.querySelector('.spine.here');
        if (frame && here) frame.scrollLeft = here.offsetLeft - frame.clientWidth / 2 + here.offsetWidth / 2;
      }
    };
  };

  /* ----- Suggestions ----- */

  pages.recommend = function (p) {
    var by = p.by || (p.like ? 'book' : p.reader || p.genre ? 'genre' : p.pick ? 'surprise' : 'book');
    var turn = Math.max(0, parseInt(p.turn, 10) || 0), body = '', title = 'What to read';
    var chosen = [].concat(p.genres || p.genre || []);
    var tabs = [['book', 'From a book you liked'], ['genre', 'By reader and genre'], ['surprise', 'Surprise me']];

    if (by === 'surprise') {
      var b = p.pick && lib.get(p.pick);
      if (b && b.status === 'unidentified') b = null;
      body = '<div class="choose"><fieldset><legend>Who is it for?</legend>' + radios('', p.reader) + '</fieldset>' +
        '<p><button type="button" class="button" data-do="surprise">' + (b ? 'Pick another' : 'Surprise me') + '</button></p></div>' +
        (b ? '<section class="band surprise" aria-label="Your surprise">' + R.plate(b) + '<div><p class="eyebrow">Try this one</p><h2 class="title"><a href="' + R.bookLink(b) + '">' + esc(b.title) + '</a></h2>' +
          (b.author ? '<p class="lead">' + esc(b.author) + '</p>' : '') + '<p>' + esc([b.genre, b.audience, R.seriesText(b)].filter(Boolean).join('. ')) + '.</p>' +
          '<p class="where">' + R.tag(L.code(b)) + ' <span>' + esc(L.locationText(b)) + '</span></p>' + (lib.reachNote(b) ? '<p class="reach">' + esc(lib.reachNote(b)) + '</p>' : '') + '</div></section>' : '');
    } else if (by === 'genre') {
      var asked = p.reader || chosen.length;
      var picks = asked ? lib.recommendFor(p.reader || '', chosen, { limit: 12, turn: turn }) : [];
      body = '<form class="choose" id="by-genre"><fieldset><legend>Who is it for?</legend>' + radios('', p.reader) + '</fieldset>' +
        '<fieldset><legend>Which genres? Leave blank for any.</legend><div class="ticks">' + genres.map(function (g) {
          return '<label><input type="checkbox" name="genre" value="' + esc(g) + '"' + (chosen.indexOf(g) >= 0 ? ' checked' : '') + '> ' + esc(g) + '</label>';
        }).join('') + '</div></fieldset><p><button type="submit" class="button">Show suggestions</button></p></form>' +
        (asked ? '<section class="band" id="answers"><h2 tabindex="-1">' + (picks.length ? 'Suggestions' : 'No books fit that') + '</h2>' +
          (picks.length ? picksList(picks, 'Suggestions') + again(picks.length === 12) : '<p>Try another reader or more genres.</p>') + '</section>' : '');
    } else {
      by = 'book';
      var seed = p.like && lib.get(p.like);
      if (seed && seed.status === 'unidentified') seed = null;
      body = '<div class="choose">' + finderHTML({ pick: true, label: seed ? 'Choose a different book' : 'Which book did you like?', placeholder: 'Start typing a title or author' }) + '</div>' +
        (p.like && !seed ? '<p class="notice">We can’t suggest books from that one. Please choose another.</p>' : '') +
        (seed ? '<section class="band" id="answers"><h2 tabindex="-1">Because you liked <a class="title" href="' + R.bookLink(seed) + '">' + esc(seed.title) + '</a></h2>' +
          picksList(lib.recommendFrom(seed, { limit: 10, turn: turn }), 'Suggestions') + again(true) + '</section>' : '');
    }
    function radios(_, value) {
      return '<div class="ticks across">' + [['', 'Anyone']].concat(READERS.map(function (r) { return [r, r]; })).map(function (r) {
        return '<label><input type="radio" name="reader" value="' + r[0] + '"' + ((value || '') === r[0] ? ' checked' : '') + '> ' + r[1] + '</label>';
      }).join('') + '</div>';
    }
    function again(yes) {
      return yes ? '<p><a class="button" data-k="again" href="' + link('recommend', { by: by, like: p.like, reader: p.reader, genre: chosen, turn: turn + 1 }) + '">Show different ones</a></p>' : '';
    }
    return {
      title: title,
      html: '<div class="wrap page"><h1 tabindex="-1">What to read</h1><nav class="tabs" aria-label="Ways to choose">' + tabs.map(function (t) {
        return '<a data-k="tab-' + t[0] + '" href="' + link('recommend', { by: t[0] }) + '"' + (t[0] === by ? ' aria-current="page"' : '') + '>' + t[1] + '</a>';
      }).join('') + '</nav>' + body + '</div>',
      ready: function () {
        var f = main.querySelector('.finder'), form = main.querySelector('#by-genre');
        if (f) startFinder(f, {
          max: 7,
          usable: function (b) { return b.status !== 'unidentified' && (b.copy == null || b.copy === 1); },
          choose: function (b) { go(link('recommend', { by: 'book', like: b.id })); }
        });
        // Only offer genres that have books for the chosen reader.
        function fitGenres() {
          var reader = form.querySelector('input[name=reader]:checked').value;
          var usable = lib.tally(lib.books.filter(function (x) { return !lib.isDescribed(x) && (!reader || x.audience === reader); }), 'genre');
          form.querySelectorAll('input[name=genre]').forEach(function (box) {
            box.disabled = box.parentNode.hidden = !usable[box.value];
          });
        }
        if (form) { fitGenres(); form.addEventListener('change', fitGenres); }
        if (form) form.addEventListener('submit', function (e) {
          e.preventDefault();
          var data = new FormData(form);
          go(link('recommend', { by: 'genre', reader: data.get('reader'), genre: data.getAll('genre') }));
        });
      }
    };
  };

  /* ----- Room map and shelves ----- */

  pages.room = function (p) {
    var values = { genre: p.genre, reader: p.reader, section: p.section, status: p.status, series: p.series, author: p.author };
    var narrowed = p.q || Object.keys(values).some(function (k) { return values[k]; });
    var books = narrowed ? lib.filter(p.q ? lib.search(p.q).books : lib.books, values) : [];
    var codes = {};
    books.forEach(function (b) { codes[L.code(b)] = (codes[L.code(b)] || 0) + 1; });
    var deep = L.allShelves().filter(function (c) { return lib.shelves[c] && lib.shelves[c].deep; });
    var what = [p.q && '“' + p.q + '”', p.series, p.author, p.genre, p.reader, p.section && 'section ' + p.section, p.status && STATUS[p.status]].filter(Boolean).join(', ');
    return {
      title: 'Room map', q: p.q,
      html: '<section class="dark map-page"><div class="wrap"><h1 tabindex="-1">Room map</h1>' +
        (narrowed ? '<p class="lead">' + plural(books.length, 'book') + ' on ' + plural(Object.keys(codes).length, 'shelf', 'shelves') + ' for ' + esc(what) + '. The numbers show how many are on each shelf.</p><p class="actions"><a class="button quiet" href="' +
          link('catalog', Object.assign({ q: p.q }, values)) + '">Back to the list</a> <a class="button quiet" href="#/room">Clear the map</a></p>'
          : '<p class="lead">Press a shelf to see its books in order. Shelf 1 is at the top.</p>') +
        R.roomMap(lib, { hits: narrowed ? idSet(books) : null, className: 'large' }) + '<p class="fine">' + DRAWN + '</p></div></section>' +
        '<div class="wrap"><section class="band"><h2>Shelves with two rows</h2><p>These shelves have books behind the front row. Move the front books to reach them.</p><p class="tag-links">' + deep.map(function (c) {
          return '<a href="#/shelf/' + c + '">' + R.tag(c) + '<span class="unseen">Shelf ' + c + '</span></a>';
        }).join(' ') + '</p></section><section class="band"><h2>Every shelf</h2><div class="walls">' + ['Left wall', 'Window wall'].map(function (w) {
          return '<div><h3>' + w + '</h3>' + Object.keys(L.SECTIONS).filter(function (s) { return L.SECTIONS[s].wall === w; }).map(function (s) {
            return '<h4>Section ' + s + (s === 'H' ? ', above the second window' : '') + '</h4><ul class="shelf-list">' + L.allShelves().filter(function (c) { return c[0] === s; }).map(function (c) {
              return '<li><a href="#/shelf/' + c + '">' + R.tag(c) + ' <span>' + esc(R.shelfLabel(lib, c).replace(/\. No books$/, '')) + '</span></a></li>';
            }).join('') + '</ul>';
          }).join('') + '</div>';
        }).join('') + '</div></section></div>'
    };
  };

  pages.shelf = function (p, raw) {
    var code = L.shelfOf(String(raw || '').toUpperCase()), all = L.allShelves().filter(function (c) { return L.shelfOf(c) === c; }), at = all.indexOf(code);
    if (at < 0) return missing('We don’t have a shelf called “' + raw + '”', 'Shelves run from A1 to H1. Pick one on the room map.');
    var shelf = lib.shelves[code], thing = L.LANDMARKS[code], phrase = L.shelfPhrase(code[0], +code[1]);
    function rowSection(row) {
      return '<section class="shelf-row"><h2>' + esc(row.info.label) + ' <span>' + plural(row.books.length, 'book') + ', ' + (row.info.stack ? 'top to bottom' : 'left to right') + '</span></h2>' +
        (row.info.behind ? '<p class="reach">Behind the front row: move the front books to reach it.</p>' : '') +
        R.rowDrawing(lib, row.books) + '<ol class="order">' + row.books.map(function (b) {
          return '<li><a class="title" href="' + R.bookLink(b) + '">' + esc(b.title) + '</a>' + R.statusMark(b) + (b.author ? ' <span class="by">' + esc(b.author) + '</span>' : '') + '</li>';
        }).join('') + '</ol></section>';
    }
    return {
      title: 'Shelf ' + L.shelfName(code),
      html: '<div class="wrap page"><div class="shelf-head"><h1 tabindex="-1">Shelf ' + R.tag(L.shelfName(code)) + '</h1><p class="lead">' + esc(phrase) + '. ' + (shelf ? plural(shelf.count, 'book') + '.' + (thing ? ' Also here: ' + esc(thing.text.charAt(0).toLowerCase() + thing.text.slice(1)) + '.' : '') : '') + '</p>' +
        '<nav class="pager" aria-label="Other shelves">' + (at ? '<a href="#/shelf/' + all[at - 1] + '">Previous: ' + all[at - 1] + '</a>' : '') + (all[at + 1] ? '<a href="#/shelf/' + all[at + 1] + '">Next: ' + all[at + 1] + '</a>' : '') + '<a href="#/room">Whole room</a><a href="' + link('manage', { shelf: code }) + '">Add a book here</a></nav></div>' +
        '<div class="shelf-grid"><div>' + (shelf ? shelf.rows.map(rowSection).join('') + '<p class="fine">' + DRAWN + '</p>' :
          '<p class="empty">' + (thing ? esc(thing.text) + '. There are no books here.' : 'No cataloged books.') + '</p>') + '</div>' +
        '<div class="dark side-map">' + R.roomMap(lib, { shelf: code, className: 'small' }) + '</div></div></div>'
    };
  };

  /* ----- Needs checking ----- */

  var TICKS = 'home-library-checked';
  function readTicks() { try { return JSON.parse(localStorage.getItem(TICKS)) || {}; } catch (e) { return {}; } }

  pages.check = function () {
    var list = lib.toCheck(), groups = {}, ticks = readTicks();
    list.forEach(function (b) { (groups[L.code(b)] = groups[L.code(b)] || []).push(b); });
    return {
      title: 'Needs checking',
      html: '<div class="wrap page check-page"><h1 tabindex="-1">Needs checking</h1>' +
        '<p class="lead">' + (list.length ? plural(lib.stats.check, 'title') + ' to verify and ' + plural(lib.stats.unidentified, 'spine') + ' we could not read. They are in shelf order, so you can walk around the room with this page.' :
          'Every book in the catalog has been checked.') + '</p>' +
        '<p>Shelf positions come from photos taken in December 2026. Changes made on this site since then are included. Books move, so some may still have drifted.</p>' +
        '<p class="actions"><button type="button" class="button" data-do="print">Print this list</button> <span class="fine">Ticks only mark your place, on this device. To fix an entry, press Correct.</span></p>' +
        L.allShelves().filter(function (c) { return groups[c]; }).map(function (c) {
          return '<section class="check-group"><h2><a href="#/shelf/' + c + '">' + R.tag(c) + '</a> <span>' + esc(L.shelfPhrase(c[0], +c[1])) + '</span></h2><ul>' + groups[c].map(function (b) {
            var n = lib.neighbors(b), stack = L.rowInfo(b.row).stack, reach = lib.reachNote(b);
            var beside = [n.before && (stack ? 'below ' : 'right of ') + '“' + n.before.title + '”', n.after && (stack ? 'above ' : 'left of ') + '“' + n.after.title + '”'].filter(Boolean).join(', ');
            return '<li><input type="checkbox" id="t-' + esc(b.id) + '" data-tick="' + esc(b.id) + '"' + (ticks[b.id] ? ' checked' : '') + ' aria-label="Checked: ' + esc(b.title) + '"><div><a class="title" href="' + R.bookLink(b) + '">' + esc(b.title) + '</a>' + R.statusMark(b) +
              (b.author ? '<span class="by">' + esc(b.author) + '</span>' : '') + '<span class="spot">' + esc(L.rowInfo(b.row).label + ', ' + L.positionPhrase(b)) + (beside ? '. It is ' + esc(beside) : '') + '.</span>' +
              (b.note ? '<span class="spot">Note: ' + esc(b.note) + '.</span>' : '') + (reach ? '<span class="reach">' + esc(reach) + '</span>' : '') +
              '</div><a class="correct" href="' + link('manage', { do: 'edit', id: b.id }) + '">Correct<span class="unseen"> ' + esc(b.title) + '</span></a></li>';
          }).join('') + '</ul></section>';
        }).join('') + '</div>'
    };
  };

  /* ----- Add or remove (its pages are in manage.js) ----- */

  var manage = window.LibraryManage({
    lib: function () { return lib; }, libraryWith: libraryWith, rebuild: rebuild, store: store, go: go, main: main, genres: genres, readers: READERS,
    show: function () { show(); }, parse: parse, missing: missing, finderHTML: finderHTML, startFinder: startFinder, drawn: DRAWN
  });
  pages.manage = manage.page;

  function missing(title, text) {
    return {
      title: title,
      html: '<div class="wrap page"><h1 tabindex="-1">' + esc(title) + '</h1><p class="lead">' + esc(text) + '</p><p>You can search at the top of the page, or go to one of these:</p>' +
        '<p class="actions"><a class="button" href="#/">Home</a> <a class="button quiet" href="#/catalog">Catalog</a> <a class="button quiet" href="#/room">Room map</a></p></div>'
    };
  }

  /* ---------- Moving between pages ---------- */

  function parse() {
    var h = location.hash.replace(/^#\/?/, ''), cut = h.indexOf('?');
    var path = cut < 0 ? h : h.slice(0, cut), params = {};
    new URLSearchParams(cut < 0 ? '' : h.slice(cut + 1)).forEach(function (v, k) {
      if (k === 'genre') (params.genres = params.genres || []).push(v);
      if (!(k in params)) params[k] = v;
    });
    var parts = path.split('/').map(function (s) { try { return decodeURIComponent(s); } catch (e) { return s; } });
    return { path: path, name: parts[0], id: parts.slice(1).join('/'), params: params };
  }
  function go(href) { if (location.hash === href) show(); else location.hash = href; }
  function quietReplace(href) {
    try { history.replaceState(history.state, '', href); } catch (e) { /* some browsers refuse this for files opened from disk */ }
  }

  // Remember how far down each visited page was, so "back" returns to the same spot.
  var spots = {}, visit = 0, lastName = null;
  try { history.scrollRestoration = 'manual'; } catch (e) { /* fine without it */ }

  var topFinder;
  function show() {
    spots[visit] = window.scrollY;      // still the page being left
    var route = parse(), make = Object.prototype.hasOwnProperty.call(pages, route.name) ? pages[route.name] : null;
    if (make && route.id && route.name !== 'book' && route.name !== 'shelf') make = null;
    var focused = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
    var view = make ? make(route.params, route.id) : missing('We can’t find that page', 'The link may be old or mistyped.');

    var returning = history.state && history.state.visit, same = lastName === route.name && lastName !== 'book' && lastName !== 'shelf';
    var y = returning ? spots[history.state.visit] || 0 : same && focused ? window.scrollY : 0;
    visit = returning || Date.now() + Math.random();
    if (!returning) try { history.replaceState({ visit: visit }, ''); } catch (e) { /* fine without it */ }

    main.innerHTML = view.html;
    document.title = (view.title ? view.title + ' | ' : '') + 'The Home Library';
    document.body.classList.toggle('home', !!view.home);
    var section = { search: 'catalog', book: 'catalog', shelf: 'room' }[route.name] || route.name;
    header.querySelectorAll('nav a').forEach(function (a) {
      if (a.getAttribute('data-page') === section) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    topFinder.input.value = view.q || '';
    if (view.ready) view.ready();

    window.scrollTo(0, y);
    if (lastName !== null) {
      var again = focused && main.querySelector('[data-k="' + (window.CSS && CSS.escape ? CSS.escape(focused) : focused) + '"]');
      var answers = !returning && !again && route.name === 'recommend' && main.querySelector('#answers h2');
      var target = again || answers || main.querySelector('h1');
      if (target) target.focus({ preventScroll: true });
      if (answers) answers.scrollIntoView({ block: 'start' });
    }
    lastName = route.name;
  }

  header.querySelector('.top-search').innerHTML = finderHTML({ label: 'Search the catalog', hideLabel: true, placeholder: 'Title, author, series or shelf' });
  topFinder = startFinder(header.querySelector('.finder'), { max: 7, quietFocus: true });

  document.addEventListener('click', function (e) {
    var skip = e.target.closest('.skip');
    if (skip) { e.preventDefault(); main.focus(); return; }
    var button = e.target.closest('[data-do]');
    if (!button) return;
    var what = button.dataset.do;
    if (what === 'print') window.print();
    if (manage.act(what, button)) return;
    if (what === 'more-picks') {
      document.getElementById('home-picks').innerHTML = picksList(lib.recommendFor('', [], { limit: 6, turn: Math.floor(Math.random() * 1e6) }), 'Suggestions');
    }
    if (what === 'surprise') {
      var reader = main.querySelector('input[name=reader]:checked'), pick = lib.surprise(reader ? reader.value : '', Math.random, parse().params.pick);
      if (pick) go(link('recommend', { by: 'surprise', reader: reader ? reader.value : '', pick: pick.id }));
    }
  });
  document.addEventListener('change', function (e) {
    var id = e.target.dataset && e.target.dataset.tick;
    if (!id) return;
    var ticks = readTicks();
    if (e.target.checked) ticks[id] = 1; else delete ticks[id];
    try { localStorage.setItem(TICKS, JSON.stringify(ticks)); } catch (err) { /* ticks just will not be kept */ }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(input|textarea|select)$/i.test(e.target.tagName) && !/^(checkbox|radio)$/.test(e.target.type)) return;
    e.preventDefault();
    var input = (document.body.classList.contains('home') ? main : header).querySelector('.finder input');
    input.focus(); input.select();
  });
  // Another tab on this device changed something.
  window.addEventListener('storage', function (e) {
    if (e.key !== store.KEY) return;
    store.refresh(); rebuild();
    if (!main.querySelector('.book-form') && !main.contains(document.activeElement)) show();
  });
  window.addEventListener('hashchange', show);
  show();
})();
