import React from "react";
import { createRoot } from "react-dom/client";
import CloudPanel from "../../frontend/src/Cloud";
import App from "../../frontend/src/App";
createRoot(document.getElementById("root")).render(
  <App admin CloudPanel={CloudPanel} />,
);
