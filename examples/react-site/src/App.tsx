import { Gameball } from '@gameball/web-sdk';
import type { GbConfig } from './gb-config';
import { QaPanel } from './QaPanel';

export function App({ config }: { config: GbConfig | null }) {
  return (
    <>
      <header className="shop-header">
        <h1>Smart Shopper (React)</h1>
        <p>
          A Vite + React app importing <code>@gameball/web-sdk</code> from npm. Everything below the line is the QA driver panel.
        </p>
      </header>
      <main className="shop">
        <article className="product">
          <h2>Running shoes</h2>
          <p>EGP 1,200</p>
          <button data-qa="shop-add-to-cart" type="button" onClick={() => void Gameball.sendEvent('add_to_cart', { price: 1200, category: 'shoes' })}>
            Add to cart
          </button>
        </article>
        <article className="product">
          <h2>Backpack</h2>
          <p>EGP 650</p>
          <button data-qa="shop-view-product" type="button" onClick={() => void Gameball.sendEvent('view_product_page', { productId: 'backpack' })}>
            View product
          </button>
        </article>
      </main>
      <QaPanel config={config} />
    </>
  );
}
