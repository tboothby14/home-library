/* What this device remembers: changes that are not on the website yet, and the GitHub token if there is one.
   The two browser storages are passed in, so this can be tested in Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.LibraryStore = factory(root.LibraryLogic);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  var KEY = 'home-library-changes', TOKEN = 'home-library-token';

  function makeId(prefix) {
    var bytes = crypto.getRandomValues(new Uint8Array(10));
    return prefix + '-' + Array.prototype.map.call(bytes, function (b) { return (b + 256).toString(16).slice(1); }).join('');
  }

  // getLocal and getSession return a storage. They may throw, because some browsers block storage.
  function createStore(getLocal, getSession, published) {
    var pending = [], marks = {}, saved = true, damaged = false, pageToken = '';
    published = L.mergeOperations(published);

    function readDisk() {
      var text = getLocal().getItem(KEY);
      if (!text) return { pending: [], marks: {} };
      try {
        var data = JSON.parse(text), ops = L.mergeOperations(data.pending.map(L.readOperation).filter(Boolean)), m = {};
        ops.forEach(function (op) { var v = data.marks && data.marks[op.opId]; if (v === 'sent' || v === 'tried') m[op.opId] = v; });
        return { pending: ops, marks: m };
      } catch (e) {
        damaged = true;
        getLocal().setItem(KEY + '-damaged', text);     // keep what was there, in case it can be rescued
        return { pending: [], marks: {} };
      }
    }
    function refresh() {
      var before = pending, was = marks;
      try {
        var disk = readDisk();
        if (saved) {
          pending = disk.pending; marks = disk.marks;
          // Another tab may have seen a sent change arrive on the website and let go of it. It still counts here.
          var kept = pending.map(function (op) { return op.opId; });
          published = L.mergeOperations(published, before.filter(function (op) { return was[op.opId] === 'sent' && kept.indexOf(op.opId) < 0; }));
        } else {
          pending = L.mergeOperations(disk.pending, before); marks = Object.assign({}, disk.marks, was);
        }
      } catch (e) { saved = false; }
    }
    function write() {
      try {
        var text = JSON.stringify({ version: 1, pending: pending, marks: marks });
        getLocal().setItem(KEY, text);
        saved = getLocal().getItem(KEY) === text;
      } catch (e) { saved = false; }
      return saved;
    }
    function change(edit) { refresh(); edit(); return write(); }
    function letGoOfPublished() {
      var on = {};
      published.forEach(function (op) { on[op.opId] = 1; });
      if (!pending.some(function (op) { return on[op.opId]; })) return;
      pending = pending.filter(function (op) { return !on[op.opId]; });
      Object.keys(marks).forEach(function (id) { if (on[id]) delete marks[id]; });
      if (saved) write();
    }

    refresh();
    try { getLocal().setItem(KEY + '-test', '1'); getLocal().removeItem(KEY + '-test'); } catch (e) { saved = false; }
    letGoOfPublished();

    return {
      KEY: KEY,
      all: function () { return L.mergeOperations(published, pending); },
      pending: function () { return pending.slice(); },
      // Changes nobody has sent to the website.
      unsent: function () { return pending.filter(function (op) { return marks[op.opId] !== 'sent'; }); },
      waiting: function () { return pending.filter(function (op) { return marks[op.opId] === 'sent'; }).length; },
      where: function (opId) {
        if (!pending.some(function (op) { return op.opId === opId; })) return 'website';
        return marks[opId] === 'sent' ? 'website' : 'device';
      },
      isSaved: function () { return saved; },
      wasDamaged: function () { return damaged; },
      refresh: refresh,

      add: function (ops) { return change(function () { pending = L.mergeOperations(pending, ops); }); },
      // A change that never left this device is simply dropped. Anything else gets an "undo" added after it.
      undo: function (opId) {
        return change(function () {
          var op = pending.filter(function (o) { return o.opId === opId; })[0];
          if (op && !marks[opId]) {
            pending = pending.filter(function (o) {
              return marks[o.opId] || !(o.opId === opId || o.target === opId || (op.op === 'add' && o.id === op.id));
            });
          } else pending = pending.concat({ opId: makeId('op'), time: new Date().toISOString(), op: 'undo', target: opId });
        });
      },
      mark: function (ops, value) {
        return change(function () { ops.forEach(function (op) { if (marks[op.opId] !== 'sent') marks[op.opId] = value; }); });
      },
      // After talking to GitHub we know the newest list, even before the website itself shows it.
      learn: function (ops) { published = L.mergeOperations(published, ops.filter(function (op) { return !pending.some(function (o) { return o.opId === (op && op.opId); }); })); },

      token: function () {
        if (pageToken) return pageToken;
        try { var t = getSession().getItem(TOKEN); if (t) return t; } catch (e) { /* none */ }
        try { return getLocal().getItem(TOKEN) || ''; } catch (e) { return ''; }
      },
      // Returns where it is kept: "computer", "tab" or "page" (forgotten on reload).
      connect: function (token, remember) {
        this.disconnect();
        try {
          (remember ? getLocal() : getSession()).setItem(TOKEN, token);
          return remember ? 'computer' : 'tab';
        } catch (e) { pageToken = token; return 'page'; }
      },
      remembered: function () { try { return !!getLocal().getItem(TOKEN); } catch (e) { return false; } },
      disconnect: function () {
        pageToken = '';
        try { getSession().removeItem(TOKEN); } catch (e) { /* none */ }
        try { getLocal().removeItem(TOKEN); } catch (e) { /* none */ }
      }
    };
  }

  return { createStore: createStore, makeId: makeId };
});
