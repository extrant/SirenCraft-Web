import preact from '@preact/preset-vite';
import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';

// 相对路径：放在域名根目录或 /SirenCraft-Web/ 下都能用
// __ENGINE__ 是 tools/assets.mjs 起的文件夹名
export default defineConfig({ base: './', define: { __ENGINE__: JSON.stringify(readdirSync(import.meta.dirname + '/public/engine')[0]) }, plugins: [preact()], build: { target: 'es2022', chunkSizeWarningLimit: 800 }, worker: { format: 'es' }, server: { port: 5178, strictPort: true } });
