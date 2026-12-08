/*
 * Cidade em 3D (radar-onibus-bh).
 *
 * Casca fina em volta da cena do painel web (cena.js e geo.js, copias de painel/cidade feitas pelo
 * empacotar.ps1): converte o dataView no contrato de cena.dados() e leva o clique numa avenida para
 * a pagina, como filtro em fato_paradas[stop_id] (applyJsonFilter). Limpar a avenida tira o filtro.
 * Nenhuma conta aqui: espera extra, colados, cor, avenidas do ponto e o resumo chegam prontos por
 * medida. O visual so ordena pelo volume para numerar os dez primeiros e formata em pt-BR.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";
import * as RadarCidade from "./cena.js";
import { Cena, DadosCena, OpcoesCena, PontoCena, ViaCena } from "./cena.js";
import RADAR_GEO from "./geo.js";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import DataView = powerbi.DataView;
import FilterAction = powerbi.FilterAction;

// Largura de desenho da cena no relatorio (relatorio.area_cena do painel "cena"), em unidades da pagina.
const BASE_W = 1152;
// Letras da cena no tamanho de desenho: o Desktop mostra a pagina reduzida (cerca de 46%), entao elas
// saem 1,4 vez maiores que no painel web. Se o host entregar o visual ja reduzido (viewport em pixels
// de tela), o aumento encolhe junto e nunca fica abaixo do tamanho normal da cena.
const ESCALA_LETRA = 1.4;
const ESPERA_FILTRO = 380; // ms parado antes de filtrar (trocar de avenida rapido nao dispara uma consulta por clique)
const TOP_PINOS = 10; // pontos numerados na cena: os de maior volume

interface Lido {
    dados: DadosCena;
    vias: Map<string, string[]>; // chave da avenida -> stop_id dos pontos dela, no dado atual
    assinatura: string;
}

const fmt1 = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function num(v: unknown): number | null {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return isFinite(n) ? n : null;
}

function el(tag: string, classe?: string, texto?: string): HTMLElement {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
}

// Conjunto de ids em texto, para comparar o filtro do host com os pontos de uma avenida
function chave(ids: string[]): string {
    return ids.slice().sort().join("\u0001");
}

// Texto de [Cidade · resumo]: rede ~ avenidas ~ escala. Numeros com ponto decimal (FORMAT en-US no DAX).
//   rede:     pontos;espera extra;janela
//   avenidas: chave;rotulo;espera extra;colados;horas | ... (ja da maior espera extra para a menor)
//   escala:   limite;cor | ... (limite vazio no ultimo degrau)
function lerResumo(texto: string): Pick<DadosCena, "rede" | "vias" | "escala"> {
    const [r, v, e] = texto.split("~");
    const p = (r || "").split(";");
    const pontos = num(p[0]);
    const extra = num(p[1]);
    const vias: ViaCena[] = (v || "").split("|").filter(Boolean).map(s => {
        const c = s.split(";");
        return { k: c[0], rot: c[1] || c[0], extra: num(c[2]) ?? 0, colados: num(c[3]) ?? 0, horas: num(c[4]) ?? 0 };
    });
    const escala: [string, string][] = (e || "").split("|").filter(Boolean).map(s => {
        const c = s.split(";");
        const limite = num(c[0]);
        return [limite === null ? "mais" : `até ${fmt1.format(limite)} min`, c[1] || ""];
    });
    return { rede: pontos !== null && extra !== null ? { pontos, extra, janela: p[2] || "" } : null, vias, escala };
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private elemento: HTMLElement;
    private raiz: HTMLElement;
    private opcoes: OpcoesCena;
    private cena: Cena;

    private alvo = { table: "fato_paradas", column: "stop_id" };
    private vias: Map<string, string[]> | null = null; // null ate chegar o primeiro dado
    private assinatura = "";
    private sel: string | null = null; // avenida em destaque na cena
    private filtroAtual: string | null = null; // o que esta aplicado no host (chave dos ids) ou null
    private pedido: string | null = null; // ultimo filtro reenviado ao host por mudanca nos pontos da avenida
    private timerFiltro: number | undefined;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.elemento = options.element;

        const raiz = el("div", "cidade");
        this.raiz = raiz;
        // titulo do painel: a arte desenha no relatorio; aqui so aparece no modo foco, quando a arte some
        const tituloFoco = el("div", "titulo-foco");
        tituloFoco.append(el("div", "tf-num", "01"), el("div", "tf-olho", "A CIDADE"),
            el("div", "tf-tit", "Onde BH espera mais pelo ônibus"));
        const palco = el("div", "palco");
        raiz.append(tituloFoco, palco, el("div", "vazio", "Sem ponto com espera medida no recorte"));
        options.element.appendChild(raiz);

        // rodaLivre: no relatorio a roda do mouse sempre aproxima (a pagina nao rola)
        this.opcoes = {
            geo: RADAR_GEO,
            rodaLivre: true,
            escala: ESCALA_LETRA,
            aoSelecionar: (k, ids) => this.escolheu(k, ids),
        };
        this.cena = RadarCidade.criar(palco, this.opcoes);
    }

    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            // modo foco: o visual aparece sem a arte do relatorio, entao pinta a moldura e o titulo
            const foco = !!(options as any).isInFocus;
            this.raiz.classList.toggle("foco", foco);
            this.cena.foco(foco);
            // a cena le opcoes.escala a cada medida do tamanho (mede, em cena.js)
            const largura = options.viewport ? options.viewport.width : BASE_W;
            this.opcoes.escala = Math.max(1, Math.min(ESCALA_LETRA, ESCALA_LETRA * largura / BASE_W));
            this.cena.redimensionar();

            // dataView vazio (troca de pagina, consulta em andamento) nao esvazia a cena: fica o ultimo dado
            const lido = this.ler(options.dataViews && options.dataViews[0]);
            const mudou = lido !== null && lido.assinatura !== this.assinatura;
            if (lido) {
                this.vias = lido.vias;
                this.assinatura = lido.assinatura;
                this.raiz.classList.toggle("sem-dados", lido.dados.pontos.length === 0);
            }

            let escolhida = this.sel;
            // com clique esperando para virar filtro, vale a escolha da cena, nao o filtro antigo do host
            if (this.vias && this.timerFiltro === undefined) escolhida = this.conciliar(options.jsonFilters as any[]);
            if (mudou) this.cena.dados({ ...lido.dados, sel: escolhida });
            else if (escolhida !== this.sel) this.cena.selecionar(escolhida);
            this.sel = escolhida;
            this.events.renderingFinished(options);
        } catch (erro) {
            this.events.renderingFailed(options, String(erro));
        }
    }

    // Le o dataView no contrato da cena. Devolve null se nao veio dado.
    private ler(dv: DataView | undefined): Lido | null {
        const cat = dv && dv.categorical && dv.categorical.categories && dv.categorical.categories[0];
        if (!cat || !cat.values || !cat.values.length) return null;
        const qn = cat.source.queryName || "";
        const ponto = qn.indexOf(".");
        if (ponto > 0) this.alvo = { table: qn.slice(0, ponto), column: qn.slice(ponto + 1) };
        const cols: Record<string, powerbi.PrimitiveValue[]> = {};
        for (const v of dv.categorical.values || []) {
            const roles = v.source.roles || {};
            for (const r of Object.keys(roles)) if (roles[r]) cols[r] = v.values;
        }
        const pega = (r: string, i: number) => (cols[r] ? cols[r][i] : null);

        // [Cidade · resumo] so vem preenchido numa linha (a do menor stop_id), que pode nem ser ponto do mapa
        let resumo = "";
        const pontos: PontoCena[] = [];
        const volume: (number | null)[] = [];
        for (let i = 0; i < cat.values.length; i++) {
            const id = cat.values[i];
            if (id === null || id === undefined) continue;
            if (!resumo && pega("resumo", i)) resumo = String(pega("resumo", i));
            const lat = num(pega("lat", i));
            const lon = num(pega("lon", i));
            const extra = num(pega("extra", i));
            if (lat === null || lon === null || extra === null) continue; // ponto sem 25 h: fora do mapa
            const vias = String(pega("vias", i) ?? "");
            pontos.push({
                id: String(id), nome: String(pega("nome", i) ?? ""), lat, lon, extra,
                colados: num(pega("colados", i)) ?? 0, horas: num(pega("horas", i)) ?? 0,
                linhas: num(pega("linhas", i)) ?? 0, cor: String(pega("cor", i) ?? ""), pos: 0,
                vias: vias ? vias.split("|") : [],
            });
            volume.push(num(pega("volume", i)));
        }

        // posicao: os dez de maior volume (empate: id crescente), a mesma ordem da lista de piores pontos
        const ordem = pontos.map((_, i) => i).filter(i => volume[i] !== null);
        ordem.sort((a, b) => (volume[b] as number) - (volume[a] as number)
            || (pontos[a].id < pontos[b].id ? -1 : pontos[a].id > pontos[b].id ? 1 : 0));
        ordem.slice(0, TOP_PINOS).forEach((i, k) => { pontos[i].pos = k + 1; });

        const { rede, vias, escala } = lerResumo(resumo);
        // o ponto so fica nas avenidas que o resumo traz (as que passam no corte de horas)
        const idsDaVia = new Map<string, string[]>();
        for (const v of vias) idsDaVia.set(v.k, []);
        for (const p of pontos) {
            p.vias = p.vias.filter(k => idsDaVia.has(k));
            for (const k of p.vias) idsDaVia.get(k).push(p.id);
        }
        idsDaVia.forEach((ids, k) => { if (!ids.length) idsDaVia.delete(k); });

        const assinatura = resumo + "#" + pontos.map(p =>
            [p.id, p.extra, p.colados, p.horas, p.linhas, p.cor, p.pos, p.vias.join(",")].join(":")).join(";");
        return { dados: { pontos, vias, rede, escala }, vias: idsDaVia, assinatura };
    }

    // Avenida que o filtro guardado no host representa. Acerta o host se ela saiu do recorte ou se os
    // pontos dela mudaram (tipo de dia e frequencia mudam quem tem 25 h).
    private conciliar(filtros: any[]): string | null {
        let ids: string[] | null = null;
        for (const f of filtros || []) {
            if (f && f.target && f.target.column === this.alvo.column && Array.isArray(f.values) && f.values.length) {
                ids = f.values.map((v: unknown) => String(v));
            }
        }
        this.filtroAtual = ids ? chave(ids) : null;
        if (!ids) return null;
        // a avenida do filtro e a que mais se parece com ele (pontos em comum sobre pontos somados)
        const noFiltro = new Set(ids);
        let melhor: string | null = null;
        let nota = 0;
        this.vias.forEach((daVia, k) => {
            const comuns = daVia.filter(id => noFiltro.has(id)).length;
            const n = comuns / (daVia.length + noFiltro.size - comuns);
            if (n > nota) { nota = n; melhor = k; }
        });
        if (melhor === null) {
            this.aplicarFiltro(null); // a avenida escolhida saiu do recorte: volta para a rede
            return null;
        }
        const atuais = chave(this.vias.get(melhor));
        if (atuais === this.filtroAtual) {
            this.pedido = null;
        } else if (atuais !== this.pedido) {
            // reenvia uma vez por conjunto: se o host devolver outro, nao insiste
            this.pedido = atuais;
            this.aplicarFiltro(this.vias.get(melhor));
        }
        return melhor;
    }

    // Clique numa avenida da cena (k nulo: limpar)
    private escolheu(k: string | null, ids: string[]): void {
        this.sel = k;
        if (this.timerFiltro !== undefined) window.clearTimeout(this.timerFiltro);
        this.timerFiltro = window.setTimeout(() => {
            this.timerFiltro = undefined;
            this.aplicarFiltro(k && ids.length ? ids : null);
        }, ESPERA_FILTRO);
    }

    private aplicarFiltro(ids: string[] | null): void {
        const novo = ids ? chave(ids) : null;
        if (novo === this.filtroAtual) return;
        this.filtroAtual = novo;
        if (!ids) {
            this.host.applyJsonFilter(null, "general", "filter", FilterAction.remove);
            return;
        }
        const filtro = {
            $schema: "http://powerbi.com/product/schema#basic",
            target: { table: this.alvo.table, column: this.alvo.column },
            filterType: 1,
            operator: "In",
            values: ids,
        };
        this.host.applyJsonFilter(filtro as any, "general", "filter", FilterAction.merge);
    }
}
