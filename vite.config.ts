import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// The client builds to one self-contained dist/index.html, so it can be hosted anywhere or opened directly.
export default defineConfig({ plugins: [viteSingleFile()], build: { target: 'es2020' } });
