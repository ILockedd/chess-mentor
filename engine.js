(function (global) {
'use strict';

var FILES = 'abcdefgh';
var PIECE_VAL = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };

function cloneBoard(b) {
  var out = new Array(8);
  for (var r = 0; r < 8; r++) out[r] = b[r].slice();
  return out;
}

function sqToRC(sq) {
  return [8 - parseInt(sq.charAt(1), 10), FILES.indexOf(sq.charAt(0))];
}

function rcToSq(r, c) {
  return FILES.charAt(c) + (8 - r);
}

function inBounds(r, c) {
  return r >= 0 && r < 8 && c >= 0 && c < 8;
}

function Game(fen) {
  this.load(fen || 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
}

Game.prototype.load = function (fen) {
  var parts = fen.trim().split(/\s+/);
  var rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error('Bad FEN');
  this._b = [];
  for (var r = 0; r < 8; r++) {
    var row = [], str = rows[r];
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (/[1-8]/.test(ch)) {
        for (var k = 0; k < parseInt(ch, 10); k++) row.push(null);
      } else {
        var col = ch === ch.toUpperCase() ? 'w' : 'b';
        row.push({ type: ch.toLowerCase(), color: col });
      }
    }
    if (row.length !== 8) throw new Error('Bad FEN row');
    this._b.push(row);
  }
  this._turn = parts[1] || 'w';
  this._castling = parts[2] || '-';
  this._ep = parts[3] || '-';
  this._half = parseInt(parts[4] || '0', 10);
  this._full = parseInt(parts[5] || '1', 10);
  this._hist = [];
};

Game.prototype.fen = function () {
  var rows = [];
  for (var r = 0; r < 8; r++) {
    var s = '', empty = 0;
    for (var c = 0; c < 8; c++) {
      var p = this._b[r][c];
      if (!p) empty++;
      else {
        if (empty) { s += empty; empty = 0; }
        s += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty) s += empty;
    rows.push(s);
  }
  return rows.join('/') + ' ' + this._turn + ' ' + (this._castling || '-') + ' ' + this._ep + ' ' + this._half + ' ' + this._full;
};

Game.prototype.board = function () { return this._b; };
Game.prototype.turn = function () { return this._turn; };

Game.prototype.get = function (sq) {
  var rc = sqToRC(sq);
  if (!inBounds(rc[0], rc[1])) return null;
  return this._b[rc[0]][rc[1]];
};

Game.prototype._isAttacked = function (r, c, byColor) {
  var b = this._b, i, nr, nc, p;
  var pDir = byColor === 'w' ? 1 : -1;
  for (i = -1; i <= 1; i += 2) {
    nr = r + pDir; nc = c + i;
    if (inBounds(nr, nc) && b[nr][nc] && b[nr][nc].color === byColor && b[nr][nc].type === 'p') return true;
  }
  var kn = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
  for (i = 0; i < 8; i++) {
    nr = r + kn[i][0]; nc = c + kn[i][1];
    if (inBounds(nr, nc) && b[nr][nc] && b[nr][nc].color === byColor && b[nr][nc].type === 'n') return true;
  }
  var dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
  for (i = 0; i < 8; i++) {
    nr = r + dirs[i][0]; nc = c + dirs[i][1];
    var step = 1;
    while (inBounds(nr, nc)) {
      p = b[nr][nc];
      if (p) {
        if (p.color === byColor) {
          if (step === 1 && p.type === 'k') return true;
          if (i < 4 && (p.type === 'r' || p.type === 'q')) return true;
          if (i >= 4 && (p.type === 'b' || p.type === 'q')) return true;
        }
        break;
      }
      nr += dirs[i][0]; nc += dirs[i][1]; step++;
    }
  }
  return false;
};

Game.prototype.in_check = function (color) {
  var col = color || this._turn;
  var opp = col === 'w' ? 'b' : 'w';
  for (var r = 0; r < 8; r++) for (var c = 0; c < 8; c++) {
    var p = this._b[r][c];
    if (p && p.type === 'k' && p.color === col) return this._isAttacked(r, c, opp);
  }
  return false;
};

Game.prototype._pseudoMoves = function () {
  var moves = [], b = this._b, col = this._turn, opp = col === 'w' ? 'b' : 'w';
  for (var r = 0; r < 8; r++) {
    for (var c = 0; c < 8; c++) {
      var p = b[r][c];
      if (!p || p.color !== col) continue;
      var from = rcToSq(r, c);
      if (p.type === 'p') {
        var dir = col === 'w' ? -1 : 1;
        var startR = col === 'w' ? 6 : 1;
        var promR = col === 'w' ? 0 : 7;
        var nr = r + dir;
        if (inBounds(nr, c) && !b[nr][c]) {
          if (nr === promR) moves.push({ from: from, to: rcToSq(nr, c), piece: 'p', promotion: 'q' });
          else {
            moves.push({ from: from, to: rcToSq(nr, c), piece: 'p' });
            if (r === startR && !b[r + 2 * dir][c]) {
              moves.push({ from: from, to: rcToSq(r + 2 * dir, c), piece: 'p', epSet: rcToSq(nr, c) });
            }
          }
        }
        for (var dc = -1; dc <= 1; dc += 2) {
          var nc = c + dc;
          if (!inBounds(nr, nc)) continue;
          var target = b[nr][nc];
          var toSq = rcToSq(nr, nc);
          if (target && target.color === opp) {
            moves.push({ from: from, to: toSq, piece: 'p', captured: target.type, promotion: nr === promR ? 'q' : undefined });
          } else if (this._ep === toSq) {
            moves.push({ from: from, to: toSq, piece: 'p', captured: 'p', epCap: true });
          }
        }
      } else if (p.type === 'n') {
        var kn = [[-2,-1],[-2,1],[-1,-2],[-1,2],[1,-2],[1,2],[2,-1],[2,1]];
        for (var k = 0; k < 8; k++) {
          var kr = r + kn[k][0], kc = c + kn[k][1];
          if (inBounds(kr, kc) && (!b[kr][kc] || b[kr][kc].color === opp)) {
            moves.push({ from: from, to: rcToSq(kr, kc), piece: 'n', captured: b[kr][kc] ? b[kr][kc].type : undefined });
          }
        }
      } else if (p.type === 'k') {
        for (var dr = -1; dr <= 1; dr++) for (var dc2 = -1; dc2 <= 1; dc2++) {
          if (!dr && !dc2) continue;
          var kr2 = r + dr, kc2 = c + dc2;
          if (inBounds(kr2, kc2) && (!b[kr2][kc2] || b[kr2][kc2].color === opp)) {
            moves.push({ from: from, to: rcToSq(kr2, kc2), piece: 'k', captured: b[kr2][kc2] ? b[kr2][kc2].type : undefined });
          }
        }
        if (col === 'w' && r === 7 && c === 4 && !this.in_check('w')) {
          if (this._castling.indexOf('K') >= 0 && !b[7][5] && !b[7][6] && !this._isAttacked(7, 5, 'b') && !this._isAttacked(7, 6, 'b')) {
            moves.push({ from: 'e1', to: 'g1', piece: 'k', castle: 'K' });
          }
          if (this._castling.indexOf('Q') >= 0 && !b[7][3] && !b[7][2] && !b[7][1] && !this._isAttacked(7, 3, 'b') && !this._isAttacked(7, 2, 'b')) {
            moves.push({ from: 'e1', to: 'c1', piece: 'k', castle: 'Q' });
          }
        }
        if (col === 'b' && r === 0 && c === 4 && !this.in_check('b')) {
          if (this._castling.indexOf('k') >= 0 && !b[0][5] && !b[0][6] && !this._isAttacked(0, 5, 'w') && !this._isAttacked(0, 6, 'w')) {
            moves.push({ from: 'e8', to: 'g8', piece: 'k', castle: 'k' });
          }
          if (this._castling.indexOf('q') >= 0 && !b[0][3] && !b[0][2] && !b[0][1] && !this._isAttacked(0, 3, 'w') && !this._isAttacked(0, 2, 'w')) {
            moves.push({ from: 'e8', to: 'c8', piece: 'k', castle: 'q' });
          }
        }
      } else {
        var dirs = p.type === 'r' ? [[-1,0],[1,0],[0,-1],[0,1]] :
                   p.type === 'b' ? [[-1,-1],[-1,1],[1,-1],[1,1]] :
                   [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[-1,1],[1,-1],[1,1]];
        for (var d = 0; d < dirs.length; d++) {
          var sr = r + dirs[d][0], sc = c + dirs[d][1];
          while (inBounds(sr, sc)) {
            if (!b[sr][sc]) moves.push({ from: from, to: rcToSq(sr, sc), piece: p.type });
            else {
              if (b[sr][sc].color === opp) moves.push({ from: from, to: rcToSq(sr, sc), piece: p.type, captured: b[sr][sc].type });
              break;
            }
            sr += dirs[d][0]; sc += dirs[d][1];
          }
        }
      }
    }
  }
  return moves;
};

Game.prototype._applyRaw = function (m) {
  var fr = sqToRC(m.from), to = sqToRC(m.to);
  var p = this._b[fr[0]][fr[1]];
  this._b[fr[0]][fr[1]] = null;
  if (m.epCap) this._b[fr[0]][to[1]] = null;
  this._b[to[0]][to[1]] = m.promotion ? { type: m.promotion, color: p.color } : p;
  if (m.castle === 'K') { this._b[7][5] = this._b[7][7]; this._b[7][7] = null; }
  if (m.castle === 'Q') { this._b[7][3] = this._b[7][0]; this._b[7][0] = null; }
  if (m.castle === 'k') { this._b[0][5] = this._b[0][7]; this._b[0][7] = null; }
  if (m.castle === 'q') { this._b[0][3] = this._b[0][0]; this._b[0][0] = null; }
  if (p.type === 'k') {
    this._castling = this._castling.replace(p.color === 'w' ? /[KQ]/g : /[kq]/g, '');
  }
  if (m.from === 'a1' || m.to === 'a1') this._castling = this._castling.replace('Q', '');
  if (m.from === 'h1' || m.to === 'h1') this._castling = this._castling.replace('K', '');
  if (m.from === 'a8' || m.to === 'a8') this._castling = this._castling.replace('q', '');
  if (m.from === 'h8' || m.to === 'h8') this._castling = this._castling.replace('k', '');
  if (!this._castling) this._castling = '-';
  this._ep = m.epSet || '-';
  this._turn = this._turn === 'w' ? 'b' : 'w';
};

Game.prototype.moves = function () {
  var pseudo = this._pseudoMoves(), legal = [], myCol = this._turn;
  for (var i = 0; i < pseudo.length; i++) {
    var m = pseudo[i];
    var snapB = cloneBoard(this._b), snapT = this._turn, snapC = this._castling, snapE = this._ep;
    this._applyRaw(m);
    var bad = this.in_check(myCol);
    var oppCheck = !bad && this.in_check(this._turn);
    if (!bad) {
      m.san = this._buildSan(m, pseudo, oppCheck);
      legal.push(m);
    }
    this._b = snapB; this._turn = snapT; this._castling = snapC; this._ep = snapE;
  }
  return legal;
};

Game.prototype._buildSan = function (m, allPseudo, isCheck) {
  if (m.castle === 'K' || m.castle === 'k') return 'O-O' + (isCheck ? '+' : '');
  if (m.castle === 'Q' || m.castle === 'q') return 'O-O-O' + (isCheck ? '+' : '');
  var s = '';
  if (m.piece === 'p') {
    if (m.captured) s += m.from.charAt(0) + 'x';
    s += m.to;
    if (m.promotion) s += '=' + m.promotion.toUpperCase();
  } else {
    s += m.piece.toUpperCase();
    var sameFile = false, sameRank = false, amb = false;
    for (var i = 0; i < allPseudo.length; i++) {
      var o = allPseudo[i];
      if (o !== m && o.piece === m.piece && o.to === m.to) {
        amb = true;
        if (o.from.charAt(0) === m.from.charAt(0)) sameFile = true;
        if (o.from.charAt(1) === m.from.charAt(1)) sameRank = true;
      }
    }
    if (amb) {
      if (!sameFile) s += m.from.charAt(0);
      else if (!sameRank) s += m.from.charAt(1);
      else s += m.from;
    }
    if (m.captured) s += 'x';
    s += m.to;
  }
  if (isCheck) s += '+';
  return s;
};

Game.prototype.targets = function (sq) {
  var list = this.moves(), out = [];
  for (var i = 0; i < list.length; i++) if (list[i].from === sq) out.push(list[i].to);
  return out;
};

Game.prototype.move = function (arg) {
  var list = this.moves(), chosen = null;
  if (typeof arg === 'string') {
    var clean = arg.replace(/[+#?!]/g, '');
    for (var i = 0; i < list.length; i++) {
      if (list[i].san.replace(/[+#?!]/g, '') === clean) { chosen = list[i]; break; }
    }
  } else if (arg && arg.from && arg.to) {
    for (var j = 0; j < list.length; j++) {
      if (list[j].from === arg.from && list[j].to === arg.to) {
        if (!arg.promotion || list[j].promotion === arg.promotion) { chosen = list[j]; break; }
      }
    }
  }
  if (!chosen) return null;
  this._hist.push({ fen: this.fen(), san: chosen.san, from: chosen.from, to: chosen.to, piece: chosen.piece, captured: chosen.captured, promotion: chosen.promotion });
  this._applyRaw(chosen);
  if (this.in_checkmate()) {
    chosen.san = chosen.san.replace(/\+?$/, '#');
    this._hist[this._hist.length - 1].san = chosen.san;
  }
  return chosen;
};

Game.prototype.undo = function () {
  var h = this._hist.pop();
  if (!h) return null;
  var savedHist = this._hist.slice();
  this.load(h.fen);
  this._hist = savedHist;
  return h;
};

Game.prototype.history = function (opts) {
  if (opts && opts.verbose) return this._hist.slice();
  return this._hist.map(function (h) { return h.san; });
};

Game.prototype.in_checkmate = function () {
  return this.in_check() && this.moves().length === 0;
};

Game.prototype.in_stalemate = function () {
  return !this.in_check() && this.moves().length === 0;
};

Game.prototype.game_over = function () {
  return this.moves().length === 0;
};

/* ---------- оценка и поиск ---------- */
function evalBoard(g) {
  var b = g.board(), score = 0;
  for (var r = 0; r < 8; r++) {
    for (var c = 0; c < 8; c++) {
      var p = b[r][c];
      if (!p) continue;
      var v = PIECE_VAL[p.type] || 0;
      var center = (3.5 - Math.abs(3.5 - r)) + (3.5 - Math.abs(3.5 - c));
      if (p.type === 'p' || p.type === 'n' || p.type === 'b') v += center * 5;
      score += p.color === 'w' ? v : -v;
    }
  }
  return g.turn() === 'w' ? score : -score;
}

function searchRoot(fen, depth, maxTimeMs) {
  var g = new Game(fen);
  var moves = g.moves();
  if (!moves.length) return [];
  moves.sort(function (a, b) { return (b.captured ? 10 : 0) - (a.captured ? 10 : 0); });
  var deadline = Date.now() + (maxTimeMs || 1000);

  function negamax(game, d, alpha, beta) {
    if (d === 0 || Date.now() > deadline) return evalBoard(game);
    var list = game.moves();
    if (!list.length) {
      if (game.in_check()) return -19000 - d * 10;
      return 0;
    }
    list.sort(function (a, b) { return (b.captured ? 10 : 0) - (a.captured ? 10 : 0); });
    var best = -99999;
    for (var i = 0; i < list.length; i++) {
      game.move(list[i]);
      var sc = -negamax(game, d - 1, -beta, -alpha);
      game.undo();
      if (sc > best) best = sc;
      if (sc > alpha) alpha = sc;
      if (alpha >= beta) break;
    }
    return best;
  }

  var results = [];
  for (var i = 0; i < moves.length; i++) {
    g.move(moves[i]);
    var sc = -negamax(g, Math.max(0, depth - 1), -99999, 99999);
    g.undo();
    results.push({ move: moves[i], san: moves[i].san, score: sc });
  }
  results.sort(function (a, b) { return b.score - a.score; });
  return results;
}

var ChessEngine = {
  Game: Game,
  handle: function (task) {
    if (task.type === 'play') {
      var lvl = task.level || 2;
      var depth = lvl === 1 ? 1 : lvl === 2 ? 2 : 3;
      var all = searchRoot(task.fen, depth, 900);
      if (!all.length) return null;
      var pool = lvl === 1 ? Math.min(all.length, 4) : lvl === 2 ? Math.min(all.length, 2) : 1;
      var pick = all[Math.floor(Math.random() * pool)];
      return pick.move;
    }
    if (task.type === 'hint') {
      var res = searchRoot(task.fen, 2, 800);
      return { best: res.length ? res[0].move : null, score: res.length ? res[0].score : 0 };
    }
    if (task.type === 'analyze') {
      var list = searchRoot(task.fen, 2, 900);
      var best = list.length ? list[0] : null;
      var userScore = best ? best.score : 0;
      for (var i = 0; i < list.length; i++) {
        if (list[i].move.from === task.user.from && list[i].move.to === task.user.to) {
          userScore = list[i].score;
          break;
        }
      }
      return { best: best ? best.move : null, bestScore: best ? best.score : 0, userScore: userScore };
    }
    return null;
  },
  scoreAll: function (fen, d, t) {
    return searchRoot(fen, 2, 800);
  },
  anyMateIn: function (fen, n) {
    var g = new Game(fen), list = g.moves();
    for (var i = 0; i < list.length; i++) {
      g.move(list[i]);
      var mate = g.in_checkmate();
      g.undo();
      if (mate) return true;
    }
    return false;
  },
  mateAfter: function (fen, from, to, prom, n) {
    var g = new Game(fen);
    var mv = g.move({ from: from, to: to, promotion: prom || 'q' });
    if (!mv) return false;
    if (g.in_checkmate()) return true;
    var replies = g.moves();
    if (!replies.length) return false;
    for (var i = 0; i < replies.length; i++) {
      g.move(replies[i]);
      var canMate = ChessEngine.anyMateIn(g.fen(), 1);
      g.undo();
      if (!canMate) return false;
    }
    return true;
  },
  bestDefense: function (fen, n) {
    var res = searchRoot(fen, 2, 600);
    return res.length ? res[0].san : null;
  },
  verboseOf: function (fen, san) {
    var g = new Game(fen), list = g.moves();
    for (var i = 0; i < list.length; i++) if (list[i].san === san) return list[i];
    return null;
  }
};

/* ---------- русские названия и логика тренера ---------- */
var RU_PIECE = { p: 'пешка', n: 'конь', b: 'слон', r: 'ладья', q: 'ферзь', k: 'король' };

var ChessLogic = {
  strip: function (s) {
    return String(s || '').replace(/[+#?!]/g, '');
  },
  ruMove: function (m) {
    if (!m) return '';
    if (m.san && m.san.indexOf('O-O-O') === 0) return 'длинная рокировка';
    if (m.san && m.san.indexOf('O-O') === 0) return 'короткая рокировка';
    var name = RU_PIECE[m.piece] || 'фигура';
    return name.charAt(0).toUpperCase() + name.slice(1) + ' ' + m.from + ' → ' + m.to;
  },
  squareAt: function (x, y, w, h, orient) {
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    var col = Math.floor((x / w) * 8);
    var row = Math.floor((y / h) * 8);
    var f = orient === 'w' ? col : 7 - col;
    var r = orient === 'w' ? 8 - row : row + 1;
    return FILES.charAt(f) + r;
  },
  describeMove: function (E, fen, m) {
    if (!m) return '';
    var parts = [];
    if (m.captured) parts.push('забирает фигуру (' + (RU_PIECE[m.captured] || '') + ')');
    var g = new E.Game(fen);
    g.move(m);
    if (g.in_checkmate()) parts.push('ставит мат');
    else if (g.in_check()) parts.push('объявляет шах королю');
    if (!parts.length) parts.push('улучшает позицию и контроль над центром');
    return parts.join(', ');
  },
  gradeMove: function (E, fenBefore, mv, res) {
    if (!res || !res.best) return null;
    var diff = res.bestScore - res.userScore;
    var bestRu = ChessLogic.ruMove(res.best);
    if (diff <= 45) {
      return {
        cls: 'good',
        title: 'Отличный ход',
        html: 'Сильное продолжение! Ты поддерживаешь хорошую координацию фигур.',
        fenBefore: fenBefore,
        user: mv.san,
        best: bestRu,
        bestMove: res.best
      };
    }
    if (diff <= 140) {
      return {
        cls: 'warn',
        title: 'Неточность',
        html: 'Ход нормальный, но точнее было сыграть <b>' + bestRu + '</b>.',
        fenBefore: fenBefore,
        user: mv.san,
        best: bestRu,
        bestMove: res.best
      };
    }
    return {
      cls: 'bad',
      title: 'Ошибка',
      bad: true,
      html: 'Этот ход теряет преимущество или материал. Сильнее было <b>' + bestRu + '</b>.',
      fenBefore: fenBefore,
      user: mv.san,
      best: bestRu,
      bestMove: res.best
    };
  }
};

/* ---------- база задач и уроков ---------- */
var ChessData = {
  CATS: {
    mate1: 'Мат в 1 ход',
    mate2: 'Мат в 2 хода',
    tactic: 'Тактика и вилки',
    defend: 'Защита от мата'
  },
  PUZZLES: [
    {
      id: 'm1_1', cat: 'mate1', level: 'Легко', title: 'Мат по последней горизонтали',
      fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1',
      hint: 'Король чёрных заперт собственными пешками.',
      idea: 'Ладья врывается на 8-ю горизонталь, и королю некуда уйти из-за своих пешек.'
    },
    {
      id: 'm1_2', cat: 'mate1', level: 'Легко', title: 'Линейный удар ферзём',
      fen: '5rk1/5ppp/8/8/8/5Q2/6PP/6K1 w - - 0 1',
      hint: 'Посмотри на поле f7 или a8.',
      idea: 'Ферзь проникает на a8 по открытой линии и ставит мат.'
    },
    {
      id: 'm1_3', cat: 'mate1', level: 'Средне', title: 'Спёртый мат конём',
      fen: '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
      hint: 'Конь может допрыгнуть до поля f7.',
      idea: 'Конь ставит шах с f7, а чёрный король полностью окружён своими фигурами.'
    },
    {
      id: 'm2_1', cat: 'mate2', level: 'Средне', title: 'Жертва и вторжение',
      fen: 'r4rk1/5ppp/8/8/8/8/5PPP/3R1RK1 w - - 0 1',
      hint: 'Разменяй защитника последней горизонтали.',
      idea: 'После размена ладей на d8 вторая ладья ставит неизбежный мат.'
    },
    {
      id: 'tac_1', cat: 'tactic', level: 'Легко', title: 'Королевская вилка конём',
      fen: '4k3/8/8/8/8/3N4/8/4K2q w - - 0 1',
      sols: ['Nf2+', 'Nc5'],
      hint: 'Найди поле, откуда конь атакует и короля, и ферзя.',
      idea: 'Ход Кf2+ ставит шах королю и одновременно нападает на ферзя h1.'
    },
    {
      id: 'def_1', cat: 'defend', level: 'Легко', title: 'Форточка для короля',
      fen: '6k1/5ppp/8/8/8/8/5PPP/3r2K1 w - - 0 1',
      hint: 'Королю грозит мат по первой горизонтали, но сейчас твой ход? Позиция требует перекрытия или отхода.',
      idea: 'В эндшпиле важно заранее делать форточку (h3 или g3), чтобы не получить мат по 1-й горизонтали.'
    }
  ],
  LESSONS: [
    {
      id: 'ital',
      title: 'Итальянская партия',
      side: 'w',
      level: 'Новичок',
      blurb: 'Классический открытый дебют с быстрым развитием фигур и атакой на пункт f7.',
      ideas: [
        'Контроль центра пешкой e4 и конём f3',
        'Развитие слона на c4 с давлением на слабое поле f7',
        'Быстрая рокировка в короткую сторону'
      ],
      steps: [
        { san: 'e4', ask: 'Захвати центр королевской пешкой.', text: 'Белые открывают линии для слона и ферзя и берут под контроль центр.' },
        { san: 'e5', text: 'Чёрные симметрично отвечают в центре.' },
        { san: 'Nf3', ask: 'Выведи королевского коня с нападением на пешку e5.', text: 'Конь развивается ближе к центру и атакует пешку e5.' },
        { san: 'Nc6', text: 'Чёрные защищают пешку конём.' },
        { san: 'Bc4', ask: 'Выведи белопольного слона на активную диагональ.', text: 'Слон на c4 прицеливается к самому уязвимому пункту чёрных — f7.' },
        { san: 'Bc5', text: 'Чёрные также выводят слона в центр.' },
        { san: 'O-O', ask: 'Сделай короткую рокировку, чтобы обезопасить короля.', text: 'Король в безопасности, а ладья готова войти в игру.' }
      ]
    },
    {
      id: 'sicilian',
      title: 'Сицилианская защита (основы)',
      side: 'b',
      level: 'Средний',
      blurb: 'Самый популярный ответ чёрных на 1. e4 для борьбы за перехват инициативы.',
      ideas: [
        'Фланговый удар по центру ходом c5',
        'Асимметричная игра без скучных симметричных разменов',
        'Активная игра на ферзевом фланге'
      ],
      steps: [
        { san: 'e4', text: 'Белые занимают центр.' },
        { san: 'c5', ask: 'Нанеси фланговый удар по центру пешкой c.', text: 'Чёрные берут под контроль поле d4, не давая белым построить идеальный пешечный центр.' },
        { san: 'Nf3', text: 'Белые готовят прорыв d4.' },
        { san: 'Nc6', ask: 'Развей коня и усиль контроль над полем d4.', text: 'Конь контролирует центральные поля d4 и e5.' },
        { san: 'd4', text: 'Белые вскрывают центр.' },
        { san: 'cxd4', ask: 'Разменяй фланговую пешку на центральную.', text: 'Выгодный размен: у чёрных остаётся две центральные пешки против одной у белых.' }
      ]
    }
  ]
};

global.ChessEngine = ChessEngine;
global.ChessLogic = ChessLogic;
global.ChessData = ChessData;

})(window);
