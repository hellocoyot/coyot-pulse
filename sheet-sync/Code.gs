/**
 * Coyot Pulse → Google Sheet sync
 * ------------------------------------------------------------------
 * Paste this into a Google Sheet (Extensions → Apps Script), then
 * Deploy → New deployment → Web app → Execute as: Me · Who has access: Anyone.
 * Copy the /exec URL into Coyot Pulse → Admin → Settings → Google Sheet sync.
 *
 * Tabs it writes (created automatically):
 *   • "Feedback · <session>"  one row per participant, one column per question
 *   • "All Feedback"          one row per answer (great for pivot tables)
 *   • "Quiz Results"          one row per player per finished quiz
 *   • "Sync log"              test pings
 */

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.type === 'feedback') feedback_(data);
    else if (data.type === 'quiz') quiz_(data);
    else tab_('Sync log', ['Received', 'Message']).appendRow([new Date(), cell_(data.message || JSON.stringify(data))]);
    return ContentService.createTextOutput('ok');
  } catch (err) {
    tab_('Sync log', ['Received', 'Message']).appendRow([new Date(), 'Error: ' + err]);
    return ContentService.createTextOutput('error');
  } finally {
    lock.releaseLock();
  }
}

function doGet() { return ContentService.createTextOutput('Coyot Pulse sheet sync is running ✓'); }

function feedback_(d) {
  const ts = new Date();
  const answers = d.answers || [];
  // 1) one tab per session
  const name = ('Feedback · ' + (d.sessionName || 'Session')).replace(/[\[\]\*\?\/\\:]/g, ' ').slice(0, 80) + ' (' + String(d.pollId).slice(0, 6) + ')';
  const sh = tab_(name, ['Submitted']);
  const head = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const row = head.map(function () { return ''; });
  row[0] = ts;
  answers.forEach(function (a) {
    let c = head.indexOf(a.question);
    if (c === -1) { head.push(a.question); row.push(''); c = head.length - 1; style_(sh.getRange(1, c + 1).setValue(a.question)); }
    row[c] = cell_(a.answer);
  });
  sh.appendRow(row);
  // 2) long format across all sessions
  const all = tab_('All Feedback', ['Submitted', 'Session', 'Client', 'Session date', 'Question', 'Type', 'Answer', 'Score']);
  const rows = answers.map(function (a) {
    return [ts, cell_(d.sessionName || ''), cell_(d.clientName || ''), d.sessionDate || '', cell_(a.question), a.type, cell_(a.answer), a.score === '' ? '' : Number(a.score)];
  });
  if (rows.length) all.getRange(all.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

function quiz_(d) {
  const sh = tab_('Quiz Results', ['Finished', 'Quiz', 'Client', 'PIN', 'Rank', 'Player', 'Score', 'Correct', 'Questions']);
  const ts = new Date();
  const rows = (d.players || []).map(function (p) {
    return [ts, cell_(d.title || ''), cell_(d.clientName || ''), String(d.pin || ''), p.rank, cell_(p.name), p.score, p.correct, d.totalQuestions];
  });
  if (rows.length) sh.getRange(sh.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

function tab_(name, headers) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    style_(sh.getRange(1, 1, 1, headers.length).setValues([headers]));
    sh.setFrozenRows(1);
  }
  return sh;
}

function style_(r) { return r.setFontWeight('bold').setBackground('#141225').setFontColor('#ffffff').setWrap(true); }

// Stop typed answers like "=IMPORTXML(...)" from running as formulas.
function cell_(s) { s = String(s == null ? '' : s).slice(0, 5000); return /^[=+\-@]/.test(s) ? "'" + s : s; }
