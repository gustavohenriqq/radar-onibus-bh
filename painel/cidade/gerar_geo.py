"""Gera painel/cidade/geo.js: as ruas por onde os onibus passam, para a cena 3D da pagina Cidade.

Fonte: shapes.txt e trips.txt do GTFS estatico da BHTrans (o mesmo zip da Gold, em
~/radar/dados/gtfs_estatico/GTFSBHTRANS.zip na VM de processamento). O GTFS nao fica no repo.

    python painel/cidade/gerar_geo.py <shapes.txt ou .gz> <shape_rotas.csv> <routes.txt> <bhmap.json>
                                      [contorno_osm.json] [vias_osm.json]

shape_rotas.csv: route_id,direction_id,shape_id,viagens (contagem tirada do trips.txt).
routes.txt: o do GTFS, para o numero e o nome de cada linha.

bhmap.json: {"CAMADA": GeoJSON} com as camadas LIMITE_MUNICIPIO, REGIONAL, LAGOA_PAMPULHA e
PARQUES_MUNICIPAIS do BHMap (Prefeitura de BH), em EPSG:4326. O site recusa script, entao o
arquivo e baixado pelo navegador, com o BHMap aberto, uma camada por vez em
/v2/api/idebhgeo/wfs?service=WFS&version=2.0.0&request=GetFeature&typeName=ide_bhgeo:<CAMADA>
&outputFormat=application/json&srsName=EPSG:4326

contorno_osm.json (opcional): resposta do Overpass (out geom) com as vias de nome
"Avenida do Contorno" em BH. vias_osm.json (opcional): as vias com nome (trunk, primary,
secondary e tertiary) na caixa de BH, tambem do Overpass com out geom. Dado do OpenStreetMap
(ODbL): a cena da o credito na legenda.

O que sai (tudo em metros a partir do centro LAT0/LON0, em unidades de Q metros):
- ruas: trechos agrupados pelo numero de linhas que passam neles (PESOS), cada trecho como
  [x0, z0, dx1, dz1, ...]. x cresce para leste, z para norte.
- linhas: [numero, nome, onibus, tracado] de cada linha, da de mais viagens para a de menos. Os
  onibus pequenos da cena andam nesse tracado; "onibus" e quantos a linha ganha (pelas viagens
  e pelo comprimento). E ilustracao do trajeto, nao posicao real.
- nomes: [rotulo, classe, [x, z, angulo, ...], [numeros das linhas]] das ruas com onibus: onde
  escrever o nome quando a cena aproxima e as linhas que andam ao longo dela (na ordem de "linhas",
  pelas viagens). classe 0 = via principal, 1 = secundaria, 2 = terciaria. angulo em graus. Grafias
  do mesmo nome no OSM (Tereza/Teresa) viram uma so; nome que e so tipo e numero fica de fora.
- limite: o contorno do municipio. regionais: [nome, contorno] das 9 regionais. agua: a Lagoa
  da Pampulha. verde: os parques maiores. contorno: a Av. do Contorno. Contornos fechados no
  mesmo formato dos trechos de rua.
- marcos: [rotulo, x, z, tipo] dos nomes escritos no chao (tipo: reg, agua ou centro).
- centro e meia: o meio e a meia largura/altura do municipio, para a cena enquadrar a cidade.
- A cena (cena.js) so desenha: nenhuma conta do painel sai daqui.

Cada linha entra com um tracado por sentido (o de mais viagens). Uma grade de G metros diz
por onde ja passou tracado, para a mesma rua nao ser desenhada duas vezes, e quantas linhas
passam em cada lugar.
"""
from __future__ import annotations

import csv
import gzip
import io
import json
import math
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

LAT0, LON0 = -19.90, -43.96
MX = 111_320 * math.cos(math.radians(LAT0))  # metros por grau de longitude
MZ = 110_574                                   # metros por grau de latitude
G = 40          # grade (m)
Q = 5           # unidade de saida (m)
TOL = 12        # simplificacao das ruas (m)
TOL_LINHA = 20  # simplificacao do tracado em que os onibus andam (m)
VIAGENS_POR_ONIBUS, MAX_ONIBUS, M_POR_ONIBUS = 200, 5, 2500   # quantos onibus cada linha ganha na cena
CLASSE_VIA = {"trunk": 0, "primary": 0, "secondary": 1, "tertiary": 2}
PASSO_NOME = 900   # m: distancia minima entre duas escritas do mesmo nome de rua
# Linhas que passam numa rua: celula da rua (m), passo da amostra do tracado (m) e quanto a linha precisa andar
# nela: min(MIN_ANDA, PARTE_ANDA do comprimento da rua no OSM), com piso, porque cruzar a rua ja da ~75 m de celulas.
CEL_RUA, PASSO_LINHA, MIN_ANDA, PARTE_ANDA, PISO_ANDA = 25, 20, 250, 0.5, 120
SO_NUMERO = re.compile(r"^(Av\.|R\.|Rua|Avenida|Trevo|Viaduto|Al\.|Alameda|Tv\.|Travessa|Rod\.|Pç\.)\s*\d+$")
GRAFIA = {"avenida tito fulgencio": "Avenida Tito Fulgêncio"}  # onde o OSM tem mais trechos sem o acento certo
CURTO = [("Avenida ", "Av. "), ("Rua ", "R. "), ("Rodovia ", "Rod. "), ("Praça ", "Pç. "), ("Presidente ", "Pres. "),
         ("Professor ", "Prof. "), ("Professora ", "Profa. "), ("Doutor ", "Dr. "), ("Engenheiro ", "Eng. "),
         ("Coronel ", "Cel. "), ("General ", "Gen. "), ("Desembargador ", "Des. "), ("Senador ", "Sen. "),
         ("Deputado ", "Dep. "), ("Vereador ", "Ver. "), ("Padre ", "Pe. "), ("Nossa Senhora ", "N. Sra. ")]
MIN_PEDACO, MAX_PEDACO = 80, 900  # tamanho de cada trecho de rua (m)
PESOS = [1, 2, 4, 8, 16]  # limite de baixo de cada faixa de "linhas no trecho"
TOL_MAPA = 18   # simplificacao do limite, das regionais, da lagoa e dos parques (m)
REGIONAIS = {"BA": "Barreiro", "CS": "Centro-Sul", "LE": "Leste", "NE": "Nordeste", "NO": "Noroeste",
             "NT": "Norte", "OE": "Oeste", "PA": "Pampulha", "VN": "Venda Nova"}
SIGLA_CENTRO = "HC"            # o Hipercentro so da o lugar do nome "Centro"
AGUA_MIN, VERDE_MIN = 20_000, 150_000   # m2: pedaco de lagoa e parque menores que isso ficam de fora
PRACA_SETE = (-19.9191, -43.9386)
RAIO_CONTORNO = 2600           # m: "Avenida do Contorno" mais longe que isso do centro e outra rua
VIA_CONTORNO = {"primary", "trunk", "secondary", "primary_link", "trunk_link"}
SAIDA = Path(__file__).with_name("geo.js")


def metros(lat: float, lon: float) -> tuple[float, float]:
    return (lon - LON0) * MX, (lat - LAT0) * MZ


def faixa(n: int) -> int:
    return max(i for i, p in enumerate(PESOS) if n >= p)


def ler_tracados(caminho: Path, escolhidos: dict[str, str]) -> dict[str, list[tuple[float, float]]]:
    abrir = gzip.open if caminho.suffix == ".gz" else open
    pts: dict[str, list[tuple[int, float, float]]] = defaultdict(list)
    with abrir(caminho, "rt", encoding="utf-8-sig", newline="") as f:
        for r in csv.DictReader(f):
            if r["shape_id"] in escolhidos:
                pts[r["shape_id"]].append((int(r["shape_pt_sequence"]), float(r["shape_pt_lat"]),
                                           float(r["shape_pt_lon"])))
    return {s: [metros(la, lo) for _, la, lo in sorted(p)] for s, p in pts.items()}


def passos(tracado: list[tuple[float, float]]):
    """Pontos do tracado a cada G/3 metros, no maximo."""
    for (x0, z0), (x1, z1) in zip(tracado, tracado[1:]):
        n = max(1, int(math.hypot(x1 - x0, z1 - z0) / (G / 3)))
        for i in range(n):
            yield x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n
    yield tracado[-1]


def celula(x: float, z: float) -> tuple[int, int]:
    return round(x / G), round(z / G)


def simplificar(p: list[tuple[float, float]], tol: float) -> list[tuple[float, float]]:
    """Douglas-Peucker sem recursao."""
    if len(p) < 3:
        return p
    fica = [False] * len(p)
    fica[0] = fica[-1] = True
    pilha = [(0, len(p) - 1)]
    while pilha:
        a, b = pilha.pop()
        (ax, az), (bx, bz) = p[a], p[b]
        dx, dz = bx - ax, bz - az
        comp = math.hypot(dx, dz) or 1e-9
        pior, k = 0.0, -1
        for i in range(a + 1, b):
            d = abs((p[i][0] - ax) * dz - (p[i][1] - az) * dx) / comp
            if d > pior:
                pior, k = d, i
        if pior > tol:
            fica[k] = True
            pilha += [(a, k), (k, b)]
    return [q for q, f in zip(p, fica) if f]


def aneis(geom: dict) -> list[list[tuple[float, float]]]:
    """Os contornos de fora de um Polygon ou MultiPolygon, em metros."""
    pols = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    return [[metros(la, lo) for lo, la, *_ in pol[0]] for pol in pols]


def area(p: list[tuple[float, float]]) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(p, p[1:]))) / 2


def meio(p: list[tuple[float, float]]) -> tuple[float, float]:
    """Centro de massa do poligono."""
    s = cx = cz = 0.0
    for (ax, az), (bx, bz) in zip(p, p[1:]):
        k = ax * bz - bx * az
        s += k
        cx += (ax + bx) * k
        cz += (az + bz) * k
    return cx / (3 * s), cz / (3 * s)


def fechado(p: list[tuple[float, float]], tol: float) -> list[int] | None:
    """Contorno fechado simplificado: corta no ponto mais longe do comeco e simplifica as duas metades."""
    if p[0] != p[-1]:
        p = p + [p[0]]
    k = max(range(len(p)), key=lambda i: math.hypot(p[i][0] - p[0][0], p[i][1] - p[0][1]))
    q = simplificar(p[:k + 1], tol)[:-1] + simplificar(p[k:], tol)
    return plano(q) if len(q) >= 4 else None


def mapa(bhmap: Path, osm: Path | None) -> dict:
    d = json.loads(bhmap.read_text(encoding="utf-8"))
    limite = max((a for f in d["LIMITE_MUNICIPIO"]["features"] for a in aneis(f["geometry"])), key=area)
    xs, zs = [x for x, _ in limite], [z for _, z in limite]
    saida = {"limite": [fechado(limite, TOL_MAPA)],
             "centro": [round((min(xs) + max(xs)) / 2), round((min(zs) + max(zs)) / 2)],
             "meia": [round((max(xs) - min(xs)) / 2), round((max(zs) - min(zs)) / 2)],
             "area_km2": round(area(limite) / 1e6, 1), "regionais": [], "marcos": []}
    centro = None
    for f in sorted(d["REGIONAL"]["features"], key=lambda f: f["properties"]["SIGLA"]):
        sigla, maior = f["properties"]["SIGLA"], max(aneis(f["geometry"]), key=area)
        if sigla == SIGLA_CENTRO:
            centro = meio(maior)
        elif sigla in REGIONAIS:
            saida["regionais"].append([REGIONAIS[sigla], fechado(maior, TOL_MAPA)])
            saida["marcos"].append([REGIONAIS[sigla], round(meio(maior)[0] / Q), round(meio(maior)[1] / Q), "reg"])
    if len(saida["regionais"]) != len(REGIONAIS) or centro is None:
        sys.exit("Faltou regional no arquivo do BHMap")
    agua = sorted((a for f in d["LAGOA_PAMPULHA"]["features"] for a in aneis(f["geometry"]) if area(a) >= AGUA_MIN),
                  key=area, reverse=True)
    saida["agua"] = [q for q in (fechado(a, TOL_MAPA / 2) for a in agua) if q]
    saida["marcos"].append(["Lagoa da Pampulha", round(meio(agua[0])[0] / Q), round(meio(agua[0])[1] / Q), "agua"])
    saida["marcos"].append(["Centro", round(centro[0] / Q), round(centro[1] / Q), "centro"])
    verde = [a for f in d["PARQUES_MUNICIPAIS"]["features"] for a in aneis(f["geometry"]) if area(a) >= VERDE_MIN]
    saida["verde"] = [q for q in (fechado(a, TOL_MAPA) for a in sorted(verde, key=area, reverse=True)) if q]
    saida["contorno"] = []
    if osm:
        cx, cz = metros(*PRACA_SETE)
        for e in json.loads(osm.read_text(encoding="utf-8"))["elements"]:
            if e["type"] != "way" or e.get("tags", {}).get("name") != "Avenida do Contorno" \
                    or e["tags"].get("highway") not in VIA_CONTORNO:
                continue
            p = [metros(g["lat"], g["lon"]) for g in e["geometry"]]
            if all(math.hypot(x - cx, z - cz) <= RAIO_CONTORNO for x, z in p):
                q = plano(simplificar(p, TOL / 2))
                if q:
                    saida["contorno"].append(q)
    return saida


def chave_nome(nome: str) -> str:
    """Chave que junta grafias do mesmo nome: sem acento, minuscula, z vira s, espacos simples."""
    s = unicodedata.normalize("NFKD", nome).encode("ascii", "ignore").decode().lower().replace("z", "s")
    return re.sub(r"\s+", " ", s).strip()


def abreviar(nome: str) -> str:
    for longo, curto in CURTO:
        nome = nome.replace(longo, curto)
    return nome


def grafia(contagem: Counter, palavras: Counter) -> str:
    """A grafia de mais trechos no OSM; no empate, a de palavras mais comuns no OSM inteiro (Antônio, Félix)."""
    def nota(n: str) -> tuple:
        return contagem[n], sum(palavras[p] for p in n.split()), n
    escolhida = max(contagem, key=nota)
    return GRAFIA.get(chave_nome(escolhida), escolhida)


def amostras(p: list[tuple[float, float]], passo: float):
    """(x, z, metros do trecho) a cada `passo` metros, no maximo, ao longo da polilinha."""
    for (x0, z0), (x1, z1) in zip(p, p[1:]):
        d = math.hypot(x1 - x0, z1 - z0)
        n = max(1, math.ceil(d / passo))
        for i in range(n):
            yield x0 + (x1 - x0) * i / n, z0 + (z1 - z0) * i / n, d / n


def linhas_da_rua(vias: dict[str, list[list[tuple[float, float]]]],
                  tracados_da_linha: dict[str, list[list[tuple[float, float]]]]) -> dict[str, list[str]]:
    """Linhas que andam ao longo de cada rua (nao so cruzam): a rua vira celulas de CEL_RUA metros (com as
    vizinhas, que juntam as duas pistas), o tracado de cada sentido e amostrado a cada PASSO_LINHA metros, e a
    linha passa se percorre na rua ao menos min(MIN_ANDA, PARTE_ANDA do comprimento da rua), com piso de PISO_ANDA."""
    def cel(x: float, z: float) -> tuple[int, int]:
        return math.floor(x / CEL_RUA), math.floor(z / CEL_RUA)

    na_celula: dict[tuple, set[str]] = defaultdict(set)
    limite: dict[str, float] = {}
    for k, partes in vias.items():
        meu = {cel(x, z) for p in partes for x, z, _ in amostras(p, CEL_RUA / 2)}
        for cx, cz in meu:
            for i in (-1, 0, 1):
                for j in (-1, 0, 1):
                    na_celula[(cx + i, cz + j)].add(k)
        limite[k] = max(PISO_ANDA, min(MIN_ANDA, PARTE_ANDA * sum(comprimento(p) for p in partes)))
    saida: dict[str, list[str]] = defaultdict(list)
    for numero, tracados in tracados_da_linha.items():  # na ordem das viagens
        melhor: dict[str, float] = defaultdict(float)
        for t in tracados:
            anda: dict[str, float] = defaultdict(float)
            for x, z, d in amostras(t, PASSO_LINHA):
                for k in na_celula.get(cel(x, z), ()):
                    anda[k] += d
            for k, m in anda.items():
                melhor[k] = max(melhor[k], m)
        for k, m in melhor.items():
            if m >= limite[k]:
                saida[k].append(numero)
    return saida


def nomes_de_rua(osm: Path, com_onibus: set[tuple], tracados_da_linha: dict[str, list[list[tuple[float, float]]]]) -> list:
    """Onde escrever o nome de cada rua (o meio de cada via do OSM que cai numa rua com onibus) e as linhas que
    passam nela. Grafias do mesmo nome viram uma so; nome que e so tipo e numero (R. 726) fica de fora."""
    por_nome: dict[str, list[tuple[int, float, float, float]]] = defaultdict(list)
    vias: dict[str, list[list[tuple[float, float]]]] = defaultdict(list)
    contagem: dict[str, Counter] = defaultdict(Counter)
    palavras: Counter = Counter()
    for e in json.loads(osm.read_text(encoding="utf-8"))["elements"]:
        tags = e.get("tags", {})
        if e["type"] != "way" or not tags.get("name") or tags.get("highway") not in CLASSE_VIA:
            continue
        nome = tags["name"].strip()
        if SO_NUMERO.match(abreviar(nome)):
            continue
        k = chave_nome(nome)
        contagem[k][nome] += 1
        palavras.update(nome.split())
        p = [metros(g["lat"], g["lon"]) for g in e["geometry"]]
        vias[k].append(p)
        total, anda = comprimento(p), 0.0
        if total < 60:
            continue
        for (ax, az), (bx, bz) in zip(p, p[1:]):
            d = math.hypot(bx - ax, bz - az)
            if d and anda + d >= total / 2:
                u = (total / 2 - anda) / d
                x, z = ax + (bx - ax) * u, az + (bz - az) * u
                if celula(x, z) in com_onibus:
                    por_nome[k].append((CLASSE_VIA[tags["highway"]], x, z,
                                        math.degrees(math.atan2(bz - az, bx - ax)) % 180))
                break
            anda += d
    passam = linhas_da_rua({k: vias[k] for k in por_nome}, tracados_da_linha)
    saida = []
    for k, pts in por_nome.items():
        fica: list[tuple[float, float, float]] = []
        for _, x, z, a in sorted(pts):
            if all(math.hypot(x - fx, z - fz) >= PASSO_NOME for fx, fz, _ in fica):
                fica.append((x, z, a))
        classe = sorted(c for c, *_ in pts)[len(pts) // 2]
        saida.append([abreviar(grafia(contagem[k], palavras)), classe,
                      [v for x, z, a in fica for v in (round(x / Q), round(z / Q), round(a))], passam.get(k, [])])
    return sorted(saida, key=lambda n: (n[1], -len(n[2]), n[0]))


def comprimento(p: list[tuple[float, float]]) -> float:
    return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(p, p[1:]))


def plano(p: list[tuple[float, float]]) -> list[int] | None:
    q = [(round(x / Q), round(z / Q)) for x, z in p]
    q = [q[0]] + [b for a, b in zip(q, q[1:]) if b != a]
    if len(q) < 2:
        return None
    saida = [q[0][0], q[0][1]]
    for (ax, az), (bx, bz) in zip(q, q[1:]):
        saida += [bx - ax, bz - az]
    return saida


def main() -> None:
    shapes, rotas = Path(sys.argv[1]), Path(sys.argv[2])
    ficha = {r["route_id"]: (r["route_short_name"].strip(), r["route_long_name"].strip())
             for r in csv.DictReader(io.open(sys.argv[3], encoding="utf-8-sig"))}
    viagens_linha: dict[str, int] = defaultdict(int)
    for r in csv.DictReader(io.open(rotas, encoding="utf-8")):
        viagens_linha[r["route_id"]] += int(r["viagens"])
    melhor: dict[tuple[str, str], tuple[int, str]] = {}
    for r in csv.DictReader(io.open(rotas, encoding="utf-8")):
        k, v = (r["route_id"], r["direction_id"]), (int(r["viagens"]), r["shape_id"])
        if r["shape_id"] and (k not in melhor or v > melhor[k]):
            melhor[k] = v
    escolhidos = {s: k[0] for k, (_, s) in melhor.items()}
    viagens = {s: n for n, s in melhor.values()}
    tracados = ler_tracados(shapes, escolhidos)

    linhas_na_celula: dict[tuple, set[str]] = defaultdict(set)
    for s, t in tracados.items():
        for x, z in passos(t):
            linhas_na_celula[celula(x, z)].add(escolhidos[s])

    # Ruas: cada tracado so desenha o pedaco que nenhum tracado anterior cobriu (com uma celula
    # de folga, que junta as duas pistas da avenida). Os de mais viagens vem primeiro.
    coberto: set[tuple] = set()
    ruas: list[list[list[int]]] = [[] for _ in PESOS]
    n_pontos, metros_total = 0, 0.0

    def fecha(pedaco: list[tuple[float, float]]) -> None:
        nonlocal n_pontos, metros_total
        if comprimento(pedaco) < MIN_PEDACO:
            return
        meio = sorted(len(linhas_na_celula[celula(x, z)]) for x, z in pedaco)[len(pedaco) // 2]
        q = plano(simplificar(pedaco, TOL))
        if q:
            ruas[faixa(meio)].append(q)
            n_pontos += len(q) // 2
            metros_total += comprimento(pedaco)

    for s in sorted(tracados, key=lambda s: (-viagens[s], s)):
        meu: set[tuple] = set()
        pedaco: list[tuple[float, float]] = []
        for x, z in passos(tracados[s]):
            c = celula(x, z)
            meu.add(c)
            if c in coberto:
                if pedaco:
                    fecha(pedaco + [(x, z)])
                pedaco = []
            else:
                pedaco.append((x, z))
                if comprimento(pedaco[-2:]) and len(pedaco) > MAX_PEDACO / (G / 3):
                    fecha(pedaco)
                    pedaco = pedaco[-1:]
        if pedaco:
            fecha(pedaco)
        coberto |= {(cx + i, cz + j) for cx, cz in meu for i in (-1, 0, 1) for j in (-1, 0, 1)}

    # Linhas: o tracado de mais viagens de cada uma, para os onibus da cena andarem.
    por_linha: dict[str, tuple[int, str]] = {}
    for s in tracados:
        if escolhidos[s] not in por_linha or (viagens[s], s) > por_linha[escolhidos[s]]:
            por_linha[escolhidos[s]] = (viagens[s], s)
    linhas = []
    tracados_da_linha: dict[str, list[list[tuple[float, float]]]] = {}  # numero -> tracado de cada sentido
    for rota, (_, s) in sorted(por_linha.items(), key=lambda kv: (-viagens_linha[kv[0]], kv[0])):
        q = plano(simplificar(tracados[s], TOL_LINHA))
        cabem = int(comprimento(tracados[s]) / M_POR_ONIBUS)
        if q and cabem:
            numero, nome = ficha.get(rota, (rota, ""))
            linhas.append([numero, nome, min(cabem, MAX_ONIBUS, max(1, round(viagens_linha[rota] / VIAGENS_POR_ONIBUS))), q])
            tracados_da_linha[numero] = [tracados[x] for x in sorted(tracados) if escolhidos[x] == rota]

    xs = [x for t in tracados.values() for x, _ in t]
    zs = [z for t in tracados.values() for _, z in t]
    geo = {"lat0": LAT0, "lon0": LON0, "mx": round(MX, 2), "mz": MZ, "q": Q, "pesos": PESOS,
           "caixa": [round(min(xs)), round(min(zs)), round(max(xs)), round(max(zs))],
           "ruas": ruas, "linhas": linhas}
    geo.update(mapa(Path(sys.argv[4]), Path(sys.argv[5]) if len(sys.argv) > 5 else None))
    geo["nomes"] = nomes_de_rua(Path(sys.argv[6]), coberto, tracados_da_linha) if len(sys.argv) > 6 else []
    texto = json.dumps(geo, separators=(",", ":"), ensure_ascii=False)
    SAIDA.write_text(
        "// Gerado por painel/cidade/gerar_geo.py a partir do GTFS da BHTrans. Nao editar a mao.\n"
        f"var RADAR_GEO = {texto};\n"
        "if (typeof module !== \"undefined\") { module.exports = RADAR_GEO; }\n", encoding="utf-8", newline="\n")
    print(f"{len(tracados)} tracados de {len(set(escolhidos.values()))} linhas, {metros_total / 1000:.0f} km de ruas, "
          f"{sum(len(r) for r in ruas)} trechos {[len(r) for r in ruas]}, {n_pontos} pontos, "
          f"{len(linhas)} linhas com {sum(l[2] for l in linhas)} onibus em {sum(len(l[3]) for l in linhas) // 2} pontos, "
          f"{len(geo['nomes'])} nomes de rua em {sum(len(n[2]) for n in geo['nomes']) // 3} lugares "
          f"{[sum(1 for n in geo['nomes'] if n[1] == c) for c in (0, 1, 2)]}, {SAIDA.stat().st_size / 1024:.0f} KB, caixa {geo['caixa']}")
    print("principais:", [n[0] for n in geo["nomes"][:25]])
    nl = sorted(len(n[3]) for n in geo["nomes"])
    print(f"linhas por rua: mediana {nl[len(nl) // 2]}, maximo {nl[-1]}, ruas sem linha {nl.count(0)}; "
          + ", ".join(f"{n[0]} {len(n[3])}" for n in geo["nomes"] if n[0] in ("Av. Afonso Pena", "Av. Amazonas",
                                                                              "Av. Cristiano Machado")))
    print(f"municipio {geo['area_km2']} km2 em {len(geo['limite'][0]) // 2} pontos, centro {geo['centro']}, meia {geo['meia']}, "
          f"regionais {[(n, len(q) // 2) for n, q in geo['regionais']]}, agua {[len(q) // 2 for q in geo['agua']]}, "
          f"verde {[len(q) // 2 for q in geo['verde']]}, contorno {len(geo['contorno'])} trechos, marcos {geo['marcos']}")


if __name__ == "__main__":
    main()
