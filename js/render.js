/* Pieces of the page that are drawn from the data: the room map, book spines, labels and lists.
   Everything that comes from the data goes through esc() before it is put into HTML. */
(function (root) {
  'use strict';
  var L = root.LibraryLogic;
  var CLOTHS = 9;

  function esc(text) {
    return String(text == null ? '' : text).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function link(path, params) {
    var parts = [];
    Object.keys(params || {}).forEach(function (k) {
      [].concat(params[k] == null ? [] : params[k]).forEach(function (v) {
        if (v !== '') parts.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
      });
    });
    return '#/' + path + (parts.length ? '?' + parts.join('&') : '');
  }
  function bookLink(book) { return '#/book/' + encodeURIComponent(book.id); }

  // Books in one series, or by one author, share a cloth color, as they often do on a real shelf.
  function cloth(book) {
    return 'cloth-' + (L.hash(book.series || book.author || book.title) % CLOTHS);
  }
  function size(book, range, salt) {
    return L.hash((book.series || book.id) + salt) % range;
  }

  function tag(code) { return '<span class="tag">' + esc(code) + '</span>'; }

  /* ---------- Room map ---------- */

  var ICONS = {
    boat: '<path d="M6 34h36l-6 8H13zM24 8v24M24 10l13 20H24M21 14 10 30h11"/>',
    ship: '<path d="M4 32h112l-8 11H14zM22 32v-7h74v7M34 25V13h7v12M52 25V13h7v12M70 25V13h7v12M88 25V13h7v12"/>',
    plane: '<path d="M2 22h13v20H2zM5 25h7v14H5zM33 7c2 0 2.500 3 2.500 6v6L46 27v3l-10.500-3v8l4 3v2L33 39l-6.500 1v-2l4-3v-8L20 30v-3l10.500-8v-6c0-3 .500-6 2.500-6z"/>',
    magazines: '<path d="M9 42V15h5v27M17 42V13h5v29M25 42V16h5v26M33 42l5-27 5 1-5 27M5 42h40"/>',
    art: '<path d="M10 10h28v32H10zM15 15h18v22H15zM15 33l6-9 5 6 3-4 4 5"/>',
    glass: '<path d="M10 12h12c0 9-2 13-6 13s-6-4-6-13zM16 25v15M11 42h10M30 16h10v8c0 4-10 4-10 0zM35 27v9M29 42h12v-6H29z"/>'
  };
  function icon(name, wide) {
    return '<svg class="thing" viewBox="0 0 ' + (wide ? 120 : 48) + ' 48" aria-hidden="true">' + ICONS[name] + '</svg>';
  }

  // One shelf of the map. Each book is one thin line, in its real order.
  function shelfDrawing(lib, shelf, hits, here) {
    var W = 0, back = '', front = '', top = '';
    function bar(b, x, y, w, h, extra) {
      var on = here ? here === b.id : hits && hits[b.id];
      return '<rect class="' + cloth(b) + (extra || '') + (on ? ' hit' : '') + '" data-i="' + lib.indexOf(b) +
        '" x="' + x.toFixed(2) + '" y="' + y + '" width="' + w.toFixed(2) + '" height="' + h + '"/>';
    }
    function layer(rows, deep) {
      var x = 0, svg = '';
      rows.forEach(function (row) {
        if (row.info.above) {
          row.books.forEach(function (b, i) {
            var left = /right/i.test(row.name) ? 0.6 : 0.12;
            top += bar(b, left, 9 - (row.books.length - i) * 3, 0.3, 2.4, ' over');
          });
          return;
        }
        if (row.info.stack) {
          var tall = Math.min(5, 40 / row.books.length);
          row.books.forEach(function (b, i) {
            svg += bar(b, x + 0.3, 50 - (row.books.length - i) * tall, 6.4, tall - 0.8, deep ? ' deep' : '');
          });
          x += 7;
          return;
        }
        row.books.forEach(function (b) {
          var h = (deep ? 38 : 26) + size(b, 8, 'h');
          svg += bar(b, x + 0.08, 50 - h, 0.84, h, deep ? ' deep' : '');
          x += 1;
        });
      });
      if (x > W) W = x;
      return svg;
    }
    back = layer(shelf.rows.filter(function (r) { return r.info.behind; }), true);
    front = layer(shelf.rows.filter(function (r) { return !r.info.behind; }), false);
    W = Math.max(W, 26);
    // Books lying on top are placed as a share of the shelf's width.
    top = top.replace(/ x="([\d.]+)"([^>]*?) width="([\d.]+)"/g, function (_, x, mid, w) {
      return ' x="' + (x * W).toFixed(2) + '"' + mid + ' width="' + (w * W).toFixed(2) + '"';
    });
    return '<svg class="books" viewBox="0 0 ' + W + ' 50" preserveAspectRatio="none" aria-hidden="true">' + back + front + top + '</svg>';
  }

  function shelfLabel(lib, code) {
    var shelf = lib.shelves[code], thing = L.LANDMARKS[code];
    return shelf ? L.plural(shelf.count, 'book') + (shelf.deep ? ', two rows deep' : '')
      : thing ? thing.text + '. No books' : 'No cataloged books';
  }

  function shelfCell(lib, code, opts, place) {
    var shelf = lib.shelves[code], thing = L.LANDMARKS[code];
    var found = 0;
    if (opts.hits && shelf) shelf.rows.forEach(function (r) { r.books.forEach(function (b) { if (opts.hits[b.id]) found++; }); });
    var current = opts.shelf === code;
    var name = 'Shelf ' + code + ': ' + shelfLabel(lib, code) + (opts.hits && found ? ', ' + found + ' found here' : '');
    var wide = /span 3/.test(place);
    return '<a class="shelf' + (shelf ? '' : ' bare') + (current ? ' current' : '') + (found ? ' lit' : '') +
      '" data-code="' + code + '" href="#/shelf/' + code + '" style="' + place + '"' + (current ? ' aria-current="true"' : '') +
      ' aria-label="' + esc(name) + '" title="' + esc(name) + '">' +
      '<span class="inside">' + (shelf ? shelfDrawing(lib, shelf, opts.hits, opts.book) : thing ? icon(thing.icon, wide) : '') + '</span>' +
      '<span class="lip" aria-hidden="true"><b>' + (wide ? 'E1 to G1' : code) + '</b><i>' +
      (opts.hits ? found || '' : shelf ? shelf.count : '') + '</i></span></a>';
  }

  // opts: hits (ids to light up), shelf (code to outline), book (id to light up), note (HTML), className
  function roomMap(lib, opts) {
    opts = opts || {};
    function wall(name, cls, columns, extra) {
      var html = '';
      Object.keys(columns).forEach(function (s) {
        var col = columns[s];
        html += '<span class="letter" aria-hidden="true" style="grid-column:' + col + ';grid-row:1">' + s + '</span>';
        for (var n = 1; n <= L.SECTIONS[s].shelves; n++) {
          var c = s + n;
          if (ledge && (c === 'F1' || c === 'G1')) continue;
          html += shelfCell(lib, c, opts, 'grid-row:' + (n + 1) + ';grid-column:' + (ledge && c === 'E1' ? col + ' / span 3' : col));
        }
      });
      return '<div class="wall ' + cls + '" role="group" aria-label="' + name + '"><p class="wall-name" aria-hidden="true">' + name + '</p>' +
        '<div class="case">' + html + (extra || '') + '</div></div>';
    }
    var ledge = !lib.shelves.E1 && !lib.shelves.F1 && !lib.shelves.G1;
    if (ledge && (opts.shelf === 'F1' || opts.shelf === 'G1')) opts.shelf = 'E1';
    var lit = opts.hits || opts.book;
    var windows = '<span class="window first" aria-hidden="true"></span><span class="window second" aria-hidden="true"></span>';
    return '<div class="room ' + (opts.className || '') + (lit ? ' searching' : '') + '">' +
      wall('Left wall', 'left', { A: 1, B: 2, C: 3 }) +
      (opts.note ? '<div class="room-note">' + opts.note + '</div>' : '') +
      wall('Window wall', 'right', { D: 1, E: 3, F: 4, G: 5, H: 6 }, windows) + '</div>';
  }

  /* ---------- Spines ---------- */

  function spine(lib, book, currentId) {
    var here = book.id === currentId;
    var info = L.rowInfo(book.row), flat = info.stack || info.above;
    var length = info.stack ? 74 + size(book, 24, 'l') + '%' : flat ? 190 + size(book, 44, 'l') + 'px' : 128 + size(book, 44, 'l') + 'px';
    var thick = 27 + size(book, 11, 't') + 'px';
    return '<a class="spine ' + cloth(book) + (here ? ' here' : '') + (book.status === 'unidentified' ? ' blank' : '') +
      '" tabindex="-1" href="' + bookLink(book) + '" title="' + esc(book.title) +
      '" style="' + (flat ? 'width:' + length + ';height:' + thick : 'height:' + length + ';width:' + thick) + '">' +
      '<span>' + esc(book.title) + '</span></a>';
  }

  // The accessible version of a drawing is always the text list or sentence beside it.
  function rowDrawing(lib, row, currentId) {
    var info = L.rowInfo(row[0].row);
    return '<div class="drawing ' + (info.stack ? 'stack' : info.above ? 'flat' : 'row') + '" tabindex="0" role="group" aria-label="Drawing of the row: ' + esc(info.label) + '">' +
      '<div class="spines" aria-hidden="true">' + row.map(function (b) { return spine(lib, b, currentId); }).join('') + '</div></div>';
  }

  function plate(book) {
    return '<div class="plate ' + cloth(book) + '" aria-hidden="true"><span class="plate-title">' + esc(book.title) + '</span>' +
      '<span class="plate-author">' + esc(book.author) + '</span>' + tag(L.code(book)) + '</div>';
  }

  /* ---------- Small text pieces ---------- */

  function statusText(book) {
    if (book.status === 'check') return 'Please verify';
    if (book.status === 'unidentified') return 'Not identified';
    return '';
  }
  function statusMark(book) {
    var t = statusText(book);
    return t ? ' <span class="mark ' + esc(book.status) + '">' + t + '</span>' : '';
  }
  function copyText(book) { return book.copies ? 'Copy ' + book.copy + ' of ' + book.copies : ''; }
  function seriesText(book) {
    return book.series ? book.series + (book.seriesNumber != null ? ', book ' + book.seriesNumber : '') : '';
  }

  function place(book) {
    return '<span class="place">' + tag(L.code(book)) + ' <span>' + esc(L.shortLocation(book)) + '</span></span>';
  }

  function bookItem(lib, book, opts) {
    opts = opts || {};
    var small = [opts.inSeries ? (book.seriesNumber != null ? 'Book ' + book.seriesNumber : '') : seriesText(book), opts.copy === false ? '' : copyText(book)].filter(Boolean).join('. ');
    var reach = opts.reach ? lib.reachNote(book) : '';
    return '<li class="item' + (opts.current ? ' current' : '') + '"><span class="chip ' + cloth(book) + '" aria-hidden="true"></span><div>' +
      '<a class="title" href="' + bookLink(book) + '"' + (opts.current ? ' aria-current="page"' : '') + '>' + esc(book.title) + '</a>' + statusMark(book) +
      (book.author && book.author !== opts.sameAuthor ? '<span class="by">' + esc(book.author) + '</span>' : '') +
      (opts.reason ? '<span class="reason">' + esc(opts.reason) + '</span>' : small ? '<span class="reason">' + esc(small) + '</span>' : '') +
      '</div><div class="item-place">' + place(book) + (reach ? '<span class="reach">' + esc(reach) + '</span>' : '') + '</div></li>';
  }

  root.LibraryRender = {
    esc: esc, link: link, bookLink: bookLink, cloth: cloth, tag: tag, roomMap: roomMap, rowDrawing: rowDrawing,
    plate: plate, statusMark: statusMark, statusText: statusText, copyText: copyText, seriesText: seriesText,
    place: place, bookItem: bookItem, shelfLabel: shelfLabel
  };
})(window);
