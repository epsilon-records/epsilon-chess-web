type ClerkUIConstructor = unknown;

declare global {
  interface Window {
    __internal_ClerkUICtor?: ClerkUIConstructor;
  }
}

let clerkUiPromise: Promise<ClerkUIConstructor> | null = null;

/**
 * ClerkJS and Clerk's prebuilt UI are separate browser bundles.
 * Load the UI bundle from the Frontend API host encoded in the publishable key
 * before calling Clerk.load(), so openSignUp/openSignIn can render their modal.
 */
export function loadClerkUi(publishableKey: string): Promise<ClerkUIConstructor> {
  if (window.__internal_ClerkUICtor) {
    return Promise.resolve(window.__internal_ClerkUICtor);
  }

  if (!clerkUiPromise) {
    clerkUiPromise = new Promise<ClerkUIConstructor>((resolve, reject) => {
      const encodedDomain = publishableKey.split('_')[2];
      if (!encodedDomain) {
        reject(new Error('The Clerk publishable key is invalid.'));
        return;
      }

      let domain: string;
      try {
        domain = window.atob(encodedDomain).replace(/\$$/, '');
      } catch {
        reject(new Error('Unable to decode the Clerk Frontend API domain from the publishable key.'));
        return;
      }

      const script = document.createElement('script');
      script.src = `https://${domain}/npm/@clerk/ui@1/dist/ui.browser.js`;
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.onload = () => {
        const constructor = window.__internal_ClerkUICtor;
        if (constructor) resolve(constructor);
        else reject(new Error('Clerk UI bundle loaded, but its component constructor was not exposed.'));
      };
      script.onerror = () => {
        clerkUiPromise = null;
        reject(new Error('Failed to load the Clerk UI bundle. Check the Clerk Frontend API domain and network/CSP settings.'));
      };
      document.head.appendChild(script);
    });
  }

  return clerkUiPromise;
}
