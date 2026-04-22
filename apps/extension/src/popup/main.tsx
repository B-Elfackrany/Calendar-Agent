import { createRoot } from "react-dom/client";
import { Popup } from "./Popup.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
createRoot(root).render(<Popup />);
