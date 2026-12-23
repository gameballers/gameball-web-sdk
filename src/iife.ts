import { Gameball } from './facade';

declare global {
  interface Window { Gameball: typeof Gameball }
}

window.Gameball = Gameball;
export { Gameball };
