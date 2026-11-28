import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./styles.css";

// fit the page to what's left above a touch screen's keyboard (where the browser doesn't
// resize the page for it, as iOS doesn't); scaled back up, so zooming in doesn't shrink it
const viewport = window.visualViewport;
if (viewport) {
  const fit = () =>
    document.documentElement.style.setProperty(
      "--app-height",
      `${Math.min(window.innerHeight, viewport.height * viewport.scale)}px`,
    );
  viewport.addEventListener("resize", fit);
  fit();
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
