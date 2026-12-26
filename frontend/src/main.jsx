import Network from "./components/Network";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "react-hot-toast";
import "@fontsource-variable/inter";
import App from "./App";
import "./theme.css";
createRoot(document.getElementById("root")).render(
  <BrowserRouter>
    <Network />
    <App />
    <Toaster />
  </BrowserRouter>,
);
