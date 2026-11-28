(function () {
'use strict';
var E = ChessEngine, D = ChessData, LG = ChessLogic, Game = E.Game;
var $ = function (id) { return document.getElementById(id); };
var FILES = 'abcdefgh';
var strip = LG.strip, ruMove = LG.ruMove;

/* ---------- фигуры ---------- */
var pieceCache = {};
function pieceHTML(type, color) {
  if (!pieceCache[type]) pieceCache[type] = pieceInner(type);
  return '<svg class="pc ' + color + '" viewBox="0 0 100 100" aria-hidden="true">' + pieceCache[type] + '</svg>';
}

/* ---------- сохранение через localStorage (для Android APK) ---------- */
var Save = { solved: {}, lessons: {}, theme: 'teal', level: 2, color: 'w', coach: true };
function loadSave() {
  try {
    var raw = localStorage.getItem('chess-trainer-v2');
    if (raw) {
      var d = JSON.parse(raw);
      for (var k in d) Save[k] = d[k];
    }
  } catch (e) {}
  return Promise.resolve();
}
function persist() {
  try {
    localStorage.setItem('chess-trainer-v2', JSON.stringify(Save));
  } catch (e) {}
}
function applyTheme() { document.body.setAttribute('data-theme', Save.theme || 'teal'); }

/* ---------- движок ---------- */
var Eng = { worker: null, pending: {}, id: 0, broken: true };
function runSync(task) {
  return new Promise(function (res, rej) {
    setTimeout(function () { try { res(E.handle(task)); } catch (x) { rej(x); } }, 30);
  });
}
function initWorker() { Eng.broken = true; }
function engineCall(task) { return runSync(task); }

/* ---------- офлайн-тренер ---------- */
function askClaude(prompt, contextData) {
  return new Promise(function (resolve) {
    setTimeout(function () {
      if (contextData && contextData.type === 'more') {
        var f = contextData.fb;
        var bestDesc = f.bestMove ? LG.describeMove(E, f.fenBefore, f.bestMove) : '';
        resolve('Сильнейший ход здесь — **' + f.best + '**' + (bestDesc ? ' (' + bestDesc + ')' : '') + '. Старайся перед каждым ходом проверять шахи, взятия и незащищённые фигуры соперника.');
      } else {
        var g = P.game;
        var hintRes = E.handle({ type: 'hint', fen: g.fen(), maxDepth: 6, timeMs: 800 });
        if (hintRes && hintRes.best) {
          resolve('Обрати внимание на фигуру на клетке **' + hintRes.best.from + '**. Оцени, какие поля в центре она контролирует и не стоит ли твой король под открытой линией.');
        } else {
          resolve('Развивай лёгкие фигуры ближе к центру, следи за безопасностью короля и не оставляй фигуры без защиты.');
        }
      }
    }, 250);
  });
}
function fmt(t) {
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n+/g, '<br>');
}

/* ---------- доска с перетаскиванием (исправлено для Android WebView) ---------- */
function findKing(g, color) {
  var b = g.board();
  for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
    var p = b[r][c];
    if (p && p.type === 'k' && p.color === color) return FILES.charAt(c) + (8 - r);
  }
  return null;
}

function BoardView(el, S) {
  this.el = el; this.S = S; this.sqs = {}; this.press = null; this.drag = null;
  this.el.style.touchAction = 'none';
  this.el.style.userSelect = 'none';
  this.el.style.webkitUserSelect = 'none';
  var self = this;
  el.addEventListener('pointerdown', function (e) { self.down(e); }, { passive: false });
  window.addEventListener('pointermove', function (e) { self.move(e); }, { passive: false });
  window.addEventListener('pointerup', function (e) { self.up(e); }, { passive: false });
  window.addEventListener('pointercancel', function (e) { self.cancel(e); });
  el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
}
BoardView.prototype.squareAt = function (x, y) {
  var r = this.el.getBoundingClientRect();
  return LG.squareAt(x - r.left, y - r.top, r.width, r.height, this.S.orient);
};
BoardView.prototype.render = function () {
  var S = this.S, g = S.game, o = S.orient, html = '', i, j;
  for (i = 0; i < 8; i++) {
    for (j = 0; j < 8; j++) {
      var rank = o === 'w' ? 8 - i : i + 1, f = o === 'w' ? j : 7 - j;
      var sq = FILES.charAt(f) + rank, light = (f + rank) % 2 === 0, p = g.get(sq);
      html += '<div class="sq ' + (light ? 'l' : 'd') + '" data-sq="' + sq + '">';
      if (j === 0) html += '<span class="co r">' + rank + '</span>';
      if (i === 7) html += '<span class="co f">' + FILES.charAt(f) + '</span>';
      if (p) html += pieceHTML(p.type, p.color);
      html += '</div>';
    }
  }
  this.el.innerHTML = html;
  this.sqs = {};
  var kids = this.el.children;
  for (i = 0; i < kids.length; i++) this.sqs[kids[i].getAttribute('data-sq')] = kids[i];
  this.paint();
};
BoardView.prototype.paint = function () {
  var S = this.S, g = S.game, kingSq = g.in_check() ? findKing(g, g.turn()) : null;
  for (var sq in this.sqs) {
    var n = this.sqs[sq], cl = n.classList;
    var tg = !!(S.targets && S.targets.indexOf(sq) >= 0);
    cl.toggle('sel', S.sel === sq);
    cl.toggle('last', !!(S.last && S.last.indexOf(sq) >= 0));
    cl.toggle('hint', !!(S.hint && S.hint.indexOf(sq) >= 0));
    cl.toggle('tgt', tg);
    cl.toggle('cap', tg && !!g.get(sq));
    cl.toggle('check', kingSq === sq);
  }
};
BoardView.prototype.slide = function (from, to) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var a = this.sqs[from], b = this.sqs[to];
  if (!a || !b) return;
  var pc = b.querySelector('.pc');
  if (!pc) return;
  var ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
  pc.style.transition = 'none';
  pc.style.transform = 'translate(' + (ra.left - rb.left) + 'px,' + (ra.top - rb.top) + 'px)';
  pc.style.zIndex = 5;
  void pc.getBoundingClientRect();
  pc.style.transition = 'transform .22s ease';
  pc.style.transform = 'translate(0,0)';
  setTimeout(function () { pc.style.zIndex = ''; pc.style.transition = ''; pc.style.transform = ''; }, 280);
};
BoardView.prototype.down = function (e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  var S = this.S;
  if (this.drag) this.endDrag();
  if (!S.active()) return;
  var sq = this.squareAt(e.clientX, e.clientY);
  if (!sq) return;
  if (e.cancelable) e.preventDefault();
  var p = S.game.get(sq);
  var pr = { sq: sq, x: e.clientX, y: e.clientY, id: e.pointerId, wasSel: S.sel === sq, piece: null, tapTarget: false, type: e.pointerType };
  if (S.sel && S.targets.indexOf(sq) >= 0) pr.tapTarget = true;
  else if (p && S.canPick(sq, p)) { pr.piece = p; if (!pr.wasSel) S.pick(sq); }
  else if (S.sel) S.pick(null);
  this.press = pr;
};
BoardView.prototype.move = function (e) {
  var pr = this.press;
  if (!pr || e.pointerId !== pr.id || !pr.piece) return;
  if (e.cancelable) e.preventDefault();
  if (!this.drag) {
    if (Math.hypot(e.clientX - pr.x, e.clientY - pr.y) < 6) return;
    this.startDrag();
  }
  this.updateDrag(e);
};
BoardView.prototype.startDrag = function () {
  var r = this.el.getBoundingClientRect(), w = r.width / 8, pr = this.press;
  var g = document.createElement('div');
  g.className = 'ghost';
  g.style.position = 'fixed';
  g.style.left = '0';
  g.style.top = '0';
  g.style.pointerEvents = 'none';
  g.style.zIndex = '9999';
  g.style.width = g.style.height = (w * 1.15) + 'px';
  g.innerHTML = pieceHTML(pr.piece.type, pr.piece.color);
  document.body.appendChild(g);
  var src = this.sqs[pr.sq], pc = src && src.querySelector('.pc');
  if (pc) pc.classList.add('lifted');
  this.drag = { ghost: g, w: w, over: null, lift: (pr.type === 'touch' || pr.type === 'pen') ? -w * 0.45 : 0 };
};
BoardView.prototype.updateDrag = function (e) {
  var d = this.drag, gw = d.w * 1.15;
  d.ghost.style.transform = 'translate3d(' + (e.clientX - gw / 2) + 'px,' + (e.clientY + d.lift - gw / 2) + 'px,0)';
  var sq = this.squareAt(e.clientX, e.clientY + d.lift) || this.squareAt(e.clientX, e.clientY);
  var ok = sq && this.S.targets.indexOf(sq) >= 0 ? sq : null;
  if (ok !== d.over) {
    if (d.over && this.sqs[d.over]) this.sqs[d.over].classList.remove('over');
    if (ok && this.sqs[ok]) this.sqs[ok].classList.add('over');
    d.over = ok;
  }
};
BoardView.prototype.endDrag = function () {
  var d = this.drag;
  if (!d) return;
  if (d.ghost.parentNode) d.ghost.parentNode.removeChild(d.ghost);
  if (d.over && this.sqs[d.over]) this.sqs[d.over].classList.remove('over');
  var src = this.press && this.sqs[this.press.sq], pc = src && src.querySelector('.pc');
  if (pc) pc.classList.remove('lifted');
  this.drag = null;
};
BoardView.prototype.up = function (e) {
  var pr = this.press;
  if (!pr || e.pointerId !== pr.id) return;
  var S = this.S, d = this.drag;
  if (d) {
    var targetSq = d.over || this.squareAt(e.clientX, e.clientY + d.lift) || this.squareAt(e.clientX, e.clientY);
    this.endDrag();
    this.press = null;
    if (targetSq && targetSq !== pr.sq && S.targets.indexOf(targetSq) >= 0) S.move(pr.sq, targetSq);
    else if (targetSq && targetSq !== pr.sq) S.pick(null);
    return;
  }
  this.press = null;
  if (pr.tapTarget) { S.move(S.sel, pr.sq); return; }
  if (pr.wasSel && pr.piece) S.pick(null);
};
BoardView.prototype.cancel = function (e) {
  if (this.press && e && e.pointerId !== undefined && e.pointerId !== this.press.id) return;
  this.endDrag();
  this.press = null;
};

function commonPick(S) {
  return function (sq) {
    S.sel = sq;
    S.targets = sq ? S.game.targets(sq) : [];
    S.view.paint();
  };
}

/* ---------- партия ---------- */
var P = { game: new Game(), orient: 'w', color: 'w', level: 2, coach: true, sel: null, targets: [], last: null, hint: null, hintStep: 0,
  busy: false, msg: '', fb: null, note: null, ai: '', gen: 0, hintCache: {} };
P.active = function () { return !P.busy && !P.game.game_over() && P.game.turn() === P.color; };
P.canPick = function (sq, p) { return p.color === P.color; };
P.pick = commonPick(P);
P.move = function (from, to) { userMove(from, to); };

function statusText() {
  var g = P.game;
  if (g.in_checkmate()) return g.turn() === P.color ? 'Мат. Ты проиграл. Нажми «Вернуть ход», чтобы найти, где всё сломалось.' : 'Мат! Ты победил.';
  if (g.in_stalemate()) return 'Пат: ничья.';
  if (g.game_over()) return 'Ничья.';
  if (P.msg) return P.msg;
  return (g.in_check() ? 'Шах! ' : '') + (g.turn() === P.color ? 'Твой ход.' : 'Ход соперника.');
}
function movesText(g) {
  var h = g.history(), out = '';
  for (var i = 0; i < h.length; i++) { if (i % 2 === 0) out += (i / 2 + 1) + '. '; out += h[i] + ' '; }
  return out.trim() || 'Ходов пока нет';
}
var LEVEL_NAMES = { 1: 'Новичок', 2: 'Лёгкий', 3: 'Средний', 4: 'Сильный' };

function drawPlay() {
  var g = P.game;
  $('status').textContent = statusText();
  var mv = $('moves'); mv.textContent = movesText(g); mv.scrollTop = mv.scrollHeight;
  $('oppName').textContent = 'ИИ · ' + LEVEL_NAMES[P.level];
  $('moveCount').textContent = 'Ход ' + (Math.floor(g.history().length / 2) + 1);
  var myTurn = !P.busy && !g.game_over() && g.turn() === P.color;
  $('btnHint').disabled = !myTurn;
  $('btnAsk').disabled = P.busy;
  $('btnUndo').disabled = P.busy || g.history().length === 0;
  drawCoach();
  P.view.paint();
}

function drawCoach() {
  var n = P.note || P.fb, html = '';
  if (n) {
    html += '<div class="card"><span class="tag ' + n.cls + '">' + n.title + '</span><p>' + n.html + '</p>';
    if (n.fenBefore && !P.busy) html += '<button class="btn" data-a="more">Объяснить подробнее</button>';
    if (n.bad && !P.busy) html += '<button class="btn" data-a="take">Попробовать другой ход</button>';
    if (P.ai) html += '<div class="ai">' + fmt(P.ai) + '</div>';
    html += '</div>';
  } else if (P.ai) {
    html += '<div class="card"><span class="tag hint">Тренер</span><div class="ai" style="border:0;margin:6px 0 0;padding:0">' + fmt(P.ai) + '</div></div>';
  } else if (P.coach) {
    html += '<div class="card"><p class="muted">Сделай ход, и тренер оценит его и покажет, что было сильнее. Если не знаешь, с чего начать, нажми «Подсказка».</p></div>';
  }
  $('coach').innerHTML = html;
}

function userMove(from, to) {
  var g = P.game, fenBefore = g.fen();
  var mv = g.move({ from: from, to: to, promotion: 'q' });
  if (!mv) return;
  var gen = ++P.gen;
  P.sel = null; P.targets = []; P.last = [from, to]; P.hint = null; P.hintStep = 0;
  P.fb = null; P.note = null; P.ai = ''; P.busy = true;
  P.msg = P.coach ? 'Разбираю твой ход…' : '';
  P.view.render(); drawPlay();
  var next = function () {
    if (gen !== P.gen) return;
    if (g.game_over()) { P.busy = false; P.msg = ''; drawPlay(); return; }
    engineTurn(gen);
  };
  if (!P.coach) { next(); return; }
  engineCall({ type: 'analyze', fen: fenBefore, user: { from: from, to: to, promotion: mv.promotion }, maxDepth: 8, timeMs: 1400 })
    .then(function (res) {
      if (gen !== P.gen) return;
      try { P.fb = LG.gradeMove(E, fenBefore, mv, res); } catch (x) { console.error(x); P.fb = null; }
      drawPlay(); next();
    })
    .catch(function () { next(); });
}

function engineTurn(gen) {
  var g = P.game;
  P.busy = true; P.msg = 'ИИ думает…'; drawPlay();
  engineCall({ type: 'play', fen: g.fen(), level: P.level })
    .then(function (m) {
      if (gen !== P.gen) return;
      if (m) {
        var mv = g.move({ from: m.from, to: m.to, promotion: m.promotion });
        if (mv) { P.last = [mv.from, mv.to]; P.view.render(); P.view.slide(mv.from, mv.to); }
      }
      P.busy = false; P.msg = ''; P.hint = null; P.hintStep = 0; P.note = null;
      drawPlay();
    })
    .catch(function () {
      if (gen !== P.gen) return;
      P.busy = false; P.msg = 'Не удалось получить ход соперника. Попробуй ещё раз.'; drawPlay();
    });
}

function hintPlay() {
  var g = P.game;
  if (!P.active()) return;
  var fen = g.fen(), gen = ++P.gen;
  P.busy = true; P.msg = 'Ищу идею…'; drawPlay();
  var show = function (r) {
    if (gen !== P.gen) return;
    P.busy = false; P.msg = '';
    if (r && r.best) {
      P.ai = '';
      if (P.hintStep === 0) {
        P.hint = [r.best.from]; P.hintStep = 1;
        P.note = { cls: 'hint', title: 'Подсказка 1', html: 'Присмотрись к подсвеченной фигуре. Что она может атаковать, защитить или куда ей безопаснее встать? Если не получается, нажми «Подсказка» ещё раз.' };
      } else {
        P.hint = [r.best.from, r.best.to]; P.hintStep = 2;
        P.note = { cls: 'hint', title: 'Подсказка 2', html: 'Идея: <b>' + ruMove(r.best) + '</b>: ' + LG.describeMove(E, fen, r.best) + '.' };
      }
    }
    drawPlay();
  };
  if (P.hintCache[fen]) { show(P.hintCache[fen]); return; }
  engineCall({ type: 'hint', fen: fen, maxDepth: 8, timeMs: 1400 })
    .then(function (r) { P.hintCache[fen] = r; show(r); })
    .catch(function () { if (gen === P.gen) { P.busy = false; P.msg = ''; drawPlay(); } });
}

function undoPlay() {
  var g = P.game;
  if (P.busy || g.history().length === 0) return;
  P.gen++;
  if (g.turn() === P.color) { g.undo(); g.undo(); } else g.undo();
  var h = g.history({ verbose: true });
  P.last = h.length ? [h[h.length - 1].from, h[h.length - 1].to] : null;
  P.sel = null; P.targets = []; P.hint = null; P.hintStep = 0; P.fb = null; P.note = null; P.ai = '';
  P.view.render();
  if (g.turn() !== P.color && !g.game_over()) { engineTurn(P.gen); return; }
  drawPlay();
}

function newGame() {
  P.color = $('setColor').value; P.orient = P.color;
  P.level = parseInt($('setLevel').value, 10); P.coach = $('setCoach').checked;
  Save.color = P.color; Save.level = P.level; Save.coach = P.coach; Save.theme = $('setTheme').value; applyTheme(); persist();
  startGame(new Game());
  $('settings').open = false;
  window.scrollTo(0, 0);
}
function startGame(game) {
  P.gen++;
  P.game = game; P.sel = null; P.targets = []; P.last = null; P.hint = null; P.hintStep = 0;
  var h = game.history({ verbose: true });
  if (h.length) P.last = [h[h.length - 1].from, h[h.length - 1].to];
  P.fb = null; P.note = null; P.ai = ''; P.msg = ''; P.busy = false; P.hintCache = {};
  P.view.render(); drawPlay();
  if (game.turn() !== P.color && !game.game_over()) engineTurn(P.gen);
}

function askMore() {
  var f = P.fb;
  if (!f) return;
  P.ai = 'Тренер думает…'; drawCoach();
  askClaude('', { type: 'more', fb: f })
    .then(function (t) { P.ai = t; drawCoach(); })
    .catch(function () { P.ai = 'Не удалось получить разбор.'; drawCoach(); });
}
function askPosition() {
  P.ai = 'Тренер думает…'; P.note = null; P.fb = null; drawCoach();
  askClaude('', { type: 'pos' })
    .then(function (t) { P.ai = t; drawCoach(); })
    .catch(function () { P.ai = 'Не удалось оценить позицию.'; drawCoach(); });
}

/* ---------- задачи ---------- */
var PUZ = D.PUZZLES.filter(function (p) {
  try { new Game(p.fen); return true; } catch (e) { return false; }
});
var Z = { p: null, i: -1, game: null, orient: 'w', sel: null, targets: [], last: null, hint: null, tries: 0, done: false, busy: false, stage: 0, msg: '', cache: {} };
Z.active = function () { return Z.p && !Z.done && !Z.busy; };
Z.canPick = function (sq, p) { return p.color === Z.game.turn(); };
Z.pick = commonPick(Z);
Z.move = function (from, to) { puzMove(from, to); };

function isMateSan(s) { return /#$/.test(s); }

function puzSolutionMove() {
  var p = Z.p, g = Z.game, list = g.moves(), i;
  if (p.cat === 'mate1' || (p.cat === 'mate2' && Z.stage === 1)) {
    for (i = 0; i < list.length; i++) if (isMateSan(list[i].san)) return list[i];
  } else if (p.cat === 'mate2') {
    for (i = 0; i < list.length; i++) if (E.mateAfter(g.fen(), list[i].from, list[i].to, list[i].promotion, 2)) return list[i];
  } else if (p.cat === 'tactic') {
    for (i = 0; i < list.length; i++) if (strip(list[i].san) === strip(p.sols[0])) return list[i];
  } else if (p.cat === 'defend') {
    var all = defendScores(g.fen());
    for (i = 0; i < all.length; i++) {
      var gg = new Game(g.fen()); gg.move(all[i].san);
      if (!E.anyMateIn(gg.fen(), 1)) { for (var k = 0; k < list.length; k++) if (list[k].san === all[i].san) return list[k]; }
    }
  }
  return null;
}
function defendScores(fen) {
  if (!Z.cache[fen]) Z.cache[fen] = E.scoreAll(fen, 4, 3000);
  return Z.cache[fen];
}
function defendOK(fenBefore, mv, fenAfter) {
  if (E.anyMateIn(fenAfter, 1)) return false;
  var all = defendScores(fenBefore);
  if (!all.length) return true;
  for (var i = 0; i < all.length; i++) if (all[i].san === mv.san) return all[0].score - all[i].score <= 120;
  return false;
}

function puzTaskText() {
  var p = Z.p, side = Z.orient === 'w' ? 'Белые' : 'Чёрные';
  if (p.cat === 'mate1') return side + ' ходят. Поставь мат в 1 ход.';
  if (p.cat === 'mate2') return side + ' ходят. Мат в 2 хода.';
  if (p.cat === 'defend') return side + ' ходят. Тебе грозит мат: защитись.';
  return side + ' ходят. Найди лучший ход.';
}

function drawPuzList() {
  var html = '', total = 0, solved = 0, cat;
  PUZ.forEach(function (p) { total++; if (Save.solved[p.id]) solved++; });
  html += '<div class="sub">Реши задачу: перетащи фигуру или нажми на неё и на клетку. Решено ' + solved + ' из ' + total + '.</div>';
  for (cat in D.CATS) {
    var items = PUZ.filter(function (p) { return p.cat === cat; });
    if (!items.length) continue;
    var done = items.filter(function (p) { return Save.solved[p.id]; }).length;
    html += '<h3><span>' + D.CATS[cat] + '</span><span>' + done + '/' + items.length + '</span></h3>';
    items.forEach(function (p) {
      var i = PUZ.indexOf(p);
      html += '<button class="item' + (Save.solved[p.id] ? ' done' : '') + '" data-i="' + i + '"><span><span class="t">' + p.title + '</span></span><span class="r">' + (Save.solved[p.id] ? 'Решено' : p.level) + '</span></button>';
    });
  }
  $('puzList').innerHTML = html;
}

function drawPuz() {
  if (!Z.p) { $('puzList').hidden = false; $('puzView').hidden = true; drawPuzList(); return; }
  $('puzList').hidden = true; $('puzView').hidden = false;
  $('puzTitle').textContent = Z.p.title;
  $('puzTask').textContent = puzTaskText();
  $('puzMsg').innerHTML = Z.msg || 'Подумай: есть ли шах, взятие или фигура без защиты?';
  var hasNext = Z.i < PUZ.length - 1;
  $('puzNext').disabled = !Z.done || !hasNext;
  $('puzHint').disabled = Z.done || Z.busy;
  $('puzShow').disabled = Z.done || Z.busy;
  Z.view.paint();
}

function openPuzzle(i) {
  Z.i = i; Z.p = PUZ[i];
  Z.game = new Game(Z.p.fen); Z.orient = Z.game.turn();
  Z.sel = null; Z.targets = []; Z.last = null; Z.hint = null; Z.tries = 0; Z.done = false; Z.busy = false; Z.stage = 0; Z.msg = '';
  Z.view.render(); drawPuz();
  window.scrollTo(0, 0);
}

function puzSolved(extra) {
  var p = Z.p;
  Z.done = true; Z.sel = null; Z.targets = []; Z.hint = null;
  Z.msg = '<b>' + (extra || 'Верно!') + '</b> ' + p.idea;
  if (!Save.solved[p.id]) { Save.solved[p.id] = true; persist(); }
}

function puzMove(from, to) {
  var p = Z.p, g = Z.game;
  if (!Z.active()) return;
  var fenBefore = g.fen();
  var mv = g.move({ from: from, to: to, promotion: 'q' });
  if (!mv) return;
  var ok = false;
  if (p.cat === 'mate1') ok = isMateSan(mv.san);
  else if (p.cat === 'mate2') ok = Z.stage === 0 ? E.mateAfter(fenBefore, from, to, mv.promotion, 2) : isMateSan(mv.san);
  else if (p.cat === 'tactic') ok = p.sols.some(function (s) { return strip(s) === strip(mv.san); });
  else if (p.cat === 'defend') ok = defendOK(fenBefore, mv, g.fen());
  Z.sel = null; Z.targets = [];
  if (!ok) {
    g.undo();
    Z.tries++;
    Z.msg = 'Не то. ' + (p.cat === 'defend' ? 'Этот ход не защищает от угрозы.' : 'Этот ход не решает задачу.') + ' Поищи ход сильнее.';
    if (Z.tries >= 2) { var sol = puzSolutionMove(); if (sol) { Z.hint = [sol.from]; Z.msg += ' Подсветил фигуру, с которой стоит ходить.'; } }
    Z.view.render(); drawPuz();
    return;
  }
  Z.last = [from, to]; Z.hint = null;
  if (p.cat === 'mate2' && Z.stage === 0 && !isMateSan(mv.san)) {
    Z.stage = 1; Z.busy = true;
    Z.msg = 'Верно! Соперник отвечает… Доведи дело до мата.';
    Z.view.render(); drawPuz();
    setTimeout(function () {
      var rep = E.bestDefense(g.fen(), 2), rv = rep ? E.verboseOf(g.fen(), rep) : null;
      if (rv) { var m2 = g.move({ from: rv.from, to: rv.to, promotion: rv.promotion }); Z.last = [m2.from, m2.to]; Z.view.render(); Z.view.slide(m2.from, m2.to); }
      Z.busy = false; Z.msg = 'Теперь поставь мат.'; drawPuz();
    }, 600);
    return;
  }
  puzSolved();
  Z.view.render(); drawPuz();
}

function puzHint() {
  if (!Z.p || Z.done || Z.busy) return;
  var sol = puzSolutionMove();
  if (!sol) return;
  if (!Z.hint) { Z.hint = [sol.from]; Z.msg = Z.p.hint || 'Присмотрись к подсвеченной фигуре.'; }
  else { Z.hint = [sol.from, sol.to]; Z.msg = 'Ход: <b>' + ruMove(sol) + '</b>. Сыграй его сам.'; }
  drawPuz();
}
function puzShow() {
  if (!Z.p || Z.done || Z.busy) return;
  var sol = puzSolutionMove();
  if (!sol) return;
  Z.game.move({ from: sol.from, to: sol.to, promotion: sol.promotion });
  Z.last = [sol.from, sol.to];
  puzSolved('Ответ: ' + sol.san + '.');
  Z.view.render(); drawPuz();
}

/* ---------- уроки дебютов ---------- */
var Lz = { l: null, game: null, orient: 'w', sel: null, targets: [], last: null, hint: null, hintStep: 0, i: 0, mistakes: 0, tries: 0,
  test: false, done: false, busy: false, log: [], msg: '', gen: 0 };
Lz.active = function () { return Lz.l && !Lz.done && !Lz.busy && Lz.game.turn() === Lz.l.side; };
Lz.canPick = function (sq, p) { return p.color === Lz.l.side; };
Lz.pick = commonPick(Lz);
Lz.move = function (from, to) { lesMove(from, to); };

function drawLesList() {
  var html = '<div class="sub">Разбираем дебюты по шагам: ты играешь ходы сам, а тренер объясняет идеи. Уроки идут от простых к сложным.</div>';
  D.LESSONS.forEach(function (l, i) {
    var pr = Save.lessons[l.id];
    html += '<button class="item' + (pr && pr.done ? ' done' : '') + '" data-i="' + i + '"><span><span class="t">' + l.title + '</span><br><span class="s">' +
      (l.side === 'w' ? 'за белых' : 'за чёрных') + ' · ' + l.level + ' · ' + l.steps.length + ' ходов</span></span><span class="r">' +
      (pr && pr.done ? 'Пройден' + (pr.best === 0 ? ' без ошибок' : '') : '') + '</span></button>';
  });
  $('lesList').innerHTML = html;
}

function openLesson(i) {
  Lz.l = D.LESSONS[i];
  Lz.test = false; $('lesTest').checked = false;
  restartLesson();
  $('lesList').hidden = true; $('lesView').hidden = false;
  window.scrollTo(0, 0);
}
function restartLesson() {
  Lz.gen++;
  Lz.game = new Game(); Lz.orient = Lz.l.side; Lz.sel = null; Lz.targets = []; Lz.last = null; Lz.hint = null; Lz.hintStep = 0;
  Lz.i = 0; Lz.mistakes = 0; Lz.tries = 0; Lz.done = false; Lz.busy = false; Lz.log = []; Lz.msg = '';
  Lz.view.render(); drawLes();
  autoplay(Lz.gen);
}

function autoplay(gen) {
  if (gen !== Lz.gen) return;
  var step = Lz.l.steps[Lz.i];
  if (!step) { finishLesson(); return; }
  if (Lz.game.turn() === Lz.l.side) { Lz.busy = false; drawLes(); return; }
  Lz.busy = true; drawLes();
  setTimeout(function () {
    if (gen !== Lz.gen) return;
    var mv = Lz.game.move(step.san);
    if (!mv) { Lz.busy = false; drawLes(); return; }
    Lz.last = [mv.from, mv.to]; Lz.i++;
    Lz.log.push({ who: 'opp', move: ruMove(mv), san: mv.san, text: step.text });
    Lz.view.render(); Lz.view.slide(mv.from, mv.to);
    Lz.busy = false; drawLes();
    autoplay(gen);
  }, Lz.i === 0 ? 450 : 750);
}

function finishLesson() {
  Lz.done = true; Lz.busy = false;
  var pr = Save.lessons[Lz.l.id] || {};
  pr.done = true;
  if (!Lz.test || pr.best === undefined) pr.best = pr.best === undefined ? Lz.mistakes : Math.min(pr.best, Lz.mistakes);
  if (Lz.test) pr.best = Math.min(pr.best, Lz.mistakes);
  Save.lessons[Lz.l.id] = pr; persist();
  drawLes();
}

function lesMove(from, to) {
  var l = Lz.l, g = Lz.game, step = l.steps[Lz.i];
  if (!step || Lz.done || Lz.busy) return;
  var mv = g.move({ from: from, to: to, promotion: 'q' });
  if (!mv) return;
  Lz.sel = null; Lz.targets = [];
  if (strip(mv.san) === strip(step.san)) {
    Lz.last = [from, to]; Lz.i++; Lz.hint = null; Lz.hintStep = 0; Lz.tries = 0; Lz.msg = '';
    Lz.log.push({ who: 'me', move: ruMove(mv), san: mv.san, text: step.text });
    Lz.view.render(); drawLes();
    autoplay(Lz.gen);
    return;
  }
  g.undo();
  Lz.mistakes++; Lz.tries++;
  var right = findStepMove(step);
  if (Lz.test) {
    Lz.msg = 'Ошибка. В этой линии играют <b>' + (right ? ruMove(right) : step.san) + '</b>. Повтори этот ход.';
    if (right) Lz.hint = [right.from, right.to];
  } else {
    Lz.msg = 'Это не ход из дебюта. Вспомни идею: ' + step.ask;
    if (Lz.tries >= 2 && right) { Lz.hint = [right.from]; Lz.msg += ' Подсветил фигуру, с которой нужно ходить.'; }
  }
  Lz.view.render(); drawLes();
}
function findStepMove(step) {
  var list = Lz.game.moves();
  for (var i = 0; i < list.length; i++) if (strip(list[i].san) === strip(step.san)) return list[i];
  return null;
}

function drawLes() {
  var l = Lz.l;
  if (!l) return;
  $('lesTitle').textContent = l.title;
  $('lesSub').textContent = (l.side === 'w' ? 'Ты играешь белыми' : 'Ты играешь чёрными') + ' · ' + l.level;
  $('lesProg').style.width = Math.round(100 * Lz.i / l.steps.length) + '%';
  var html = '', step = l.steps[Lz.i];
  if (Lz.done) {
    html += '<div class="card"><span class="tag good">Урок пройден!</span><p>' + (Lz.mistakes === 0 ? 'Ни одной ошибки.' : 'Ошибок: ' + Lz.mistakes + '.') + ' Главные идеи:</p><ul>' +
      l.ideas.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul>' +
      '<button class="btn primary" data-a="play">Сыграть дальше с ИИ</button><button class="btn" data-a="test">Проверить по памяти</button></div>';
  } else if (Lz.msg) {
    html += '<div class="card"><span class="tag warn">Попробуй ещё</span><p>' + Lz.msg + '</p></div>';
  } else if (step && Lz.game.turn() === l.side) {
    html += '<div class="card"><span class="tag hint">Твой ход</span><p>' + (Lz.test ? 'Сыграй следующий ход дебюта по памяти.' : step.ask) + '</p></div>';
  } else if (Lz.busy) {
    html += '<div class="card"><p class="muted">Соперник отвечает…</p></div>';
  }
  if (Lz.i === 0 && !Lz.done && !Lz.msg && !Lz.log.length) {
    html += '<div class="card"><p><b>' + l.blurb + '</b></p><ul>' + l.ideas.map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>';
  }
  var last = Lz.log.slice(-2).reverse();
  last.forEach(function (e) {
    html += '<div class="card"><p class="muted" style="margin:0">' + (e.who === 'me' ? 'Ты' : 'Соперник') + ': <b>' + e.move + '</b> (' + e.san + ')</p><p style="margin:4px 0 0">' + e.text + '</p></div>';
  });
  $('lesCard').innerHTML = html;
  $('lesHint').disabled = Lz.done || Lz.busy || Lz.test;
  $('lesShow').disabled = Lz.done || Lz.busy;
  Lz.view.paint();
}

function lesHint() {
  if (!Lz.l || Lz.done || Lz.busy || Lz.test) return;
  var step = Lz.l.steps[Lz.i], right = findStepMove(step);
  if (!right) return;
  if (!Lz.hint || Lz.hint.length === 2) { Lz.hint = [right.from]; Lz.msg = ''; }
  else { Lz.hint = [right.from, right.to]; }
  Lz.log = Lz.log.slice();
  drawLes();
}
function lesShow() {
  if (!Lz.l || Lz.done || Lz.busy) return;
  var step = Lz.l.steps[Lz.i], right = findStepMove(step);
  if (!right) return;
  Lz.mistakes++;
  Lz.game.move({ from: right.from, to: right.to, promotion: right.promotion });
  Lz.last = [right.from, right.to]; Lz.i++; Lz.hint = null; Lz.hintStep = 0; Lz.tries = 0; Lz.msg = '';
  Lz.log.push({ who: 'me', move: ruMove(right), san: right.san, text: step.text });
  Lz.view.render(); drawLes();
  autoplay(Lz.gen);
}

function playFromLesson() {
  var l = Lz.l, g = new Game();
  l.steps.forEach(function (s) { g.move(s.san); });
  P.color = l.side; P.orient = l.side;
  $('setColor').value = l.side;
  showTab('play');
  startGame(g);
}

/* ---------- вкладки ---------- */
function showTab(t) {
  ['play', 'puzzles', 'lessons', 'ideas'].forEach(function (x) {
    $('tab-' + x).hidden = x !== t;
    $('nav-' + x).classList.toggle('on', x === t);
  });
  if (t === 'play') drawPlay();
  if (t === 'puzzles') drawPuz();
  if (t === 'lessons') { if (Lz.l && !$('lesView').hidden) drawLes(); else drawLesList(); }
  window.scrollTo(0, 0);
}

/* ---------- запуск ---------- */
function init() {
  initWorker();
  P.view = new BoardView($('boardPlay'), P);
  Z.view = new BoardView($('boardPuz'), Z);
  Lz.view = new BoardView($('boardLes'), Lz);
  Z.game = new Game(); Lz.game = new Game();

  $('btnHint').onclick = hintPlay;
  $('btnUndo').onclick = undoPlay;
  $('btnAsk').onclick = askPosition;
  $('btnNew').onclick = newGame;
  $('coach').addEventListener('click', function (e) {
    var a = e.target.getAttribute && e.target.getAttribute('data-a');
    if (a === 'more') askMore();
    if (a === 'take') undoPlay();
  });
  $('setTheme').onchange = function () { Save.theme = $('setTheme').value; applyTheme(); persist(); };

  $('puzList').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.item');
    if (b) openPuzzle(parseInt(b.getAttribute('data-i'), 10));
  });
  $('puzHint').onclick = puzHint;
  $('puzShow').onclick = puzShow;
  $('puzBack').onclick = function () { Z.p = null; Z.i = -1; drawPuz(); };
  $('puzNext').onclick = function () { if (Z.i < PUZ.length - 1) openPuzzle(Z.i + 1); };

  $('lesList').addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.item');
    if (b) openLesson(parseInt(b.getAttribute('data-i'), 10));
  });
  $('lesHint').onclick = lesHint;
  $('lesShow').onclick = lesShow;
  $('lesRestart').onclick = restartLesson;
  $('lesBack').onclick = function () { Lz.gen++; Lz.l = null; $('lesView').hidden = true; $('lesList').hidden = false; drawLesList(); };
  $('lesTest').onchange = function () { Lz.test = $('lesTest').checked; restartLesson(); };
  $('lesCard').addEventListener('click', function (e) {
    var a = e.target.getAttribute && e.target.getAttribute('data-a');
    if (a === 'play') playFromLesson();
    if (a === 'test') { $('lesTest').checked = true; Lz.test = true; restartLesson(); }
  });

  ['play', 'puzzles', 'lessons', 'ideas'].forEach(function (x) { $('nav-' + x).onclick = function () { showTab(x); }; });

  loadSave().then(function () {
    applyTheme();
    P.color = Save.color || 'w'; P.orient = P.color; P.level = Save.level || 2; P.coach = Save.coach !== false;
    $('setColor').value = P.color; $('setLevel').value = String(P.level); $('setTheme').value = Save.theme || 'teal'; $('setCoach').checked = P.coach;
    P.view.render(); drawPlay();
    if (P.color === 'b') engineTurn(P.gen);
  });
}

init();
})();
