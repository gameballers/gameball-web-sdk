import { Component } from '@angular/core';
import { Gameball } from '@gameball/web-sdk';
import { QaPanelComponent } from './qa-panel.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [QaPanelComponent],
  template: `
    <header class="shop-header">
      <h1>Smart Shopper (Angular)</h1>
      <p>An Angular 18 standalone app importing <code>&#64;gameball/web-sdk</code> from npm. Everything below the line is the QA driver panel.</p>
    </header>
    <main class="shop">
      <article class="product">
        <h2>Running shoes</h2>
        <p>EGP 1,200</p>
        <button data-qa="shop-add-to-cart" type="button" (click)="addToCart()">Add to cart</button>
      </article>
      <article class="product">
        <h2>Backpack</h2>
        <p>EGP 650</p>
        <button data-qa="shop-view-product" type="button" (click)="viewProduct()">View product</button>
      </article>
    </main>
    <app-qa-panel />
  `,
})
export class AppComponent {
  addToCart(): void { void Gameball.sendEvent('add_to_cart', { price: 1200, category: 'shoes' }); }
  viewProduct(): void { void Gameball.sendEvent('view_product_page', { productId: 'backpack' }); }
}
