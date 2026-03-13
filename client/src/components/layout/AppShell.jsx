import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import TopBar from "./TopBar";
import ToastContainer from "@/components/ui/ToastContainer";
import useAlerts from "@/hooks/useAlerts";

/**
 * AppShell — root authenticated layout
 * Mounts useAlerts here so WebSocket notifications fire on every page.
 */
export default function AppShell() {
  useAlerts(); // subscribe to socket events → toast notifications

  return (
    <div className="flex h-screen overflow-hidden bg-gray-100">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <TopBar />
        <main className="flex-1 overflow-y-auto p-6 scrollbar-thin">
          <Outlet />
        </main>
      </div>
      {/* Global toast overlay — always on top */}
      <ToastContainer />
    </div>
  );
}
