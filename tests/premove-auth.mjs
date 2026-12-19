// Loaded only by the browser test's Vite aliases.
export const ui = {};
export class Clerk {
  user = new URLSearchParams(location.search).has('guest') ? null : { id: 'test', username: 'test' };
  session = { getToken: async () => 'test' };
  async load() {}
  addListener(listener) {
    this.listener = listener;
    window.mockSignIn = () => {
      this.user = { id: 'test', username: 'test' };
      listener({ user: this.user });
    };
  }
  async signOut() { this.listener({ user: null }); }
}
