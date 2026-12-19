import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import laravel from 'laravel-vite-plugin';
import tailwindcss from '@tailwindcss/vite';

// A changed offline shell must also change the worker registration URL at the CDN.
const workerVersion = createHash('sha256');
for (const file of ['sw.js', 'offline.html', 'offline-copy.json', 'icons/lavbe-feather.svg', 'favicon.ico']) {
    workerVersion.update(readFileSync(new URL(`./public/${file}`, import.meta.url)));
}

export default defineConfig({
    define: { __LAVBE_WORKER_VERSION__: JSON.stringify(workerVersion.digest('hex').slice(0, 16)) },
    plugins: [
        laravel({
            input: ['resources/css/app.css', 'resources/css/lavbe.css', 'resources/css/staff.css', 'resources/js/app.js', 'resources/js/bulk-plan.js'],
            assets: ['resources/images/category-art/*.webp'],
            refresh: true,
        }),
        tailwindcss(),
    ],
    server: {
        watch: {
            ignored: ['**/storage/framework/views/**'],
        },
    },
});
