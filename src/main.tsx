import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import AuthGate from "./AuthGate";
import { UpdatePrompt } from "./UpdatePrompt";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <>
      <UpdatePrompt />
      <AuthGate><App /></AuthGate>
    </>
  </React.StrictMode>
);
