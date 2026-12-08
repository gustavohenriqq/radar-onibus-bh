/*
 * Cidade em 3D (radar-onibus-bh).
 *
 * Casca fina em volta da cena do painel web (cena.js e geo.js, copias de painel/cidade feitas pelo
 * empacotar.ps1): converte o dataView no contrato de cena.dados() e leva o clique para o card ao lado.
 * O clique num ponto, onibus, rua ou avenida vira um filtro em foco_cena[chave], uma tabela solta do
 * modelo (sem relacao): so o card da pagina le esse filtro. As chaves:
 *   L|linha   linhas do que foi clicado (a do onibus, as que passam no ponto ou na rua)
 *   P|ponto   o ponto clicado
 *   S|ponto   os pontos da rua ou da avenida
 *   R|rua     a rua clicada (rotulo do geo.js)
 *   V|chave   a avenida escolhida na etiqueta
 * Linhas do ponto e pontos da rua seguem as regras do painel web (foco.js). Nenhuma conta de espera
 * aqui: os numeros chegam prontos por medida; o visual so ordena pelo volume para numerar os dez primeiros.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import "./../style/visual.less";
import * as RadarCidade from "./cena.js";
import { Cena, DadosCena, FocoCena, OpcoesCena, PontoCena, ViaCena } from "./cena.js";
import * as Foco from "./foco.js";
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
const ESPERA_FILTRO = 380; // ms parado antes de filtrar (clicar rapido em varias coisas nao dispara uma consulta por clique)
const TOP_PINOS = 10; // pontos numerados na cena: os de maior volume
const ALVO = { table: "foco_cena", column: "chave" }; // tabela solta do modelo (modelo.py, CALCULADAS)

interface Lido {
    dados: DadosCena;
    nomes: { id: string; nome: string }[]; // todos os pontos com servico no recorte (a rua conta os fora do mapa)
    assinatura: string;
}

// O que esta escolhido: as chaves do filtro, o foco da cena e a avenida em destaque
interface Escolha {
    chaves: string[];
    foco: FocoCena | null;
    via: string | null;
}

const NADA: Escolha = { chaves: [], foco: null, via: null };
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

// Chaves do filtro de volta em escolha (relatorio reaberto, ou o host trocou o filtro)
function dasChaves(chaves: string[]): Escolha {
    const de = (pre: string) => chaves.filter(c => c.startsWith(pre)).map(c => c.slice(2));
    const linhas = de("L|"), pontos = de("S|"), p = de("P|"), r = de("R|"), v = de("V|");
    if (v.length) return { chaves, foco: null, via: v[0] };
    if (p.length) return { chaves, foco: { tipo: "ponto", id: p[0], linhas, pontos: [] }, via: null };
    if (r.length) return { chaves, foco: { tipo: "rua", id: r[0], linhas, pontos }, via: null };
    if (linhas.length) return { chaves, foco: { tipo: "linha", id: linhas[0], linhas: [linhas[0]], pontos: [] }, via: null };
    return NADA;
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private events: IVisualEventService;
    private raiz: HTMLElement;
    private opcoes: OpcoesCena;
    private cena: Cena;

    private lido: Lido | null = null; // null ate chegar o primeiro dado
    private escolha: Escolha = NADA;
    private aplicado = ""; // chave das chaves que estao no host ("" = sem filtro)
    private timerFiltro: number | undefined;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;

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
            aoSelecionar: (k) => this.escolher(this.daVia(k)),
            aoClicar: (tipo, id) => this.escolher(this.doClique(tipo, id)),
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
            const mudou = lido !== null && (!this.lido || lido.assinatura !== this.lido.assinatura);
            if (lido) {
                this.lido = lido;
                this.raiz.classList.toggle("sem-dados", lido.dados.pontos.length === 0);
            }

            // com clique esperando para virar filtro, vale a escolha da cena, nao o filtro antigo do host
            let trocou = false;
            if (this.timerFiltro === undefined) {
                const doHost = this.chavesDoHost(options.jsonFilters as any[]);
                this.aplicado = chave(doHost);
                if (this.aplicado !== chave(this.escolha.chaves)) {
                    this.escolha = dasChaves(doHost);
                    trocou = true;
                }
            }
            if (this.lido && (mudou || trocou)) this.mostrar();
            this.events.renderingFinished(options);
        } catch (erro) {
            this.events.renderingFailed(options, String(erro));
        }
    }

    // Le o dataView no contrato da cena. Devolve null se nao veio dado.
    private ler(dv: DataView | undefined): Lido | null {
        const cat = dv && dv.categorical && dv.categorical.categories && dv.categorical.categories[0];
        if (!cat || !cat.values || !cat.values.length) return null;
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
        const nomes: { id: string; nome: string }[] = [];
        for (let i = 0; i < cat.values.length; i++) {
            const id = cat.values[i];
            if (id === null || id === undefined) continue;
            if (!resumo && pega("resumo", i)) resumo = String(pega("resumo", i));
            const rotulo = pega("rotulo", i);
            if (rotulo !== null && rotulo !== undefined && rotulo !== "") nomes.push({ id: String(id), nome: String(rotulo) });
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
        const temVia = new Set(vias.map(v => v.k));
        for (const p of pontos) p.vias = p.vias.filter(k => temVia.has(k));

        const assinatura = resumo + "#" + nomes.length + "#" + pontos.map(p =>
            [p.id, p.extra, p.colados, p.horas, p.linhas, p.cor, p.pos, p.vias.join(",")].join(":")).join(";");
        return { dados: { pontos, vias, rede, escala }, nomes, assinatura };
    }

    private chavesDoHost(filtros: any[]): string[] {
        for (const f of filtros || []) {
            if (f && f.target && f.target.table === ALVO.table && f.target.column === ALVO.column
                && Array.isArray(f.values) && f.values.length) {
                return f.values.map((v: unknown) => String(v));
            }
        }
        return [];
    }

    // ---------- clique ----------
    private doClique(tipo: string | null, id: string | null): Escolha {
        if (!tipo || id === null || id === undefined || !this.lido) return NADA;
        const sid = String(id);
        if (tipo === "linha") {
            return { chaves: ["L|" + sid], foco: { tipo, id: sid, linhas: [sid], pontos: [] }, via: null };
        }
        if (tipo === "ponto") {
            const p = this.lido.dados.pontos.find(x => x.id === sid);
            const linhas = p ? Foco.linhasPerto(RADAR_GEO, p.lat, p.lon, p.linhas) : [];
            return { chaves: ["P|" + sid, ...linhas.map(l => "L|" + l)], foco: { tipo, id: sid, linhas, pontos: [] }, via: null };
        }
        // rua: as linhas que andam nela (geo.js) e os pontos com o nome dela
        const linhas = Foco.linhasRua(RADAR_GEO, sid);
        const casa = Foco.casaRua(sid);
        const pontos = this.lido.nomes.filter(n => casa(n.nome)).map(n => n.id);
        return {
            chaves: ["R|" + sid, ...linhas.map(l => "L|" + l), ...pontos.map(s => "S|" + s)],
            foco: { tipo: "rua", id: sid, linhas, pontos }, via: null,
        };
    }

    // Etiqueta de avenida: os pontos com a chave no nome e as linhas da rua dela no geo.js
    private daVia(k: string | null): Escolha {
        if (!k || !this.lido) return NADA;
        const via = this.lido.dados.vias.find(v => v.k === k);
        const rua = Foco.ruaDaVia(RADAR_GEO, k, via ? via.rot : k);
        const linhas = rua ? Foco.linhasRua(RADAR_GEO, rua) : [];
        const na = Foco.naVia(k);
        const pontos = this.lido.nomes.filter(n => na(n.nome)).map(n => n.id);
        return { chaves: ["V|" + k, ...linhas.map(l => "L|" + l), ...pontos.map(s => "S|" + s)], foco: null, via: k };
    }

    private escolher(e: Escolha): void {
        this.escolha = e;
        this.mostrar();
        if (this.timerFiltro !== undefined) window.clearTimeout(this.timerFiltro);
        this.timerFiltro = window.setTimeout(() => {
            this.timerFiltro = undefined;
            this.aplicarFiltro(this.escolha.chaves);
        }, ESPERA_FILTRO);
    }

    private mostrar(): void {
        if (!this.lido) return;
        this.cena.dados({ ...this.lido.dados, sel: this.escolha.via, foco: this.escolha.foco });
    }

    private aplicarFiltro(chaves: string[]): void {
        const novo = chave(chaves);
        if (novo === this.aplicado) return;
        this.aplicado = novo;
        if (!chaves.length) {
            this.host.applyJsonFilter(null, "general", "filter", FilterAction.remove);
            return;
        }
        const filtro = {
            $schema: "http://powerbi.com/product/schema#basic",
            target: ALVO,
            filterType: 1,
            operator: "In",
            values: chaves,
        };
        this.host.applyJsonFilter(filtro as any, "general", "filter", FilterAction.merge);
    }
}
