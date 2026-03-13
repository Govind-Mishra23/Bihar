import AppRouter from "@/router/AppRouter";

/**
 * App — root render tree.
 *
 * Keeps the root deliberately thin:
 *   • Global providers live in main.jsx (BrowserRouter, AuthProvider).
 *   • All route definitions are in AppRouter.
 *   • Feature state is co-located with each page/component.
 */
export default function App() {
  return <AppRouter />;
}
