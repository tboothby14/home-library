/* Reading and writing the shared list of changes, data/changes.js, through the GitHub API.
   Also reads and writes backup files. No page code here, and fetch is passed in, so it can be tested in Node.
   The access token goes into one request header and nowhere else: not into addresses, messages or errors. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./logic.js'));
  else root.LibraryPublish = factory(root.LibraryLogic);
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';

  // Where the website is kept.
  var CONFIG = { owner: 'tboothby14', repo: 'home-library', branch: 'main', path: 'data/changes.js' };
  var API = 'https://api.github.com';
  var MAX_FILE = 900000;       // GitHub stops returning file contents this way at 1 MB
  var TRIES = 4;

  /* ---------- The file ---------- */

  function escapeJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  }
  function makeFile(ops) {
    return 'window.LIBRARY_CHANGES = [' + (ops.length ? '\n' + ops.map(escapeJson).join(',\n') + '\n' : '') + '];\n';
  }
  // Accepts only that exact shape. Returns the list, or null. The text is never run.
  function parseFile(text) {
    var m = /^\s*window\.LIBRARY_CHANGES = ([\s\S]*);\s*$/.exec(String(text));
    if (!m) return null;
    try {
      var list = JSON.parse(m[1]);
      return Array.isArray(list) ? list : null;
    } catch (e) { return null; }
  }

  function toBase64(text) {
    var bytes = new TextEncoder().encode(text), out = '';
    for (var i = 0; i < bytes.length; i += 8192) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    return btoa(out);
  }
  function fromBase64(data) {
    var raw = atob(String(data).replace(/\s/g, '')), bytes = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  }

  /* ---------- GitHub ---------- */

  var MESSAGES = {
    auth: 'GitHub did not accept the token. It may have expired or been copied only in part. Connect again with a new token.',
    denied: 'The token is not allowed to save. Make a new one for the ' + CONFIG.repo + ' repository, with Contents set to Read and write.',
    missing: 'GitHub could not find the library’s file with this token. Check that the token is for the ' + CONFIG.repo + ' repository.',
    invalid: 'GitHub did not accept the save. Please try again in a minute.',
    limit: 'GitHub is limiting requests right now. Please try again in an hour.',
    offline: 'We could not reach GitHub. Check the internet connection and try again.',
    busy: 'Someone else was saving at the same time. Please try again.',
    unreadable: 'The list of changes on the website is not in the form we expect, so nothing was written to it.',
    big: 'The list of changes on the website is too big to add to, so nothing was written to it.',
    other: 'GitHub had a problem. Please try again later.'
  };
  function failure(code) { return { ok: false, code: code, message: MESSAGES[code] }; }

  function validToken(token) { return typeof token === 'string' && /^github_pat_[A-Za-z0-9_]{20,240}$/.test(token); }

  async function problem(response) {
    var status = response.status;
    if (status === 401) return failure('auth');
    if (status === 403 || status === 429) {
      var said = '';
      try { said = String((await response.json()).message || ''); } catch (e) { /* no details */ }
      var left = response.headers && response.headers.get('x-ratelimit-remaining');
      return failure(status === 429 || left === '0' || /rate limit/i.test(said) ? 'limit' : 'denied');
    }
    return failure({ 404: 'missing', 409: 'busy', 422: 'invalid' }[status] || 'other');
  }

  async function call(options, method, body) {
    var address = API + '/repos/' + CONFIG.owner + '/' + CONFIG.repo + '/contents/' + CONFIG.path + (method === 'GET' ? '?ref=' + CONFIG.branch : '');
    var headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', Authorization: 'Bearer ' + options.token };
    if (body) headers['Content-Type'] = 'application/json';
    try {
      return await options.fetch(address, { method: method, headers: headers, body: body ? JSON.stringify(body) : undefined,
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
    } catch (e) { return null; }      // the error itself is dropped on purpose
  }

  // Reads the list on the website: { ok, ops, sha }.
  async function read(options) {
    if (!validToken(options.token)) return failure('auth');
    var response = await call(options, 'GET');
    if (!response) return failure('offline');
    if (!response.ok) return problem(response);
    try {
      var data = await response.json();
      if (data.encoding !== 'base64' || typeof data.sha !== 'string') return failure(data.size > MAX_FILE ? 'big' : 'unreadable');
      var ops = parseFile(fromBase64(data.content));
      return ops ? { ok: true, ops: ops, sha: data.sha } : failure('unreadable');
    } catch (e) { return failure('unreadable'); }
  }

  /* Adds operations to the website's list. Operations already there are kept exactly as they are.
     options: fetch, token, ops, wait(ms), beforeWrite(). Returns { ok, written, ops } or a failure. */
  async function save(options) {
    for (var attempt = 0; attempt < TRIES; attempt++) {
      if (attempt) await (options.wait || function (ms) { return new Promise(function (done) { setTimeout(done, ms); }); })(400 * attempt);
      var now = await read(options);
      if (!now.ok) return now;
      var there = Object.create(null);
      now.ops.forEach(function (op) { if (op && typeof op === 'object') there[op.opId] = 1; });
      var extra = L.mergeOperations(options.ops).filter(function (op) { return !there[op.opId]; });
      var all = now.ops.concat(extra);
      if (!extra.length) return { ok: true, written: 0, ops: all };
      var text = makeFile(all);
      if (new TextEncoder().encode(text).length > MAX_FILE) return failure('big');
      if (options.beforeWrite) options.beforeWrite();
      var response = await call(options, 'PUT', {
        message: 'Update the catalog: ' + L.plural(extra.length, 'change'), content: toBase64(text), sha: now.sha, branch: CONFIG.branch
      });
      if (!response) return failure('offline');
      if (response.ok) return { ok: true, written: extra.length, ops: all };
      if (response.status !== 409) return problem(response);
    }
    return failure('busy');
  }

  /* ---------- Backup files ---------- */

  function makeBackup(ops, time) {
    return JSON.stringify({ library: 'home-library', version: 1, made: time, changes: ops }, null, 1) + '\n';
  }
  // Returns { ops, skipped }, or null if this is not one of our backups.
  function readBackup(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { return null; }
    if (!data || data.library !== 'home-library' || data.version !== 1 || !Array.isArray(data.changes)) return null;
    var good = data.changes.map(L.readOperation).filter(Boolean);
    return { ops: L.mergeOperations(good), skipped: data.changes.length - good.length };
  }

  return { CONFIG: CONFIG, makeFile: makeFile, parseFile: parseFile, toBase64: toBase64, fromBase64: fromBase64,
    validToken: validToken, read: read, save: save, makeBackup: makeBackup, readBackup: readBackup };
});
