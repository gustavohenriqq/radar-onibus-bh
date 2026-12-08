// O que foi clicado na cena do relatorio vira chaves de foco_cena[chave] (tabela solta do modelo), que o card
// da pagina Cidade le. As regras sao as do painel web (painel/paginas.py), copiadas uma a uma:
//   linhasPerto = linhas_perto   (linhas com tracado a ate 35 m do ponto, completando ate 150 m)
//   normRua     = norm_rua       (abreviacao por extenso, sem acento, minusculo, z vira s)
//   casaRua     = casa_rua       (o nome do ponto comeca pelo nome da rua e depois vem numero, ou nada)
//   ruaDaVia    = rua_da_via     (a rua do geo.js de uma avenida)
//   naVia       = na_via         (o nome do ponto contem a chave da avenida)
// tests/test_powerbi.py roda este arquivo no node e compara com o Python.
var RadarFoco = (function () {
  "use strict";

  var RAIO_PONTO = 35, CEL_INDICE = 100, RAIO_MAX = 150;
  // CURTO de painel/cidade/gerar_geo.py (longo, curto), na mesma ordem
  var CURTO = [["Avenida ", "Av. "], ["Rua ", "R. "], ["Rodovia ", "Rod. "], ["Praça ", "Pç. "], ["Presidente ", "Pres. "],
    ["Professor ", "Prof. "], ["Professora ", "Profa. "], ["Doutor ", "Dr. "], ["Engenheiro ", "Eng. "],
    ["Coronel ", "Cel. "], ["General ", "Gen. "], ["Desembargador ", "Des. "], ["Senador ", "Sen. "],
    ["Deputado ", "Dep. "], ["Vereador ", "Ver. "], ["Padre ", "Pe. "], ["Nossa Senhora ", "N. Sra. "]];
  var LONGO = CURTO.map(function (p) { return [" " + p[1], " " + p[0]]; });

  function troca(s, de, para) { return s.split(de).join(para); }

  // chave_nome: NFKD, so ASCII, minusculo, z vira s, espacos simples
  function chaveNome(nome) {
    var s = String(nome).normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase();
    s = troca(s, "z", "s");
    return s.replace(/\s+/g, " ").trim();
  }

  function normRua(nome) {
    var s = " " + (nome || "") + " ";
    LONGO.forEach(function (p) { s = troca(s, p[0], p[1]); });
    return chaveNome(s);
  }

  function escapa(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  // funcao que diz se o nome do ponto e da rua
  function casaRua(rua) {
    var re = new RegExp("^" + escapa(normRua(rua)) + "(?: \\d|$)");
    return function (nome) { return re.test(normRua(nome || "")); };
  }

  function naVia(k) {
    var alvo = String(k).toLowerCase();
    return function (nome) { return String(nome || "").toLowerCase().indexOf(alvo) >= 0; };
  }

  // ---------- linhas que passam no ponto, pelo tracado do geo.js ----------
  var cache = null; // { geo, idx: Map celula -> trechos }

  function desenho(q, plano) {
    var x = plano[0], z = plano[1], pts = [[x * q, z * q]];
    for (var i = 2; i < plano.length - 1; i += 2) { x += plano[i]; z += plano[i + 1]; pts.push([x * q, z * q]); }
    return pts;
  }

  function indice(geo) {
    if (cache && cache.geo === geo) { return cache.idx; }
    var idx = new Map();
    (geo.linhas || []).forEach(function (l, i) {
      var p = desenho(geo.q, l[3]);
      for (var j = 0; j + 1 < p.length; j++) {
        var ax = p[j][0], az = p[j][1], bx = p[j + 1][0], bz = p[j + 1][1];
        var n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CEL_INDICE / 2)));
        var cels = new Set(), k, a, b;
        for (k = 0; k <= n; k++) {
          var cx = Math.floor((ax + (bx - ax) * k / n) / CEL_INDICE), cz = Math.floor((az + (bz - az) * k / n) / CEL_INDICE);
          for (a = -1; a <= 1; a++) { for (b = -1; b <= 1; b++) { cels.add((cx + a) + "," + (cz + b)); } }
        }
        var trecho = [i, ax, az, bx, bz];
        cels.forEach(function (c) { var t = idx.get(c); if (t) { t.push(trecho); } else { idx.set(c, [trecho]); } });
      }
    });
    cache = { geo: geo, idx: idx };
    return idx;
  }

  function distancia(x, z, ax, az, bx, bz) {
    var dx = bx - ax, dz = bz - az, c = dx * dx + dz * dz;
    var u = c ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / c)) : 0;
    return Math.hypot(x - ax - u * dx, z - az - u * dz);
  }

  // Numeros das linhas (= route_id) a ate RAIO_PONTO m do ponto, na ordem do geo.js; se vierem menos que
  // minimo (quantas o banco conta no ponto), completa com as mais proximas a ate RAIO_MAX m.
  function linhasPerto(geo, lat, lon, minimo) {
    var x = (lon - geo.lon0) * geo.mx, z = (lat - geo.lat0) * geo.mz;
    var cx = Math.floor(x / CEL_INDICE), cz = Math.floor(z / CEL_INDICE);
    var idx = indice(geo), perto = new Map(), cels = [[cx, cz]], a, b;
    if (minimo) { for (a = -1; a <= 1; a++) { for (b = -1; b <= 1; b++) { if (a || b) { cels.push([cx + a, cz + b]); } } } }
    cels.forEach(function (c) {
      (idx.get(c[0] + "," + c[1]) || []).forEach(function (t) {
        var d = distancia(x, z, t[1], t[2], t[3], t[4]);
        var antes = perto.has(t[0]) ? perto.get(t[0]) : RAIO_MAX + 1;
        if (d < antes) { perto.set(t[0], d); }
      });
    });
    var acha = new Set();
    perto.forEach(function (d, i) { if (d <= RAIO_PONTO) { acha.add(i); } });
    if (acha.size < (minimo || 0)) {
      var resto = [];
      perto.forEach(function (d, i) { if (!acha.has(i) && d <= RAIO_MAX) { resto.push([d, i]); } });
      resto.sort(function (p, q) { return p[0] - q[0] || p[1] - q[1]; });
      resto.slice(0, minimo - acha.size).forEach(function (p) { acha.add(p[1]); });
    }
    return Array.from(acha).sort(function (p, q) { return p - q; }).map(function (i) { return String(geo.linhas[i][0]); });
  }

  // ---------- ruas ----------
  function ruas(geo) {          // rotulo -> numeros das linhas (como o dict do Python: o ultimo valor, a 1a posicao)
    var m = new Map();
    (geo.nomes || []).forEach(function (n) { m.set(n[0], (n.length > 3 ? n[3] : []).map(String)); });
    return m;
  }

  function linhasRua(geo, rotulo) { return (ruas(geo).get(rotulo) || []).slice(); }

  // rot: o rotulo da avenida (VIAS); k: a chave
  function ruaDaVia(geo, k, rot) {
    var r = ruas(geo), alvo = normRua(rot || k), achou = null;
    r.forEach(function (_, nome) { if (achou === null && normRua(nome) === alvo) { achou = nome; } });
    if (achou !== null) { return achou; }
    var solto = troca(normRua(k), "y", "i"), melhor = null;
    r.forEach(function (lin, nome) {
      if (troca(normRua(nome), "y", "i").indexOf(solto) < 0) { return; }
      if (melhor === null || lin.length > r.get(melhor).length || (lin.length === r.get(melhor).length && nome > melhor)) {
        melhor = nome;
      }
    });
    return melhor;
  }

  return { linhasPerto: linhasPerto, normRua: normRua, casaRua: casaRua, naVia: naVia, ruaDaVia: ruaDaVia,
           linhasRua: linhasRua, RAIO_MAX: RAIO_MAX };
})();
if (typeof module !== "undefined") { module.exports = RadarFoco; }
