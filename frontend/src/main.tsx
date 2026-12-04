import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/inter/latin-400.css";
import "@fontsource/inter/latin-600.css";
import "@fontsource/inter/latin-700.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "leaflet/dist/leaflet.css";
import "./style.css";
import App from "./App";

const root = document.getElementById("root");
if (!root) throw new Error("Missing console root.");
createRoot(root).render(<StrictMode><App /></StrictMode>);
