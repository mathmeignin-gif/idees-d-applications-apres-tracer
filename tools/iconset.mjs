// Écrit js/icons.js avec les seules icônes utilisées. Usage : node tools/iconset.mjs <dossier svg de @mdi/svg>
import { readFileSync, writeFileSync } from 'node:fs';
const names = 'account-group dumbbell cog plus minus chevron-left chevron-right close magnify check alert timer-outline play export-variant pencil delete-outline refresh clipboard-text arrow-up arrow-down'.split(' ');
const paths = names.map((n) => `  '${n}': '${readFileSync(`${process.argv[2]}/${n}.svg`, 'utf8').match(/ d="([^"]+)"/)[1]}',`);
writeFileSync(new URL('../js/icons.js', import.meta.url), `// Icônes : Pictogrammers (Material Design Icons), licence Apache 2.0. Fichier créé par tools/iconset.mjs.\nexport const ICONS = {\n${paths.join('\n')}\n};\n`);
