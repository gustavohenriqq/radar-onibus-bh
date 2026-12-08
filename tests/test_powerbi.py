"""O PBIP versionado e exatamente o que powerbi/gerar_pbip.py gera.

Quem edita o TMDL ou um visual.json a mao (ou pelo Desktop, com Salvar) e
esquece de levar a mudanca para o gerador quebra este teste: na proxima
geracao a edicao sumiria. Python puro, sem banco e sem Desktop.
"""
import json
import re
import sys
from pathlib import Path

import pytest

PASTA = Path(__file__).resolve().parents[1] / "powerbi"
sys.path.insert(0, str(PASTA))

import modelo  # noqa: E402
import relatorio  # noqa: E402

DEFINICAO = PASTA / "Radar.SemanticModel" / "definition"
PAGINAS = PASTA / "Radar.Report" / "definition" / "pages"
# O endereco do Neon fica real na pasta local (filtro git_censura) e marcador no Git: compara sem ele.
SERVIDOR = re.compile(r'(expression ServidorPostgres = )"[^"]*"')


def sem_servidor(texto: str) -> str:
    return SERVIDOR.sub(r'\1"X"', texto)


def test_tmdl_versionado_e_o_gerado():
    gerados = modelo.arquivos_modelo("X", "neondb")
    no_disco = {p.relative_to(DEFINICAO).as_posix() for p in DEFINICAO.rglob("*.tmdl")}
    assert no_disco == set(gerados), "arquivo TMDL sobrando ou faltando: rode python -I powerbi/gerar_pbip.py"
    diferentes = [rel for rel, texto in gerados.items()
                  if sem_servidor((DEFINICAO / rel).read_text(encoding="utf-8")) != sem_servidor(texto)]
    assert not diferentes, f"TMDL diferente do gerador: {diferentes}"


@pytest.fixture(scope="module")
def paginas():
    return relatorio.construir()


def test_paginas_versionadas_sao_as_geradas(paginas):
    no_disco = {p.name for p in PAGINAS.iterdir() if p.is_dir()}
    assert no_disco == {pg.nome for pg in paginas}
    ordem = json.loads((PAGINAS / "pages.json").read_text(encoding="utf-8"))["pageOrder"]
    assert ordem == [pg.nome for pg in paginas]
    for pg in paginas:
        assert json.loads((PAGINAS / pg.nome / "page.json").read_text(encoding="utf-8")) == pg.json_pagina(), pg.nome


def test_visuais_versionados_sao_os_gerados(paginas):
    diferentes = []
    for pg in paginas:
        pasta = PAGINAS / pg.nome / "visuals"
        assert {p.name for p in pasta.iterdir()} == {v["name"] for v in pg.visuais}, pg.nome
        for v in pg.visuais:
            if json.loads((pasta / v["name"] / "visual.json").read_text(encoding="utf-8")) != v:
                diferentes.append(f"{pg.nome}/{v['name']}")
    assert not diferentes, f"visual.json diferente do gerador: {diferentes}"


# ---------------------------------------------------------------------------
# Pagina Cidade: a cena do visual proprio e a mesma do painel web
# ---------------------------------------------------------------------------
def test_cena_do_visual_e_a_do_painel_web():
    """powerbi/cidade/src leva copias de painel/cidade (empacotar.ps1 copia antes do pacote)."""
    fonte = PASTA.parent / "painel" / "cidade"
    for arq in ("cena.js", "geo.js"):
        assert (PASTA / "cidade" / "src" / arq).read_bytes() == (fonte / arq).read_bytes(), \
            f"{arq} diferente de painel/cidade: rode powershell -File powerbi/cidade/empacotar.ps1 e o gerar_pbip.py"


FOCO_JS = r"""
const g = require(process.argv[1]); const F = require(process.argv[2]);
const d = JSON.parse(require('fs').readFileSync(0, 'utf8'));
process.stdout.write(JSON.stringify({
  perto: d.casos.map(c => F.linhasPerto(g, c[0], c[1], c[2])),
  casa: d.ruas.map(r => { const f = F.casaRua(r); return d.nomes.map(n => f(n)); }),
  via: d.vias.map(v => F.ruaDaVia(g, v[0], v[1])),
  norm: d.nomes.map(n => F.normRua(n)) }));
"""


def test_foco_do_visual_segue_as_regras_do_painel_web():
    """foco.js (o que o clique na cena manda para o card) da as mesmas linhas do ponto, pontos da rua e rua da
    avenida que painel/paginas.py. Roda o foco.js no node: sem node, o teste e pulado."""
    import random
    import shutil
    import subprocess

    if not shutil.which("node"):
        pytest.skip("sem node")
    pd = pytest.importorskip("pandas")
    sys.path.insert(0, str(PASTA.parent))
    pg = pytest.importorskip("painel.paginas")
    g = pg.geo_cena()
    rnd = random.Random(7)
    casos = [[rnd.uniform(-20.03, -19.78), rnd.uniform(-44.05, -43.87), rnd.choice([0, 0, 3, 8, 15])]
             for _ in range(200)]
    ruas = [n[0] for n in g["nomes"]][:40]
    nomes = []
    for r in ruas:  # o nome do ponto: igual, com numero, por extenso com virgula, colado, em maiusculas
        nomes += [r, r + " 120", r.replace("Av. ", "Avenida ").replace("R. ", "Rua ") + ", 45", r + "x", r.upper() + " 7"]
    entrada = json.dumps({"casos": casos, "ruas": ruas, "nomes": nomes, "vias": pg.VIAS})
    saida = subprocess.run(["node", "-e", FOCO_JS, str(pg.GEO_JS), str(PASTA / "cidade" / "src" / "foco.js")],
                           input=entrada, capture_output=True, text=True, encoding="utf-8", check=True)
    js = json.loads(saida.stdout)
    assert js["perto"] == [pg.linhas_perto(a, b, m) for a, b, m in casos]
    assert sum(bool(x) for x in js["perto"]) > 50  # o sorteio cai em ruas com onibus, nao so no vazio
    assert js["casa"] == [[bool(v) for v in pg.casa_rua(pd.Series(nomes), r)] for r in ruas]
    assert js["via"] == [pg.rua_da_via(k) for k, _ in pg.VIAS]
    assert js["norm"] == [pg.norm_rua(n) for n in nomes]


def test_foco_cena_tem_toda_chave_que_o_visual_manda():
    """A tabela solta foco_cena traz as chaves fixas: linhas e ruas do geo.js e as avenidas."""
    dax = modelo.calc_foco()
    g = modelo.geo_cena()
    for chave in (f"L|{g['linhas'][0][0]}", f"R|{g['nomes'][-1][0]}", f"V|{modelo.VIAS[0][0]}"):
        assert modelo.dax_texto(chave) in dax
    for prefixo in ('"L|" & dim_linha[route_id]', '"P|" & fato_paradas[stop_id]', '"S|" & fato_paradas[stop_id]'):
        assert prefixo in dax
    assert "foco_cena" in modelo.TABELAS and not any("foco_cena" in de or "foco_cena" in para
                                                     for de, para, _ in modelo.RELACOES)


def test_cidade_e_a_primeira_pagina(paginas):
    assert relatorio.PAGINAS[0].chave == "cidade"
    ordem = json.loads((PAGINAS / "pages.json").read_text(encoding="utf-8"))
    assert ordem["pageOrder"][0] == ordem["activePageName"] == relatorio.nome_pagina("cidade") == paginas[0].nome
    # a cena e o visual proprio, e toda medida que ele pede existe no modelo
    cena = [v for v in paginas[0].visuais if v["visual"]["visualType"] == relatorio.CIDADE]
    assert len(cena) == 1
    pedidas = {p["projections"][0]["field"]["Measure"]["Property"]
               for papel, p in cena[0]["visual"]["query"]["queryState"].items() if papel != "ponto"}
    assert pedidas == {m for _, m in relatorio.CIDADE_PAPEIS} <= {m[0] for m in modelo.medidas()}


def test_visuais_proprios_registrados_no_relatorio():
    """Cada visual proprio tem pasta em CustomVisuals e pacote no report.json, com o guid do pbiviz.json dele."""
    pacotes = {p["name"]: p for p in json.loads(
        (PASTA / "Radar.Report" / "definition" / "report.json").read_text(encoding="utf-8"))["resourcePackages"]
        if p["type"] == "CustomVisual"}
    assert set(pacotes) == set(relatorio.PROPRIOS)
    for guid, pasta in relatorio.PROPRIOS.items():
        assert json.loads((PASTA / pasta / "pbiviz.json").read_text(encoding="utf-8"))["visual"]["guid"] == guid
        assert pacotes[guid]["items"] == [{"name": f"{guid}.pbiviz.json", "path": f"{guid}.pbiviz.json",
                                           "type": "CustomVisualMetadata"}]
        assert (PASTA / "Radar.Report" / "CustomVisuals" / guid / "resources" / f"{guid}.pbiviz.json").exists()


# ---------------------------------------------------------------------------
# Conferencia DAX x SQL (powerbi/conferencia/conferir.py): a parte que nao pede Desktop
# ---------------------------------------------------------------------------
@pytest.fixture(scope="module")
def conferir():
    import importlib.util
    spec = importlib.util.spec_from_file_location("conferir", PASTA / "conferencia" / "conferir.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_toda_metrica_do_sql_tem_medida_no_modelo(conferir):
    from painel.consultas import METRICAS
    nomes = {m[0] for m in modelo.medidas()}
    assert set(conferir.MEDIDAS) == set(METRICAS)
    assert set(conferir.MEDIDAS.values()) <= nomes


def test_casos_usam_so_filtros_conhecidos(conferir):
    casos = json.loads((PASTA / "conferencia" / "casos.json").read_text(encoding="utf-8"))["casos"]
    assert len({c["nome"] for c in casos}) == len(casos)
    for c in casos:
        assert set(c.get("agrupar", [])) <= set(conferir.COLUNAS), c["nome"]
        assert c.get("tipo_dia") in (None, "dia_util", "sabado", "domingo_feriado"), c["nome"]
        sql, params = conferir.sql_caso(c)
        assert c["de"] not in sql and params[0].isoformat() == c["de"]


def test_consulta_dax_filtra_e_pede_todas_as_medidas(conferir):
    q = conferir.consulta_dax({"nome": "x", "de": "2026-10-01", "ate": "2026-10-07", "tipo_dia": "sabado",
                               "alta_frequencia": False, "linhas": ['9"1'], "agrupar": ["route_id"]})
    assert q.startswith("EVALUATE\nSUMMARIZECOLUMNS (\n    dim_linha[route_id],")
    assert "DATE ( 2026, 10, 1 )" in q and "DATE ( 2026, 10, 7 )" in q
    assert 'TREATAS ( { "sabado" }, dim_tipo_dia[tipo_dia] )' in q
    assert 'TREATAS ( { "baixa" }, dim_frequencia[frequencia] )' in q
    assert 'TREATAS ( { "9""1" }, dim_linha[route_id] )' in q
    for m, medida in conferir.MEDIDAS.items():
        assert f'"{m}", [{medida}]' in q


def test_comparar_tolera_arredondamento_e_acusa_o_resto(conferir):
    caso = {"nome": "c", "agrupar": ["route_id"]}
    base = {m: 1.0 for m in conferir.MEDIDAS}
    sql = [{"route_id": "a", **base}, {"route_id": "b", **base}, {"route_id": "c", **base}]
    dax = [{"dim_linha[route_id]": "a", **{f"[{m}]": "1.0000000000001" for m in base}},
           {"dim_linha[route_id]": "b", **{f"[{m}]": "1" for m in base}, "[excesso_min]": "1.01"},
           {"dim_linha[route_id]": "d", **{f"[{m}]": "1" for m in base}}]
    n, erros = conferir.comparar(caso, dax, sql)
    assert n == 2 * len(base)
    assert erros == ["c: ('c',) so no SQL", "c: ('d',) so no DAX", "c: ('b',) excesso_min DAX=1.01 SQL=1.0"]
