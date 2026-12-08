"""Monta a pagina de teste do visual da cidade, fora do Power BI.

Junta o visual ja empacotado (.tmp/drop/visual.js e visual.css, gerados pelo empacotar.ps1) com um
host falso (applyJsonFilter e persistProperties simulados) e um dataView de mentira. Serve para ver
se o visual monta, desenha e emite o filtro sem abrir o Desktop.

DADO FALSO: as coordenadas sao as de powerbi/recursos/pontos.csv, mas nome, espera extra, colados,
horas, linhas e a avenida de cada ponto sao inventados aqui (sorteio com semente fixa). Nenhum numero
desta pagina e medida do projeto. A saida fica em .tmp/teste (fora do Git).

Uso: python -I powerbi/cidade/teste/montar.py
     Abrir powerbi/cidade/.tmp/teste/index.html. Opcoes depois do #, separadas por &:
       w=530&h=281   tamanho do visual (padrao: o painel a 46%, como no Desktop)
       auto          roda o roteiro de teste e escreve o resultado embaixo
       via           abre com a primeira avenida escolhida
       foco          abre no modo foco
       limpo         sem margem nem resultado do roteiro, para encaixar a pagina num iframe sobre a arte
"""
from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
VISUAL = AQUI.parent
POWERBI = VISUAL.parent
sys.path.insert(0, str(POWERBI))

from modelo import ESCALA  # noqa: E402

GUID = json.loads((VISUAL / "pbiviz.json").read_text(encoding="utf-8"))["visual"]["guid"]
# Avenidas de mentira: (chave, rotulo, dois extremos aproximados em lat/lon, quanto a via piora a espera)
AVENIDAS = [
    ("Cristiano Machado", "Av. Cristiano Machado", (-19.905, -43.931), (-19.825, -43.940), 1.9),
    ("Amazonas", "Av. Amazonas", (-19.920, -43.942), (-19.950, -44.020), 1.6),
    ("Antonio Carlos", "Av. Pres. Antônio Carlos", (-19.900, -43.946), (-19.840, -43.966), 1.5),
    ("Afonso Pena", "Av. Afonso Pena", (-19.915, -43.941), (-19.945, -43.920), 1.3),
    ("Contorno", "Av. do Contorno", (-19.931, -43.952), (-19.936, -43.924), 1.2),
    ("Raja Gabaglia", "Av. Raja Gabaglia", (-19.940, -43.955), (-19.976, -43.961), 1.1),
]


def distancia(lat: float, lon: float, a: tuple, b: tuple) -> float:
    """Distancia em metros do ponto ao segmento a-b (plano local, bom para poucos quilometros)."""
    kx, ky = 104_672.0, 110_574.0
    px, py = (lon - a[1]) * kx, (lat - a[0]) * ky
    vx, vy = (b[1] - a[1]) * kx, (b[0] - a[0]) * ky
    t = max(0.0, min(1.0, (px * vx + py * vy) / (vx * vx + vy * vy)))
    return math.hypot(px - t * vx, py - t * vy)


def cor(extra: float) -> str:
    for limite, hexa in ESCALA:
        if limite is None or extra < limite:
            return hexa
    return ESCALA[-1][1]


def dados_falsos() -> dict:
    sorteio = random.Random(20261208)
    linhas = []
    for linha in (POWERBI / "recursos" / "pontos.csv").read_text(encoding="utf-8").splitlines()[1:]:
        stop_id, lat, lon = linha.split(",")
        lat, lon = float(lat), float(lon)
        com_dado = sorteio.random() < 0.43  # perto da parte dos pontos com 25 h ou mais
        via = next(((k, rot, peso) for k, rot, a, b, peso in AVENIDAS if distancia(lat, lon, a, b) < 160), None)
        nome = f"{via[1]}, {sorteio.randint(10, 9900)}" if via else f"Rua inventada {sorteio.randint(1, 900)}, {sorteio.randint(10, 990)}"
        if not com_dado:
            # ponto sem 25 h: a medida de latitude vem em branco e o visual tem de deixar a linha de fora
            linhas.append(dict(id=stop_id, nome=None, lat=None, lon=None, extra=None, colados=sorteio.random() * 0.1,
                               horas=round(sorteio.uniform(0.5, 24), 1), linhas=1, volume=sorteio.random(), cor=None,
                               vias=None))
            continue
        centro = math.hypot((lat + 19.92) * 110.6, (lon + 43.94) * 104.7)  # km ate o centro
        extra = max(0.05, sorteio.lognormvariate(0.1, 0.55) * (via[2] if via else 1) * (1.25 if centro < 3 else 1))
        horas = round(sorteio.lognormvariate(5.2, 1.0) + 25, 1)
        linhas.append(dict(id=stop_id, nome=nome, lat=lat, lon=lon, extra=round(extra, 3),
                           colados=round(min(0.4, 0.03 + extra * 0.035 * sorteio.uniform(0.6, 1.4)), 4), horas=horas,
                           linhas=sorteio.randint(1, 14), volume=round(extra * horas, 2), cor=cor(extra),
                           vias=via[0] if via else None))
    validos = [p for p in linhas if p["lat"] is not None]
    vias = []
    for k, rot, *_ in AVENIDAS:
        g = [p for p in validos if p["vias"] == k]
        if g:
            h = sum(p["horas"] for p in g)
            vias.append((k, rot, sum(p["extra"] * p["horas"] for p in g) / h, sum(p["colados"] for p in g) / len(g), h))
    vias.sort(key=lambda v: (-v[2], v[1]))
    h = sum(p["horas"] for p in validos)
    rede = f'{len(validos)};{sum(p["extra"] * p["horas"] for p in validos) / h:.3f};17/10 a 13/11'
    resumo = "~".join([rede,
                       "|".join(f"{k};{rot};{e:.3f};{c:.4f};{hh:.1f}" for k, rot, e, c, hh in vias),
                       "|".join(f'{"" if lim is None else lim};{hexa}' for lim, hexa in ESCALA)])
    linhas.sort(key=lambda p: p["id"])
    for i, p in enumerate(linhas):  # o resumo so vem na linha do menor stop_id, como na medida
        p["resumo"] = resumo if i == 0 else None
    return dict(linhas=linhas, vias=[v[0] for v in vias])


PAGINA = """<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Teste do visual da cidade</title><style>
body { margin:0; background:#0A0E1C; font-family:'Segoe UI',sans-serif; }
#aviso { color:#FFB347; font:600 13px 'Segoe UI'; margin:12px 20px 0; letter-spacing:.06em; }
#host { position:relative; margin:12px 20px; overflow:hidden; }
#log { color:#C9D0E4; font:13px Consolas,monospace; margin:0 20px 20px; white-space:pre-wrap; }
__CSS__
</style></head><body>
<div id="aviso">DADO FALSO: valores inventados em teste/montar.py, só para ver o visual montar</div>
<div id="host"></div><div id="log"></div>
<script>window.powerbi = { visuals: { plugins: {} } };</script>
<script>__JS__</script>
<script>
const GUID = "__GUID__";
const D = __DADOS__;
const op = {};
location.hash.slice(1).split("&").filter(Boolean).forEach(s => { const [k, v] = s.split("="); op[k] = v === undefined ? true : v; });
const W = Number(op.w) || 530, H = Number(op.h) || 281;
const caixa = document.getElementById("host");
caixa.style.width = W + "px"; caixa.style.height = H + "px";
const log = m => { document.getElementById("log").textContent += m + "\\n"; };
window.addEventListener("error", e => log("ERRO " + e.message));

let filtros = [];
let foco = false;
const papeis = ["nome", "lat", "lon", "extra", "colados", "horas", "linhas", "volume", "cor", "vias", "resumo"];
const col = papel => ({ source: { roles: { [papel]: true }, displayName: papel }, values: D.linhas.map(l => l[papel]) });
function dataViews() {
  return [{ categorical: {
    categories: [{ source: { queryName: "fato_paradas.stop_id" }, values: D.linhas.map(l => l.id) }],
    values: papeis.map(col) } }];
}
const emitidos = [];
const host = {
  eventService: { renderingStarted() {}, renderingFinished() {}, renderingFailed(o, e) { log("FALHOU " + e); } },
  applyJsonFilter(f, objeto, propriedade, acao) {
    filtros = f ? [f] : [];
    emitidos.push(f);
    log("host: filtro " + (acao === 0 ? "merge" : "remove") + (f ? " em " + f.target.table + "[" + f.target.column + "] " +
      f.operator + " com " + f.values.length + " pontos" : ""));
    setTimeout(atualizar, 30);  // o host devolve o filtro no update seguinte
  },
  persistProperties(p) { log("host: persistProperties " + JSON.stringify(p)); },
};
const visual = powerbi.visuals.plugins[GUID].create({ element: caixa, host });
function atualizar(extra) {
  visual.update(Object.assign({ viewport: { width: W, height: H }, dataViews: dataViews(), jsonFilters: filtros,
    isInFocus: foco, type: 2 }, extra || {}));
}
atualizar();

const espera = ms => new Promise(r => setTimeout(r, ms));
const selo = () => (document.querySelector(".rc-sel") || {}).textContent || "";
const chips = () => Array.from(document.querySelectorAll(".rc-chip")).filter(c => c.offsetWidth > 0);
function tela() {
  const c = document.querySelector(".rc canvas"), g = c.getContext("2d");
  const px = g.getImageData(0, 0, c.width, c.height).data, cores = new Set();
  for (let i = 0; i < px.length; i += 4 * 97) cores.add(px[i] >> 4 << 8 | px[i + 1] >> 4 << 4 | px[i + 2] >> 4);
  return c.width + "x" + c.height + ", " + cores.size + " cores";
}
const idsDaVia = k => D.linhas.filter(l => l.lat !== null && l.vias === k).map(l => l.id);
const confere = (nome, ok, detalhe) => log((ok ? "ok   " : "FALHA ") + nome + (detalhe ? ": " + detalhe : ""));

async function roteiro() {
  await espera(1800);
  const validos = D.linhas.filter(l => l.lat !== null).length;
  confere("monta", !!document.querySelector(".cidade .rc"), W + "x" + H + ", " + D.linhas.length + " linhas no dataView, " + validos + " com latitude");
  confere("desenha", Number(tela().split(", ")[1].split(" ")[0]) > 20, tela());
  confere("etiquetas das avenidas", chips().length === Math.min(5, D.vias.length), chips().length + " visíveis de " + D.vias.length);
  confere("dez pontos numerados", document.querySelectorAll(".rc-pin").length === 10);
  confere("selo da rede", selo().indexOf("Rede inteira") === 0 && selo().indexOf(validos.toLocaleString("pt-BR")) > 0, selo());
  confere("legenda com a escala", document.querySelectorAll(".rc-leg .esc span").length === 10);
  confere("sem filtro ao abrir", emitidos.length === 0);

  chips()[0].click();
  confere("clique espera antes de filtrar", emitidos.length === 0);
  await espera(700);
  const f = emitidos[emitidos.length - 1];
  confere("clique emite o filtro", !!f && f.operator === "In" && f.filterType === 1 && f.target.column === "stop_id"
    && f.values.slice().sort().join() === idsDaVia(D.vias[0]).sort().join(), f ? f.values.length + " pontos de " + D.vias[0] : "");
  confere("selo da avenida", selo().indexOf("limpar") > 0, selo());

  const antes = emitidos.length;
  atualizar({ dataViews: [] });
  confere("dataView vazio não esvazia", chips().length > 0 && document.querySelectorAll(".rc-pin").length === 10 && emitidos.length === antes);

  document.querySelector(".rc-sel button").click();
  await espera(700);
  confere("limpar tira o filtro", emitidos[emitidos.length - 1] === null && filtros.length === 0 && selo().indexOf("Rede inteira") === 0);

  // filtro guardado pelo host (relatorio reaberto, indicador): a cena volta com a avenida escolhida
  filtros = [{ target: { table: "fato_paradas", column: "stop_id" }, operator: "In", values: idsDaVia(D.vias[1]) }];
  const n1 = emitidos.length;
  atualizar();
  await espera(200);
  confere("filtro guardado escolhe a avenida", selo().indexOf("limpar") > 0 && emitidos.length === n1, selo());

  // os pontos da avenida mudaram (outro tipo de dia): o visual reenvia o filtro com os pontos de agora
  filtros = [{ target: { table: "fato_paradas", column: "stop_id" }, operator: "In", values: idsDaVia(D.vias[1]).slice(3) }];
  atualizar();
  await espera(200);
  const g = emitidos[emitidos.length - 1];
  confere("filtro desatualizado é reenviado", emitidos.length === n1 + 1 && !!g && g.values.length === idsDaVia(D.vias[1]).length);

  // filtro de pontos que nao sao de avenida nenhuma: volta para a rede
  filtros = [{ target: { table: "fato_paradas", column: "stop_id" }, operator: "In", values: ["x1", "x2"] }];
  atualizar();
  await espera(200);
  confere("filtro sem avenida é removido", emitidos[emitidos.length - 1] === null && selo().indexOf("Rede inteira") === 0);

  foco = true; atualizar();
  await espera(200);
  const t = document.querySelector(".titulo-foco");
  confere("modo foco mostra o título", getComputedStyle(t).display !== "none", t.textContent);
  foco = false; atualizar();
  await espera(100);
  confere("fora do foco o título some", getComputedStyle(t).display === "none");
  log("FIM");
}

if (op.limpo) {
  caixa.style.margin = "0";
  document.getElementById("log").style.display = "none";
  const aviso = document.getElementById("aviso");
  aviso.style.cssText = "position:absolute;right:120px;bottom:2px;margin:0;z-index:9;font-size:11px";
  aviso.textContent = "DADO FALSO";
}
if (op.auto) roteiro();
if (op.via) setTimeout(() => chips()[0].click(), 1500);
if (op.foco) { foco = true; atualizar(); }
</script></body></html>
"""


def main() -> None:
    drop = VISUAL / ".tmp" / "drop"
    if not (drop / "visual.js").exists():
        sys.exit("Falta .tmp/drop/visual.js: rode powershell -File powerbi/cidade/empacotar.ps1")
    dados = dados_falsos()
    pagina = (PAGINA.replace("__CSS__", (drop / "visual.css").read_text(encoding="utf-8"))
              .replace("__JS__", (drop / "visual.js").read_text(encoding="utf-8").replace("</script", "<\\/script"))
              .replace("__GUID__", GUID)
              .replace("__DADOS__", json.dumps(dados, ensure_ascii=False, separators=(",", ":"))))
    saida = VISUAL / ".tmp" / "teste" / "index.html"
    saida.parent.mkdir(parents=True, exist_ok=True)
    saida.write_text(pagina, encoding="utf-8")
    validos = sum(1 for p in dados["linhas"] if p["lat"] is not None)
    print(f"{saida} ({saida.stat().st_size // 1024} KB): {len(dados['linhas'])} linhas, {validos} com dado falso, "
          f"{len(dados['vias'])} avenidas")


if __name__ == "__main__":
    main()
