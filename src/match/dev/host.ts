import { rules } from './connect4';
import { startDevHost } from './dev-host';

startDevHost({ game: 'connect4', rules, opening: [3, 2, 3, 2].map((col) => ({ col })) });
