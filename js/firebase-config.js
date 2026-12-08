// =========================================================
// إعدادات مشروع Firebase
// انسخ القيم من: Firebase Console ← Project settings ← Your apps ← Web app ← SDK setup and configuration
// (هذه القيم ليست سرية، الحماية الفعلية في ملف firestore.rules)
// =========================================================
export const firebaseConfig = {
  apiKey: "PUT-YOUR-API-KEY",
  authDomain: "PUT-YOUR-PROJECT.firebaseapp.com",
  projectId: "PUT-YOUR-PROJECT",
  storageBucket: "PUT-YOUR-PROJECT.appspot.com",
  messagingSenderId: "",
  appId: ""
};

// يُكتب اسم المستخدم في شاشة الدخول ويتحول داخلياً إلى بريد بهذا النطاق
// مثال: mohamed  ←  mohamed@masrbokra.app
export const USERNAME_DOMAIN = "masrbokra.app";
