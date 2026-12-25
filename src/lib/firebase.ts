import { initializeApp, getApps, getApp, setLogLevel as setAppLogLevel } from 'firebase/app';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  setLogLevel,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

// Suppress benign connection retry & offline notice logs in browser
try {
  setLogLevel('silent');
  setAppLogLevel('silent');
} catch (e) {
  // Ignore
}

export const firebaseApp = !getApps().length ? initializeApp(firebaseConfig) : getApp();

const dbId = firebaseConfig.firestoreDatabaseId && firebaseConfig.firestoreDatabaseId !== '(default)'
  ? firebaseConfig.firestoreDatabaseId
  : undefined;

let firestoreInstance;
try {
  firestoreInstance = initializeFirestore(
    firebaseApp,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
      experimentalAutoDetectLongPolling: true,
      ignoreUndefinedProperties: true,
    },
    dbId
  );
} catch (e) {
  firestoreInstance = dbId ? getFirestore(firebaseApp, dbId) : getFirestore(firebaseApp);
}

export const firestore = firestoreInstance;
