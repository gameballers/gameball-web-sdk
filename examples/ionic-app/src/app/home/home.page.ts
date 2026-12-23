import { Component } from '@angular/core';
import { IonHeader, IonToolbar, IonTitle, IonContent } from '@ionic/angular';
import { Gameball } from '@gameball/web-sdk';
import { QaPanelComponent } from '../qa-panel.component';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [IonHeader, IonToolbar, IonTitle, IonContent, QaPanelComponent],
})
export class HomePage {
  addToCart(): void { void Gameball.sendEvent('add_to_cart', { price: 1200, category: 'shoes' }); }
  viewProduct(): void { void Gameball.sendEvent('view_product_page', { productId: 'backpack' }); }
}
