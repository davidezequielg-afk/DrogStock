// Punto de entrada de consola: `npm run stock` y `npm run abrir`. La lógica está en src/interfaces/cli.
import { main } from './interfaces/cli/cli.js';

process.exit(await main(process.argv.slice(2)));
