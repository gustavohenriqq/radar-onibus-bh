import powerbiVisualsConfigs from "eslint-plugin-powerbi-visuals";

export default [
    powerbiVisualsConfigs.configs.recommended,
    {
        // src/cena.js e src/geo.js sao copias de painel/cidade (empacotar.ps1): a fonte e la
        ignores: ["node_modules/**", "dist/**", ".vscode/**", ".tmp/**", "src/cena.js", "src/geo.js"],
    },
];
