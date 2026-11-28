import { NavLink } from "react-router-dom";
import { Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; icon: IconName }[] = [
  { to: "/", label: "Dashboard", icon: "dashboard" },
  { to: "/projects", label: "Projects", icon: "list" },
  { to: "/board", label: "Board", icon: "board" },
  { to: "/timeline", label: "Timeline", icon: "timeline" },
  { to: "/settings", label: "Settings", icon: "settings" },
];

export function Sidebar() {
  return (
    <nav className="sidebar" aria-label="Main">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">A</span>
        <span>Accumax Projects</span>
      </div>
      {NAV.map((n) => (
        <NavLink key={n.to} to={n.to} end={n.to === "/"} className="nav-link">
          <Icon name={n.icon} />
          <span>{n.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}
