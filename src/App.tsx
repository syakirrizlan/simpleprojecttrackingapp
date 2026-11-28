import { Route, Routes, useLocation } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ToastProvider } from "./components/Toast";
import { ProjectFormProvider } from "./components/ProjectForm";
import { UpdatePrompt } from "./components/UpdatePrompt";
import { Sidebar } from "./components/Sidebar";
import Dashboard from "./pages/Dashboard";
import Projects from "./pages/Projects";
import Board from "./pages/Board";
import Timeline from "./pages/Timeline";
import ProjectDetail from "./pages/ProjectDetail";
import Settings from "./pages/Settings";
import NotFound from "./pages/NotFound";

export default function App() {
  const { pathname } = useLocation();
  return (
    <ToastProvider>
    <ProjectFormProvider>
    <div className="shell">
      <Sidebar />
      <main className="main">
        <ErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/projects" element={<Projects />} />
          <Route path="/projects/:id" element={<ProjectDetail />} />
          <Route path="/board" element={<Board />} />
          <Route path="/timeline" element={<Timeline />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </ErrorBoundary>
      </main>
    </div>
    <UpdatePrompt />
    </ProjectFormProvider>
    </ToastProvider>
  );
}
