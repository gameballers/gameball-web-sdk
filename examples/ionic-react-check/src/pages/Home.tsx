import { IonContent, IonHeader, IonPage, IonTitle, IonToolbar } from '@ionic/react';
import { Gameball } from '@gameball/web-sdk';
import { QaPanel } from '../QaPanel';
import { readConfig } from '../gb-config';
import '../qa-panel.css';
import './Home.css';

// Read once: a fresh object per render would re-run the panel's effect on every log line,
// tearing the QA channel down and rebuilding it constantly.
const config = readConfig();

const Home: React.FC = () => {
  return (
    <IonPage>
      <IonHeader>
        <IonToolbar>
          <IonTitle>Gameball QA (React)</IonTitle>
        </IonToolbar>
      </IonHeader>
      <IonContent fullscreen>
        <div className="shop">
          <article className="product">
            <h2>Running shoes</h2>
            <p>EGP 1,200</p>
            <button data-qa="shop-add-to-cart" type="button" onClick={() => void Gameball.sendEvent('add_to_cart', { price: 1200, category: 'shoes' })}>Add to cart</button>
          </article>
        </div>
        <QaPanel config={config} />
      </IonContent>
    </IonPage>
  );
};

export default Home;
