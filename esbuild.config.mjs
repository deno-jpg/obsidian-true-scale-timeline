import esbuild from 'esbuild';
import { builtinModules } from 'node:module';

const production = process.argv[2] === 'production';
const options = {
  entryPoints: ['main.ts'], bundle: true, external: ['obsidian', 'electron', ...builtinModules],
  format: 'cjs', target: 'es2018', outfile: 'main.js', sourcemap: production ? false : 'inline',
  minify: production, banner: { js: '/* True Scale Timeline */' }
};

if (production) {
  await esbuild.build(options);
} else {
  const context = await esbuild.context(options);
  await context.watch();
  console.log('Watching plugin source files. Reload the plugin in Obsidian after a rebuild.');
}
