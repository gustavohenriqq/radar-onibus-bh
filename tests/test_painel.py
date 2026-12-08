"""Consultas e conciliacao do painel. Python puro: o banco nao entra aqui."""
from datetime import date

import pytest

from painel.conciliar import comparar
from painel.consultas import METRICAS, filtro, sql_metricas


def test_filtro_passa_valores_por_parametro():
    onde, params = filtro(date(2026, 10, 1), date(2026, 10, 7), "dia_util", True, ["9105"])
    assert "9105" not in onde and "dia_util" not in onde
    assert params == [date(2026, 10, 1), date(2026, 10, 7), "dia_util", True, ["9105"]]
    assert filtro(date(2026, 10, 1), date(2026, 10, 7))[1] == [date(2026, 10, 1), date(2026, 10, 7)]


def test_sql_recusa_chave_fora_da_lista():
    with pytest.raises(ValueError):
        sql_metricas(["route_id; drop table x"], "true")


def test_sql_tem_todas_as_metricas_da_analise():
    sql = sql_metricas(["route_id"], "true")
    for m in METRICAS:
        assert f" as {m}" in sql
    assert sql.endswith("group by route_id order by route_id")


def test_comparar_tolera_meia_casa_e_acusa_o_resto():
    exp = [{"k": "a", "x": "1.234"}, {"k": "b", "x": "2.000"}, {"k": "c", "x": ""}]
    obt = [{"k": "a", "x": 1.2344}, {"k": "b", "x": 2.0006}, {"k": "c", "x": None}, {"k": "d", "x": 1.0}]
    erros = comparar("t", exp, obt, ["k"], [("x", 3)])
    assert erros == ["t ('d',): so no banco", "t ('b',) x: CSV 2.000, banco 2.0006"]


def test_csv_vazio_e_falha():
    assert comparar("t", [], [{"k": "a"}], ["k"], []) == ["t: CSV vazio"]


def test_filtro_paradas_sem_datas_e_por_parametro():
    from painel.consultas import filtro_paradas
    onde, params = filtro_paradas("sabado", False)
    assert "data_bh" not in onde and "sabado" not in onde
    assert params == ["sabado", False]
    assert filtro_paradas() == ("true", [])


def test_sql_paradas_e_hist_usam_as_mesmas_metricas():
    from painel.consultas import sql_hist, sql_paradas
    sql = sql_paradas("true")
    for m in METRICAS:
        assert f" as {m}" in sql
    assert "from radar.paradas_28d" in sql and sql.endswith("having sum(soma) / 3600 >= %s")
    assert sql_hist("true").startswith("select classe, sum(headways)")


def test_formato_brasileiro():
    import numpy as np

    from painel.formato import br, data_br, pct
    assert br(1234567.891, 2) == "1.234.567,89"
    assert pct(0.12345) == "12,3%"
    assert br(None) == "sem dado" and pct(float("nan")) == "sem dado" and br(np.float64("nan")) == "sem dado"
    assert data_br(date(2026, 11, 9)) == "09/11/2026"


def test_sql_somas_recusa_chave_fora_da_lista_e_agrupa_dia_da_semana():
    from painel.consultas import sql_somas
    with pytest.raises(ValueError):
        sql_somas(["stop_name; drop table x"], "true")
    sql = sql_somas(["route_id", "dia_semana"], "true")
    assert "extract(isodow from data_bh)::int as dia_semana" in sql
    assert sql.endswith("group by route_id, extract(isodow from data_bh)::int")


def test_metricas_em_pandas_repetem_as_formulas_do_sql():
    import pandas as pd
    from painel.consultas import SOMAS, agrega, total
    df = pd.DataFrame([dict(zip(SOMAS, v)) | {"k": k} for k, v in [
        ("a", [1, 10, 6000, 4.2e5, 1.8e5, 2, 1, 4e4, 1, 0, 1, 900]),
        ("b", [2, 30, 18000, 1.5e6, 9.0e5, 3, 0, 2e5, 2, 1, 0, 3000])]])
    t = total(df)
    assert t["excesso_min"] == pytest.approx((1.8e5 + 9.0e5) / 2 / 24000 / 60)
    assert t["regular_min"] == pytest.approx((4.2e5 + 1.5e6) / 2 / 24000 / 60)
    assert t["colados_pct"] == pytest.approx(5 / 40)
    assert t["reducao_pct"] == pytest.approx(2.4e5 / 1.08e6)
    assert t["comboio_pct"] == pytest.approx(1 / 5)
    por = agrega(df, ["k"]).set_index("k")
    assert por.loc["a", "volume_min_h"] == pytest.approx(1.8e5 / 2 / 60 / 3600)


def test_trajeto_pelo_nome_igual_ao_power_bi():
    from painel.paginas import trajeto
    assert trajeto("Estação Diamante/Centro") == "Da estação ao centro"
    assert trajeto("Taquaril / HOSPITAIS") == "Do bairro ao centro"
    assert trajeto("Belvedere / Floresta") == "Entre bairros"
    assert trajeto("Estação Barreiro / Tirol") == "Do bairro à estação"


def test_cidade_e_a_primeira_pagina():
    from painel.paginas import PAGINAS

    assert next(iter(PAGINAS)) == "cidade"


def test_avenidas_da_cidade_seguem_o_corte_de_horas_e_a_conta_do_painel():
    import pandas as pd

    from painel.paginas import HORAS_MIN_VIA, extra_de, na_via, vias_do_recorte

    h = 3600 * HORAS_MIN_VIA
    p = pd.DataFrame({
        "stop_name": ["Avenida Amazonas 10", "Av Amazonas 20", "Avenida Afonso Pena 5", "Rua Sem Via 1", None],
        "soma": [h * 0.6, h * 0.5, h * 0.9, h * 3, h],        # Afonso Pena fica abaixo do corte de horas
        "dev2": [h * 0.6 * 600, h * 0.5 * 240, h * 900, h * 3 * 300, h * 100],
        "n": [1000, 1000, 1000, 1000, 1000], "colados": [200, 100, 50, 10, 0]})
    vias = vias_do_recorte(p)
    assert [(k, rot) for k, rot, *_ in vias] == [("Amazonas", "Av. Amazonas")]
    _, _, extra, colados, horas = vias[0]
    amazonas = p[na_via(p, "Amazonas")]
    assert len(amazonas) == 2 and extra == extra_de(amazonas)  # razao das somas, nao media dos pontos
    assert colados == 300 / 2000 and horas == pytest.approx(HORAS_MIN_VIA * 1.1)


def test_ruas_da_cena_cabem_em_bh():
    import json
    from pathlib import Path

    texto = (Path(__file__).parent.parent / "painel" / "cidade" / "geo.js").read_text(encoding="utf-8")
    geo = json.loads(texto[texto.index("{"):texto.rindex("};") + 1])
    assert len(geo["ruas"]) == len(geo["pesos"]) and all(geo["ruas"])
    assert all(len(t) >= 4 and len(t) % 2 == 0 for faixa in geo["ruas"] for t in faixa)
    x0, z0, x1, z1 = geo["caixa"]
    assert -20_000 < x0 < x1 < 20_000 and -20_000 < z0 < z1 < 20_000   # metros a partir do centro
    # os onibus: cada linha com numero, nome, quantos onibus e o tracado; os nomes das ruas para aproximar
    assert len(geo["linhas"]) >= 250 and all(1 <= l[2] <= 5 and len(l[3]) >= 4 for l in geo["linhas"])
    assert len({l[0] for l in geo["linhas"]}) == len(geo["linhas"])
    nomes = {n[0] for n in geo["nomes"]}
    assert {"Av. Amazonas", "Av. Afonso Pena", "Av. Cristiano Machado"} <= nomes
    assert all(n[1] in (0, 1, 2) and n[2] and len(n[2]) % 3 == 0 for n in geo["nomes"])
    # o mapa: o municipio (331 km2 na Prefeitura), as 9 regionais, a lagoa e os nomes escritos no chao
    assert 325 < geo["area_km2"] < 337 and len(geo["limite"][0]) >= 400
    regionais = ["Barreiro", "Centro-Sul", "Leste", "Nordeste", "Noroeste", "Norte", "Oeste", "Pampulha", "Venda Nova"]
    assert [r[0] for r in geo["regionais"]] == regionais and geo["agua"] and geo["verde"]
    assert [m[0] for m in geo["marcos"]] == regionais + ["Lagoa da Pampulha", "Centro"]
    cx, cz = geo["centro"]
    mx, mz = geo["meia"]
    assert all(abs(x * geo["q"] - cx) <= mx and abs(z * geo["q"] - cz) <= mz for _, x, z, _ in geo["marcos"])


def _geo():
    from painel.paginas import geo_cena
    return geo_cena()


def test_nomes_de_rua_sem_grafia_duplicada_nem_so_numero():
    import re

    from painel.cidade.gerar_geo import chave_nome
    from painel.paginas import norm_rua
    nomes = [n[0] for n in _geo()["nomes"]]
    chaves = [norm_rua(n) for n in nomes]
    assert len(chaves) == len(set(chaves)), "duas grafias do mesmo nome (Teresa/Tereza, Gabaglia/Gabáglia)"
    assert chave_nome("Av. Tereza Cristina") == chave_nome("Av. Teresa Cristina")
    assert {"Av. Teresa Cristina", "Av. Raja Gabaglia", "R. Antônio Teixeira Dias", "R. José Félix Martins"} <= set(nomes)
    assert not [n for n in nomes if re.match(r"^(Av\.|R\.|Rua|Avenida|Trevo|Viaduto|Al\.|Tv\.)\s*\d+$", n)]
    assert {"Av. 31 de Março", "R. 21 de Abril", "MG-433"} <= set(nomes)


def test_cada_rua_traz_as_linhas_que_andam_nela():
    geo = _geo()
    numeros = [l[0] for l in geo["linhas"]]
    ordem = {n: i for i, n in enumerate(numeros)}
    ruas = {n[0]: n[3] for n in geo["nomes"]}
    assert all(len(n) == 4 and isinstance(n[3], list) for n in geo["nomes"])
    assert all(l in ordem for ls in ruas.values() for l in ls)
    assert all([ordem[l] for l in ls] == sorted(ordem[l] for l in ls) for ls in ruas.values())  # ordem das viagens
    for grande in ("Av. Amazonas", "Av. Afonso Pena", "Av. Cristiano Machado"):
        assert len(ruas[grande]) >= 10, grande
    assert len(ruas["R. Antônio Teixeira Dias"]) <= 3   # rua pequena: poucas


def test_linhas_que_passam_no_ponto_pelo_tracado():
    from painel.paginas import linhas_perto
    numeros = {l[0] for l in _geo()["linhas"]}
    centro = linhas_perto(-19.9245, -43.9352)   # Av. Afonso Pena, no centro
    assert len(centro) >= 10 and set(centro) <= numeros
    assert linhas_perto(-19.80, -44.20) == []   # fora de BH
    assert linhas_perto(-19.80, -44.20, 3) == []
    # Rua Oeste, 519: o banco conta 1 linha, mas o tracado simplificado passa a 35,2 m. Com o minimo, completa
    # com a mais proxima (ate RAIO_MAX), sem passar do que o banco conta.
    oeste = (-19.92337788, -43.96826561)
    assert linhas_perto(*oeste) == [] and linhas_perto(*oeste, 1) == ["9210"]
    assert len(linhas_perto(*oeste, 3)) == 3


def test_card_cai_para_todas_as_frequencias_e_pior_dia_so_com_dois(monkeypatch):
    import pandas as pd

    from painel import paginas
    f = dict(de=date(2026, 11, 10), ate=date(2026, 12, 7), dia="todos", freq="alta", tipo_dia=None, alta=True,
             linhas=[], nomes={}, onde="", params=[])
    # Com alta frequencia so a 4103 tem medida; sem o filtro, a 9405 tambem.
    def por_rota(g):
        ids = ["4103"] if g["alta"] else ["4103", "9405"]
        return pd.DataFrame({"route_id": ids, "excesso_min": [1.0, 3.0][:len(ids)], "nome": ""})
    monkeypatch.setattr(paginas, "por_rota", por_rota)
    r = paginas._linhas_rede(f, ["4103", "9405", "1111"])
    assert dict(zip(r["route_id"], r["todas"])) == {"4103": False, "9405": True}
    html = paginas._lista_linhas(r, 8, 3, f)
    assert "9405*" in html and "4103*" not in html and "Baixa frequência" in html and "1 de 3 sem intervalo" in html
    assert not paginas._linhas_rede(dict(f, alta=None), ["9405"])["todas"].any()

    assert "Pior" not in paginas._nota_dias({1: 3.98}, f) and "Só <b>Seg</b>" in paginas._nota_dias({1: 3.98}, f)
    dois = paginas._nota_dias({1: 3.0, 5: 4.0}, f)
    assert "Pior: <b>Sex</b>" in dois and "melhor: <b>Seg</b>" in dois and "sem intervalo medido" in dois
    assert "Dia em branco" not in paginas._nota_dias({k: 1.0 for k in range(1, 8)}, f)


def test_ponto_da_rua_pelo_nome_do_banco():
    import pandas as pd

    from painel.paginas import casa_rua, norm_rua, rua_da_via
    nomes = pd.Series(["Rua Para De Minas 96", "Rua Para De Minas Gerais 1", "Rua Para De Minas", "Avenida Para De Minas 3",
                       None, "Avenida Nossa Senhora Do Carmo 1200", "Avenida Presidente Antonio Carlos 6627"])
    assert list(casa_rua(nomes, "R. Pará de Minas")) == [True, False, True, False, False, False, False]
    assert list(casa_rua(nomes, "Av. N. Sra. do Carmo"))[5] and list(casa_rua(nomes, "Av. Pres. Antônio Carlos"))[6]
    assert norm_rua("Av. Tereza Cristina") == norm_rua("Avenida Teresa Cristina") == "avenida teresa cristina"
    assert rua_da_via("Amazonas") == "Av. Amazonas" and rua_da_via("Waldyr Soeiro Emrich") == "Av. Waldir Soeiro Emrich"
