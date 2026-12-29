import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Un solo index.html, sin servidor ni peticiones a terceros.
export default defineConfig({ base: './', plugins: [viteSingleFile()] });
