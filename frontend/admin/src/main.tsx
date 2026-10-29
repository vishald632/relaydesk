import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./generated/feature-styles.css";
import "./dashboard.css";
import "./billing.css";

const popup = !!new URL(window.location.href).searchParams.get("viewer");
document.body.classList.add("react-dashboard");
createRoot(document.getElementById("root")!).render(<App popup={popup}/>);

import "./viewer-workspace.css";

import "./generated/theme.css";

import "./premium-dashboard.css";

import "./console.css";
import "./admin-foundation.css";
