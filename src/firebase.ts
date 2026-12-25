import { initializeApp } from 'firebase/app'
import { getAnalytics, isSupported } from 'firebase/analytics'

// Firebase web config is public by design: it names the project, it does not grant access.
const firebaseConfig = {
  apiKey: 'AIzaSyB26e8MZ7jyJCWNC3hFlAJJzRW996fyDTM',
  authDomain: 'planner-7b529.firebaseapp.com',
  projectId: 'planner-7b529',
  storageBucket: 'planner-7b529.firebasestorage.app',
  messagingSenderId: '610912535705',
  appId: '1:610912535705:web:1e176ca489e112b8302408',
  measurementId: 'G-7N2CVFLP9X',
}

export const app = initializeApp(firebaseConfig)
// Analytics only where the browser supports it (not in tests or blocked browsers), and never in dev.
if (import.meta.env.PROD) isSupported().then((ok) => ok && getAnalytics(app)).catch(() => {})
