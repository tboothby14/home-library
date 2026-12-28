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
      var described = b.status === 'unidentified' ||
        (b.status === 'check' && /\([^)]*\b(?:titles?|back cover)\b[^)]*\)$/i.test(b.title));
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
      var codes = words.filter(function (w) { return /^[a-h][1-6]$/.test(w); });
      var tokens = words.filter(function (w) { return codes.indexOf(w) < 0 && !(codes.length && PLACE_WORDS[w]); });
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
      var r = rec(book);
      return records.filter(function (o) { return o.titleFull === r.titleFull && o.author === r.author; })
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
      recommendFrom: recommendFrom, recommendFor: recommendFor, surprise: surprise, toCheck: toCheck
    };
  }

  return {
    SECTIONS: SECTIONS, LANDMARKS: LANDMARKS, allShelves: allShelves,
    createLibrary: createLibrary, norm: norm, titleKey: titleKey, lastNameKey: lastNameKey, people: people,
    rowInfo: rowInfo, code: code, shelfPhrase: shelfPhrase, positionPhrase: positionPhrase,
    locationText: locationText, shortLocation: shortLocation, ordinal: ordinal, plural: plural, hash: hash
  };
});
