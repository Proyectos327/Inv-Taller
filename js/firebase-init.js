// =========================================================================
// INICIALIZACIÓN DE FIREBASE (Auth sin persistencia tras recarga + Firestore)
// =========================================================================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth,
  setPersistence,
  inMemoryPersistence
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { firebaseConfig } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);

// Seguridad: la sesión vive solo en memoria; al recargar o cerrar la pestaña
// se exige iniciar sesión nuevamente.
export const authPersistenceReady = setPersistence(auth, inMemoryPersistence).catch((err) => {
  console.warn("No se pudo fijar persistencia en memoria:", err);
});

let dbInstance;
try {
  dbInstance = initializeFirestore(app, {
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
} catch (_) {
  dbInstance = getFirestore(app);
}

export const db = dbInstance;
