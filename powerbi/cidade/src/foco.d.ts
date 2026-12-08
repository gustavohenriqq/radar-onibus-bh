// Tipos de foco.js: as regras do painel web para o que foi clicado na cena (linhas do ponto, pontos da rua).
export function linhasPerto(geo: unknown, lat: number, lon: number, minimo: number): string[];
export function normRua(nome: string): string;
export function casaRua(rua: string): (nome: string) => boolean;
export function naVia(k: string): (nome: string) => boolean;
export function ruaDaVia(geo: unknown, k: string, rot: string): string | null;
export function linhasRua(geo: unknown, rotulo: string): string[];
export const RAIO_MAX: number;
