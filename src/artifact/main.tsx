// Entry point for the single-file build (npm run build:artifact).
// Mounts the same Simulator the Next.js page renders, with no Next.js involved.
import { createRoot } from "react-dom/client";
import Simulator from "../components/Simulator";

createRoot(document.getElementById("root")!).render(<Simulator />);
