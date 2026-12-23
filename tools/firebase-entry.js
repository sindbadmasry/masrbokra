// نسخة محلية من Firebase داخل التطبيق (بدون CDN) ليعمل التطبيق بالكامل بدون إنترنت.
// لإعادة البناء: npm install && npm run build:firebase
export { initializeApp, deleteApp } from 'firebase/app';
export {
  getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, reauthenticateWithCredential, EmailAuthProvider, connectAuthEmulator
} from 'firebase/auth';
export {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc,
  query, where, onSnapshot, writeBatch, serverTimestamp, connectFirestoreEmulator,
  runTransaction, arrayUnion
} from 'firebase/firestore';
