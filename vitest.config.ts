import {fileURLToPath} from 'node:url';
import {defineConfig} from 'vitest/config';

export default defineConfig({
 // The same shortcut as tsconfig.json, so tests can load real routes.
 resolve:{alias:[{find:/^@\//,replacement:fileURLToPath(new URL('./',import.meta.url))}]},
 test:{
  exclude:['**/node_modules/**','**/.git/**','**/.next/**','**/.turbo/**','**/dist/**','**/coverage/**','**/.data/**'],
 },
});
