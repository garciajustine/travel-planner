/**
 * Travel Planner – Google Sheets backend.
 *
 * 1. Open your Google Sheet → Extensions → Apps Script.
 * 2. Replace everything in Code.gs with this file.
 * 3. Change SECRET below to your own long, random phrase.
 * 4. Deploy → New deployment → Web app
 *      Execute as: Me    Who has access: Anyone
 * 5. Copy the web app URL (ends in /exec) into the site's Settings.
 *
 * The SECRET stays inside your Google account. Never put it in GitHub.
 */
const SECRET = 'CHANGE-ME-to-a-long-random-phrase';

const TABLES = {
  settings:  ['key', 'value'],
  trips:     ['id', 'name', 'destination', 'start', 'end', 'budget', 'currency', 'cover', 'mapUrl', 'updated'],
  itinerary: ['id', 'tripId', 'date', 'time', 'title', 'place', 'type', 'notes', 'updated'],
  expenses:  ['id', 'tripId', 'date', 'title', 'category', 'amount', 'paidBy', 'updated'],
  checklist: ['id', 'tripId', 'text', 'done', 'updated'],
  notes:     ['id', 'title', 'body', 'updated'],
  photos:    ['id', 'tripId', 'url', 'fileId', 'caption', 'date', 'updated']
};

const PHOTO_FOLDER = 'Travel Planner Photos';

/** Optional: run once from the editor to create all the tabs up front. */
function setup() {
  Object.keys(TABLES).forEach(ensureSheet_);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.action !== 'read') return out_({ ok: true, message: 'Travel Planner backend is running.' });
  const authError = checkKey_(p.key);
  if (authError) return out_({ ok: false, error: authError });
  const data = {};
  Object.keys(TABLES).forEach(function (t) { data[t] = readTable_(t); });
  return out_({ ok: true, data: data });
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const authError = checkKey_(body.key);
    if (authError) return out_({ ok: false, error: authError });
    if (body.action === 'upload') return out_(uploadPhoto_(body));
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try {
      (body.ops || []).forEach(applyOp_);
    } finally {
      lock.releaseLock();
    }
    return out_({ ok: true });
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

function checkKey_(key) {
  if (SECRET.indexOf('CHANGE-ME') === 0) return 'Set your SECRET in Code.gs and deploy a new version.';
  if (key !== SECRET) return 'Wrong secret key. Check Settings on this device.';
  return '';
}

function applyOp_(op) {
  if (op.op === 'setting') {
    upsertRow_('settings', 'key', { key: op.key, value: op.value });
  } else if (op.op === 'upsert') {
    if (!TABLES[op.table] || op.table === 'settings') throw new Error('Unknown table: ' + op.table);
    const row = Object.assign({}, op.row, { updated: new Date().toISOString() });
    upsertRow_(op.table, 'id', row);
  } else if (op.op === 'delete') {
    if (!TABLES[op.table] || op.table === 'settings') throw new Error('Unknown table: ' + op.table);
    if (op.table === 'photos') trashPhotoFile_(op.id);
    deleteRow_(op.table, op.id);
  }
}

function ensureSheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const headers = TABLES[name];
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  const current = sh.getRange(1, 1, 1, headers.length).getValues()[0];
  if (current.join('|') !== headers.join('|')) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
  }
  // Keep everything as plain text so dates and times are not reformatted.
  sh.getRange(1, 1, sh.getMaxRows(), headers.length).setNumberFormat('@');
  return sh;
}

function readTable_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const headers = TABLES[name];
  const tz = ss.getSpreadsheetTimeZone();
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, headers.length).getValues();
  return values
    .filter(function (r) { return String(r[0]) !== ''; })
    .map(function (r) {
      const o = {};
      headers.forEach(function (h, i) {
        let v = r[i];
        if (v instanceof Date) v = Utilities.formatDate(v, tz, h === 'time' ? 'HH:mm' : 'yyyy-MM-dd');
        o[h] = v;
      });
      return o;
    });
}

function findRow_(sh, colIndex, value) {
  const last = sh.getLastRow();
  if (last < 2) return -1;
  const keys = sh.getRange(2, colIndex + 1, last - 1, 1).getValues();
  for (let i = 0; i < keys.length; i++) {
    if (String(keys[i][0]) === String(value)) return i + 2;
  }
  return -1;
}

function upsertRow_(name, keyCol, row) {
  const sh = ensureSheet_(name);
  const headers = TABLES[name];
  const values = headers.map(function (h) { return row[h] === undefined || row[h] === null ? '' : String(row[h]); });
  let r = findRow_(sh, headers.indexOf(keyCol), row[keyCol]);
  if (r < 0) r = sh.getLastRow() + 1;
  const range = sh.getRange(r, 1, 1, headers.length);
  range.setNumberFormat('@');
  range.setValues([values]);
}

function deleteRow_(name, id) {
  const sh = ensureSheet_(name);
  const r = findRow_(sh, 0, id);
  if (r > 0) sh.deleteRow(r);
}

/** Saves an uploaded photo to the "Travel Planner Photos" folder in your Drive. */
function uploadPhoto_(body) {
  if (!body.data) return { ok: false, error: 'No image data' };
  const folders = DriveApp.getFoldersByName(PHOTO_FOLDER);
  const folder = folders.hasNext() ? folders.next() : DriveApp.createFolder(PHOTO_FOLDER);
  const blob = Utilities.newBlob(Utilities.base64Decode(body.data), body.mimeType || 'image/jpeg', body.name || 'photo.jpg');
  const file = folder.createFile(blob);
  // Anyone with the link can view, so the image can be shown on your site.
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  const id = file.getId();
  return { ok: true, fileId: id, url: 'https://lh3.googleusercontent.com/d/' + id + '=w1600' };
}

function trashPhotoFile_(rowId) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('photos');
  if (!sh) return;
  const r = findRow_(sh, 0, rowId);
  if (r < 0) return;
  const fileId = sh.getRange(r, TABLES.photos.indexOf('fileId') + 1).getValue();
  if (!fileId) return;
  try { DriveApp.getFileById(String(fileId)).setTrashed(true); } catch (e) { /* already gone */ }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
