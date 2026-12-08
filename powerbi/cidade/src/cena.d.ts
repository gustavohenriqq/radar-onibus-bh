// Tipos de cena.js (copia de painel/cidade/cena.js, feita pelo empacotar.ps1). So o que o visual usa.
export interface PontoCena {
    id: string;
    nome: string;
    lat: number;
    lon: number;
    extra: number;
    colados: number;
    horas: number;
    linhas: number;
    cor: string;
    pos: number;
    vias: string[];
}

export interface ViaCena {
    k: string;
    rot: string;
    extra: number;
    colados: number;
    horas: number;
}

export interface DadosCena {
    pontos: PontoCena[];
    vias: ViaCena[];
    rede: { pontos: number; extra: number; janela: string } | null;
    escala: [string, string][];
    sel?: string | null;
}

export interface OpcoesCena {
    geo: unknown;
    cores?: Record<string, string>;
    aoSelecionar?: (k: string | null, ids: string[]) => void;
    rodaLivre?: boolean;
    escala?: number;
    girar?: boolean;
}

export interface Cena {
    dados(d: DadosCena): void;
    selecionar(k: string | null): void;
    redimensionar(): void;
    foco(ligado: boolean): void;
    destruir(): void;
}

export function criar(elemento: HTMLElement, opcoes: OpcoesCena): Cena;
