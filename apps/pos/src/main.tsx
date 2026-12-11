import React from "react";
import ReactDOM from "react-dom/client";
import { PdvApp } from "./pdv/PdvApp";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PdvApp />
  </React.StrictMode>,
);
