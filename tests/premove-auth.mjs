// Loaded only by the browser test's Vite aliases.
export const ui = {};
export class Clerk {
  user = { username: 'test' };
  session = { getToken: async () => 'test' };
  async load() {}
  addListener(listener) { this.listener = listener; }
  async signOut() { this.listener({ user: null }); }
}
