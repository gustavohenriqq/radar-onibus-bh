// Cena 3D da pagina Cidade: BH vista de cima, cada ponto de onibus e um ponto de luz no chao (cor =
// espera extra no ponto, tamanho = horas de servico). O chao e o mapa da cidade (geo.js): o municipio
// como uma laje iluminada, as 9 regionais, a Lagoa da Pampulha, os parques, a Av. do Contorno e as ruas
// por onde as linhas passam, com o nome escrito quando a cena aproxima. Os onibus pequenos andam no
// tracado de cada linha e sao so ilustracao do trajeto: o painel nao tem posicao ao vivo.
// O mesmo arquivo serve ao painel web (painel/cidade/index.html) e ao visual do Power BI
// (powerbi/cidade, que copia este arquivo no empacotar.ps1). Sem biblioteca: canvas 2D e projecao a mao.
// A cena so desenha e formata: toda conta (espera extra, colados, cor, posicao) chega pronta em dados().
var RadarCidade = (function () {
  "use strict";

  var FOV = 34 * Math.PI / 180;
  var QUENTE = 4.5;    // min: a partir daqui o ponto ganha um halo
  var YAW0 = 0, PITCH0 = 0.95;   // vista inicial: norte para cima, que e como se reconhece o mapa de BH
  var LAJE = 420;      // espessura da laje da cidade (m)
  var TONS = ["#151F45", "#19254F", "#121A3C"];   // chao das regionais: vizinhas em tons diferentes
  var TOM_REG = [0, 0, 1, 0, 2, 2, 1, 1, 0];      // na ordem do geo.js (Barreiro ... Venda Nova)
  var CHIPS = 5;       // avenidas com etiqueta na cena (as de maior espera extra); a escolhida sempre aparece
  var CORES = { FUNDO: "#0A0E1C", PAINEL: "#111729", BORDA: "#2A3456", TEXTO: "#F4F6FB", SUAVE: "#C9D0E4",
                APAGADO: "#9AA3C2", AMBAR: "#FFB347", AZUL: "#6AA8FF", VERDE: "#42D392", VERMELHO: "#FF6B6B" };
  var RUAS = [[104, 128, 190, 0.42, 0.7], [116, 144, 212, 0.55, 0.9], [130, 164, 236, 0.70, 1.1],
              [150, 186, 250, 0.86, 1.5], [190, 216, 255, 1.00, 2.0]];  // r, g, b, alfa, largura por faixa de linhas
  var NOMES_ZOOM = [1.6, 2.4, 3.6];   // aproximacao em que o nome da rua aparece: principal, secundaria, terciaria
  var ONIBUS = 12;     // comprimento do onibus na tela, em px, na vista inicial (cresce ao aproximar)
  var BUS = {          // pintura do onibus: comum e o da linha escolhida
    comum: { lat: "#E6ECF7", teto: "#FFFFFF", frente: "#C9D3E6", tras: "#AEB9D2", faixa: "#6AA8FF" },
    luz: { lat: "#FFB347", teto: "#FFE0AE", frente: "#E8962E", tras: "#C97F22", faixa: "#FFFFFF" } };

  var CSS = [
    ".rc{position:absolute;inset:0;overflow:hidden;border-radius:inherit;font-family:'Segoe UI','Archivo',sans-serif;",
    "color:var(--rc-texto);user-select:none;-webkit-user-select:none;outline:none}",
    ".rc *{box-sizing:border-box}",
    ".rc canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:pan-y;cursor:grab}",
    ".rc.arrasta canvas{cursor:grabbing}",
    ".rc b,.rc .n{font-family:Bahnschrift,'Archivo','Segoe UI',sans-serif}",
    ".rc-cam{position:absolute;inset:0;pointer-events:none}",
    ".rc-chip{position:absolute;left:0;top:0;pointer-events:auto;cursor:pointer;white-space:nowrap;",
    "background:rgba(13,19,38,.88);border:1px solid var(--rc-borda);border-left:4px solid var(--c);",
    "border-radius:calc(9px*var(--s));padding:calc(6px*var(--s)) calc(11px*var(--s)) calc(7px*var(--s));",
    "transition:border-color .2s,background .2s,opacity .3s;will-change:transform}",
    ".rc-chip:hover,.rc-chip.sel{background:rgba(24,32,56,.96);border-color:var(--c)}",
    ".rc-chip.fora{opacity:.45}",
    ".rc-chip.sec{display:none}.rc-chip.sec.sel{display:block}",
    ".rc.estreita .rc-chip{display:none}.rc.estreita .rc-chip.sel{display:block}",
    ".rc-chip .t{font-size:max(12px,calc(15px*var(--s)));font-weight:600;line-height:1.2}",
    ".rc-chip .v{font-size:max(12px,calc(14px*var(--s)));color:var(--rc-suave);line-height:1.25}",
    ".rc-chip .v b{font-size:max(13px,calc(17px*var(--s)));color:var(--rc-ambar);font-weight:700}",
    ".rc-chip .v i{font-style:normal;color:var(--rc-vermelho);font-weight:600;margin-left:.5em}",
    ".rc-pin{position:absolute;left:0;top:0;width:calc(20px*var(--s));height:calc(20px*var(--s));border-radius:50%;",
    "background:var(--rc-texto);color:var(--rc-fundo);font:800 max(11px,calc(13px*var(--s)))/calc(20px*var(--s)) Bahnschrift,'Archivo',sans-serif;",
    "text-align:center;box-shadow:0 0 0 2px var(--rc-fundo);pointer-events:none;transition:opacity .3s}",
    ".rc-pin.fora{opacity:.25}",
    ".rc-marco{position:absolute;left:0;top:0;font-size:max(11px,calc(13px*var(--s)));letter-spacing:.16em;",
    "text-transform:uppercase;font-weight:600;color:var(--rc-suave);white-space:nowrap;pointer-events:none;",
    "text-shadow:0 0 5px var(--rc-fundo),0 0 5px var(--rc-fundo),0 0 2px var(--rc-fundo);transition:opacity .3s}",
    ".rc-marco.agua{color:#9CC8FF;font-size:max(10px,calc(12px*var(--s)));letter-spacing:.06em;text-transform:none;font-style:italic}",
    ".rc-marco.centro{color:var(--rc-texto);font-size:max(11px,calc(12px*var(--s)))}",
    ".rc.foco .rc-marco{opacity:.35}",
    ".rc-dica{position:absolute;left:0;top:0;pointer-events:none;background:rgba(13,19,38,.96);",
    "border:1px solid var(--rc-borda);border-radius:8px;padding:8px 11px;max-width:300px;z-index:5;",
    "font-size:max(12px,calc(14px*var(--s)));line-height:1.35;color:var(--rc-suave);opacity:0;transition:opacity .12s}",
    ".rc-dica.ve{opacity:1}.rc-dica strong{display:block;color:var(--rc-texto);font-weight:600}",
    ".rc-dica b{color:var(--rc-ambar);font-size:1.15em}.rc-dica i{font-style:normal;color:var(--rc-vermelho)}",
    ".rc-dica small{display:block;color:var(--rc-apagado);font-size:.9em;margin-top:2px}",
    ".rc-sel{position:absolute;left:calc(14px*var(--s));top:calc(12px*var(--s));display:flex;align-items:center;",
    "gap:.7em;background:rgba(13,19,38,.82);border:1px solid var(--rc-borda);border-radius:999px;",
    "padding:calc(6px*var(--s)) calc(14px*var(--s));font-size:max(12px,calc(14px*var(--s)));color:var(--rc-suave);",
    "max-width:calc(100% - 190px*var(--s));white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".rc-sel strong{color:var(--rc-texto);letter-spacing:.08em;text-transform:uppercase;font-weight:600}",
    ".rc-sel b{color:var(--rc-ambar);font-size:1.12em}.rc-sel i{font-style:normal;color:var(--rc-vermelho)}",
    ".rc-sel button{all:unset;cursor:pointer;color:var(--rc-texto);border:1px solid var(--rc-borda);",
    "border-radius:999px;padding:1px 10px}.rc-sel button:hover{border-color:var(--rc-ambar)}",
    ".rc-bot{position:absolute;right:calc(12px*var(--s));top:calc(12px*var(--s));display:flex;gap:6px}",
    ".rc-bot button{all:unset;cursor:pointer;width:calc(34px*var(--s));height:calc(34px*var(--s));min-width:30px;",
    "min-height:30px;text-align:center;border-radius:9px;background:rgba(13,19,38,.82);",
    "border:1px solid var(--rc-borda);color:var(--rc-texto);font:600 max(15px,calc(18px*var(--s)))/calc(34px*var(--s)) 'Segoe UI',sans-serif}",
    ".rc-bot button:hover,.rc-bot button:focus-visible{border-color:var(--rc-ambar);color:var(--rc-ambar)}",
    ".rc-leg{position:absolute;left:0;bottom:0;right:0;padding:calc(34px*var(--s)) calc(14px*var(--s)) calc(11px*var(--s));",
    "background:linear-gradient(rgba(6,9,19,0),rgba(6,9,19,.88) 55%);",
    "display:flex;flex-wrap:wrap;align-items:center;gap:4px 16px;pointer-events:none;",
    "font-size:max(11px,calc(13px*var(--s)));color:var(--rc-suave)}",
    ".rc-leg .esc{display:flex;align-items:center;gap:6px}",
    ".rc-leg .esc span{display:inline-block;width:calc(20px*var(--s));height:calc(11px*var(--s));border-radius:2px}",
    ".rc-leg .aj{margin-left:auto;color:var(--rc-apagado)}",
    ".rc-n{position:absolute;right:calc(14px*var(--s));top:calc(58px*var(--s));width:calc(34px*var(--s));",
    "height:calc(34px*var(--s));pointer-events:none}",
    ".rc.estreita .rc-sel{max-width:calc(100% - 28px)}.rc.estreita .rc-bot{top:46px}.rc.estreita .rc-n{display:none}",
    ".rc.estreita .rc-leg .aj,.rc.estreita .rc-leg .rua{display:none}",
    ".rc-leg .cred{color:var(--rc-apagado)}",
    "@media (prefers-reduced-motion:reduce){.rc-chip,.rc-pin{transition:none}}"
  ].join("");

  function br(v, casas) {
    return Number(v).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
  }
  function pct(v) { return br(v * 100, 1) + "%"; }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function hex(c) {
    var m = /^#?([0-9a-f]{6})$/i.exec(c || "");
    var n = m ? parseInt(m[1], 16) : 0x3A4566;
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  }
  function tom(rgb, k) {
    return "rgb(" + Math.min(255, Math.round(rgb[0] * k)) + "," + Math.min(255, Math.round(rgb[1] * k)) + "," +
      Math.min(255, Math.round(rgb[2] * k)) + ")";
  }
  function el(tag, classe, pai) {
    var e = document.createElement(tag);
    if (classe) { e.className = classe; }
    if (pai) { pai.appendChild(e); }
    return e;
  }

  function criar(raiz, op) {
    op = op || {};
    var geo = op.geo, cores = {}, k;
    for (k in CORES) { cores[k] = (op.cores && op.cores[k]) || CORES[k]; }
    var calmo = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (!document.getElementById("rc-css")) {
      var st = el("style"); st.id = "rc-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    var cx = el("div", "rc", raiz);
    cx.tabIndex = 0;
    cx.setAttribute("role", "application");
    cx.setAttribute("aria-label", "Mapa 3D de Belo Horizonte: cada ponto de luz é um ponto de ônibus, de cor mais quente " +
      "onde a espera extra é maior. Setas giram, mais e menos aproximam e mostram o nome das ruas. Clicar num ponto, " +
      "num ônibus ou no nome de uma rua mostra os detalhes ao lado.");
    ["FUNDO", "BORDA", "TEXTO", "SUAVE", "APAGADO", "AMBAR", "VERMELHO"].forEach(function (n) {
      cx.style.setProperty("--rc-" + n.toLowerCase(), cores[n]);
    });
    var tela = el("canvas", "", cx), g = tela.getContext("2d", { alpha: false });   // o fundo e sempre pintado inteiro
    var camada = el("div", "rc-cam", cx);
    var selo = el("div", "rc-sel", cx);
    var botoes = el("div", "rc-bot", cx);
    var norte = el("div", "rc-n", cx);
    norte.innerHTML = "<svg viewBox='0 0 34 34' width='100%' height='100%'><circle cx='17' cy='17' r='15.5' " +
      "fill='rgba(13,19,38,.82)' stroke='" + cores.BORDA + "'/><g id='ag'><path d='M17 5 L21.5 18 L17 15.5 L12.5 18Z' " +
      "fill='" + cores.AMBAR + "'/><text x='17' y='28' font-size='9' font-weight='700' text-anchor='middle' fill='" +
      cores.TEXTO + "' font-family='Segoe UI,sans-serif'>N</text></g></svg>";
    var agulha = norte.querySelector("#ag");
    var legenda = el("div", "rc-leg", cx);
    var dica = el("div", "rc-dica", cx);

    // ---------- geometria fixa: ruas, linhas dos onibus, nomes, marcos ----------
    var Q = geo.q, ruas = [], linhas = [], frota = [], marcos = [];
    function abre(p) {                       // [x0, z0, dx1, dz1, ...] em unidades de Q -> metros
      var a = new Float32Array(p.length), x = 0, z = 0, i;
      for (i = 0; i < p.length; i += 2) { x += p[i]; z += p[i + 1]; a[i] = x * Q; a[i + 1] = z * Q; }
      return a;
    }
    geo.ruas.forEach(function (lista, faixa) {
      lista.forEach(function (p) { ruas.push({ f: faixa, p: abre(p) }); });
    });
    var limite = (geo.limite || []).map(abre), agua = (geo.agua || []).map(abre), verde = (geo.verde || []).map(abre);
    var regionais = (geo.regionais || []).map(function (r) { return abre(r[1]); });
    var contorno = (geo.contorno || []).map(abre);
    (geo.linhas || []).forEach(function (l, n) {          // [numero, nome, onibus, tracado], a de mais viagens primeiro
      var a = abre(l[3]), ac = new Float32Array(a.length / 2), i, j;
      for (i = 2; i < a.length; i += 2) { ac[i / 2] = ac[i / 2 - 1] + Math.hypot(a[i] - a[i - 2], a[i + 1] - a[i - 1]); }
      var total = ac[ac.length - 1];
      linhas.push({ cod: l[0], nome: l[1], p: a, ac: ac, total: total });
      for (j = 0; j < l[2]; j++) {                        // os onibus da linha saem espalhados por igual no tracado
        frota.push({ l: n, s: ((n * 7919) % total + j * total / l[2]) % total, e: 0, ve: false, ux: 1, uz: 0, sx: 0, sy: 0, r: 0 });
      }
    });
    var nomes = (geo.nomes || []).map(function (n) { return { t: n[0], c: n[1], p: n[2], w: 0 }; });
    (geo.marcos || []).forEach(function (m) {
      var e = el("div", "rc-marco " + (m[3] || ""), camada); e.textContent = m[0];
      marcos.push({ x: m[1] * Q, z: m[2] * Q, e: e });
    });
    var meioX = geo.centro ? geo.centro[0] : (geo.caixa[0] + geo.caixa[2]) / 2;
    var meioZ = geo.centro ? geo.centro[1] : (geo.caixa[1] + geo.caixa[3]) / 2;
    var meia = geo.meia || [(geo.caixa[2] - geo.caixa[0]) / 2, (geo.caixa[3] - geo.caixa[1]) / 2];

    // ---------- estado ----------
    var W = 1, H = 1, dpr = 1, F = 1, esc0 = 1;
    var cam = { tx: meioX, tz: meioZ, yaw: YAW0, pitch: PITCH0, dist: 40000 };
    var alvo = { tx: meioX, tz: meioZ, yaw: YAW0, pitch: PITCH0, dist: 40000 };
    var balanca = false, yawBase = YAW0, tBal = 0;
    var dist0 = 40000, girar = !calmo && op.girar !== false, ultimoToque = -1e9, t0 = performance.now(), nasce = t0;
    var pts = [], N = 0, PX, PZ, PL, PC, SX, SB, ST, SW, PD, vias = [], viaDe = {}, pins = [];
    var sel = null, sobre = -1, sobreBus = -1, vivo = true, visivel = true, rede = null, quadro = 0;
    // o que foi clicado (ponto, linha ou rua): o card ao lado mostra os numeros; aqui so o destaque
    var foco = null, focoL = null, focoP = null, focoPt = -1, focoVer = 0, ruaHits = [];
    var tintas = [], pintura = [];  // cores distintas dos pontos e a ordem de pintar: a mais quente por cima

    function mede() {
      var r = cx.getBoundingClientRect();
      W = Math.max(50, r.width); H = Math.max(50, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      tela.width = Math.round(W * dpr); tela.height = Math.round(H * dpr);
      F = H / (2 * Math.tan(FOV / 2));
      esc0 = Math.max(0.7, Math.min(1.5, Math.min(W / 1100, H / 700))) * (op.escala || 1);  // escala: letras maiores (Power BI)
      cx.style.setProperty("--s", esc0.toFixed(3));
      cx.classList.toggle("estreita", W < 520);
      vias.forEach(function (v) { v.med = false; });               // a letra mudou de tamanho: medir as etiquetas de novo
      nomes.forEach(function (n) { n.w = 0; });
      // distancia que faz o municipio caber: a altura manda na tela larga, a largura no celular
      var T = Math.tan(FOV / 2);
      var cabe = Math.max((meia[1] * Math.sin(PITCH0) + 900) / (0.86 * T), meia[0] / (0.92 * T * (W / H)));
      if (Math.abs(alvo.dist - dist0) < 1) { alvo.dist = cam.dist = cabe; }
      dist0 = cabe;
    }

    // ---------- projecao: orbita em volta do alvo ----------
    var cy_, sy_, cp_, sp_;
    function prepara() { cy_ = Math.cos(cam.yaw); sy_ = Math.sin(cam.yaw); cp_ = Math.cos(cam.pitch); sp_ = Math.sin(cam.pitch); }
    var _o = [0, 0, 0];
    function proj(x, y, z) {
      var dx = x - cam.tx, dz = z - cam.tz;
      var x1 = dx * cy_ - dz * sy_, z1 = dx * sy_ + dz * cy_;
      var d = cam.dist - y * sp_ + z1 * cp_;
      if (d < 200) { d = 200; }
      _o[0] = W / 2 + F * x1 / d; _o[1] = H * 0.5 - F * (y * cp_ + z1 * sp_) / d; _o[2] = d;
      return _o;
    }

    // ---------- dados ----------
    function dados(d) {
      var antes = N;
      pts = d.pontos || []; N = pts.length; rede = d.rede || null;
      PX = new Float32Array(N); PZ = new Float32Array(N); PL = new Float32Array(N);
      SX = new Float32Array(N); SB = new Float32Array(N); ST = new Float32Array(N); SW = new Float32Array(N);
      PD = new Float32Array(N);
      var hmax = 0, i, p, indice = {}, calor = [];
      tintas = []; PC = new Uint8Array(N);
      for (i = 0; i < N; i++) { if (pts[i].horas > hmax) { hmax = pts[i].horas; } }
      viaDe = {};
      for (i = 0; i < N; i++) {
        p = pts[i];
        PX[i] = (p.lon - geo.lon0) * geo.mx; PZ[i] = (p.lat - geo.lat0) * geo.mz;
        PL[i] = 1.5 + 2.3 * Math.sqrt(p.horas / (hmax || 1));        // raio do ponto em px na vista inicial
        var c = hex(p.cor);
        if (indice[p.cor] === undefined) { indice[p.cor] = tintas.length; tintas.push(tom(c, 1.08)); calor.push(p.extra); }
        PC[i] = indice[p.cor];
        if (p.extra > calor[PC[i]]) { calor[PC[i]] = p.extra; }
        p._a = Math.hypot(PX[i] - meioX, PZ[i] - meioZ) / 22000;   // atraso da entrada: do centro para fora
        (p.vias || []).forEach(function (v) { (viaDe[v] = viaDe[v] || []).push(i); });
      }
      pintura = tintas.map(function (_, n) { return n; }).sort(function (a, b) { return calor[a] - calor[b]; });
      camada.querySelectorAll(".rc-chip,.rc-pin").forEach(function (e) { e.remove(); });
      vias = (d.vias || []).filter(function (v) { return viaDe[v.k] && viaDe[v.k].length; }).map(function (v, n) {
        var ids = viaDe[v.k], x = 0, z = 0;
        ids.forEach(function (j) { x += PX[j]; z += PZ[j]; });
        var e = el("div", n < CHIPS ? "rc-chip" : "rc-chip sec", camada);
        e.style.setProperty("--c", v.cor || cores.AMBAR);
        e.innerHTML = "<div class='t'>" + esc(v.rot) + "</div><div class='v'><b>+" + br(v.extra, 2) + "</b> min<i>" +
          pct(v.colados) + " colados</i></div>";
        e.title = "Clique: destacar os pontos da avenida";
        e.addEventListener("click", function () { escolher(sel === v.k ? null : v.k, true); });
        return { k: v.k, v: v, x: x / ids.length, z: z / ids.length, e: e, w: 0, h: 0, ids: ids };
      });
      pins = [];
      for (i = 0; i < N; i++) {
        if (pts[i].pos >= 1 && pts[i].pos <= 10) {
          var pe = el("div", "rc-pin", camada); pe.textContent = pts[i].pos;
          pins.push({ i: i, e: pe });
        }
      }
      pins.sort(function (a, b) { return pts[a.i].pos - pts[b.i].pos; });
      var esc_ = (d.escala || []).map(function (s) { return "<span style='background:" + s[1] + "' title='" + esc(s[0]) + "'></span>"; }).join("");
      legenda.innerHTML = (esc_ ? "<div class='esc'>espera extra no ponto: menos " + esc_ + " mais</div>" : "") +
        "<div class='rua'>rua mais clara: mais linhas passam</div>" +
        (frota.length ? "<div>ônibus: ilustração do trajeto de cada linha, não a posição real</div>" : "") +
        "<div class='cred'>mapa: Prefeitura de BH (BHMap)" + (contorno.length || nomes.length ? " e © OpenStreetMap" : "") + "</div>" +
        "<div class='aj'>" + (op.rodaLivre ? "arraste para girar · role para aproximar" : "arraste para girar · clique e role para aproximar") +
        (nomes.length ? " e ver o nome das ruas" : "") +
        (op.aoClicar ? " · clique num ponto, ônibus ou rua" : vias.length ? " · clique numa avenida" : "") + "</div>";
      if (sel && !viaDe[sel]) { sel = null; }
      if (d.sel !== undefined && d.sel !== sel) { escolher(d.sel && viaDe[d.sel] ? d.sel : null, false); }
      if (d.foco !== undefined) { poeFoco(d.foco); }
      if (!antes || Math.abs(antes - N) > N * 0.2) { nasce = performance.now(); }
      escreveSelo();
    }

    function escreveSelo() {
      var via = sel && vias.filter(function (v) { return v.k === sel; })[0];
      if (via) {
        selo.innerHTML = "<strong>" + esc(via.v.rot) + "</strong><span><b>+" + br(via.v.extra, 2) + "</b> min · <i>" +
          pct(via.v.colados) + " colados</i> · " + br(via.v.horas, 0) + " h</span><button type='button'>limpar ✕</button>";
        selo.querySelector("button").addEventListener("click", function () { escolher(null, true); });
      } else if (foco) {
        var r = rotuloFoco();
        selo.innerHTML = "<strong>" + esc(r[0]) + "</strong><span>" + esc(r[1]) + "</span><button type='button'>limpar ✕</button>";
        selo.querySelector("button").addEventListener("click", function () { clicar(null, null); });
      } else if (rede) {
        selo.innerHTML = "<strong>Rede inteira</strong><span>" + br(rede.pontos, 0) + " pontos · <b>+" + br(rede.extra, 2) +
          "</b> min" + (rede.janela ? " · " + esc(rede.janela) : "") + "</span>";
      } else { selo.innerHTML = ""; }
      vias.forEach(function (v) { v.e.classList.toggle("sel", v.k === sel); v.e.classList.toggle("fora", !!sel && v.k !== sel); v.med = false; });
    }

    function rotuloFoco() {
      if (foco.tipo === "linha") {
        var l = linhas.filter(function (x) { return x.cod === String(foco.id); })[0];
        return ["Linha " + foco.id, l ? l.nome : ""];
      }
      if (foco.tipo === "ponto") {
        var p = focoPt >= 0 ? pts[focoPt] : null;
        return [p ? p.nome : "Ponto", p ? "+" + br(p.extra, 2) + " min de espera extra" : ""];
      }
      var n = (foco.linhas || []).length;
      return [String(foco.id), n ? n + (n === 1 ? " linha passa aqui" : " linhas passam aqui") : ""];
    }
    function poeFoco(f) {                    // f = {tipo, id, linhas: [numeros], pontos: [stop_id]} ou nada
      foco = f && f.tipo && f.tipo !== "via" ? f : null; focoVer++;
      focoL = null; focoP = null; focoPt = -1;
      var i, idx = {}, ids = {};
      if (foco && foco.linhas && foco.linhas.length) {
        focoL = new Uint8Array(linhas.length);
        linhas.forEach(function (l, n) { idx[l.cod] = n; });
        foco.linhas.forEach(function (c) { if (idx[c] !== undefined) { focoL[idx[c]] = 1; } });
      }
      if (foco && foco.pontos && foco.pontos.length) {
        foco.pontos.forEach(function (s) { ids[s] = 1; });
        focoP = new Uint8Array(N);
        for (i = 0; i < N; i++) { if (ids[pts[i].id]) { focoP[i] = 1; } }
      }
      if (foco && foco.tipo === "ponto") {
        for (i = 0; i < N; i++) { if (String(pts[i].id) === String(foco.id)) { focoPt = i; break; } }
      }
      escreveSelo();
    }
    function clicar(tipo, id) {              // clique na cena: destaca ja e avisa o painel, que manda o foco completo
      if (!tipo && sel) { escolher(null, false); }
      poeFoco(tipo ? { tipo: tipo, id: id, linhas: tipo === "linha" ? [id] : (foco && foco.id === id ? foco.linhas : []),
                       pontos: [] } : null);
      if (op.aoClicar) { op.aoClicar(tipo, id); }
    }

    function escolher(k, avisa) {
      sel = k;
      var via = k && vias.filter(function (v) { return v.k === k; })[0];
      if (via) {
        var r = 0;
        via.ids.forEach(function (j) { r = Math.max(r, Math.hypot(PX[j] - via.x, PZ[j] - via.z)); });
        alvo.tx = via.x; alvo.tz = via.z; alvo.dist = Math.max(9000, Math.min(dist0, r * 3.4 + 5000));
      } else { alvo.tx = meioX; alvo.tz = meioZ; alvo.dist = dist0; }
      escreveSelo();
      if (avisa && op.aoSelecionar) { op.aoSelecionar(k, via ? via.ids.map(function (j) { return pts[j].id; }) : []); }
    }

    // ---------- desenho ----------
    function caminho(lista, y, fecha) {      // poe no caminho atual os contornos (ou linhas) na altura y
      var n, a, j, o;
      for (n = 0; n < lista.length; n++) {
        a = lista[n];
        for (j = 0; j < a.length; j += 2) {
          o = proj(a[j], y, a[j + 1]);
          if (j) { g.lineTo(o[0], o[1]); } else { g.moveTo(o[0], o[1]); }
        }
        if (fecha) { g.closePath(); }
      }
    }
    function chao() {
      var fundo = g.createRadialGradient(W / 2, H * 0.5, 0, W / 2, H * 0.5, Math.max(W, H) * 0.75);
      fundo.addColorStop(0, "#101733"); fundo.addColorStop(0.6, cores.FUNDO); fundo.addColorStop(1, "#060913");
      g.fillStyle = fundo; g.fillRect(0, 0, W, H);
      if (!limite.length) { return; }
      var k, n, azul = hex(cores.AZUL), verdeC = hex(cores.VERDE);
      g.lineJoin = "round";
      g.globalCompositeOperation = "lighter";                 // luz embaixo da laje
      g.beginPath(); caminho(limite, -LAJE, true);
      g.strokeStyle = "rgba(" + azul + ",.10)"; g.lineWidth = 16; g.stroke();
      g.globalCompositeOperation = "source-over";
      for (k = 0; k < 6; k++) {                               // a lateral da laje: camadas de baixo para cima
        g.beginPath(); caminho(limite, -LAJE * (1 - k / 6), true);
        g.fillStyle = "rgb(" + (9 + k * 2) + "," + (14 + k * 3) + "," + (36 + k * 7) + ")"; g.fill();
      }
      g.beginPath(); caminho(limite, 0, true); g.fillStyle = TONS[0]; g.fill();
      for (n = 0; n < regionais.length; n++) {
        g.beginPath(); caminho([regionais[n]], 0, true);
        g.fillStyle = TONS[regionais.length === TOM_REG.length ? TOM_REG[n] : n % 3]; g.fill();
      }
      g.beginPath(); caminho(regionais, 0, true);
      g.strokeStyle = "rgba(150,180,255,.30)"; g.lineWidth = 1; g.stroke();
      g.beginPath(); caminho(verde, 0, true);
      g.fillStyle = "rgba(" + verdeC + ",.20)"; g.fill();
      g.strokeStyle = "rgba(" + verdeC + ",.38)"; g.lineWidth = 1; g.stroke();
      g.beginPath(); caminho(agua, 0, true);
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = "rgba(" + azul + ",.22)"; g.lineWidth = 7; g.stroke();
      g.globalCompositeOperation = "source-over";
      g.fillStyle = "#2F7FE6"; g.fill();
      g.strokeStyle = "#A9D0FF"; g.lineWidth = 1; g.stroke();
      g.beginPath(); caminho(limite, 0, true);                // a borda do municipio acesa
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = "rgba(" + azul + ",.16)"; g.lineWidth = 10; g.stroke();
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = "#A6CBFF"; g.lineWidth = 1.6; g.stroke();
    }

    function desenhaRuas(zf) {
      var apaga = sel ? 0.6 : 1, f, i, r, p, j, o, c;
      g.lineJoin = "round"; g.lineCap = "round";
      for (f = 0; f < RUAS.length; f++) {
        c = RUAS[f];
        g.beginPath();
        for (i = 0; i < ruas.length; i++) {
          r = ruas[i]; if (r.f !== f) { continue; }
          p = r.p;
          for (j = 0; j < p.length; j += 2) {
            o = proj(p[j], 0, p[j + 1]);
            if (j) { g.lineTo(o[0], o[1]); } else { g.moveTo(o[0], o[1]); }
          }
        }
        if (f === RUAS.length - 1) {
          g.globalCompositeOperation = "lighter";
          g.strokeStyle = "rgba(106,168,255," + (0.13 * apaga) + ")"; g.lineWidth = c[4] * zf * 3.6; g.stroke();
          g.globalCompositeOperation = "source-over";
        }
        g.strokeStyle = "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (c[3] * apaga) + ")";
        g.lineWidth = c[4] * zf; g.stroke();
      }
      if (contorno.length) {                                  // a Av. do Contorno, o anel que todo mundo reconhece
        g.beginPath(); caminho(contorno, 0, false);
        g.globalCompositeOperation = "lighter";
        g.strokeStyle = "rgba(190,216,255," + (0.20 * apaga) + ")"; g.lineWidth = 6 * zf; g.stroke();
        g.globalCompositeOperation = "source-over";
        g.strokeStyle = "rgba(236,243,255," + (0.95 * apaga) + ")"; g.lineWidth = 1.5 * zf; g.stroke();
      }
    }

    // As linhas do que foi clicado acendem no chao: a do onibus, as que passam no ponto ou na rua.
    function desenhaFoco() {
      if (!focoL) { return; }
      var n, tem = false;
      g.lineJoin = "round"; g.lineCap = "round";
      g.beginPath();
      for (n = 0; n < linhas.length; n++) { if (focoL[n]) { caminho([linhas[n].p], 0, false); tem = true; } }
      if (!tem) { return; }
      g.globalCompositeOperation = "lighter";
      g.strokeStyle = "rgba(" + hex(cores.AMBAR) + ",.22)"; g.lineWidth = 7; g.stroke();
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = "rgba(" + hex(cores.AMBAR) + ",.9)"; g.lineWidth = 1.8; g.stroke();
    }

    // Os pontos de onibus sao discos deitados no chao, pintados em lotes: um caminho por cor, da mais fria
    // para a mais quente, que fica por cima. Nada tem altura, para nao tapar o mapa.
    function desenhaPontos(agora) {
      var i, n, c, o, r, cresce, t = (agora - nasce) / 1000, naVia = null, nc = tintas.length, passada, apagada;
      var zr = Math.min(2.8, Math.pow(dist0 / cam.dist, 0.6)) * Math.max(0.8, esc0);
      if (sel && viaDe[sel]) { naVia = new Uint8Array(N); viaDe[sel].forEach(function (j) { naVia[j] = 1; }); }
      else if (focoP) { naVia = focoP; }
      for (i = 0; i < N; i++) {
        o = proj(PX[i], 0, PZ[i]); SX[i] = o[0]; SB[i] = o[1]; PD[i] = o[2];
        cresce = calmo ? 1 : Math.max(0, Math.min(1, (t - 0.15 - pts[i]._a) / 1.1)); cresce = 1 - Math.pow(1 - cresce, 3);
        SW[i] = PL[i] * zr * cresce; ST[i] = SB[i] - SW[i] * sp_;
      }
      g.globalCompositeOperation = "lighter";            // halo dos pontos quentes, numa passada so
      g.fillStyle = "rgba(" + hex(cores.AMBAR) + ",.07)";
      g.beginPath();
      for (i = 0; i < N; i++) {
        if (pts[i].extra >= QUENTE && (!naVia || naVia[i]) && SX[i] > -20 && SX[i] < W + 20 && SW[i] > 0.3) {
          r = Math.max(5, SW[i] * 2.6);
          g.moveTo(SX[i] + r, SB[i]); g.ellipse(SX[i], SB[i], r, r * sp_, 0, 0, 6.2832);
        }
      }
      g.fill();
      g.globalCompositeOperation = "source-over";
      g.strokeStyle = "rgba(8,12,26,.7)"; g.lineWidth = 0.8;
      for (passada = naVia ? 0 : 1; passada < 2; passada++) {     // 0: os pontos de fora da avenida escolhida, apagados
        apagada = passada === 0;
        for (n = 0; n < nc; n++) {
          c = pintura[n];
          g.globalAlpha = apagada ? 0.14 : 0.62 + 0.38 * (nc > 1 ? n / (nc - 1) : 1);
          g.fillStyle = tintas[c];
          g.beginPath();
          for (i = 0; i < N; i++) {
            if (PC[i] !== c || (naVia && (naVia[i] ? apagada : !apagada))) { continue; }
            r = SW[i];
            if (r < 0.3 || SX[i] < -20 || SX[i] > W + 20 || SB[i] < -20 || SB[i] > H + 20) { continue; }
            if (r < 2.2) { g.rect(SX[i] - r, SB[i] - r * sp_, r * 2, r * 2 * sp_); }
            else { g.moveTo(SX[i] + r, SB[i]); g.ellipse(SX[i], SB[i], r, r * sp_, 0, 0, 6.2832); }
          }
          g.fill();
          if (!apagada) { g.globalAlpha = 1; g.stroke(); }
        }
      }
      g.globalAlpha = 1;
      if (focoPt >= 0 && focoPt < N) {                    // o ponto clicado: anel ambar duplo
        i = focoPt; r = SW[i] + 5;
        g.strokeStyle = "rgba(8,12,26,.9)"; g.lineWidth = 4.5;
        g.beginPath(); g.ellipse(SX[i], SB[i], r, r * sp_, 0, 0, 6.2832); g.stroke();
        g.strokeStyle = cores.AMBAR; g.lineWidth = 2.2; g.stroke();
      }
      if (sobre >= 0 && sobre < N) {
        i = sobre; r = SW[i] + 3.5;
        g.strokeStyle = cores.TEXTO; g.lineWidth = 1.6;
        g.beginPath(); g.ellipse(SX[i], SB[i], r, r * sp_, 0, 0, 6.2832); g.stroke();
      }
    }

    // O nome das ruas, como num mapa de rua: aparece quando a cena aproxima (primeiro as vias principais),
    // escrito no sentido da rua. Um nome nao entra em cima de outro nem se repete perto de si mesmo.
    function desenhaNomes() {
      var z = dist0 / cam.dist, i, j, k, n, o, x, y, a, ang, r, d, livre, postos = [], acesa;
      ruaHits = [];
      if (z < NOMES_ZOOM[0] || !nomes.length) { return; }
      var px = Math.max(11, 12.5 * esc0);
      g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
      g.strokeStyle = "rgba(8,12,26,.92)"; g.lineWidth = 3.6;
      for (i = 0; i < nomes.length; i++) {
        n = nomes[i]; if (z < NOMES_ZOOM[n.c]) { continue; }
        g.font = (n.c ? "500 " : "600 ") + (n.c ? px : px * 1.08).toFixed(1) + "px 'Segoe UI','Archivo',sans-serif";
        for (j = 0; j < n.p.length; j += 3) {
          o = proj(n.p[j] * Q, 0, n.p[j + 1] * Q); x = o[0]; y = o[1];
          if (x < 30 || x > W - 30 || y < 46 * esc0 || y > H - 40 * esc0) { continue; }
          if (!n.w) { n.w = g.measureText(n.t).width; }
          r = n.w / 2 + 10; livre = true;
          for (k = 0; k < postos.length; k++) {
            d = Math.hypot(x - postos[k][0], y - postos[k][1]);
            if (d < (r + postos[k][2]) * 0.62 || (postos[k][3] === i && d < 320)) { livre = false; break; }
          }
          if (!livre) { continue; }
          postos.push([x, y, r, i]);
          a = n.p[j + 2] * Math.PI / 180;
          o = proj(n.p[j] * Q + Math.cos(a) * 120, 0, n.p[j + 1] * Q + Math.sin(a) * 120);
          ang = Math.atan2(o[1] - y, o[0] - x);
          if (ang > Math.PI / 2) { ang -= Math.PI; } else if (ang < -Math.PI / 2) { ang += Math.PI; }
          acesa = foco && foco.tipo === "rua" && foco.id === n.t;
          g.save(); g.translate(x, y); g.rotate(ang);
          g.strokeText(n.t, 0, 0); g.fillStyle = acesa ? cores.AMBAR : n.c ? "#C9D4F0" : "#F4F6FB"; g.fillText(n.t, 0, 0);
          g.restore();
          ruaHits.push([x, y, ang, n.w / 2 + 6, px * 0.8, i]);
        }
      }
    }

    // Os onibus: caixinhas com teto, lateral e sombra, viradas no sentido da rua, andando no tracado de cada
    // linha. Ilustracao do trajeto. Para um nao ficar em cima do outro, a tela e dividida em casas: o onibus
    // que chegaria perto demais de outro encolhe ate sumir e volta quando abre espaco. A vez: a linha acesa
    // sempre aparece; depois quem ja esta na tela (so some se outro visivel encostar); por ultimo os
    // escondidos, numa ordem que gira a cada quadro, para nenhuma linha perder sempre nos corredores cheios.
    var casas = new Int16Array(1), _b = [0, 0, 0, 0], _q = new Float32Array(16), giro = 0;
    function naLinha(l, s) {                 // posicao e sentido a s metros do comeco do tracado
      var ac = l.ac, lo = 0, hi = ac.length - 1, m, dx, dz, n, u;
      while (hi - lo > 1) { m = (lo + hi) >> 1; if (ac[m] <= s) { lo = m; } else { hi = m; } }
      dx = l.p[hi * 2] - l.p[lo * 2]; dz = l.p[hi * 2 + 1] - l.p[lo * 2 + 1]; n = Math.hypot(dx, dz) || 1; u = (s - ac[lo]) / n;
      _b[0] = l.p[lo * 2] + dx * u; _b[1] = l.p[lo * 2 + 1] + dz * u; _b[2] = dx / n; _b[3] = dz / n;
    }
    function quadro4(c, a, b, cc, d) {       // poe no caminho c o quadrilatero de 4 cantos de _q
      c.moveTo(_q[a], _q[a + 1]); c.lineTo(_q[b], _q[b + 1]); c.lineTo(_q[cc], _q[cc + 1]); c.lineTo(_q[d], _q[d + 1]); c.closePath();
    }
    var bx = 0, bz = 0, bux = 1, buz = 0, bvx = 0, bvz = 1;      // o onibus da vez: posicao, frente e lado
    function face(c, a1, w1, h1, a2, w2, h2, a3, w3, h3, a4, w4, h4) {   // quadrilatero no corpo do onibus (m)
      var o = proj(bx + a1 * bux + w1 * bvx, h1, bz + a1 * buz + w1 * bvz); c.moveTo(o[0], o[1]);
      o = proj(bx + a2 * bux + w2 * bvx, h2, bz + a2 * buz + w2 * bvz); c.lineTo(o[0], o[1]);
      o = proj(bx + a3 * bux + w3 * bvx, h3, bz + a3 * buz + w3 * bvz); c.lineTo(o[0], o[1]);
      o = proj(bx + a4 * bux + w4 * bvx, h4, bz + a4 * buz + w4 * bvz); c.lineTo(o[0], o[1]);
      c.closePath();
    }
    function tintas_() {
      return { sombra: new Path2D(), lat: new Path2D(), frente: new Path2D(), tras: new Path2D(), teto: new Path2D(),
               vidro: new Path2D(), faixa: new Path2D(), roda: new Path2D() };
    }
    function pinta(t, cor, alfa) {
      g.globalAlpha = alfa;
      g.fillStyle = "rgba(3,5,12,.55)"; g.fill(t.sombra);
      g.fillStyle = cor.tras; g.fill(t.tras);
      g.fillStyle = cor.frente; g.fill(t.frente);
      g.fillStyle = cor.lat; g.fill(t.lat);
      g.fillStyle = cor.faixa; g.fill(t.faixa);
      g.fillStyle = "#121A33"; g.fill(t.vidro);
      g.fillStyle = "#05070E"; g.fill(t.roda);
      g.fillStyle = cor.teto; g.fill(t.teto);
      g.globalAlpha = 1;
    }
    function desenhaOnibus(dt) {
      if (!frota.length || !window.Path2D) { return; }
      var zb = Math.min(3.2, Math.pow(dist0 / cam.dist, 0.6)), lpx = ONIBUS * Math.max(0.85, esc0) * zb, perto = lpx * 1.35;
      var lado = perto / 1.4143, cols = Math.ceil(W / lado) + 5, lins = Math.ceil(H / lado) + 5;
      if (casas.length < cols * lins) { casas = new Int16Array(cols * lins); } else { casas.fill(0); }
      var anda = (calmo || sobreBus >= 0) ? 0 : dt * (90 + 210 * Math.min(1, cam.dist / dist0));
      var kk = calmo ? 1 : 1 - Math.exp(-dt * 7), kv = calmo ? 1 : 1 - Math.exp(-dt * 9);
      var comum = tintas_(), luz = tintas_(), numeros = [], t;
      var i, j, b, l, o, k, v, livre, alvoE, m, a, w, h, x, z, ux, uz, n, q, d, S, Fr, px, acesa, o2, N = frota.length;
      var linhaSobre = sobreBus >= 0 && frota[sobreBus] ? frota[sobreBus].l : -1;
      function cabe(i, b, m) {               // a casa do onibus i esta livre num raio m? se sim, fica com ela
        var ci = Math.floor(b.sx / lado) + 2, cj = Math.floor(b.sy / lado) + 2, k, v, q;
        if (m) {
          for (k = -2; k <= 2; k++) {
            for (v = -2; v <= 2; v++) {
              q = casas[(cj + k) * cols + ci + v];
              if (q && Math.hypot(frota[q - 1].sx - b.sx, frota[q - 1].sy - b.sy) < m) { return false; }
            }
          }
        }
        casas[cj * cols + ci] = i + 1;
        return true;
      }
      for (i = 0; i < N; i++) {              // 1) todos andam e vao para a tela
        b = frota[i]; l = linhas[b.l];
        b.s += anda; if (b.s >= l.total) { b.s -= l.total; }
        naLinha(l, b.s); b.x = _b[0]; b.z = _b[1];
        b.ux += (_b[2] - b.ux) * kv; b.uz += (_b[3] - b.uz) * kv;
        o = proj(b.x, 0, b.z); b.sx = o[0]; b.sy = o[1]; b.d = o[2];
        b.ac = !!((focoL && focoL[b.l]) || b.l === linhaSobre);
        b.fora = b.sx < -40 || b.sx > W + 40 || b.sy < -40 || b.sy > H + 40;
        b.ok = false;
      }
      // 2) a vez: acesos, depois quem ja estava na tela, depois os escondidos a partir de um ponto que gira
      for (i = 0; i < N; i++) { b = frota[i]; if (b.ac && !b.fora) { b.ok = cabe(i, b, 0); } }
      for (i = 0; i < N; i++) { b = frota[i]; if (b.ve && !b.ac && !b.fora) { b.ok = cabe(i, b, perto); } }
      giro = N ? (giro + 7919) % N : 0;
      for (j = 0; j < N; j++) {
        i = (giro + j) % N; b = frota[i];
        if (!b.ve && !b.ac && !b.fora) { b.ok = cabe(i, b, perto * 1.18); }   // entrar pede um pouco mais de folga
      }
      for (i = 0; i < N; i++) {              // 3) desenha
        b = frota[i]; l = linhas[b.l]; livre = b.ok; acesa = b.ac;
        b.ve = livre;
        alvoE = livre ? Math.min(1, b.s / 500, (l.total - b.s) / 500) : 0;     // nasce e some nas pontas da linha
        b.e += (alvoE - b.e) * kk;
        b.r = lpx * b.e * 0.55;
        if (b.e < 0.08 || b.fora) { continue; }
        x = b.x; z = b.z; d = b.d; n = Math.hypot(b.ux, b.uz) || 1; ux = b.ux / n; uz = b.uz / n;
        px = lpx * b.e;                      // comprimento na tela (px)
        m = px * d / F; a = m / 2; w = m * 0.14; h = m * 0.28;
        bx = x; bz = z; bux = ux; buz = uz; bvx = -uz; bvz = ux;
        S = (bvx * sy_ + bvz * cy_ < 0) ? w : -w;       // o lado que a camera ve
        Fr = (ux * sy_ + uz * cy_ < 0) ? a : -a;        // a ponta que a camera ve: frente (+a) ou traseira (-a)
        t = acesa ? luz : comum;
        q = m * 0.1;
        face(t.sombra, a + q, w + q, 0, a + q, -w + q, 0, -a + q, -w + q, 0, -a + q, w + q, 0);
        face(t.lat, -a, S, 0, a, S, 0, a, S, h, -a, S, h);
        face(Fr > 0 ? t.frente : t.tras, Fr, -w, 0, Fr, w, 0, Fr, w, h, Fr, -w, h);
        face(t.teto, a, w, h, a, -w, h, -a, -w, h, -a, w, h);
        // janelas: uma faixa escura ao longo do lado; o para-brisa (ou o vidro de tras) na ponta
        face(t.vidro, -a * 0.86, S, h * 0.5, a * 0.9, S, h * 0.5, a * 0.9, S, h * 0.86, -a * 0.86, S, h * 0.86);
        if (Fr > 0) { face(t.vidro, Fr, -w * 0.84, h * 0.36, Fr, w * 0.84, h * 0.36, Fr, w * 0.84, h * 0.9, Fr, -w * 0.84, h * 0.9); }
        else { face(t.vidro, Fr, -w * 0.7, h * 0.56, Fr, w * 0.7, h * 0.56, Fr, w * 0.7, h * 0.86, Fr, -w * 0.7, h * 0.86); }
        if (px >= 9) {                       // a faixa da empresa e as rodas, quando o onibus ja tem tamanho
          face(t.faixa, -a, S, h * 0.24, a, S, h * 0.24, a, S, h * 0.36, -a, S, h * 0.36);
          face(t.roda, a * 0.5, S, 0, a * 0.72, S, 0, a * 0.72, S, h * 0.2, a * 0.5, S, h * 0.2);
          face(t.roda, -a * 0.72, S, 0, -a * 0.5, S, 0, -a * 0.5, S, h * 0.2, -a * 0.72, S, h * 0.2);
        }
        if (px >= 26) {                      // perto: o numero da linha no teto
          o = proj(x + a * 0.8 * ux, h, z + a * 0.8 * uz); k = o[0]; v = o[1];
          o2 = proj(x - a * 0.8 * ux, h, z - a * 0.8 * uz);
          numeros.push([(k + o2[0]) / 2, (v + o2[1]) / 2, Math.atan2(v - o2[1], k - o2[0]), Math.min(15, px * 0.3), l.cod, acesa]);
        }
      }
      if (linhaSobre >= 0 && !(focoL && focoL[linhaSobre])) {   // a linha do onibus apontado acende inteira
        g.lineJoin = "round"; g.lineCap = "round";
        g.beginPath(); caminho([linhas[linhaSobre].p], 0, false);
        g.globalCompositeOperation = "lighter";
        g.strokeStyle = "rgba(" + hex(cores.AMBAR) + ",.30)"; g.lineWidth = 8; g.stroke();
        g.globalCompositeOperation = "source-over";
        g.strokeStyle = cores.AMBAR; g.lineWidth = 2.2; g.stroke();
      }
      pinta(comum, BUS.comum, focoL ? 0.38 : sel ? 0.45 : 1);
      pinta(luz, BUS.luz, 1);
      if (numeros.length) {
        g.textAlign = "center"; g.textBaseline = "middle";
        for (i = 0; i < numeros.length; i++) {
          q = numeros[i]; k = q[2];
          if (k > Math.PI / 2) { k -= Math.PI; } else if (k < -Math.PI / 2) { k += Math.PI; }
          g.save(); g.translate(q[0], q[1]); g.rotate(k);
          g.globalAlpha = focoL && !q[5] ? 0.38 : 1;
          g.font = "700 " + q[3].toFixed(1) + "px Bahnschrift,'Archivo','Segoe UI',sans-serif";
          g.fillStyle = q[5] ? "#4A2A05" : "#1B2540"; g.fillText(q[4], 0, 0);
          g.restore();
        }
        g.globalAlpha = 1;
      }
    }

    function poeRotulos() {
      var i, o, v, m, lista = [];
      // o nome das regionais da lugar ao nome das ruas quando a cena aproxima
      var some = nomes.length ? Math.max(0, Math.min(1, (NOMES_ZOOM[0] + 0.25 - dist0 / cam.dist) / 0.45)) : 1;
      for (i = 0; i < marcos.length; i++) {
        m = marcos[i]; o = proj(m.x, 0, m.z);
        if (m.some !== some) { m.some = some; m.e.style.visibility = some ? "" : "hidden"; m.e.style.opacity = some < 1 ? some.toFixed(2) : ""; }
        m.e.style.transform = "translate(" + Math.round(o[0]) + "px," + Math.round(o[1] + 6) + "px) translate(-50%,0)";
      }
      var lados = [[], []], mg = 14 * esc0;
      for (i = 0; i < vias.length; i++) {
        v = vias[i];
        if (!v.med) { v.w = v.e.offsetWidth; v.h = v.e.offsetHeight; v.med = true; }
        if (!v.w) { continue; }                                      // etiqueta escondida
        o = proj(v.x, 0, v.z); v.bx = o[0]; v.by = o[1]; v.d = o[2];
        if (v.lado === undefined || Math.abs(v.bx - W / 2) > 40) { v.lado = v.bx < W / 2 ? 0 : 1; }   // folga: nao fica trocando de lado
        lados[v.lado].push(v);
      }
      lados.forEach(function (lista, lado) {                        // fora do mapa, uma embaixo da outra
        var topo = 58 * esc0, base = H - 58 * esc0, y = topo, n;
        lista.sort(function (a, b) { return a.by - b.by; });
        for (n = 0; n < lista.length; n++) {
          v = lista[n]; v.py = Math.max(y, Math.min(base - v.h, v.by - v.h / 2)); y = v.py + v.h + 8;
        }
        for (n = lista.length - 1, y = base; n >= 0; n--) {
          v = lista[n]; if (v.py + v.h > y) { v.py = y - v.h; } y = v.py - 8;
        }
        for (n = 0; n < lista.length; n++) {
          v = lista[n]; v.px = lado ? W - v.w - mg : mg;
          if (!sel || sel === v.k) {
            g.strokeStyle = "rgba(201,208,228,.55)"; g.lineWidth = 1;
            g.beginPath(); g.moveTo(lado ? v.px : v.px + v.w, v.py + v.h / 2); g.lineTo(v.bx, v.by); g.stroke();
            g.fillStyle = cores.TEXTO; g.beginPath(); g.arc(v.bx, v.by, 2.5, 0, 6.2832); g.fill();
          }
          v.e.style.transform = "translate(" + Math.round(v.px) + "px," + Math.round(v.py) + "px)";
        }
      });
      var naVia = sel && viaDe[sel];
      var postos = [];
      for (i = 0; i < pins.length; i++) {                           // pino que cairia em cima de outro some ate aproximar
        var p = pins[i], s = 10 * esc0, px = SX[p.i], py = ST[p.i] - s - 5, livre = true;
        for (var q = 0; q < postos.length; q++) { if (Math.hypot(px - postos[q][0], py - postos[q][1]) < s * 2.1) { livre = false; break; } }
        p.e.style.display = livre ? "" : "none";
        if (!livre) { continue; }
        postos.push([px, py]);
        p.e.style.transform = "translate(" + Math.round(px - s) + "px," + Math.round(py - s) + "px)";
        p.e.classList.toggle("fora", !!naVia && naVia.indexOf(p.i) < 0);
      }
      agulha.setAttribute("transform", "rotate(" + (-cam.yaw * 180 / Math.PI).toFixed(1) + " 17 17)");
    }

    var fixo = document.createElement("canvas"), fixoOk = false, chaveAntes = "";
    var antes = performance.now(), tempos = [0, 0, 0, 0, 0];   // chao, ruas, onibus, pontos e nomes, rotulos (ms somados)
    function passo(agora) {
      if (!vivo) { return; }
      requestAnimationFrame(passo);
      if (!visivel || document.hidden) { antes = agora; return; }
      quadro++;
      if (agora - ultimoToque > 1500 && agora - nasce > 2500 && quadro % 2) { return; }   // parado: metade dos quadros basta
      var dt = Math.min(0.1, (agora - antes) / 1000); antes = agora;
      desenha(agora, dt);
    }
    function desenha(agora, dt) {
      // Sozinha, a cena balanca devagar em volta da vista em que ficou: da vida sem tirar o norte de cima.
      if (girar && agora - ultimoToque > 7000 && !sel && sobre < 0 && sobreBus < 0) {
        if (!balanca) { balanca = true; yawBase = alvo.yaw; tBal = 0; }
        tBal += dt; alvo.yaw = yawBase + 0.30 * Math.sin(tBal * 0.2);
      } else { balanca = false; }
      var kk = 1 - Math.exp(-dt * 6);
      cam.tx += (alvo.tx - cam.tx) * kk; cam.tz += (alvo.tz - cam.tz) * kk; cam.yaw += (alvo.yaw - cam.yaw) * kk;
      cam.pitch += (alvo.pitch - cam.pitch) * kk; cam.dist += (alvo.dist - cam.dist) * kk;
      prepara();
      var zf = Math.max(0.85, Math.min(3.2, dist0 / cam.dist)) * Math.max(0.8, esc0);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Camera parada: chao, ruas, pontos e nomes nao mudam, entao o quadro pronto e guardado e so os onibus andam.
      var chave = [Math.round(cam.tx), Math.round(cam.tz), cam.yaw.toFixed(4), cam.pitch.toFixed(4), Math.round(cam.dist),
                   sel, sobre, N, W, H, dpr, focoVer].join(), parado = chave === chaveAntes && agora - nasce > 2600;
      chaveAntes = chave;
      var m0 = performance.now(), m1 = m0, m2 = m0, m3 = m0, m4;
      if (parado && fixoOk) {
        g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(fixo, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
        m3 = performance.now();
      } else {
        chao(); m1 = performance.now();
        desenhaRuas(zf); desenhaFoco(); m2 = performance.now();
        if (N) { desenhaPontos(agora); } desenhaNomes(); m3 = performance.now();
        fixoOk = false;
        if (parado) {
          fixo.width = tela.width; fixo.height = tela.height;
          fixo.getContext("2d").drawImage(tela, 0, 0); fixoOk = true;
        }
      }
      desenhaOnibus(dt); m4 = performance.now();
      poeRotulos();
      tempos[0] += m1 - m0; tempos[1] += m2 - m1; tempos[2] += m4 - m3; tempos[3] += m3 - m2; tempos[4] += performance.now() - m4;
    }

    // ---------- interacao ----------
    var dedos = {}, nDedos = 0, afasta = 0, moveu = false, ativo = false, sai = 0;
    function toque() { ultimoToque = performance.now(); }
    function zoom(f) { alvo.dist = Math.max(3500, Math.min(dist0 * 1.5, alvo.dist * f)); toque(); }
    function acha(mx, my) {                  // o ponto de onibus embaixo do cursor (o mais perto do meio)
      var melhor = -1, md = 1, i, dx, dy, r, q;
      for (i = 0; i < N; i++) {
        dx = mx - SX[i]; if (dx > 14 || dx < -14) { continue; }
        dy = (my - SB[i]) / sp_; r = Math.max(6, SW[i] + 3); q = (dx * dx + dy * dy) / (r * r);
        if (q < md && SW[i] > 0.3) { md = q; melhor = i; }
      }
      return melhor;
    }
    function achaBus(mx, my) {
      var melhor = -1, md = 1e9, i, b, d;
      for (i = 0; i < frota.length; i++) {
        b = frota[i]; if (b.e < 0.5) { continue; }
        d = Math.hypot(mx - b.sx, my - b.sy + b.r * 0.3);
        if (d < Math.max(7, b.r + 3) && d < md) { md = d; melhor = i; }
      }
      return melhor;
    }
    function achaRua(mx, my) {               // o nome de rua escrito embaixo do cursor
      var i, r, dx, dy, c, s_;
      for (i = ruaHits.length - 1; i >= 0; i--) {
        r = ruaHits[i]; dx = mx - r[0]; dy = my - r[1]; c = Math.cos(r[2]); s_ = Math.sin(r[2]);
        if (Math.abs(dx * c + dy * s_) < r[3] && Math.abs(-dx * s_ + dy * c) < r[4]) { return r[5]; }
      }
      return -1;
    }
    function oQueTem(mx, my) {               // onibus primeiro (esta por cima), depois o ponto, depois o nome da rua
      var i = achaBus(mx, my);
      if (i >= 0) { return ["linha", i]; }
      i = acha(mx, my);
      if (i >= 0) { return ["ponto", i]; }
      i = achaRua(mx, my);
      return i >= 0 ? ["rua", i] : null;
    }
    function aponta(mx, my) {
      var o = oQueTem(mx, my);
      sobreBus = o && o[0] === "linha" ? o[1] : -1;
      tela.style.cursor = o ? "pointer" : "";
      if (!o || o[0] === "ponto") { mostraDica(o ? o[1] : -1, mx, my); return; }
      sobre = -1;
      if (o[0] === "linha") {
        var l = linhas[frota[o[1]].l];
        dica.innerHTML = "<strong>Linha " + esc(l.cod) + "</strong>" + esc(l.nome) +
          "<small>clique para ver os horários que mais atrasam · o ônibus é ilustração do trajeto, não a posição real</small>";
      } else {
        dica.innerHTML = "<strong>" + esc(nomes[o[1]].t) + "</strong><small>clique para ver as linhas que passam aqui</small>";
      }
      poeDica(mx, my);
    }
    function clica(mx, my) {
      var o = oQueTem(mx, my);
      if (!o) { if (foco) { clicar(null, null); } return; }
      if (o[0] === "linha") { clicar("linha", linhas[frota[o[1]].l].cod); }
      else if (o[0] === "ponto") { clicar("ponto", String(pts[o[1]].id)); }
      else { clicar("rua", nomes[o[1]].t); }
    }
    function poeDica(mx, my) {
      var w = dica.offsetWidth, h = dica.offsetHeight;
      dica.style.transform = "translate(" + Math.round(Math.max(6, Math.min(W - w - 6, mx + 16))) + "px," +
        Math.round(Math.max(6, Math.min(H - h - 6, my - h - 12))) + "px)";
      dica.classList.add("ve");
    }
    function mostraDica(i, mx, my) {
      sobre = i;
      if (i < 0) { dica.classList.remove("ve"); return; }
      var p = pts[i];
      dica.innerHTML = "<strong>" + (p.pos ? p.pos + "º · " : "") + esc(p.nome) + "</strong>Espera extra: <b>+" + br(p.extra, 2) +
        "</b> min<br>Colados: <i>" + pct(p.colados) + "</i><br>" + br(p.horas, 0) + " h de serviço" +
        (p.linhas ? " · " + br(p.linhas, 0) + (p.linhas === 1 ? " linha" : " linhas") : "") +
        "<small>clique para ver as linhas e os horários</small>";
      poeDica(mx, my);
    }
    function local(e) { var r = tela.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; }
    tela.addEventListener("pointerdown", function (e) {
      dedos[e.pointerId] = local(e); nDedos = Object.keys(dedos).length; moveu = false; ativo = true; toque();
      try { tela.setPointerCapture(e.pointerId); } catch (x) { /* ponteiro ja solto */ }
      if (nDedos === 2) { var d = Object.keys(dedos).map(function (q) { return dedos[q]; }); afasta = Math.hypot(d[0][0] - d[1][0], d[0][1] - d[1][1]); }
      cx.classList.add("arrasta"); sobreBus = -1; mostraDica(-1);
    });
    tela.addEventListener("pointermove", function (e) {
      var p = local(e), a = dedos[e.pointerId];
      if (!a) { if (e.pointerType === "mouse") { aponta(p[0], p[1]); } return; }
      var dx = p[0] - a[0], dy = p[1] - a[1]; dedos[e.pointerId] = p; toque();
      if (Math.abs(dx) + Math.abs(dy) > 2) { moveu = true; }
      if (nDedos === 2) {
        var d = Object.keys(dedos).map(function (q) { return dedos[q]; }), n = Math.hypot(d[0][0] - d[1][0], d[0][1] - d[1][1]);
        if (afasta > 0 && n > 0) { zoom(afasta / n); } afasta = n; return;
      }
      if (e.shiftKey || e.buttons === 2) {                 // arrastar com Shift (ou botao direito) desloca o mapa
        var mpp = cam.dist / F;
        alvo.tx += (-dx * Math.cos(cam.yaw) + dy * Math.sin(cam.yaw) / Math.sin(cam.pitch)) * mpp;
        alvo.tz += (dx * Math.sin(cam.yaw) + dy * Math.cos(cam.yaw) / Math.sin(cam.pitch)) * mpp;
        return;
      }
      alvo.yaw -= dx * 0.006; alvo.pitch = Math.max(0.32, Math.min(1.35, alvo.pitch + dy * 0.005));
    });
    function solta(e) {
      var p = dedos[e.pointerId]; delete dedos[e.pointerId]; nDedos = Object.keys(dedos).length;
      if (!nDedos) { cx.classList.remove("arrasta"); }
      if (p && !moveu && e.type === "pointerup") {     // clique (ou toque) parado: escolhe o que esta embaixo
        if (e.pointerType !== "mouse") { aponta(p[0], p[1]); }
        clica(p[0], p[1]);
      }
    }
    tela.addEventListener("pointerup", solta); tela.addEventListener("pointercancel", solta);
    tela.addEventListener("pointerleave", function () { if (!nDedos) { sobreBus = -1; mostraDica(-1); } sai = performance.now(); });
    tela.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    tela.addEventListener("dblclick", function () { recentra(); });
    cx.addEventListener("wheel", function (e) {
      if (!op.rodaLivre && !(ativo && performance.now() - Math.max(sai, ultimoToque) < 4000)) { ativo = false; return; }
      e.preventDefault(); zoom(Math.exp(e.deltaY * 0.0012));
    }, { passive: false });
    cx.addEventListener("keydown", function (e) {
      var t = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, "+": 1, "=": 1, "-": 1, Escape: 1, "0": 1 };
      if (!t[e.key] || e.target.tagName === "INPUT") { return; }
      e.preventDefault(); toque();
      if (e.key === "ArrowLeft") { alvo.yaw += 0.18; } else if (e.key === "ArrowRight") { alvo.yaw -= 0.18; }
      else if (e.key === "ArrowUp") { alvo.pitch = Math.min(1.35, alvo.pitch + 0.08); }
      else if (e.key === "ArrowDown") { alvo.pitch = Math.max(0.32, alvo.pitch - 0.08); }
      else if (e.key === "-") { zoom(1.2); } else if (e.key === "Escape") { if (foco) { clicar(null, null); } else if (sel) { escolher(null, true); } }
      else if (e.key === "0") { recentra(); } else { zoom(1 / 1.2); }
    });
    function recentra() {
      alvo.yaw = YAW0; alvo.pitch = PITCH0; toque();
      if (sel) { escolher(sel, false); } else { alvo.tx = meioX; alvo.tz = meioZ; alvo.dist = dist0; }
    }
    function botao(txt, rotulo, fn) {
      var b = el("button", "", botoes); b.type = "button"; b.textContent = txt; b.title = rotulo; b.setAttribute("aria-label", rotulo);
      b.addEventListener("click", function () { fn(b); cx.focus({ preventScroll: true }); });
      return b;
    }
    botao("+", "Aproximar", function () { zoom(1 / 1.3); });
    botao("−", "Afastar", function () { zoom(1.3); });
    botao("⌂", "Voltar à vista inicial", recentra);
    var bg = botao(girar ? "❚❚" : "▶", "Movimento automático", function (b) { girar = !girar; ultimoToque = -1e9; b.textContent = girar ? "❚❚" : "▶"; });
    if (calmo) { bg.style.display = "none"; }

    var obs = null, olho = null;
    if (window.ResizeObserver) { obs = new ResizeObserver(mede); obs.observe(cx); } else { window.addEventListener("resize", mede); }
    if (window.IntersectionObserver) {
      olho = new IntersectionObserver(function (e) { visivel = e[0].isIntersecting; }); olho.observe(cx);
    }
    mede(); prepara(); requestAnimationFrame(passo);

    return {
      dados: dados,
      selecionar: function (k) { escolher(k && viaDe[k] ? k : null, false); },
      redimensionar: mede,
      foco: function (ligado) { cx.style.background = ligado ? cores.FUNDO : ""; },
      medir: function (n) {            // custo medio de um quadro em ms, total e por parte (diagnostico e harness)
        var a = performance.now(), i;
        tempos = [0, 0, 0, 0, 0];
        for (i = 0; i < n; i++) { quadro++; desenha(performance.now(), 0.016); }
        return { ms: (performance.now() - a) / n, partes: tempos.map(function (v) { return +(v / n).toFixed(2); }) };
      },
      destruir: function () { vivo = false; if (obs) { obs.disconnect(); } if (olho) { olho.disconnect(); } cx.remove(); }
    };
  }

  return { criar: criar };
})();
if (typeof module !== "undefined") { module.exports = RadarCidade; }
