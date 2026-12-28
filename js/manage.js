/* The "Add or remove" tab: add, remove, fix and move books, see recent changes, and save them to the website. */
(function (root) {
  'use strict';
  var L = root.LibraryLogic, R = root.LibraryRender, P = root.LibraryPublish, S = root.LibraryStore;
  var esc = R.esc, link = R.link, plural = L.plural;
  var DRAFT = 'book-being-added';

  root.LibraryManage = function (app) {
    var store = app.store, main = app.main, notice = null, busy = false;

    function lib() { return app.lib(); }
    function lower(text) { return text.charAt(0).toLowerCase() + text.slice(1); }
    function operation(kind, more) { return Object.assign({ opId: S.makeId('op'), time: new Date().toISOString(), op: kind }, more); }
    function commit(ops) { store.add(ops); app.rebuild(); }
    function undo(opId) { store.undo(opId); app.rebuild(); }

    /* ---------- Where things are saved ---------- */

    function isLocal(id) {
      var mine = store.unsent(), touched = {};
      lib().log.forEach(function (l) { if (l.op.id === id) touched[l.op.opId] = 1; });
      return mine.some(function (op) { return op.id === id || touched[op.target]; });
    }
    function safety() {
      return store.isSaved() ? 'Your changes are still safe on this device.' : 'Your changes are only open in this tab, so download a backup before you close it.';
    }
    function savedWhere(onSavePage) {
      if (!store.isSaved()) return '<p class="notice"><b>This browser could not save the change.</b> It will be gone when you close this tab. <a href="#/manage?do=save">Download a backup or save it to the website</a> before you leave.</p>';
      var n = store.unsent().length, out = '';
      if (store.wasDamaged()) out += '<p class="notice">Some changes saved on this device could not be read, so they are not shown. If you have a backup, <a href="#/manage?do=save">load it</a>.</p>';
      if (n) out += '<p class="notice local"><b>' + plural(n, 'change is', 'changes are') + ' saved on this device only.</b> Nobody else can see ' + (n === 1 ? 'it' : 'them') + ' yet.' + (onSavePage ? '' : ' <a href="#/manage?do=save">Save to the website for everyone</a>') + '</p>';
      else if (store.waiting()) out += '<p class="notice local">Saved to the website. It can take about 10 minutes to appear on other devices.</p>';
      return out;
    }

    var TABS = [['add', 'Add a book'], ['remove', 'Remove a book'], ['edit', 'Fix or move a book'], ['changes', 'Recent changes'], ['save', 'Save and back up']];
    function frame(at, body, ready, title) {
      return {
        title: title || 'Add or remove', ready: ready,
        html: '<div class="wrap page manage"><h1 tabindex="-1">Add or remove books</h1><nav class="tabs" aria-label="Add or remove">' + TABS.map(function (t) {
          return '<a data-k="manage-' + t[0] + '" href="' + link('manage', { do: t[0] === 'add' ? '' : t[0] }) + '"' + (t[0] === at ? ' aria-current="page"' : '') + '>' + t[1] + '</a>';
        }).join('') + '</nav>' + (at === 'save' ? '' : savedWhere()) + body + '</div>'
      };
    }

    function whereItIs(b) {
      var reach = lib().reachNote(b);
      return '<p class="where">' + R.tag(L.code(b)) + ' <span>' + esc(L.locationText(b)) + '</span></p>' + (reach ? '<p class="reach">' + esc(reach) + '</p>' : '');
    }
    function drawn(library, b) {
      return R.rowDrawing(library, library.neighbors(b).row, b.id);
    }
    function centerDrawing(box) {
      var frameEl = box.querySelector('.drawing'), here = box.querySelector('.spine.here');
      if (frameEl && here) frameEl.scrollLeft = here.offsetLeft - frameEl.clientWidth / 2 + here.offsetWidth / 2;
    }

    /* ---------- The form, for adding and for fixing ---------- */

    function shelfOptions(chosen) {
      return Object.keys(L.SECTIONS).map(function (s) {
        var html = '';
        for (var n = 1; n <= L.SECTIONS[s].shelves; n++) {
          var c = s + n, shelf = lib().shelves[c], thing = L.LANDMARKS[c];
          if (L.shelfOf(c) !== c) continue;
          html += '<option value="' + c + '"' + (c === chosen ? ' selected' : '') + '>' + L.shelfName(c) + ' (' + esc(shelf ? plural(shelf.count, 'book') : thing ? 'no books, ' + lower(thing.text.replace(/, on one.*/, '')) : 'no books') + ')</option>';
        }
        return '<optgroup label="Section ' + s + ', ' + L.SECTIONS[s].wall.toLowerCase() + '">' + html + '</optgroup>';
      }).join('');
    }
    function options(list, chosen, first) {
      return (first ? '<option value="">' + first + '</option>' : '') + list.map(function (v) { return '<option' + (v === chosen ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join('');
    }

    function bookForm(p, book) {
      var editing = !!book, b = book || { title: '', author: '', genre: '', audience: '', status: 'confirmed' };
      var unknown = b.status === 'unidentified', open = b.status !== 'confirmed', blank = editing && !b.author && !open;
      function field(id, label, control, hint) {
        return '<div class="field" data-field="' + id + '"><label for="f-' + id + '">' + label + '</label>' + control +
          (hint ? '<p class="fine" id="f-' + id + '-hint">' + hint + '</p>' : '') + '<p class="error" id="f-' + id + '-error" hidden></p></div>';
      }
      function text(id, value, max, more) {
        return '<input type="text" id="f-' + id + '" name="' + id + '" maxlength="' + max + '" value="' + esc(value == null ? '' : value) + '" autocomplete="off" aria-describedby="f-' + id + '-error" ' + (more || '') + '>';
      }
      var genreNow = b.genre === 'Not yet identified' ? '' : b.genre;
      var html = (editing ? '<h2>' + (open ? 'Correct' : 'Fix or move') + ' <span class="title">' + esc(b.title) + '</span></h2>' : '') +
        '<form class="book-form" novalidate autocomplete="off"><div class="fields"><div class="error-box" role="alert" tabindex="-1" hidden></div>' +
        '<fieldset><legend>The book</legend>' +
        field('title', 'Title', text('title', b.title, L.LIMITS.title, 'required')) +
        field('author', 'Author', text('author', b.author, L.LIMITS.author, 'list="author-list"' + (blank ? ' disabled' : '')) + '<datalist id="author-list">' + lib().spellings('author').map(function (a) { return '<option value="' + esc(a) + '">'; }).join('') + '</datalist>' +
          '<label class="tick"><input type="checkbox" name="noauthor"' + (blank ? ' checked' : '') + '> Author not known</label>') +
        '<div id="owned" role="status"></div>' +
        '<div class="pair">' + field('genre', 'Genre', '<select id="f-genre" name="genre" aria-describedby="f-genre-error" required>' + options(app.genres, genreNow, 'Choose a genre') + '</select>') +
        field('audience', 'Reader', '<select id="f-audience" name="audience" aria-describedby="f-audience-error" required>' + options(app.readers, b.audience, 'Choose a reader') + '</select>') + '</div>' +
        '<p class="fine" id="filled" role="status"></p>' +
        (open ? '<label class="tick strong"><input type="checkbox" name="checked"> I have checked this book, and the details above are right</label><p class="fine">It then leaves the “Needs checking” page and joins search and suggestions.</p>' : '') +
        '</fieldset><fieldset><legend>Where it goes</legend>' +
        field('shelf', 'Shelf', '<select id="f-shelf" name="shelf" aria-describedby="f-shelf-error" required><option value="">Choose a shelf</option>' + shelfOptions(editing ? L.code(b) : L.shelfOf(String(p.shelf || '').toUpperCase())) + '</select>', 'You can also press a shelf on the map.') +
        field('row', 'Row', '<select id="f-row" name="row"></select>') + field('spot', 'Place in the row', '<select id="f-spot" name="spot"></select>') +
        '</fieldset><fieldset><legend>More details, if you want them</legend>' +
        '<div class="pair">' + field('series', 'Series', text('series', b.series, L.LIMITS.series, 'list="series-list"') + '<datalist id="series-list">' + lib().spellings('series').map(function (a) { return '<option value="' + esc(a) + '">'; }).join('') + '</datalist>') +
        field('seriesNumber', 'Number in the series', text('seriesNumber', b.seriesNumber, 6, 'inputmode="decimal"')) + '</div>' +
        field('note', 'Note', text('note', b.note, L.LIMITS.note), 'Please leave out names, addresses and other private details. Anything saved to the website is public.') +
        '</fieldset><p class="actions"><button type="submit" class="button">' + (editing ? 'Save changes' : 'Add this book') + '</button>' +
        (editing ? ' <a class="button quiet" href="' + R.bookLink(b) + '">Cancel</a>' : '') + '</p></div>' +
        '<div class="dark preview"><h2>Where it will be</h2><div id="preview"></div></div></form>';

      function ready() {
        var form = main.querySelector('.book-form'), f = form.elements, touched = editing && !unknown, timer, last = '';
        var id = editing ? b.id : DRAFT, start = '';
        function value(name) { return L.cleanText(f[name].value, 5000) || ''; }

        function fillRows(chosen) {
          var c = f.shelf.value, rows = c ? L.rowChoices(lib().shelves[c]) : [];
          f.row.innerHTML = rows.map(function (r) { return '<option value="' + esc(r.name) + '"' + (r.name === chosen ? ' selected' : '') + '>' + esc(L.rowInfo(r.name).label) + (r.fresh && lib().shelves[c] ? ' (new)' : '') + '</option>'; }).join('');
          form.querySelector('[data-field=row]').hidden = !c;
          fillSpots();
        }
        function fillSpots(chosen) {
          var shelf = lib().shelves[f.shelf.value], name = f.row.value, row = shelf && shelf.rowMap[name];
          var books = row ? row.books.filter(function (x) { return x.id !== id; }) : [], stack = name && L.rowInfo(name).stack;
          f.spot.innerHTML = '<option value="last">Last, ' + (stack ? 'at the bottom' : 'on the far right') + '</option><option value="first">First, ' + (stack ? 'on top' : 'on the far left') + '</option>' +
            books.slice(0, -1).map(function (x) { return '<option value="' + esc(x.id) + '">' + (stack ? 'Under ' : 'Right after ') + '“' + esc(x.title) + '”</option>'; }).join('');
          if (chosen) f.spot.value = books.length && chosen === books[books.length - 1].id ? 'last' : chosen;
          if (f.spot.selectedIndex < 0) f.spot.value = 'last';
          form.querySelector('[data-field=spot]').hidden = !books.length;
        }
        function place() {
          var c = f.shelf.value, spot = f.spot.value || 'last';
          if (!c) return null;
          return Object.assign({ section: c[0], shelf: +c[1], row: f.row.value }, spot === 'first' || spot === 'last' ? { at: spot } : { at: 'after', after: spot });
        }
        // The fields as they would be saved, without checking them.
        function fields() {
          var number = value('seriesNumber'), ticked = f.checked && f.checked.checked, title = value('title');
          return {
            title: title, author: f.noauthor.checked ? '' : value('author'), genre: f.genre.value || (unknown ? b.genre : ''), audience: f.audience.value,
            series: value('series'), seriesNumber: number === '' ? null : Number(number.replace(',', '.')), note: value('note'),
            status: !open || ticked ? 'confirmed' : unknown && title !== b.title ? 'check' : b.status
          };
        }
        function changesTo(v) {
          if (!editing) return [operation('add', { id: id, book: v, place: place() })];
          var changed = {}, out = [];
          Object.keys(v).forEach(function (k) {
            var was = b[k] == null ? (k === 'seriesNumber' ? null : '') : b[k];
            if (v[k] !== was) changed[k] = v[k];
          });
          if (Object.keys(changed).length) out.push(operation('edit', { id: b.id, fields: changed }));
          if (JSON.stringify(place()) !== start) out.push(operation('move', { id: b.id, place: place() }));
          return out;
        }

        function preview() {
          var box = form.querySelector('#preview'), v = fields(), at = place(), key = JSON.stringify([v.title, v.author, v.series, at]);
          if (key === last) return;
          last = key;
          if (!at) { box.innerHTML = '<p>Choose a shelf to see where the book will go.</p>' + R.roomMap(lib(), { className: 'small' }); return; }
          var draft = Object.assign({}, v, { title: v.title || 'Your new book', genre: v.genre || app.genres[0], seriesNumber: null });
          var library = app.libraryWith(editing ? changesTo(draft) : [operation('add', { id: id, book: draft, place: at })]), now = library.get(id);
          if (!now) { box.innerHTML = '<p>Finish the details on this page to see where the book will go.</p>'; return; }
          var reach = library.reachNote(now);
          box.innerHTML = '<p class="where">' + R.tag(L.code(now)) + ' <span>' + esc(L.locationText(now)) + '</span></p>' + (reach ? '<p class="reach">' + esc(reach) + '</p>' : '') +
            drawn(library, now) + '<p class="fine">Press a book in the drawing to put yours right after it.</p>' + R.roomMap(library, { shelf: L.code(now), book: id, className: 'small' });
          centerDrawing(box);
        }
        function owned() {
          var found = lib().findTitle(value('title'), f.noauthor.checked ? '' : value('author'), editing ? b.id : ''), same = found.filter(function (x) { return x.same; });
          var list = same.length ? same : found, box = form.querySelector('#owned');
          var html = !list.length ? '' : '<div class="notice"><p>' + (same.length ? 'We already have this book. ' + (editing ? 'It will be listed as another copy.' : 'If you save, this will be another copy.') : 'We have a book with the same title. If yours is the same book, use the same author spelling.') + '</p>' +
            list.slice(0, 4).map(function (x) { return '<p>' + esc(x.book.author || 'Author not listed') + ': ' + R.place(x.book) + '</p>'; }).join('') + '</div>';
          if (box.innerHTML !== html && box.dataset.was !== html) { box.innerHTML = html; box.dataset.was = html; }
        }
        function suggestKind() {
          var usual = !touched && !f.noauthor.checked && lib().usualFor(value('author')), say = form.querySelector('#filled');
          if (!usual) {
            if (say.textContent) { f.genre.value = f.audience.value = say.textContent = ''; }
            return;
          }
          f.genre.value = usual.genre; f.audience.value = usual.audience;
          say.textContent = 'We filled in the genre and reader from this author’s other books. Change them if they are wrong.';
        }
        // Takes an error away once its field has been filled in.
        function clearErrors() {
          form.querySelectorAll('[aria-invalid]').forEach(function (el) {
            if (!(el.name === 'author' && f.noauthor.checked) && !el.value.trim()) return;
            el.removeAttribute('aria-invalid');
            form.querySelector('#f-' + el.name + '-error').hidden = true;
          });
          if (!form.querySelector('[aria-invalid]')) form.querySelector('.error-box').hidden = true;
        }
        function later() { clearTimeout(timer); timer = setTimeout(function () { if (form.isConnected) { owned(); preview(); } }, 200); }

        function check(v) {
          var bad = [], still = open && v.status === b.status;   // moved or noted, but not identified yet
          function need(name, wrong, message) {
            var error = form.querySelector('#f-' + name + '-error');
            error.hidden = !wrong; error.textContent = wrong ? message : '';
            if (wrong) { bad.push([name, message]); f[name].setAttribute('aria-invalid', 'true'); } else f[name].removeAttribute('aria-invalid');
          }
          var describes = v.status === 'confirmed' && open && v.title === b.title && lib().isDescribed(b);
          need('title', !v.title || describes, describes ? 'This only describes the book. Type the real title.' : 'Type the title.');
          need('author', !v.author && !f.noauthor.checked && !still, 'Type the author, or tick “Author not known”.');
          need('genre', !f.genre.value && !still, 'Choose a genre.');
          need('audience', !v.audience && !still, 'Choose who the book is for.');
          need('shelf', !f.shelf.value, 'Choose a shelf.');
          need('seriesNumber', v.seriesNumber !== null && !(v.seriesNumber >= 0 && v.seriesNumber <= 9999), 'Use a number, such as 3.');
          var box = form.querySelector('.error-box');
          box.hidden = !bad.length;
          box.innerHTML = bad.length ? '<p><b>Not saved yet.</b> ' + bad.map(function (x) { return esc(x[1]); }).join(' ') + '</p>' : '';
          if (bad.length) f[bad[0][0]].focus();
          return !bad.length;
        }

        // Start with the place the book has now, or the one in the address.
        fillRows(editing ? b.row : p.row);
        if (editing) {
          var near = lib().neighbors(b);
          fillSpots(!near.after ? 'last' : near.before ? near.before.id : 'first');
          start = JSON.stringify(place());
        } else if (p.after) fillSpots(p.after);
        owned(); preview();

        form.addEventListener('input', function () { clearErrors(); later(); });
        form.addEventListener('change', function (e) {
          var name = e.target.name;
          if (name === 'shelf') fillRows();
          if (name === 'row') fillSpots();
          if (name === 'genre' || name === 'audience') { touched = true; form.querySelector('#filled').textContent = ''; }
          if (name === 'noauthor') f.author.disabled = e.target.checked;
          if (name === 'author') suggestKind();
          clearErrors(); later();
        });
        form.querySelector('.preview').addEventListener('click', function (e) {
          var a = e.target.closest('a');
          if (!a) return;
          e.preventDefault();
          if (a.dataset.code) { f.shelf.value = a.dataset.code; fillRows(); }
          else {
            var after = decodeURIComponent(a.getAttribute('href').replace('#/book/', ''));
            if (after === id) return;
            fillSpots(after);
          }
          preview();
          var again = a.dataset.code && form.querySelector('.preview [data-code="' + a.dataset.code + '"]');
          if (again) again.focus({ preventScroll: true });
        });
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var v = fields();
          if (!check(v)) return;
          if (!editing) id = S.makeId('book');
          var ops = changesTo(v).map(L.readOperation);
          if (!ops.length || ops.indexOf(null) >= 0) {
            var box = form.querySelector('.error-box');
            box.hidden = false;
            box.innerHTML = '<p>' + (ops.length ? '<b>Not saved.</b> Something in the form could not be read. Please check each box.' : 'Nothing has changed, so there is nothing to save.') + '</p>';
            box.focus();
            if (!editing) id = DRAFT;
            return;
          }
          commit(ops);
          app.go(link('manage', { do: 'saved', id: id, was: editing ? 'edit' : 'add' }));
        });
      }
      return frame(editing ? 'edit' : 'add', html, ready, editing ? 'Fix or move a book' : 'Add a book');
    }

    /* ---------- Choosing a book ---------- */

    function chooser(at, label, intro) {
      return frame(at, '<p>' + intro + '</p><div class="choose">' + app.finderHTML({ pick: true, label: label, placeholder: 'Title, author or shelf' }) + '</div>', function () {
        app.startFinder(main.querySelector('.manage .finder'), { max: 12, choose: function (b) { app.go(link('manage', { do: at, id: b.id })); } });
      });
    }

    /* ---------- After a change ---------- */

    function savedPage(p) {
      var b = lib().get(p.id), added = p.was === 'add';
      if (!b) return lib().removed[p.id] ? removedPage(p.id) : app.missing('We can’t find that book', 'The change may have been undone.');
      return frame(added ? 'add' : 'edit', '<section class="done"><h2>' + (added ? 'Added: ' : 'Changed: ') + '<span class="title">' + esc(b.title) + '</span></h2>' +
        '<p>' + esc([b.author || 'Author not known', b.genre, b.audience].filter(Boolean).join(', ')) + '.' + (b.copies ? ' This is copy ' + b.copy + ' of ' + b.copies + '.' : '') + '</p>' + whereItIs(b) + drawn(lib(), b) + '<p class="fine">' + app.drawn + '</p>' +
        '<p class="actions"><a class="button" href="' + R.bookLink(b) + '">View book</a> ' +
        (added ? '<a class="button quiet" href="' + link('manage', { shelf: L.code(b), row: b.row, after: b.id }) + '">Add another</a>' :
          '<a class="button quiet" href="#/check">Needs checking</a> <a class="button quiet" href="#/manage?do=edit">Fix or move another</a>') + '</p></section>',
        function () { centerDrawing(main); }, added ? 'Book added' : 'Book changed');
    }

    function removePage(p) {
      var b = lib().get(p.id);
      if (!b) return lib().removed[p.id] ? removedPage(p.id) : app.missing('We can’t find that book', 'It may have been taken out already.');
      return frame('remove', '<section class="done"><h2>Remove <span class="title">' + esc(b.title) + '</span>?</h2>' + (b.author ? '<p>' + esc(b.author) + '</p>' : '') +
        (b.copies ? '<p>This is <b>copy ' + b.copy + ' of ' + b.copies + '</b>. The other ' + (b.copies > 2 ? 'copies stay' : 'copy stays') + ' in the catalog: ' +
          lib().copiesOf(b).filter(function (c) { return c !== b; }).map(R.place).join(', ') + '.</p>' : '') + whereItIs(b) + drawn(lib(), b) +
        '<p>You can put it back later.</p><p class="actions"><button type="button" class="button" data-do="remove-book" data-id="' + esc(b.id) + '">Remove this book</button> <a class="button quiet" href="' + R.bookLink(b) + '">Keep it</a></p></section>',
        function () { centerDrawing(main); }, 'Remove a book');
    }

    // Shown for a removed book, whether someone just removed it or followed an old link.
    function removedPage(id) {
      var gone = lib().removed[id], b = gone.book;
      return frame('remove', '<section class="done"><h2><span class="title">' + esc(b.title) + '</span> was removed</h2>' + (b.author ? '<p>' + esc(b.author) + '</p>' : '') +
        '<p>It was on ' + R.tag(L.code(b)) + ' ' + esc(lower(L.rowInfo(b.row).label)) + '. It is no longer in the catalog.</p>' +
        '<p class="actions"><button type="button" class="button" data-do="put-back" data-id="' + esc(id) + '">Undo, put it back</button> <a class="button quiet" href="#/manage?do=remove">Remove another</a></p></section>', null, 'Book removed');
    }

    /* ---------- Recent changes ---------- */

    function changesPage(p) {
      var base = {}, log = lib().log, byId = {}, latest = {};
      root.LIBRARY_BOOKS.forEach(function (b) { base[b.id] = b; });
      log.forEach(function (l) { byId[l.op.opId] = l; });
      function titleOf(id) { return (lib().get(id) || (lib().removed[id] || {}).book || latest[id] || base[id] || { title: 'A book that is no longer listed' }).title; }
      log.forEach(function (l) { if (l.op.op === 'add') latest[l.op.id] = l.op.book; });
      var words = { title: 'title', author: 'author', genre: 'genre', audience: 'reader', series: 'series', seriesNumber: 'number in series', note: 'note', status: 'status' };
      var shown = log.filter(function (l) { return l.op.op !== 'undo'; }).reverse(), limit = p.all ? shown.length : 50;
      var html = shown.slice(0, limit).map(function (l) {
        var op = l.op, title = '<a class="title" href="' + link('book/' + encodeURIComponent(op.id)) + '">' + esc(op.op === 'add' ? op.book.title : titleOf(op.id)) + '</a>';
        var at = op.place && R.tag(op.place.section + op.place.shelf) + ' ' + esc(lower(L.rowInfo(op.place.row).label));
        var what = op.op === 'add' ? 'Added ' + title + ' to ' + at : op.op === 'remove' ? 'Removed ' + title : op.op === 'move' ? 'Moved ' + title + ' to ' + at :
          'Changed ' + title + ': ' + Object.keys(op.fields).map(function (k) { return words[k]; }).join(', ');
        // An undone change is saved only once its undo is saved too.
        var lastOp = l.active ? op.opId : l.undoneBy, onSite = store.where(lastOp) === 'website';
        var status = (l.active ? '' : 'Undone. ') + (!store.isSaved() && !onSite ? 'Not saved' : onSite ? 'Saved to the website' : 'Saved on this device only');
        return '<li class="' + (l.active ? '' : 'undone') + '"><div><p>' + what + '</p><p class="fine">' + esc(new Date(op.time).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })) + '. ' + status + '</p></div>' +
          '<button type="button" class="button quiet" data-k="undo-' + esc(op.opId) + '" data-do="undo" data-id="' + esc(lastOp) + '">' + (l.active ? 'Undo' : 'Redo') + '<span class="unseen"> ' + esc(titleOf(op.id)) + '</span></button></li>';
      }).join('');
      return frame('changes', said() + (shown.length ? '<ul class="log">' + html + '</ul>' + (shown.length > limit ? '<p><a href="#/manage?do=changes&all=1">Show all ' + shown.length + ' changes</a></p>' : '') :
        '<p>No changes yet. When you add, remove or fix a book, it shows up here.</p>'), null, 'Recent changes');
    }

    /* ---------- Save to the website, and backups ---------- */

    function said() {
      var html = notice ? '<p class="notice' + (notice.good ? ' local' : '') + '" role="' + (notice.good ? 'status' : 'alert') + '">' + esc(notice.text) + '</p>' : '';
      notice = null;
      return html;
    }

    function savePage() {
      var n = store.unsent().length, token = store.token();
      var html = said() + '<section><h2>Save to the website for everyone</h2>' + (n || store.waiting() || !store.isSaved() ? savedWhere(true) : '<p>There is nothing waiting to be saved.</p>') +
        '<p><b>Anything saved to the website is public.</b> Anyone with the link can read it, including titles and notes, and old versions stay in its history.</p>';
      if (token) {
        html += '<p>This device is connected to GitHub, where the website is kept. ' + (store.remembered() ? 'The token is remembered on this computer.' : 'The token is kept for this tab only.') + '</p>' +
          '<p class="actions"><button type="button" class="button" data-k="publish" data-do="publish"' + (n && !busy ? '' : ' disabled') + '>' + (busy ? 'Saving…' : n ? 'Save ' + plural(n, 'change') + ' to the website' : 'Nothing to save') + '</button> ' +
          '<button type="button" class="button quiet" data-do="disconnect">Disconnect</button></p></section>';
      } else {
        html += '<p>Only the owner can do this. Without the owner’s token, nobody can change the website, and changes made on a device stay on that device.</p>' +
          '<h3>Connect once</h3><ol class="steps"><li>Sign in to GitHub and open <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener noreferrer">the page for a new token</a>.</li>' +
          '<li>Give it any name, and pick an expiry date.</li><li>Under Repository access, choose “Only select repositories”, then <b>' + P.CONFIG.repo + '</b>.</li>' +
          '<li>Under Permissions, open the Repository permissions, find <b>Contents</b>, and choose <b>Read and write</b>. Leave the rest alone.</li><li>Press Generate token, copy it, and paste it here.</li></ol>' +
          '<form id="connect" autocomplete="off"><div class="field"><label for="token">Token</label><input type="password" id="token" autocomplete="off" autocapitalize="off" spellcheck="false" aria-describedby="token-help">' +
          '<p class="fine" id="token-help">Treat it like a password. It is sent only to GitHub.</p></div>' +
          '<label class="tick"><input type="checkbox" id="remember"> Remember on this computer. Only tick this on your home computer.</label>' +
          '<p class="actions"><button type="submit" class="button"' + (busy ? ' disabled' : '') + '>' + (busy ? 'Checking…' : 'Connect') + '</button></p></form></section>';
      }
      html += '<section><h2>Backup</h2><p>A backup is a small file with every change made to the catalog. You can load it on another device.</p>' +
        '<p class="actions"><button type="button" class="button quiet" data-do="backup">Download a backup</button> <label class="button quiet file">Load a backup<input type="file" id="load-backup" accept=".json,application/json"></label></p></section>';
      return frame('save', html, function () {
        var form = main.querySelector('#connect');
        if (form) form.addEventListener('submit', function (e) { e.preventDefault(); connect(form); });
        main.querySelector('#load-backup').addEventListener('change', function (e) { if (e.target.files[0]) loadBackup(e.target.files[0]); });
      }, 'Save and back up');
    }

    function tell(text, good) {
      notice = { text: text, good: good };
      if (app.parse().name === 'manage' && app.parse().params.do === 'save') app.show();
    }
    function send(address, init) { return root.fetch(address, init); }

    async function connect(form) {
      var token = form.querySelector('#token').value.trim(), remember = form.querySelector('#remember').checked;
      form.querySelector('#token').value = '';
      if (busy) return;
      if (!P.validToken(token)) return tell('That does not look like the right kind of token. It should start with github_pat_. Copy all of it and try again.');
      busy = true; app.show();
      var answer = await P.read({ fetch: send, token: token });
      busy = false;
      if (!answer.ok) return tell(answer.message + ' ' + safety());
      var kept = store.connect(token, remember);
      store.learn(answer.ops); app.rebuild();
      tell('Connected. GitHub accepted the token. We will know it can save after the first save.' +
        (remember && kept !== 'computer' ? ' This browser could not remember it, so you will need to connect again next time.' : ''), true);
    }

    async function publish() {
      if (busy) return;
      var ops = store.pending();
      if (!ops.length || !store.token()) return;
      busy = true; app.show();
      var answer;
      try {
        answer = await P.save({ fetch: send, token: store.token(), ops: ops, beforeWrite: function () { store.mark(ops, 'tried'); } });
      } catch (e) { answer = { ok: false, message: 'Something went wrong while saving.' }; }
      busy = false;
      if (!answer.ok) return tell(answer.message + ' ' + safety());
      store.mark(ops, 'sent'); store.learn(answer.ops); app.rebuild();
      tell('Saved to the website. It can take about 10 minutes to appear on other devices.', true);
    }

    function download() {
      var ops = L.mergeOperations(store.all().map(L.readOperation).filter(Boolean)), now = new Date().toISOString();
      var a = document.createElement('a'), address = URL.createObjectURL(new Blob([P.makeBackup(ops, now)], { type: 'application/json' }));
      a.href = address; a.download = 'home-library-changes-' + now.slice(0, 10) + '.json';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(address); }, 10000);
      tell('The backup has ' + plural(ops.length, 'change') + '. Look for it in your downloads.', true);
    }
    async function loadBackup(file) {
      var data = null;
      try { if (file.size <= 5000000) data = P.readBackup(await file.text()); } catch (e) { /* not readable */ }
      if (!data) return tell('That file is not a backup from this library. Nothing was changed.');
      var known = {};
      store.all().forEach(function (op) { known[op.opId] = 1; });
      var fresh = data.ops.filter(function (op) { return !known[op.opId]; });
      if (fresh.length) commit(fresh);
      tell((fresh.length ? 'Loaded ' + plural(fresh.length, 'change') + '.' : 'Everything in that backup is already here.') +
        (data.skipped ? ' ' + plural(data.skipped, 'entry', 'entries') + ' could not be read and ' + (data.skipped === 1 ? 'was' : 'were') + ' left out.' : '') +
        (fresh.length && !store.isSaved() ? ' This browser could not save them, so they will be gone when you close this tab.' : ''), store.isSaved());
    }

    /* ---------- Buttons ---------- */

    function act(what, button) {
      var id = button.dataset.id;
      if (what === 'remove-book') { if (lib().get(id)) commit([operation('remove', { id: id })]); app.show(); }
      else if (what === 'put-back') {
        ((lib().removed[id] || {}).opIds || []).forEach(function (opId) { store.undo(opId); });
        app.rebuild();
        if (lib().get(id)) app.go(link('manage', { do: 'saved', id: id })); else app.show();
      }
      else if (what === 'undo') { undo(id); notice = { text: 'Done. The catalog is up to date.', good: true }; app.show(); }
      else if (what === 'publish') publish();
      else if (what === 'disconnect') { store.disconnect(); tell('Disconnected. The token is gone from this device. You can also delete it on GitHub.', true); }
      else if (what === 'backup') download();
      else return false;
      return true;
    }

    function page(p) {
      if (p.do === 'saved') return savedPage(p);
      if (p.do === 'remove') return p.id ? removePage(p) : chooser('remove', 'Which book are you taking out?', 'Find the exact copy. Each one shows where it is.');
      if (p.do === 'edit') {
        var b = p.id && lib().get(p.id);
        if (p.id && !b) return lib().removed[p.id] ? removedPage(p.id) : app.missing('We can’t find that book', 'It may have been taken out already.');
        return b ? bookForm(p, b) : chooser('edit', 'Which book do you want to fix or move?', 'Find the book by title, author or shelf.');
      }
      if (p.do === 'changes') return changesPage(p);
      if (p.do === 'save') return savePage();
      return bookForm(p, null);
    }
    return { page: page, act: act, isLocal: isLocal, removedPage: removedPage };
  };
})(window);
