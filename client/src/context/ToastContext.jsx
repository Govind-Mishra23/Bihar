import { createContext, useCallback, useReducer, useRef } from "react";

export const ToastContext = createContext(null);

/*
 * Monotonically increasing ID — module-level, survives re-renders.
 * Using a plain counter keeps the toast system independent of React state.
 */
let _seq = 0;

function reducer(state, action) {
  switch (action.type) {
    case "ADD":
      // Cap at 6 visible toasts; newest first
      return [action.toast, ...state].slice(0, 6);
    case "REMOVE":
      return state.filter((t) => t.id !== action.id);
    case "CLEAR":
      return [];
    default:
      return state;
  }
}

/**
 * Toast variants
 * ──────────────
 *   info | success | warning | error | report | risk | resource
 */
export function ToastProvider({ children }) {
  const [toasts, dispatch] = useReducer(reducer, []);
  const timers = useRef({});

  const dismiss = useCallback((id) => {
    clearTimeout(timers.current[id]);
    delete timers.current[id];
    dispatch({ type: "REMOVE", id });
  }, []);

  const toast = useCallback(
    ({ title, message = "", variant = "info", duration = 5000 }) => {
      const id = ++_seq;
      dispatch({
        type: "ADD",
        toast: { id, title, message, variant, createdAt: Date.now() },
      });
      if (duration > 0) {
        timers.current[id] = setTimeout(() => dismiss(id), duration);
      }
      return id;
    },
    [dismiss],
  );

  const clear = useCallback(() => {
    Object.values(timers.current).forEach(clearTimeout);
    timers.current = {};
    dispatch({ type: "CLEAR" });
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, toast, dismiss, clear }}>
      {children}
    </ToastContext.Provider>
  );
}
