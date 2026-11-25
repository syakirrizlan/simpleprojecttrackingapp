import { Link } from "react-router-dom";
import { EmptyState } from "../components/EmptyState";

export default function NotFound() {
  return <EmptyState title="Page not found"><Link to="/">Go to the dashboard</Link></EmptyState>;
}
