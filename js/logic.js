/* Pure logic for the catalog: search, sorting, locations, recommendations.
   No page code here. Loads as a classic script (window.LibraryLogic) and in Node (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LibraryLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- The room ---------- */

  var SECTIONS = {
    A: { wall: 'Left wall', shelves: 6 },
    B: { wall: 'Left wall', shelves: 6 },
    C: { wall: 'Left wall', shelves: 6 },
    D: { wall: 'Window wall', shelves: 6 },
    E: { wall: 'Window wall', shelves: 6 },
    F: { wall: 'Window wall', shelves: 6 },
    G: { wall: 'Window wall', shelves: 6 },
    H: { wall: 'Window wall', shelves: 1 }
  };

  // What stands on shelves that have no books. Used only when the data has no books there.
  var LANDMARKS = {
    B1: { icon: 'boat', text: 'Model boat' },
    C1: { icon: 'plane', text: 'A photo and a toy plane' },
    D3: { icon: 'magazines', text: 'Magazines' },
    D4: { icon: 'magazines', text: 'Magazines' },
    E1: { icon: 'ship', text: 'Titanic model, on one long ledge across E1, F1 and G1' },
    F1: { icon: 'ship', text: 'Titanic model, on one long ledge across E1, F1 and G1' },
    G1: { icon: 'ship', text: 'Titanic model, on one long ledge across E1, F1 and G1' },
    G2: { icon: 'art', text: 'Red artwork' },
    G4: { icon: 'glass', text: 'Glass and awards' }
  };

  // E1, F1 and G1 are one long ledge. Books on it are kept under E1.
  function shelfOf(code) { return code === 'F1' || code === 'G1' ? 'E1' : code; }
  function shelfName(code) { return shelfOf(code) === 'E1' ? 'E1 to G1' : code; }

  function allShelves() {
    var out = [];
    Object.keys(SECTIONS).forEach(function (s) {
      for (var n = 1; n <= SECTIONS[s].shelves; n++) out.push(s + n);
    });
    return out;
  }

  /* ---------- Text helpers ---------- */

  function plain(text) {
    return String(text == null ? '' : text)
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['\u2018\u2019\u02bc`\u00b4]/g, '')
      .replace(/&/g, ' and ')
      .replace(/([a-z])\.(?=[a-z]\b)/g, '$1')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  }

  // "J. K. Rowling", "J.K. Rowling" and "j k rowling" all become "jk rowling".
  function norm(text) {
    return plain(text).replace(/\b[a-z](?: [a-z]\b)+/g, function (m) { return m.replace(/ /g, ''); });
  }

  function dropArticle(text) {
    return text.replace(/^(?:the|an|a) (?!is for )(?=\S)/, '');
  }

  function titleKey(title) { return dropArticle(plain(title)); }

  function ordinal(n) {
    var t = n % 100;
    if (t >= 11 && t <= 13) return n + 'th';
    return n + (['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  }

  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : (many || one + 's')); }

  function hash(text) {
    var h = 2166136261;
    for (var i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
    h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
    return h >>> 0;
  }

  var collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
  function cmp(a, b) { return collator.compare(a, b); }

  /* ---------- Authors ---------- */

  var ORGANIZATIONS = /^(the |national geographic|sports illustrated|lonely planet|reader's digest|new england press|ronald reagan presidential|texas parks|time for kids|wings books|\(in\)courage)/i;

  function people(author) {
    if (!author) return [];
    var text = author.replace(/\s*\([^)]*\)\s*$/, '');
    if (ORGANIZATIONS.test(author)) return [text || author];
    var parts = text.split(/\s*(?:,|&)\s*/).filter(function (p) {
      return p && !/^(others|co-author|jr\.?|sr\.?)$/i.test(p);
    });
    // "Conn & Hal Iggulden" means Conn Iggulden and Hal Iggulden.
    if (parts.length === 2 && !/\s/.test(parts[0]) && /\s/.test(parts[1])) {
      parts[0] += ' ' + parts[1].split(/\s+/).pop();
    }
    return parts;
  }

  function lastNameKey(author) {
    if (!author) return '';
    if (ORGANIZATIONS.test(author)) return titleKey(author);
    var first = people(author)[0] || author;
    var words = first.replace(/,?\s+(jr|sr)\.?$/i, '').split(/\s+/);
    var at = words.length - 1;
    if (/^gao xingjian$/i.test(first)) at = 0;
    else if (/garc[ií]a m[aá]rquez$/i.test(first)) at = words.length - 2;
    else while (at > 1 && /^(le|la|du|van|von|ten)$/i.test(words[at - 1])) at--;
    return plain(words.slice(at).join(' ') + ' ' + words.slice(0, at).join(' '));
  }

  // True when the title only describes the book, because the real title could not be read.
  function isDescription(b) {
    return b.status === 'unidentified' ||
      (b.status === 'check' && /\([^)]*\b(?:titles?|back cover)\b[^)]*\)$/i.test(b.title));
  }
  // Two books with the same key are copies of each other.
  function copyKey(b) { return dropArticle(norm(b.title)) + '|' + norm(people(b.author)[0] || ''); }

  /* ---------- Locations ---------- */

  function rowInfo(row) {
    var stack = /\(top to bottom\)/i.test(row);
    var name = row.replace(/\s*\(top to bottom\)/i, '');
    var label = name.replace(/^Back, (.+)$/, function (_, rest) {
      return rest.charAt(0).toUpperCase() + rest.slice(1) + ' at the back';
    });
    return {
      label: label,
      stack: stack,
      behind: /\bback\b/i.test(row),
      above: /\bover\b|lying on top/i.test(row),
      inFront: /in front/i.test(row)
    };
  }

  function code(book) { return book.section + book.shelf; }

  function shelfPhrase(section, shelf) {
    var s = SECTIONS[section];
    if (!s) return '';
    var where = s.wall + ', section ' + section + ', ';
    if (shelfOf(section + shelf) === 'E1') return s.wall + ', the long top ledge across sections E, F and G';
    if (s.shelves === 1) return where + 'the single shelf above the second window';
    if (shelf === 1) return where + 'top shelf';
    return where + ordinal(shelf) + ' shelf from the top' + (shelf === s.shelves ? ' (the bottom one)' : '');
  }

  function positionPhrase(book) {
    if (book.rowCount === 1) return 'the only book there';
    return ordinal(book.position) + ' book from the ' + (rowInfo(book.row).stack ? 'top' : 'left') + ' of ' + book.rowCount;
  }

  function locationText(book) {
    var label = rowInfo(book.row).label;
    return shelfPhrase(book.section, book.shelf) + ', ' +
      label.charAt(0).toLowerCase() + label.slice(1) + ', ' + positionPhrase(book);
  }

  function shortLocation(book) {
    var info = rowInfo(book.row);
    if (book.rowCount === 1) return info.label;
    return info.label + ', ' + ordinal(book.position) + ' from ' + (info.stack ? 'top' : 'left');
  }

  /* ---------- Spelling ---------- */

  // Edit distance where swapping two neighboring letters counts as one slip.
  function distance(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev2 = null, prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i];
      var low = i;
      for (j = 1; j <= b.length; j++) {
        var cost = a[i - 1] === b[j - 1] ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) cur[j] = Math.min(cur[j], prev2[j - 2] + 1);
        if (cur[j] < low) low = cur[j];
      }
      if (low > max) return max + 1;
      prev2 = prev; prev = cur;
    }
    return prev[b.length];
  }

  // Letters that sound alike count as the same: "steven" finds "Stephen".
  function sound(word) { return word.replace(/ph/g, 'f').replace(/v/g, 'f').replace(/ck/g, 'k'); }

  function slipsAllowed(word) {
    if (word.length < 4 || /\d/.test(word)) return 0;
    return word.length < 6 ? 1 : 2;
  }

  /* ---------- The library ---------- */

  var SMALL_WORDS = { the: 1, a: 1, an: 1, and: 1, of: 1, by: 1 };
  var PLACE_WORDS = { shelf: 1, section: 1 };

  // Used only to fill up a short list. The reason given always says so.
  var NEARBY = {
    'Thrillers & Suspense': ['Mystery & Crime'],
    'Mystery & Crime': ['Thrillers & Suspense'],
    'Romance': ['Literary & Contemporary Fiction', 'Historical Fiction'],
    'Historical Fiction': ['Literary & Contemporary Fiction', 'Classics'],
    'Literary & Contemporary Fiction': ['Historical Fiction', 'Classics'],
    'Classics': ['Literary & Contemporary Fiction', 'Poetry & Drama'],
    'Poetry & Drama': ['Classics'],
    'Young Adult': ["Children's Chapter Books", 'Science Fiction & Fantasy'],
    'Science Fiction & Fantasy': ['Young Adult', "Children's Chapter Books"],
    "Children's Chapter Books": ['Science Fiction & Fantasy', "Children's Nonfiction"],
    "Children's Nonfiction": ['Picture Books & Early Readers'],
    'Picture Books & Early Readers': ["Children's Nonfiction"],
    'Family & Parenting': ['Psychology & Self-Help'],
    'Music & Entertainment': ['Biography & Memoir', 'Art, Design & Photography'],
    'Art, Design & Photography': ['Travel & Places', 'Music & Entertainment'],
    'Travel & Places': ['Art, Design & Photography', 'History'],
    'History': ['Biography & Memoir'],
    'Biography & Memoir': ['History'],
    'Sports': ['Biography & Memoir'],
    'Business & Economics': ['Psychology & Self-Help'],
    'Science & Nature': ['Medicine & Health'],
    'Medicine & Health': ['Science & Nature'],
    'Philosophy & Politics': ['History', 'Faith & Spirituality'],
    'Faith & Spirituality': ['Philosophy & Politics'],
    'Psychology & Self-Help': ['Faith & Spirituality'],
    'Reference & Language': ['Science & Nature']
  };

  function createLibrary(books) {
    var records = books.map(function (b, i) {
      var folk = people(b.author);
      var described = isDescription(b);
      var work = titleKey(b.title.replace(/\s*\([^)]*edition\)$/i, '')) + '|' + norm(folk[0] || '');
      var r = {
        book: b, index: i, code: code(b).toLowerCase(),
        titleFull: norm(b.title), title: dropArticle(norm(b.title)), titleSort: titleKey(b.title),
        author: norm(b.author), authorSort: lastNameKey(b.author),
        people: folk, peopleKeys: folk.map(norm),
        series: norm(b.series || ''), seriesFull: norm((b.series || '') + (b.seriesNumber != null ? ' ' + b.seriesNumber : '')),
        genre: norm(b.genre), reader: norm(b.audience),
        described: described,            // the title is a description, not a real title
        work: work
      };
      r.words = {
        title: r.titleFull.split(' '), author: r.author.split(' '), series: r.seriesFull.split(' '),
        genre: r.genre.split(' '), reader: r.reader.split(' ')
      };
      return r;
    });

    var byId = Object.create(null), shelves = Object.create(null);
    records.forEach(function (r) {
      byId[r.book.id] = r;
      var c = code(r.book);
      var shelf = shelves[c] || (shelves[c] = { code: c, count: 0, rows: [], rowMap: {} });
      var row = shelf.rowMap[r.book.row];
      if (!row) {
        row = shelf.rowMap[r.book.row] = { name: r.book.row, info: rowInfo(r.book.row), books: [] };
        shelf.rows.push(row);
      }
      row.books.push(r.book);
      shelf.count++;
    });
    Object.keys(shelves).forEach(function (c) {
      shelves[c].rows.forEach(function (row) { row.books.sort(function (a, b) { return a.position - b.position; }); });
      shelves[c].deep = shelves[c].rows.some(function (row) { return row.info.behind; });
      shelves[c].piled = shelves[c].rows.some(function (row) { return row.info.inFront; });
    });

    function rec(book) { return byId[book.id]; }
    function get(id) { return byId[id] ? byId[id].book : null; }

    function reachNote(book) {
      var info = rowInfo(book.row), shelf = shelves[code(book)];
      if (info.behind) return 'Behind the front row: move the front books to reach it.';
      if (shelf.piled && !info.inFront) return 'There is a pile of books in front of this row. You may need to move it.';
      return '';
    }

    function neighbors(book) {
      var row = shelves[code(book)].rowMap[book.row].books;
      var i = row.indexOf(book);
      return { row: row, before: row[i - 1] || null, after: row[i + 1] || null };
    }

    /* ----- Order ----- */

    function byLocation(a, b) {
      return rec(a).index - rec(b).index;
    }
    function byTitle(a, b) {
      return cmp(rec(a).titleSort, rec(b).titleSort) || cmp(a.author, b.author) || byLocation(a, b);
    }
    function bySeries(a, b) {
      var x = a.seriesNumber == null ? Infinity : a.seriesNumber, y = b.seriesNumber == null ? Infinity : b.seriesNumber;
      return (x === y ? 0 : x < y ? -1 : 1) || byTitle(a, b);
    }
    function byAuthor(a, b) {
      var x = rec(a).authorSort, y = rec(b).authorSort;
      if (!x !== !y) return x ? -1 : 1;
      return cmp(x, y) || byTitle(a, b);
    }
    var ORDERS = {
      title: byTitle, author: byAuthor, location: byLocation, series: bySeries,
      genre: function (a, b) { return cmp(a.genre, b.genre) || byTitle(a, b); }
    };
    function sortBooks(list, order, descending) {
      var f = ORDERS[order] || byTitle;
      var out = list.slice().sort(f);
      if (descending) {
        out.reverse();
        // Books with no author stay at the end either way.
        if (order === 'author') out = out.filter(function (b) { return b.author; }).concat(out.filter(function (b) { return !b.author; }));
      }
      return out;
    }

    /* ----- Search ----- */

    // How well one word matches a list of words: 3 whole word, 2 start of word, 1 inside a word, 0 no.
    function wordMatch(token, words) {
      var best = 0;
      for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (w === token) return 3;
        if (best < 2 && w.lastIndexOf(token, 0) === 0) best = 2;
        else if (best < 1 && token.length >= 4 && w.indexOf(token) > 0) best = 1;
      }
      return best;
    }

    var FIELDS = ['title', 'author', 'series', 'genre', 'reader'];

    function strictScore(r, tokens, phrase, codes) {
      for (var c = 0; c < codes.length; c++) if (r.code !== codes[c]) return 0;
      if (!tokens.length) return codes.length ? 700 : 0;
      var all = { title: true, author: true, series: true, genre: true }, quality = 0, authorWhole = true;
      for (var t = 0; t < tokens.length; t++) {
        var best = 0;
        for (var f = 0; f < FIELDS.length; f++) {
          var m = wordMatch(tokens[t], r.words[FIELDS[f]]);
          if (!m) all[FIELDS[f]] = false;
          if (f === 1 && m < 3) authorWhole = false;
          if (m > best) best = m;
        }
        if (!best) return 0;
        quality += best;
      }
      var fine = Math.round(quality / tokens.length * 10);     // 10 to 30
      var score;
      if (r.title === phrase || r.titleFull === phrase) score = 1000;
      else if (r.title.lastIndexOf(phrase + ' ', 0) === 0) score = 860;
      else if (r.title.lastIndexOf(phrase, 0) === 0) score = 800;
      else if (all.author && authorWhole) score = 600;
      else if (all.series) score = 500;
      else if (all.author) score = 420;
      else if (all.title) score = (' ' + r.titleFull + ' ').indexOf(' ' + phrase + ' ') >= 0 ? 440 : 400;
      else if (all.genre) score = 200;
      else score = 300;
      score += fine;
      return r.described ? score / 10 : score;
    }

    function looseSlips(r, tokens) {
      var total = 0;
      for (var t = 0; t < tokens.length; t++) {
        var token = tokens[t], best = 99;
        for (var f = 0; f < 3 && best; f++) {
          var words = r.words[FIELDS[f]];
          if (wordMatch(token, words) >= 2) { best = 0; break; }
          var max = slipsAllowed(token);
          for (var i = 0; i < words.length && max; i++) {
            var allowed = words[i][0] === token[0] ? max : 1;
            if (words[i].length < 4) continue;
            var d = Math.min(distance(token, words[i], allowed), distance(sound(token), sound(words[i]), allowed) || 0.5);
            if (d <= allowed && d < best) best = d;
          }
        }
        if (best === 99) return -1;
        total += best;
      }
      return total;
    }

    function tieBreak(x, y) {
      var a = x.r, b = y.r;
      return cmp(a.series || a.titleSort, b.series || b.titleSort) || bySeries(a.book, b.book);
    }

    // Returns { books, close }. close is true when only near spellings were found.
    function search(query) {
      var q = String(query || '').replace(/\b([a-h])[\s-]+([1-6])\b/gi, function (m, s, n, at, whole) {
        return whole.trim() === m || /(shelf|section)\s*$/i.test(whole.slice(0, at)) ? s + n : m;
      });
      var full = norm(q);
      if (!full) return { books: [], close: false };
      var words = full.split(' ');
      var isCode = function (w) { return /^[a-h][1-6]$/.test(w); };
      var codes = words.filter(isCode).map(function (w) { return shelfOf(w.toUpperCase()).toLowerCase(); });
      var tokens = words.filter(function (w) { return !isCode(w) && !(codes.length && PLACE_WORDS[w]); });
      var strong = tokens.filter(function (w) { return !SMALL_WORDS[w]; });
      if (strong.length || codes.length) tokens = strong;
      var phrase = dropArticle(full);

      var hits = [];
      records.forEach(function (r) {
        var s = strictScore(r, tokens, phrase, codes);
        if (s) hits.push({ r: r, s: s });
      });
      if (hits.length) {
        var placeOnly = codes.length && !tokens.length;
        hits.sort(function (x, y) { return y.s - x.s || (placeOnly ? x.r.index - y.r.index : tieBreak(x, y)); });
        if (placeOnly) hits.sort(function (x, y) { return x.r.index - y.r.index; });
        return { books: hits.map(function (h) { return h.r.book; }), close: false };
      }

      if (!tokens.length) return { books: [], close: false };
      var least = Infinity;
      records.forEach(function (r) {
        if (r.described || codes.some(function (c) { return r.code !== c; })) return;
        var d = looseSlips(r, tokens);
        if (d < 0 || d > least) return;
        if (d < least) { least = d; hits = []; }
        hits.push({ r: r, s: 0 });
      });
      hits.sort(tieBreak);
      return { books: hits.map(function (h) { return h.r.book; }), close: hits.length > 0 };
    }

    /* ----- Filters and counts ----- */

    var FILTERS = {
      genre: function (b, v) { return b.genre === v; },
      reader: function (b, v) { return b.audience === v; },
      section: function (b, v) { return b.section === v; },
      status: function (b, v) { return b.status === v; },
      series: function (b, v) { return b.series === v; },
      author: function (b, v) { return rec(b).peopleKeys.indexOf(norm(v)) >= 0; }
    };
    function filterBooks(list, values, except) {
      var keys = Object.keys(FILTERS).filter(function (k) { return values[k] && k !== except; });
      return list.filter(function (b) {
        return keys.every(function (k) { return FILTERS[k](b, values[k]); });
      });
    }

    function tally(list, key) {
      var out = {};
      list.forEach(function (b) { var v = b[key]; if (v) out[v] = (out[v] || 0) + 1; });
      return out;
    }

    var titles = {}, series = {};
    records.forEach(function (r) {
      if (!r.described) titles[r.titleFull + '|' + r.author] = 1;
      if (r.book.series) series[r.book.series] = 1;
    });
    var stats = {
      entries: books.length,
      titles: Object.keys(titles).length,
      series: Object.keys(series).length,
      shelves: Object.keys(shelves).length,
      unidentified: books.filter(function (b) { return b.status === 'unidentified'; }).length,
      check: books.filter(function (b) { return b.status === 'check'; }).length
    };

    /* ----- Related books ----- */

    function copiesOf(book) {
      if (!book.copies) return [book];
      var key = copyKey(book);
      return records.filter(function (o) { return o.book.copies && copyKey(o.book) === key; })
        .map(function (o) { return o.book; })
        .sort(function (a, b) { return (a.copy || 0) - (b.copy || 0); });
    }
    function inSeries(name) {
      return books.filter(function (b) { return b.series === name; }).sort(bySeries);
    }
    function sameAuthor(a, b) {
      var shared = a.peopleKeys.filter(function (p) { return b.peopleKeys.indexOf(p) >= 0; });
      return shared.length ? a.people[a.peopleKeys.indexOf(shared[0])] : '';
    }
    function moreByAuthor(book) {
      var r = rec(book), seen = {};
      seen[r.work] = 1;
      return records.filter(function (o) {
        if (o.described || seen[o.work] || !sameAuthor(r, o)) return false;
        seen[o.work] = 1;
        return true;
      }).map(function (o) { return o.book; }).sort(byTitle);
    }

    /* ----- Recommendations ----- */

    function shuffled(list, seed) {
      return list.map(function (r) { return { r: r, k: hash(r.work + '#' + seed) }; })
        .sort(function (a, b) { return a.k - b.k; }).map(function (x) { return x.r; });
    }

    // One entry per book, one book per series: the lowest number we have,
    // or, when no numbers are known, whichever comes first in the shuffle.
    function pool(seedRecord, turn) {
      var seenWork = {}, seenSeries = {}, out = [];
      var list = records.filter(function (r) { return !r.described && !(seedRecord && r.work === seedRecord.work); });
      shuffled(list, turn).forEach(function (r) {
        if (seenWork[r.work]) return;
        seenWork[r.work] = 1;
        if (!r.book.series) { out.push(r); return; }
        var at = seenSeries[r.book.series];
        if (at === undefined) { seenSeries[r.book.series] = out.length; out.push(r); return; }
        var held = out[at].book.seriesNumber;
        if (r.book.seriesNumber != null && (held == null || r.book.seriesNumber < held)) out[at] = r;
      });
      return out;
    }

    function seriesReason(book, seedBook) {
      if (!book.series) return '';
      if (book.seriesNumber == null) return ' Part of the ' + seriesName(book.series) + '.';
      if (seedBook && seedBook.series === book.series) return ' This is book ' + book.seriesNumber + '.';
      return ' Book ' + book.seriesNumber + ' in the ' + seriesName(book.series) +
        (inSeries(book.series).some(function (b) { return b.seriesNumber != null && b.seriesNumber > book.seriesNumber; }) ?
          ', the earliest one we have.' : '.');
    }
    function seriesName(name) { return name.replace(/^The /, '') + ' series'; }
    function readerPhrase(audience) { return { Adults: 'for adults', Teens: 'for teens', Kids: 'for kids' }[audience] || ''; }

    function taker(limit) {
      var used = {}, out = [], ids = {};
      return {
        list: out,
        take: function (r, reason, perAuthor) {
          if (out.length >= limit || ids[r.work]) return false;
          var names = r.peopleKeys.length ? r.peopleKeys : ['(none)'];
          if (names.some(function (n) { return (used[n] || 0) >= perAuthor; })) return false;
          names.forEach(function (n) { used[n] = (used[n] || 0) + 1; });
          ids[r.work] = 1;
          out.push({ book: r.book, reason: reason });
          return true;
        }
      };
    }

    // opts: limit, turn (a number that changes the mix), othersOnly (skip same author and series)
    function recommendFrom(book, opts) {
      opts = opts || {};
      var seed = rec(book), limit = opts.limit || 10;
      if (!seed || book.status === 'unidentified') return [];
      var options = pool(seed, opts.turn || 0), picks = taker(limit);

      if (!opts.othersOnly) {
        options.forEach(function (r) {
          if (book.series && r.book.series === book.series)
            picks.take(r, 'Same series: ' + book.series + '.' + (r.book.seriesNumber != null ? seriesReason(r.book, book) : ''), 2);
        });
        var fromAuthor = 0;
        options.forEach(function (r) {
          var name = fromAuthor < 2 && r.book.audience === book.audience && sameAuthor(seed, r);
          if (name && picks.take(r, 'Also by ' + name + '.' + seriesReason(r.book, book), 3)) fromAuthor++;
        });
      }
      function others(genre, reason) {
        options.forEach(function (r) {
          if (r.book.genre !== genre || r.book.audience !== book.audience) return;
          if (sameAuthor(seed, r) || (book.series && r.book.series === book.series)) return;
          picks.take(r, reason + seriesReason(r.book, book), 1);
        });
      }
      others(book.genre, 'Same genre and reader: ' + book.genre + ', ' + readerPhrase(book.audience) + '.');
      (NEARBY[book.genre] || []).forEach(function (g) {
        others(g, 'A nearby genre: ' + g + ', ' + readerPhrase(book.audience) + '.');
      });
      // Only a few small groups, such as classics for kids, get this far without a full list.
      options.forEach(function (r) {
        if (r.book.audience !== book.audience || sameAuthor(seed, r)) return;
        picks.take(r, 'Also ' + readerPhrase(book.audience) + ': ' + r.book.genre + '.' + seriesReason(r.book, book), 1);
      });
      return picks.list;
    }

    // Suggestions for a reader and any number of genres (none means all of them).
    function recommendFor(reader, genres, opts) {
      opts = opts || {};
      var picks = taker(opts.limit || 12), wanted = genres && genres.length ? genres : null;
      var groups = {}, order = [];
      pool(null, opts.turn || 0).forEach(function (r) {
        if (reader && r.book.audience !== reader) return;
        if (wanted && wanted.indexOf(r.book.genre) < 0) return;
        if (!groups[r.book.genre]) { groups[r.book.genre] = []; order.push(r.book.genre); }
        groups[r.book.genre].push(r);
      });
      // Take turns between genres so one big genre does not fill the list.
      for (var any = true; any && picks.list.length < (opts.limit || 12);) {
        any = false;
        order.forEach(function (g) {
          while (groups[g].length) {
            any = true;
            var r = groups[g].shift();
            if (picks.take(r, r.book.genre + ', ' + readerPhrase(r.book.audience) + '.' + seriesReason(r.book), 1)) break;
          }
        });
      }
      return picks.list;
    }

    // random is a function like Math.random, so tests can fix it.
    function surprise(reader, random, notId) {
      var not = notId && byId[notId];
      var options = pool(null, Math.floor((random || Math.random)() * 1e9)).filter(function (r) {
        return (!reader || r.book.audience === reader) && !(not && r.work === not.work);
      });
      return options.length ? options[Math.floor((random || Math.random)() * options.length)].book : null;
    }

    /* ----- Help for the form that adds books ----- */

    // Books we own with this title. same is true when the author matches too, so a new one would be a copy.
    function findTitle(title, author, exceptId) {
      var key = dropArticle(norm(title));
      if (!key) return [];
      return records.filter(function (r) { return r.title === key && !r.described && r.book.id !== exceptId; })
        .map(function (r) { return { book: r.book, same: copyKey(r.book) === copyKey({ title: title, author: author }) }; });
    }
    function mostCommon(list) {
      var counts = {}, best = '';
      list.forEach(function (v) { if (v) { counts[v] = (counts[v] || 0) + 1; if (!best || counts[v] > counts[best]) best = v; } });
      return best;
    }
    function usualFor(author) {
      var name = norm(people(author)[0] || '');
      var theirs = name ? records.filter(function (r) { return !r.described && r.peopleKeys.indexOf(name) >= 0; }) : [];
      return theirs.length ? { genre: mostCommon(theirs.map(function (r) { return r.book.genre; })), audience: mostCommon(theirs.map(function (r) { return r.book.audience; })) } : null;
    }
    function spellings(key) {
      var seen = {};
      records.forEach(function (r) { if (r.book[key]) seen[r.book[key]] = 1; });
      return Object.keys(seen).sort(cmp);
    }

    function toCheck() {
      return books.filter(function (b) { return b.status !== 'confirmed'; });
    }

    return {
      books: books, stats: stats, shelves: shelves, get: get,
      search: search, sort: sortBooks, filter: filterBooks, tally: tally,
      neighbors: neighbors, reachNote: reachNote, copiesOf: copiesOf, inSeries: inSeries, moreByAuthor: moreByAuthor,
      peopleOf: function (b) { return rec(b).people; },
      indexOf: function (b) { return rec(b).index; },
      isDescribed: function (b) { return rec(b).described; },
      findTitle: findTitle, usualFor: usualFor, spellings: spellings,
      recommendFrom: recommendFrom, recommendFor: recommendFor, surprise: surprise, toCheck: toCheck
    };
  }

  /* ---------- Changes to the catalog ----------
     The base list is never edited. Each change is a small operation, and the catalog shown is the base
     with every operation applied in order. Operations can come from other people's devices or from a
     backup file, so nothing in them is trusted: readOperation() returns a clean copy, or null. */

  var ROWS = ['Main row', 'Front row', 'Back row', 'Stack (top to bottom)', 'Pile in front (top to bottom)', 'Lying on top',
    'Left end', 'Front row, left half', 'Front row, right half', 'Back row, left half', 'Lying on top of the front row',
    'Left stack (top to bottom)', 'Middle stack (top to bottom)', 'Right stack (top to bottom)', 'Stack on the right (top to bottom)',
    'Stack over the left half (top to bottom)', 'Stack over the right half (top to bottom)', 'Back, stack (top to bottom)',
    'Back, left stack (top to bottom)', 'Back, middle stack (top to bottom)', 'Back, right stack (top to bottom)'];
  var GENRES = Object.keys(NEARBY).concat('Not yet identified');
  var AUDIENCES = ['Adults', 'Teens', 'Kids'], STATUSES = ['confirmed', 'check', 'unidentified'];
  var LIMITS = { title: 200, author: 150, series: 100, note: 300 };

  function isObject(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function validId(v) { return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(v); }

  // Tidies spaces and drops control and text-direction characters. Returns null if it is not text or is too long.
  function cleanText(v, max) {
    if (typeof v !== 'string' || v.length > 5000) return null;
    v = v.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g, ' ').replace(/\s+/g, ' ').trim();
    return v.length <= max ? v : null;
  }

  var READERS_OF = {
    title: function (v) { return cleanText(v, LIMITS.title) || undefined; },
    author: function (v) { v = cleanText(v, LIMITS.author); return v === null ? undefined : v; },
    series: function (v) { v = cleanText(v, LIMITS.series); return v === null ? undefined : v; },
    note: function (v) { v = cleanText(v, LIMITS.note); return v === null ? undefined : v; },
    seriesNumber: function (v) { return v === null || (typeof v === 'number' && v >= 0 && v <= 9999) ? v : undefined; },
    genre: function (v) { return GENRES.indexOf(v) >= 0 ? v : undefined; },
    audience: function (v) { return v === '' || AUDIENCES.indexOf(v) >= 0 ? v : undefined; },
    status: function (v) { return STATUSES.indexOf(v) >= 0 ? v : undefined; }
  };
  // Returns the known fields, checked, or null if any of them is wrong.
  function readFields(raw) {
    if (!isObject(raw)) return null;
    var out = {}, bad = false;
    Object.keys(READERS_OF).forEach(function (k) {
      if (!has(raw, k)) return;
      var v = READERS_OF[k](raw[k]);
      if (v === undefined) bad = true; else out[k] = v;
    });
    return bad ? null : out;
  }

  function readPlace(raw) {
    if (!isObject(raw) || typeof raw.section !== 'string' || !has(SECTIONS, raw.section)) return null;
    if (typeof raw.shelf !== 'number' || raw.shelf % 1 || raw.shelf < 1 || raw.shelf > SECTIONS[raw.section].shelves) return null;
    if (ROWS.indexOf(raw.row) < 0) return null;
    var at = shelfOf(raw.section + raw.shelf), place = { section: at[0], shelf: +at[1], row: raw.row, at: raw.at };
    if (raw.at === 'after') { if (!validId(raw.after)) return null; place.after = raw.after; }
    else if (raw.at !== 'first' && raw.at !== 'last') return null;
    return place;
  }

  function readOperation(raw) {
    if (!isObject(raw) || !validId(raw.opId)) return null;
    if (typeof raw.time !== 'string' || !/^\d{4}-\d\d-\d\dT[\d:.]{5,15}(Z|[+-]\d\d:\d\d)$/.test(raw.time) || isNaN(Date.parse(raw.time))) return null;
    var op = { opId: raw.opId, time: raw.time, op: raw.op };
    if (raw.op === 'undo') { op.target = raw.target; return validId(raw.target) && raw.target !== raw.opId ? op : null; }
    if (!validId(raw.id)) return null;
    op.id = raw.id;
    if (raw.op === 'remove') return op;
    if (raw.op === 'move') { op.place = readPlace(raw.place); return op.place ? op : null; }
    if (raw.op === 'edit') { op.fields = readFields(raw.fields); return op.fields && Object.keys(op.fields).length ? op : null; }
    if (raw.op === 'add') {
      op.book = readFields(raw.book); op.place = readPlace(raw.place);
      return op.book && op.place && op.book.title && has(op.book, 'author') && op.book.genre && has(op.book, 'audience') ? op : null;
    }
    return null;
  }

  // Joins lists in order and keeps the first operation seen with each opId.
  function mergeOperations() {
    var seen = Object.create(null), out = [];
    Array.prototype.forEach.call(arguments, function (list) {
      (Array.isArray(list) ? list : []).forEach(function (op) {
        if (!isObject(op) || typeof op.opId !== 'string' || seen[op.opId]) return;
        seen[op.opId] = 1;
        out.push(op);
      });
    });
    return out;
  }

  function setFields(book, fields) {
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if ((v === '' || v === null) && k !== 'author' && k !== 'audience') delete book[k];
      else book[k] = v;
    });
  }

  function markCopies(books) {
    var groups = Object.create(null);
    books.forEach(function (b) {
      if (isDescription(b)) return;
      var k = copyKey(b);
      (groups[k] = groups[k] || []).push(b);
    });
    books.forEach(function (b) { delete b.copy; delete b.copies; });
    Object.keys(groups).forEach(function (k) {
      if (groups[k].length > 1) groups[k].forEach(function (b, i) { b.copy = i + 1; b.copies = groups[k].length; });
    });
  }

  /* Returns { books, removed, log }.
     removed: book id -> { book, opIds } for books taken out. log: every valid operation, with active true or false.
     A book that is moved or removed leaves an empty slot behind while the changes are applied, so "after book X"
     still finds the right spot when another device has since moved or removed X. */
  function applyChanges(base, operations) {
    var ops = mergeOperations((Array.isArray(operations) ? operations : []).map(readOperation).filter(Boolean));
    if (!ops.length) return { books: base, removed: {}, log: [] };

    var off = Object.create(null), i;
    for (i = ops.length - 1; i >= 0; i--) if (ops[i].op === 'undo' && !off[ops[i].opId]) off[ops[i].target] = ops[i].opId;

    var shelves = Object.create(null), entries = Object.create(null);
    allShelves().forEach(function (c) { shelves[c] = []; });
    function rowOf(c, name) {
      var rows = shelves[c], n;
      for (n = 0; n < rows.length; n++) if (rows[n].name === name) return rows[n];
      var row = { name: name, slots: [] };
      // New rows go behind or in front of what is there, so the shelf still reads front to back.
      for (n = 0; n < rows.length && (rowInfo(name).behind || !rowInfo(rows[n].name).behind);) n++;
      rows.splice(n, 0, row);
      return row;
    }
    function put(entry, place) {
      var slots = rowOf(place.section + place.shelf, place.row).slots, at = slots.length, n;
      if (place.at === 'first') at = 0;
      if (place.at === 'after') {
        var live = -1, left = -1;
        for (n = 0; n < slots.length; n++) if (slots[n].id === place.after) { if (slots[n].live) live = n; else left = n; }
        if (live >= 0) at = live + 1; else if (left >= 0) at = left + 1;
      }
      entry.book.section = place.section; entry.book.shelf = place.shelf; entry.book.row = place.row;
      entry.slot = { id: entry.book.id, live: true };
      slots.splice(at, 0, entry.slot);
    }
    base.forEach(function (b) {
      var c = shelfOf(code(b)), rows = shelves[c], row = rows[rows.length - 1];
      if (!row || row.name !== b.row) row = rows.filter(function (r) { return r.name === b.row; })[0] || (rows.push(row = { name: b.row, slots: [] }), row);
      var entry = entries[b.id] = { book: Object.assign({}, b), live: true, removedBy: [], slot: { id: b.id, live: true } };
      row.slots.push(entry.slot);
    });

    ops.forEach(function (op) {
      if (off[op.opId] || op.op === 'undo') return;
      var entry = entries[op.id];
      if (op.op === 'add') {
        if (entry) return;
        entry = entries[op.id] = { book: { id: op.id, title: '', author: '', genre: '', audience: '', status: 'confirmed' }, live: true, removedBy: [] };
        setFields(entry.book, op.book);
        put(entry, op.place);
      } else if (!entry) {
        return;
      } else if (op.op === 'edit') {
        setFields(entry.book, op.fields);
      } else if (op.op === 'remove') {
        entry.live = entry.slot.live = false;
        entry.removedBy.push(op.opId);
      } else if (op.op === 'move' && entry.live) {
        entry.slot.live = false;
        put(entry, op.place);
      }
    });

    // An added book whose adding was undone counts as removed, so its link can offer to put it back.
    ops.forEach(function (op) {
      if (op.op !== 'add' || !off[op.opId] || entries[op.id]) return;
      var entry = entries[op.id] = { book: { id: op.id, status: 'confirmed' }, live: false, removedBy: [off[op.opId]] };
      setFields(entry.book, op.book);
      entry.book.section = op.place.section; entry.book.shelf = op.place.shelf; entry.book.row = op.place.row;
    });

    var books = [], removed = {};
    allShelves().forEach(function (c) {
      shelves[c].forEach(function (row) {
        var live = row.slots.filter(function (s) { return s.live; });
        live.forEach(function (s, n) {
          var b = entries[s.id].book;
          b.section = c[0]; b.shelf = +c[1]; b.row = row.name; b.position = n + 1; b.rowCount = live.length;
          books.push(b);
        });
      });
    });
    markCopies(books);
    Object.keys(entries).forEach(function (id) {
      if (!entries[id].live) removed[id] = { book: entries[id].book, opIds: entries[id].removedBy };
    });
    return { books: books, removed: removed, log: ops.map(function (op) { return { op: op, active: !off[op.opId], undoneBy: off[op.opId] || '' }; }) };
  }

  // The rows someone can choose on a shelf: those in use, then new ones that make sense there.
  function rowChoices(shelf) {
    var names = shelf ? shelf.rows.map(function (r) { return r.name; }) : [];
    function used(pattern) { return names.some(function (n) { return pattern.test(n); }); }
    var fresh = [];
    if (!used(/^(Main|Front) row/)) fresh.push('Main row');
    if (!names.length) fresh.push('Front row');
    if (!used(/^Back row/)) fresh.push('Back row');
    if (!used(/^Stack \(/)) fresh.push('Stack (top to bottom)');
    if (names.length && !used(/^Pile in front/)) fresh.push('Pile in front (top to bottom)');
    if (!used(/^Lying on top/)) fresh.push('Lying on top');
    return names.map(function (n) { return { name: n, fresh: false }; }).concat(fresh.map(function (n) { return { name: n, fresh: true }; }));
  }

  return {
    applyChanges: applyChanges, readOperation: readOperation, mergeOperations: mergeOperations, rowChoices: rowChoices,
    cleanText: cleanText, LIMITS: LIMITS, ROWS: ROWS, GENRES: GENRES, AUDIENCES: AUDIENCES, shelfOf: shelfOf, shelfName: shelfName,
    SECTIONS: SECTIONS, LANDMARKS: LANDMARKS, allShelves: allShelves,
    createLibrary: createLibrary, norm: norm, titleKey: titleKey, lastNameKey: lastNameKey, people: people,
    rowInfo: rowInfo, code: code, shelfPhrase: shelfPhrase, positionPhrase: positionPhrase,
    locationText: locationText, shortLocation: shortLocation, ordinal: ordinal, plural: plural, hash: hash
  };
});
