import { createRoot } from "react-dom/client";
import "./probes"; // installs the CSP violation listener as early as possible
import { connect } from "./bridge";
import "./auto"; // view tools + auto-run for probe/script modes
import { App } from "./ui/App";
import "./styles.css";

createRoot(document.getElementById("root")!).render(<App />);
void connect();
