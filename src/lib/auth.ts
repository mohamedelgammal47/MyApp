// Client Authentication State
export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  photoUrl?: string;
}

const STORAGE_KEY = 'quizmaster_auth_user';

let currentUser: AuthUser | null = (() => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  // Default signed in teacher profile
  return {
    id: 'teacher_mohamed_elgammal',
    email: 'mohamedelgammal47@gmail.com',
    displayName: 'مستر محمد الجمال',
  };
})();

const listeners = new Set<(user: AuthUser | null) => void>();

function notify() {
  listeners.forEach(fn => fn(currentUser));
}

export const auth = {
  getCurrentUser(): AuthUser | null {
    return currentUser;
  },

  isAuthenticated(): boolean {
    return !!currentUser;
  },

  onAuthChange(callback: (user: AuthUser | null) => void) {
    listeners.add(callback);
    callback(currentUser);
    return () => {
      listeners.delete(callback);
    };
  },

  async signIn(email = 'mohamedelgammal47@gmail.com', displayName = 'مستر محمد الجمال') {
    currentUser = {
      id: `usr_${Date.now()}`,
      email,
      displayName,
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
    } catch (e) {}
    notify();
    return currentUser;
  },

  async signOut() {
    currentUser = null;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {}
    notify();
  },
};
