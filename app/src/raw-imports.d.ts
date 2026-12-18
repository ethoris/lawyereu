// Import tekstu pliku w testach Vitest (`import doc from '…/plik.md?raw'`). Aplikacja (Metro) tego nie używa.
declare module '*?raw' {
  const content: string;
  export default content;
}
